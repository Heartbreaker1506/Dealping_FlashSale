const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const arTryOnService = require("../services/arTryOn.service");

const router = express.Router();

/**
 * POST /api/ar/try-on
 * Cổng AI Virtual Try-On: nhận ảnh người tự chụp/upload + URL ảnh áo đơn
 * Gọi Gemini Image (gemini-2.5-flash-image, responseModalities: ["IMAGE", "TEXT"]) ghép áo nhanh (tùy chọn fallback Fashn.ai / Replicate nếu cấu hình)
 */
router.post(
  "/try-on",
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const personImage =
      body.personImage ||
      body.humanImage ||
      body.humanImg ||
      body.modelImage ||
      body.portraitImage ||
      body.portraitUrl ||
      body.personImageUrl ||
      "";
    const garmentImage =
      body.garmentImageUrl ||
      body.garmentImage ||
      body.garmImg ||
      body.clothImage ||
      body.garmentUrl ||
      body.imageUrl ||
      "";
    const garmentDescription =
      body.garmentDescription || body.garmentDes || body.productName || "Fashion garment";
    const category = body.category || "tops";
    const provider = body.provider || "auto";

    const result = await arTryOnService.generateVirtualTryOn({
      personImage,
      garmentImage,
      garmentDescription,
      category,
      provider,
    });

    return res.status(200).json({
      success: true,
      provider: result.provider,
      resultImageUrl: result.resultImageUrl,
      predictionId: result.predictionId,
      cached: result.cached,
      elapsedMs: result.elapsedMs,
      data: {
        provider: result.provider,
        resultImageUrl: result.resultImageUrl,
        predictionId: result.predictionId,
        cached: result.cached,
        elapsedMs: result.elapsedMs,
      },
    });
  })
);

module.exports = router;
