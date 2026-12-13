const express = require("express");
const axios = require("axios");
const asyncHandler = require("../utils/asyncHandler");
const { isBlockedHost, resolveMarketplaceReferer } = require("../utils/networkSecurity");

const router = express.Router();

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // Giới hạn tối đa 10MB cho 1 ảnh sản phẩm

/**
 * GET /api/proxy-image?url=...
 * Proxy ảnh từ cf.shopee.vn / susercontent.com / TikTok CDN / Lazada CDN
 * Kèm header CORS đầy đủ để Frontend kéo ảnh về Canvas cắt nền không bị lỗi Tainted Canvas
 */
router.get(
  "/proxy-image",
  asyncHandler(async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl) {
      return res.status(400).json({
        success: false,
        message: "Thiếu tham số url",
      });
    }

    let targetUrl;
    try {
      targetUrl = new URL(rawUrl);
    } catch (e) {
      return res.status(400).json({
        success: false,
        message: "URL ảnh không hợp lệ",
      });
    }

    if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
      return res.status(400).json({
        success: false,
        message: "Chỉ hỗ trợ giao thức http hoặc https",
      });
    }

    if (isBlockedHost(targetUrl.hostname)) {
      return res.status(403).json({
        success: false,
        message: "Không được phép truy cập địa chỉ nội bộ",
      });
    }

    const referer = resolveMarketplaceReferer(targetUrl.hostname);

    try {
      const response = await axios.get(targetUrl.toString(), {
        responseType: "arraybuffer",
        timeout: 10000,
        maxContentLength: MAX_IMAGE_BYTES,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
          Referer: referer,
        },
      });

      const contentType = String(response.headers["content-type"] || "image/jpeg");
      if (!contentType.toLowerCase().startsWith("image/")) {
        return res.status(415).json({
          success: false,
          message: "URL đích không phải là định dạng hình ảnh hợp lệ",
        });
      }

      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.status(200).send(Buffer.from(response.data));
    } catch (err) {
      const status = err.response?.status || 502;
      return res.status(status >= 400 && status < 600 ? status : 502).json({
        success: false,
        message: `Không thể tải ảnh từ nguồn ngoài: ${err.message}`,
      });
    }
  })
);

module.exports = router;
