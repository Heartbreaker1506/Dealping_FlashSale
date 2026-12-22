const crypto = require("node:crypto");
const axios = require("axios");
const { WebSocket } = require("ws");
const { EdgeTTS } = require("node-edge-tts");
const {
  TRUSTED_CLIENT_TOKEN,
  SEC_MS_GEC_VERSION_V2,
  CHROMIUM_FULL_VERSION,
  generateSecMsGecToken_V2,
} = require("node-edge-tts/dist/drm");
const {
  gradioRuntime,
  withTimeout,
  connectGradioSpace,
} = require("../utils/huggingFaceClient");

const DEFAULT_TTS_VOICE = "vi-VN-HoaiMyNeural";
const DEFAULT_OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
const DEFAULT_VIENEU_SPACE_URL = "https://pnnbao-ump-vieneu-tts-v3-turbo.hf.space";
const DEFAULT_VIENEU_VOICE = "Ngọc Huyền";
const VIENEU_SUPPORTED_VOICES = [
  "Adam bựa",
  "Trúc Ly",
  "Thiện Minh",
  "Mai Anh",
  "Hải Đăng",
  "Thùy Dung",
  "Thiền Tâm Đức",
  "Ngọc Huyền",
  "Quang Sơn",
  "Ngọc Trân",
];
const DEFAULT_ELEVENLABS_MODEL_ID = "eleven_multilingual_v2";
const DEFAULT_ELEVENLABS_VOICE_ID = "Na15FlRRkMEDtEW4nVVP";
const TTS_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_TTS_CACHE_ITEMS = 60;

// RAM Cache & In-Flight deduplication cho TTS giúp phản hồi siêu nhanh và không bị 429
const ttsAudioCache = new Map();
const inFlightTts = new Map();

function escapeXml(unsafe = "") {
  return String(unsafe).replace(/[<>&"']/g, (c) => {
    switch (c) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case '"':
        return "&quot;";
      case "'":
        return "&apos;";
      default:
        return c;
    }
  });
}

/**
 * Làm sạch văn bản & chuẩn hóa cách đọc tiếng Việt trước khi đưa vào ElevenLabs / Edge-TTS
 */
