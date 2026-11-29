const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const aiShoppingAssistantService = require("../services/aiShoppingAssistant.service");

const router = express.Router();

/**
 * POST /api/ai/chat
 * Endpoint AI Chatbot Mua Sắm (Google Gemini 2.5 Flash API)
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

module.exports = router;

