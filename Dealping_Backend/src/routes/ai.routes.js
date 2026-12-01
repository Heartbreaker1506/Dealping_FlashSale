const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const aiShoppingAssistantService = require("../services/aiShoppingAssistant.service");
const ttsService = require("../services/tts.service");

const router = express.Router();

/**
 * POST /api/ai/chat
 * Endpoint AI Chatbot Mua Sắm (Google Gemini Flash API)
 * Chỉ lọc Cửa hàng 4.9 - 5.0 Sao & Shopee Mall, dẫn dắt 3 bước và trả kèm suggestedChips
 */
router.post(
  "/chat",
  asyncHandler(async (req, res) => {
    const { message, prompt, query, history, userId } = req.body || {};
    const userMessage = message || prompt || query || "";

    const result = await aiShoppingAssistantService.chatWithAssistant({
      message: userMessage,
      history: Array.isArray(history) ? history : [],
      userId: userId || null,
    });

    return res.status(200).json({
      success: true,
      reply: result.reply,
      text: result.text,
      step: result.step,
      suggestedChips: result.suggestedChips,
      recommendedProducts: result.recommendedProducts,
      filterCriteria: result.filterCriteria,
      data: result,
    });
  })
);

/**
 * POST /api/ai/tts
 * Giọng nói AI Bé Ping dùng Edge-TTS (giọng mặc định: vi-VN-HoaiMyNeural)
 * Hỗ trợ trả JSON chứa base64/dataUrl hoặc trả thẳng file .mp3 khi format=mp3 / Accept: audio/mpeg
 */
router.post(
  "/tts",
  asyncHandler(async (req, res) => {
    const { text, message, voice, rate, pitch, volume, format, responseType } = req.body || {};
    const rawText = text || message || "";

    if (!rawText || !String(rawText).trim()) {
      return res.status(400).json({
        success: false,
        message: "Thiếu nội dung text để đọc giọng nói",
      });
    }

    const result = await ttsService.synthesizeSpeech({
      text: rawText,
      voice: voice || ttsService.DEFAULT_TTS_VOICE,
      rate: rate || "default",
      pitch: pitch || "default",
      volume: volume || "default",
    });

    const requestedFormat = String(
      req.query.format || format || responseType || ""
    ).toLowerCase();
    const wantsBinaryMp3 =
      requestedFormat === "mp3" ||
      requestedFormat === "binary" ||
      requestedFormat === "buffer" ||
      (req.headers.accept && req.headers.accept.includes("audio/mpeg"));

    if (wantsBinaryMp3) {
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", result.audioBuffer.length);
      res.setHeader("Content-Disposition", 'inline; filename="beping-voice.mp3"');
      res.setHeader("Cache-Control", "public, max-age=1800");
      return res.status(200).send(result.audioBuffer);
    }

    return res.status(200).json({
      success: true,
      voice: result.voice,
      mimeType: result.mimeType,
      audioBase64: result.audioBase64,
      dataUrl: result.dataUrl,
      byteLength: result.audioBuffer.length,
      cached: result.cached,
      data: {
        voice: result.voice,
        mimeType: result.mimeType,
        audioBase64: result.audioBase64,
        dataUrl: result.dataUrl,
        byteLength: result.audioBuffer.length,
      },
    });
  })
);

module.exports = router;
