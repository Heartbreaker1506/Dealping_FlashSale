const axios = require("axios");
const { EdgeTTS } = require("node-edge-tts");

const DEFAULT_TTS_VOICE = "vi-VN-HoaiMyNeural";
const DEFAULT_OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
const TTS_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_TTS_CACHE_ITEMS = 60;

// RAM Cache & In-Flight deduplication cho TTS giúp phản hồi siêu nhanh và không bị 429
const ttsAudioCache = new Map();
const inFlightTts = new Map();

/**
 * Làm sạch văn bản trước khi đưa vào Edge-TTS (bỏ markdown, emoji thừa, rút gọn khoảng trắng)
 */
function sanitizeSpeechText(rawText = "") {
  return String(rawText || "")
    .replace(/[*_`~#>]/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

/**
 * Chia văn bản dài thành các đoạn <= maxLen ký tự theo dấu câu/khoảng trắng
 */
function splitTextChunks(text, maxLen = 180) {
  const words = text.split(" ");
  const chunks = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxLen) {
      if (current.trim()) chunks.push(current.trim());
      current = w;
    } else {
      current = (current + " " + w).trim();
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

async function synthesizeViaEdgeTTS({ text, voice, rate, pitch, volume }) {
  const tts = new EdgeTTS({
    voice,
    lang: "vi-VN",
    outputFormat: DEFAULT_OUTPUT_FORMAT,
    rate,
    pitch,
    volume,
    timeout: 8000,
  });

  const chunks = [];
  for await (const chunk of tts.streamAudio(text)) {
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    }
  }

  const audioBuffer = Buffer.concat(chunks);
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error("Edge-TTS returned empty audio buffer");
  }
  return audioBuffer;
}

/**
 * Fallback sang Google Translate Vietnamese TTS (trả thẳng .mp3) nếu Edge-TTS tạm bị 429
 */
async function synthesizeViaGoogleViFallback(text) {
  const segments = splitTextChunks(text, 180);
  const buffers = [];
  for (const seg of segments) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=vi&client=tw-ob&q=${encodeURIComponent(
      seg
    )}`;
    const res = await axios.get(url, {
      responseType: "arraybuffer",
      timeout: 7000,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Referer: "https://translate.google.com/",
      },
    });
    const buf = Buffer.from(res.data);
    if (buf.length > 0) buffers.push(buf);
  }
  const combined = Buffer.concat(buffers);
  if (!combined || combined.length === 0) {
    throw new Error("Fallback TTS returned empty audio");
  }
  return combined;
}

/**
 * Tổng hợp giọng nói Tiếng Việt bằng Microsoft Edge-TTS (mặc định: vi-VN-HoaiMyNeural)
 * Có chống trùng request (inFlightTts), retry khi 429, và fallback MP3 Tiếng Việt tự động
 */
async function synthesizeSpeech({
  text,
  voice = DEFAULT_TTS_VOICE,
  rate = "default",
  pitch = "default",
  volume = "default",
} = {}) {
  const cleanText = sanitizeSpeechText(text);
  if (!cleanText) {
    throw new Error("Thiếu nội dung text để tổng hợp giọng nói");
  }

  const resolvedVoice = voice || DEFAULT_TTS_VOICE;
  const cacheKey = `${resolvedVoice}|${rate}|${pitch}|${volume}|${cleanText}`;

  const cached = ttsAudioCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < TTS_CACHE_TTL_MS) {
    return {
      audioBuffer: cached.audioBuffer,
      audioBase64: cached.audioBase64,
      dataUrl: cached.dataUrl,
      mimeType: "audio/mpeg",
      voice: cached.voice || resolvedVoice,
      provider: cached.provider || "edge-tts",
      cached: true,
    };
  }

  if (inFlightTts.has(cacheKey)) {
    return inFlightTts.get(cacheKey);
  }

  const jobPromise = (async () => {
    let audioBuffer = null;
    let provider = "edge-tts";
    let usedVoice = resolvedVoice;

    try {
      audioBuffer = await synthesizeViaEdgeTTS({
        text: cleanText,
        voice: resolvedVoice,
        rate,
        pitch,
        volume,
      });
    } catch (firstErr) {
      // Retry nhẹ 1 lần sau 350ms nếu gặp 429/network tạm thời
      try {
        await new Promise((r) => setTimeout(r, 350));
        audioBuffer = await synthesizeViaEdgeTTS({
          text: cleanText,
          voice: resolvedVoice,
          rate,
          pitch,
          volume,
        });
      } catch (retryErr) {
        console.warn("[TTS] Edge-TTS fallback sang Google VI MP3:", retryErr.message);
        audioBuffer = await synthesizeViaGoogleViFallback(cleanText);
        provider = "google-vi-fallback";
        usedVoice = "vi-VN-Fallback";
      }
    }

    const audioBase64 = audioBuffer.toString("base64");
    const dataUrl = `data:audio/mpeg;base64,${audioBase64}`;

    if (ttsAudioCache.size >= MAX_TTS_CACHE_ITEMS) {
      const oldestKey = ttsAudioCache.keys().next().value;
      if (oldestKey) ttsAudioCache.delete(oldestKey);
    }
    ttsAudioCache.set(cacheKey, {
      audioBuffer,
      audioBase64,
      dataUrl,
      voice: usedVoice,
      provider,
      createdAt: Date.now(),
    });

    return {
      audioBuffer,
      audioBase64,
      dataUrl,
      mimeType: "audio/mpeg",
      voice: usedVoice,
      provider,
      cached: false,
    };
  })();

  inFlightTts.set(cacheKey, jobPromise);
  try {
    return await jobPromise;
  } finally {
    inFlightTts.delete(cacheKey);
  }
}

module.exports = {
  DEFAULT_TTS_VOICE,
  sanitizeSpeechText,
  synthesizeSpeech,
};