function sanitizeSpeechText(rawText = "") {
  return String(rawText || "")
    .replace(/[*_`~#>•→]/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/\b(\d+)\s*k\b/gi, "$1 nghìn")
    .replace(/\b90d\b/gi, "90 ngày")
    .replace(/(\d+)\s*%/g, "$1 phần trăm")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

/**
 * Chèn ngắt nghỉ SSML thật cho Edge-TTS (giữ nguyên dấu chấm phân tách số như 149.000đ)
 */
function buildVietnameseSsmlContent(cleanText = "") {
  const escaped = escapeXml(cleanText);
  return escaped
    .replace(/([,;:])(\s+)/g, '$1<break time="160ms"/>$2')
    .replace(/(?<!\d)([.!?])(?=\s|$)/g, '$1<break time="280ms"/>');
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

const ENFORCED_ELEVENLABS_MODEL_ID = "eleven_multilingual_v2";

function prepareElevenLabsSpeechText(text = "") {
  return String(text || "").replace(/deal\s*ping/gi, "Điu Ping");
}

function resolveVieNeuVoice(requestedVoice = "") {
  const candidates = [
    String(requestedVoice || "").trim(),
    String(process.env.VIENEU_TTS_VOICE || "").trim(),
    DEFAULT_VIENEU_VOICE,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const matched = VIENEU_SUPPORTED_VOICES.find(
      (v) => v.toLowerCase() === candidate.toLowerCase()
    );
    if (matched) return matched;
  }
  return DEFAULT_VIENEU_VOICE;
}

function extractGradioAudioUrl(outputItem, spaceBaseUrl) {
  if (!outputItem) return null;
  const cleanBase = String(spaceBaseUrl || DEFAULT_VIENEU_SPACE_URL).replace(/\/+$/, "");
  if (typeof outputItem === "string") {
    return outputItem.startsWith("http") || outputItem.startsWith("data:")
      ? outputItem
      : `${cleanBase}/gradio_api/file=${outputItem.replace(/^\/+/, "")}`;
  }
  if (typeof outputItem === "object") {
    if (outputItem.url && String(outputItem.url).startsWith("http")) {
      return outputItem.url;
    }
    if (outputItem.path) {
      return `${cleanBase}/gradio_api/file=${String(outputItem.path).replace(/^\/+/, "")}`;
    }
  }
  return null;
}

function detectAudioMimeType(audioBuffer, headerContentType = "", fallbackMime = "audio/mpeg") {
  if (Buffer.isBuffer(audioBuffer) && audioBuffer.length >= 12) {
    const sig0 = audioBuffer.subarray(0, 4).toString("ascii");
    const sig8 = audioBuffer.subarray(8, 12).toString("ascii");
    if (sig0 === "RIFF" && sig8 === "WAVE") return "audio/wav";
    if (sig0 === "fLaC") return "audio/flac";
    if (sig0 === "OggS") return "audio/ogg";
    if (audioBuffer.subarray(0, 3).toString("ascii") === "ID3") return "audio/mpeg";
  }
  const cleanHeader = String(headerContentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (cleanHeader.startsWith("audio/") && cleanHeader !== "audio/x-unknown") {
    return cleanHeader;
  }
  return fallbackMime;
}

/**
 * Giọng nói chính tiếng Việt 48kHz siêu tự nhiên:
 * Gọi HuggingFace Space pnnbao-ump/VieNeu-TTS-v3-Turbo qua @gradio/client (dùng kèm HF_TOKEN nếu có để ưu tiên hàng đợi)
 */
async function synthesizeViaVieNeuTTS({ text, voice } = {}) {
  const targetVoice = resolveVieNeuVoice(voice);
  const spaceUrl = (process.env.VIENEU_TTS_SPACE_URL || DEFAULT_VIENEU_SPACE_URL).trim();
  const speechText = prepareElevenLabsSpeechText(text);

  const { app, hfToken } = await connectGradioSpace(spaceUrl, {
    timeoutMs: 12000,
    label: "pnnbao-ump/VieNeu-TTS-v3-Turbo",
  });

  const result = await withTimeout(
    app.predict("/synthesize", {
      text: speechText,
      voice: targetVoice,
      ref_audio: null,
    }),
    22000,
    "pnnbao-ump/VieNeu-TTS-v3-Turbo"
  );

  const audioUrl = extractGradioAudioUrl(result?.data?.[0], spaceUrl);
  if (!audioUrl) {
    throw new Error("VieNeu-TTS-v3-Turbo không trả về URL audio kết quả");
  }

  let audioBuffer;
  let mimeType = "audio/wav";

  if (audioUrl.startsWith("data:")) {
    const match = audioUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!match) {
      throw new Error("VieNeu-TTS-v3-Turbo trả về data URL không hợp lệ");
    }
    audioBuffer = Buffer.from(match[2], "base64");
    mimeType = detectAudioMimeType(audioBuffer, match[1], "audio/wav");
  } else {
    const downloadHeaders = hfToken ? { Authorization: `Bearer ${hfToken}` } : undefined;
    const response = await axios.get(audioUrl, {
      responseType: "arraybuffer",
      timeout: 12000,
      headers: downloadHeaders,
    });
    audioBuffer = Buffer.from(response.data);
    mimeType = detectAudioMimeType(
      audioBuffer,
      response.headers?.["content-type"],
      "audio/wav"
    );
  }

  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error("VieNeu-TTS-v3-Turbo returned empty audio buffer");
  }

  return {
    audioBuffer,
    voice: targetVoice,
    mimeType,
    provider: "vieneu-tts",
  };
}

/**
 * Giọng nói chính ElevenLabs — ép cứng model eleven_multilingual_v2 để đọc chuẩn dấu tiếng Việt
 */
async function synthesizeViaElevenLabs({
  text,
  voiceId = process.env.ELEVENLABS_VOICE_ID || DEFAULT_ELEVENLABS_VOICE_ID,
} = {}) {
  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY chưa được cấu hình");
  }

  const targetVoiceId = (voiceId || DEFAULT_ELEVENLABS_VOICE_ID).trim();
  const elevenText = prepareElevenLabsSpeechText(text);
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    targetVoiceId
  )}?output_format=mp3_44100_128`;

  const response = await axios.post(
    url,
    {
      text: elevenText,
      model_id: ENFORCED_ELEVENLABS_MODEL_ID,
      voice_settings: {
        stability: 0.55,
        similarity_boost: 0.85,
      },
    },
    {
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      responseType: "arraybuffer",
      timeout: 17000,
    }
  );

  const audioBuffer = Buffer.from(response.data);
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error("ElevenLabs returned empty audio buffer");
  }

  return {
    audioBuffer,
    voice: targetVoiceId,
    modelId: ENFORCED_ELEVENLABS_MODEL_ID,
  };
}

/**
 * Edge-TTS gửi thẳng SSML (có thẻ <break time="..."/> ngắt nghỉ thật mà không bị escapeXml)
 */
async function synthesizeViaEdgeRawSSML({
  text,
  voice = DEFAULT_TTS_VOICE,
  rate = "+3%",
  pitch = "+2Hz",
  volume = "default",
}) {
  const ssmlBody = buildVietnameseSsmlContent(text);
  const resolvedRate = !rate || rate === "default" ? "+3%" : rate;
  const resolvedPitch = !pitch || pitch === "default" ? "+2Hz" : pitch;
  const resolvedVolume = volume || "default";

  const ws = new WebSocket(
    `wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1?Ocp-Apim-Subscription-Key=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${generateSecMsGecToken_V2()}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION_V2}`,
    {
      host: "speech.platform.bing.com",
      origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
      headers: {
        Pragma: "no-cache",
        "Cache-Control": "no-cache",
        "User-Agent": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION.split(".")[0]}.0.0.0 Safari/537.36 Edg/${CHROMIUM_FULL_VERSION.split(".")[0]}.0.0.0`,
        "Accept-Encoding": "gzip, deflate, br, zstd",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8",
      },
    }
  );

  const audioChunks = await new Promise((resolve, reject) => {
    const chunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        ws.terminate();
      } catch {}
      reject(new Error("Edge-TTS SSML connection timed out"));
    }, 8500);

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.terminate();
      } catch {}
      reject(err);
    };

    ws.on("error", fail);
    ws.on("close", () => {
      if (!settled) {
        fail(new Error("Edge-TTS WebSocket closed before turn.end"));
      }
    });

    ws.on("open", () => {
      ws.send(
        `Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: {
                    sentenceBoundaryEnabled: "false",
                    wordBoundaryEnabled: "false",
                  },
                  outputFormat: DEFAULT_OUTPUT_FORMAT,
                },
              },
            },
          })
      );

      const requestId = crypto.randomBytes(16).toString("hex");
      const ssmlPayload =
        `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="vi-VN">` +
        `<voice name="${voice}">` +
        `<prosody rate="${resolvedRate}" pitch="${resolvedPitch}" volume="${resolvedVolume}">` +
        `${ssmlBody}` +
        `</prosody></voice></speak>`;

      ws.send(
        `X-RequestId:${requestId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n${ssmlPayload}`
      );
    });

    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        if (data.length < 2) return;
        const payloadOffset = data.readUInt16BE(0) + 2;
        if (payloadOffset <= data.length) {
          const audioPart = data.subarray(payloadOffset);
          if (audioPart.length > 0) chunks.push(audioPart);
        }
      } else if (data.toString().includes("Path:turn.end")) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {}
        resolve(chunks);
      }
    });
  });

  const audioBuffer = Buffer.concat(audioChunks);
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error("Edge-TTS SSML returned empty audio buffer");
  }
  return audioBuffer;
}

