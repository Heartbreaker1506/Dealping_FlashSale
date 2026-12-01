const express = require("express");
const axios = require("axios");
const net = require("net");
const asyncHandler = require("../utils/asyncHandler");

const router = express.Router();

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // Giới hạn tối đa 10MB cho 1 ảnh sản phẩm

/**
 * Chặn các hostname/IP nội bộ để tránh SSRF
 */
function isBlockedHost(hostname = "") {
  const host = String(hostname || "").toLowerCase().trim();
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1"
  ) {
    return true;
  }

  const ipType = net.isIP(host);
  if (ipType === 4) {
    const parts = host.split(".").map(Number);
    if (
      parts[0] === 10 ||
      parts[0] === 127 ||
      parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    ) {
      return true;
    }
  } else if (ipType === 6) {
    if (host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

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

    const hostLower = targetUrl.hostname.toLowerCase();
    let referer = "https://shopee.vn/";
    if (
      hostLower.includes("tiktok") ||
      hostLower.includes("ibyteimg") ||
      hostLower.includes("byteoversea")
    ) {
      referer = "https://www.tiktok.com/";
    } else if (hostLower.includes("slatic") || hostLower.includes("lazada")) {
      referer = "https://www.lazada.vn/";
    }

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
