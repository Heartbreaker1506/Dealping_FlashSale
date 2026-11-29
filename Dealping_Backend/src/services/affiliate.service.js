/**
 * Tạo link Affiliate Shopee (hỗ trợ gắn sub_id1={userId} & sub_id2={trackingId} để theo dõi Hoàn Tiền Xtra)
 * @param {string} originalUrl Link Shopee gốc
 * @param {string} [userId] ID người dùng
 * @param {string} [trackingId] ID lượt theo dõi
 * @returns {string} Link Affiliate Shopee
 */
function generateShopeeAffiliate(originalUrl, userId = null, trackingId = null) {
  if (!originalUrl) return originalUrl;

  try {
    const urlObj = new URL(originalUrl);
    // Xoá các tham số tracking rác của Shopee theo bcat95/shopee-aff (bc-custom-link/link.php)
    urlObj.searchParams.delete("sp_atk");
    urlObj.searchParams.delete("xptdk");

    if (userId) {
      const cleanSub1 = String(userId).replace(/[^a-zA-Z0-9_-]/g, "");
      if (cleanSub1) urlObj.searchParams.set("sub_id1", cleanSub1);
    }
    if (trackingId) {
      const cleanSub2 = String(trackingId).replace(/[^a-zA-Z0-9_-]/g, "");
      if (cleanSub2) urlObj.searchParams.set("sub_id2", cleanSub2);
    }

    const shopeeAffiliateId = process.env.SHOPEE_AFFILIATE_ID;
    if (shopeeAffiliateId) {
      urlObj.searchParams.set("mmp_pid", shopeeAffiliateId);
      urlObj.searchParams.set("utm_medium", "affiliates");
      urlObj.searchParams.set("utm_source", shopeeAffiliateId);
      const subContent = [userId, trackingId]
        .filter(Boolean)
        .map((s) => String(s).replace(/[^a-zA-Z0-9_]/g, "_"))
        .join("-");
      urlObj.searchParams.set("utm_content", subContent || "dealping");
    }

    return urlObj.toString();
  } catch (e) {
    return originalUrl;
  }
}

/**
 * Tạo link Affiliate TikTok qua AccessTrade
 * @param {string} originalUrl Link TikTok gốc
 * @returns {Promise<string>} Link Affiliate TikTok (AccessTrade)
 */
async function generateTikTokAffiliate(originalUrl) {
  const pubId = process.env.ACCESSTRADE_PUB_ID;
  const campaignId = process.env.ACCESSTRADE_TIKTOK_CAMPAIGN_ID;

  if (!pubId || !campaignId) return originalUrl;

  const baseUrl = "https://go.isclix.com/deep_link";
  const deepLink = `${baseUrl}/${pubId}?url=${encodeURIComponent(originalUrl)}`;

  return deepLink;
}

/**
 * Tạo link Affiliate Lazada
 * @param {string} originalUrl Link Lazada gốc
 * @returns {Promise<string>} Link Affiliate Lazada
 */
async function generateLazadaAffiliate(originalUrl) {
  const appKey = process.env.LAZADA_APP_KEY;
  if (!appKey) return originalUrl;

  const urlObj = new URL(originalUrl);
  urlObj.searchParams.set("lkid", appKey);
  return urlObj.toString();
}

module.exports = {
  generateShopeeAffiliate,
  generateTikTokAffiliate,
  generateLazadaAffiliate,
};