async function synthesizeViaEdgeTTS({ text, voice, rate, pitch, volume }) {
  try {
    return await synthesizeViaEdgeRawSSML({ text, voice, rate, pitch, volume });
  } catch (ssmlErr) {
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
      throw ssmlErr;
    }
    return audioBuffer;
  }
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
 * Tổng hợp giọng nói AI Tiếng Việt:
 *  1) Ưu tiên Repo Việt Nam pnnbao-ump/VieNeu-TTS-v3-Turbo (48kHz siêu tự nhiên) qua @gradio/client (+ HF_TOKEN nếu có)
 *  2) Dự phòng Edge-TTS (vi-VN-HoaiMyNeural) kèm SSML ngắt nghỉ thật nếu Space quá tải / timeout
 *  3) Dự phòng cấp 3 Google Translate VI MP3 nếu Edge-TTS tạm bị giới hạn
 */
async function synthesizeSpeech({
  text,
  voice = DEFAULT_TTS_VOICE,
  rate = "default",
  pitch = "default",
  volume = "default",
  provider = null,
  elevenLabsVoiceId = null,
} = {}) {
  const cleanText = sanitizeSpeechText(text);
  if (!cleanText) {
    throw new Error("Thiếu nội dung text để tổng hợp giọng nói");
  }

  const requestedProvider = String(provider || process.env.TTS_PROVIDER || "auto")
    .toLowerCase()
    .trim();
  const hasElevenLabsKey = Boolean((process.env.ELEVENLABS_API_KEY || "").trim());
  const forceEdgeOnly = requestedProvider === "edge-tts" || requestedProvider === "edge";
  const wantsElevenLabs = requestedProvider === "elevenlabs" && hasElevenLabsKey;

  const resolvedEdgeVoice = voice || DEFAULT_TTS_VOICE;
  const resolvedVieNeuVoice = resolveVieNeuVoice(voice);
  const resolvedElevenVoice =
    elevenLabsVoiceId ||
    process.env.ELEVENLABS_VOICE_ID ||
    DEFAULT_ELEVENLABS_VOICE_ID;

  const modeKey = forceEdgeOnly
    ? `edge:${resolvedEdgeVoice}`
    : wantsElevenLabs
      ? `eleven:${resolvedElevenVoice}`
      : `vieneu:${resolvedVieNeuVoice}|edge:${resolvedEdgeVoice}`;
  const cacheKey = `${modeKey}|${rate}|${pitch}|${volume}|${cleanText}`;

  const cached = ttsAudioCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < TTS_CACHE_TTL_MS) {
    return {
      audioBuffer: cached.audioBuffer,
      audioBase64: cached.audioBase64,
      dataUrl: cached.dataUrl,
      mimeType: cached.mimeType || "audio/mpeg",
      voice: cached.voice || resolvedEdgeVoice,
      provider: cached.provider || "edge-tts",
      cached: true,
    };
  }

  if (inFlightTts.has(cacheKey)) {
    return inFlightTts.get(cacheKey);
  }

  const jobPromise = (async () => {
    let audioBuffer = null;
    let usedProvider = "edge-tts";
    let usedVoice = resolvedEdgeVoice;
    let usedMimeType = "audio/mpeg";

    if (wantsElevenLabs) {
      try {
        const elevenResult = await synthesizeViaElevenLabs({
          text: cleanText,
          voiceId: resolvedElevenVoice,
        });
        audioBuffer = elevenResult.audioBuffer;
        usedProvider = "elevenlabs";
        usedVoice = elevenResult.voice;
        usedMimeType = "audio/mpeg";
      } catch (elevenErr) {
        const errStatus = elevenErr.response?.status;
        console.warn(
          `[TTS] ElevenLabs lỗi/cần nâng cấp (status=${errStatus || "ERR"}), chuyển sang VieNeu-TTS / Edge-TTS:`,
          elevenErr.message
        );
      }
    }

    if (!audioBuffer && !forceEdgeOnly) {
      try {
        const vieNeuResult = await synthesizeViaVieNeuTTS({
          text: cleanText,
          voice,
        });
        audioBuffer = vieNeuResult.audioBuffer;
        usedProvider = vieNeuResult.provider;
        usedVoice = vieNeuResult.voice;
        usedMimeType = vieNeuResult.mimeType || "audio/wav";
      } catch (vieNeuErr) {
        console.warn(
          "[TTS] VieNeu-TTS-v3-Turbo bận/quá tải, fallback sang Edge-TTS SSML:",
          vieNeuErr.message
        );
      }
    }

    if (!audioBuffer) {
      try {
        audioBuffer = await synthesizeViaEdgeTTS({
          text: cleanText,
          voice: resolvedEdgeVoice,
          rate,
          pitch,
          volume,
        });
        usedProvider = "edge-tts";
        usedVoice = resolvedEdgeVoice;
        usedMimeType = "audio/mpeg";
      } catch (firstErr) {
        try {
          await new Promise((r) => setTimeout(r, 350));
          audioBuffer = await synthesizeViaEdgeTTS({
            text: cleanText,
            voice: resolvedEdgeVoice,
            rate,
            pitch,
            volume,
          });
          usedProvider = "edge-tts";
          usedVoice = resolvedEdgeVoice;
          usedMimeType = "audio/mpeg";
        } catch (retryErr) {
          console.warn("[TTS] Edge-TTS fallback sang Google VI MP3:", retryErr.message);
          audioBuffer = await synthesizeViaGoogleViFallback(cleanText);
          usedProvider = "google-vi-fallback";
          usedVoice = "vi-VN-Fallback";
          usedMimeType = "audio/mpeg";
        }
      }
    }

    const audioBase64 = audioBuffer.toString("base64");
    const dataUrl = `data:${usedMimeType};base64,${audioBase64}`;

    if (ttsAudioCache.size >= MAX_TTS_CACHE_ITEMS) {
      const oldestKey = ttsAudioCache.keys().next().value;
      if (oldestKey) ttsAudioCache.delete(oldestKey);
    }
    ttsAudioCache.set(cacheKey, {
      audioBuffer,
      audioBase64,
      dataUrl,
      mimeType: usedMimeType,
      voice: usedVoice,
      provider: usedProvider,
      createdAt: Date.now(),
    });

    return {
      audioBuffer,
      audioBase64,
      dataUrl,
      mimeType: usedMimeType,
      voice: usedVoice,
      provider: usedProvider,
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
  DEFAULT_VIENEU_VOICE,
  VIENEU_SUPPORTED_VOICES,
  DEFAULT_ELEVENLABS_MODEL_ID,
  DEFAULT_ELEVENLABS_VOICE_ID,
  gradioRuntime,
  resolveVieNeuVoice,
  detectAudioMimeType,
  sanitizeSpeechText,
  prepareElevenLabsSpeechText,
  buildVietnameseSsmlContent,
  synthesizeViaVieNeuTTS,
  synthesizeViaElevenLabs,
  synthesizeSpeech,
};
