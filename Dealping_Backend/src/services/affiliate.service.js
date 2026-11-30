const cashbackService = require("./cashback.service");

/**
 * Tạo link Affiliate Shopee (hỗ trợ gắn sub_id1={userId} & sub_id2={trackingId} để theo dõi Hoàn Tiền Xtra)
 */
function generateShopeeAffiliate(originalUrl, userId = null, trackingId = null) {
  return cashbackService.attachShopeeSubIds(originalUrl, userId, trackingId);
}

/**
 * Tạo link Affiliate TikTok Shop qua chiến dịch TikTok Shop CPS 20% trên AccessTrade
 * (gắn đầy đủ sub1/sub2 & sub_id1/sub_id2 cho user)
 */
async function generateTikTokAffiliate(originalUrl, userId = null, trackingId = null) {
  return cashbackService.attachTikTokAccessTradeSubIds(originalUrl, userId, trackingId);
}

/**
 * Tạo link Affiliate Lazada
 */
async function generateLazadaAffiliate(originalUrl, userId = null, trackingId = null) {
  return cashbackService.attachMultiPlatformSubIds(originalUrl, userId, trackingId);
}

module.exports = {
  generateShopeeAffiliate,
  generateTikTokAffiliate,
  generateLazadaAffiliate,
};
