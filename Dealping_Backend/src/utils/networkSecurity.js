const net = require("node:net");

/**
 * Kiểm tra hostname/IP nội bộ để chặn SSRF khi backend tải ảnh từ URL ngoài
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

function resolveMarketplaceReferer(hostname = "") {
  const hostLower = String(hostname || "").toLowerCase();
  if (
    hostLower.includes("tiktok") ||
    hostLower.includes("ibyteimg") ||
    hostLower.includes("byteoversea")
  ) {
    return "https://www.tiktok.com/";
  }
  if (hostLower.includes("slatic") || hostLower.includes("lazada")) {
    return "https://www.lazada.vn/";
  }
  return "https://shopee.vn/";
}

module.exports = {
  isBlockedHost,
  resolveMarketplaceReferer,
};
