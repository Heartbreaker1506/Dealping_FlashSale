const axios = require("axios");
const crypto = require("crypto");
const prisma = require("../config/prisma");
const { parseProductLink } = require("./linkParser.service");
const tiktokPriceService = require("./tiktokPriceService");

const SHOPEE_GRAPHQL_URL = "https://open-api.affiliate.shopee.vn/graphql";
const ADDLIVETAG_PRODUCT_API = "https://data.addlivetag.com/product-data/product-data.php";
const ACCESSTRADE_DEEPLINK_BASE = "https://go.isclix.com/deep_link";
const TIKTOK_CPS_MAX_RATE = 0.2; // Chiến dịch TikTok Shop CPS 20% trên AccessTrade

/**
 * Xoá tham số tracking rác khỏi URL (sp_atk, xptdk)
 * Port từ Source_mẫu: bcat95/shopee-aff (bc-custom-link/func.php & link.php)
 */
function removeParam(url, param) {
  if (!url) return url;
  let cleaned = String(url).replace(/&amp;/g, "&");
  const endRegex = new RegExp(`(&|\\?)${param}=[^&]*$`, "i");
  const midRegex = new RegExp(`(&|\\?)${param}=[^&]*&`, "i");
  cleaned = cleaned.replace(endRegex, "");
  cleaned = cleaned.replace(midRegex, "$1");
  return cleaned;
}

function sanitizeSubId(val) {
  if (val === undefined || val === null) return "";
  return String(val).trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 50);
}

/**
 * Nhận diện sàn TMĐT từ đường dẫn URL
 */
function detectPlatformFromUrl(rawUrl = "") {
  const lower = String(rawUrl || "").toLowerCase();
  if (
    lower.includes("tiktok.com") ||
    lower.includes("vt.tiktok.com") ||
    lower.includes("vm.tiktok.com")
  ) {
    return "TIKTOK";
  }
  if (lower.includes("lazada.vn") || lower.includes("s.lazada.vn")) {
    return "LAZADA";
  }
  return "SHOPEE";
}

/**
 * 1. NHÁNH SHOPEE:
 * Tự động gắn ?sub_id1={userId}&sub_id2={trackingId} vào link Shopee để theo dõi Hoàn Tiền Xtra.
 * Kết hợp chuẩn Sub-ID của bcat95/shopee-aff (product-data-api.md & bc-custom-link/link.php).
 */
function attachShopeeSubIds(rawUrl, userId, trackingId) {
  if (!rawUrl) return rawUrl;

  const cleanSub1 = sanitizeSubId(userId) || "guest";
  const cleanSub2 = sanitizeSubId(trackingId) || "dealping";

  try {
    let cleanedUrl = removeParam(rawUrl, "sp_atk");
    cleanedUrl = removeParam(cleanedUrl, "xptdk");

    const urlObj = new URL(cleanedUrl);
    urlObj.searchParams.set("sub_id1", cleanSub1);
    urlObj.searchParams.set("sub_id2", cleanSub2);

    const normalizedSub1 = cleanSub1.replace(/-/g, "_");
    const normalizedSub2 = cleanSub2.replace(/-/g, "_");
    const combinedSubId = `${normalizedSub1}-${normalizedSub2}`;
    urlObj.searchParams.set("sub_id", combinedSubId);

    const shopeeAffiliateId = process.env.SHOPEE_AFFILIATE_ID;
    if (shopeeAffiliateId) {
      urlObj.searchParams.set("mmp_pid", shopeeAffiliateId);
      urlObj.searchParams.set("utm_medium", "affiliates");
      urlObj.searchParams.set("utm_source", shopeeAffiliateId);
      urlObj.searchParams.set("utm_content", combinedSubId);
    }

    return urlObj.toString();
  } catch (err) {
    const separator = String(rawUrl).includes("?") ? "&" : "?";
    return `${rawUrl}${separator}sub_id1=${encodeURIComponent(
      cleanSub1
    )}&sub_id2=${encodeURIComponent(cleanSub2)}`;
  }
}

/**
 * 2. NHÁNH TIKTOK SHOP (ACCESSTRADE TIKTOK SHOP CPS 20%):
 * Tạo link Affiliate cho TikTok Shop qua chiến dịch TikTok Shop CPS 20% trên AccessTrade.
 * Gắn đầy đủ sub1/sub2 & sub_id1/sub_id2 để tracking hoàn tiền chính xác cho từng user.
 */
function attachTikTokAccessTradeSubIds(rawUrl, userId, trackingId) {
  if (!rawUrl) return rawUrl;

  const cleanSub1 = sanitizeSubId(userId) || "guest";
  const cleanSub2 = sanitizeSubId(trackingId) || "dealping";
  const pubId = process.env.ACCESSTRADE_PUB_ID;
  const campaignId = process.env.ACCESSTRADE_TIKTOK_CAMPAIGN_ID;

  // Trước tiên gắn sub_id1 và sub_id2 vào URL đích của TikTok Shop
  let targetTikTokUrl = String(rawUrl).trim();
  try {
    const tUrl = new URL(targetTikTokUrl);
    tUrl.searchParams.set("sub_id1", cleanSub1);
    tUrl.searchParams.set("sub_id2", cleanSub2);
    targetTikTokUrl = tUrl.toString();
  } catch (e) {
    const sep = targetTikTokUrl.includes("?") ? "&" : "?";
    targetTikTokUrl = `${targetTikTokUrl}${sep}sub_id1=${encodeURIComponent(
      cleanSub1
    )}&sub_id2=${encodeURIComponent(cleanSub2)}`;
  }

  // Nếu có cấu hình ACCESSTRADE_PUB_ID (chiến dịch TikTok Shop CPS 20% đã duyệt),
  // bọc qua AccessTrade deep_link chuẩn với utm_source, utm_content, sub1, sub2, sub_id1, sub_id2
  if (pubId) {
    const deepLinkPath = campaignId
      ? `${ACCESSTRADE_DEEPLINK_BASE}/${encodeURIComponent(pubId)}/${encodeURIComponent(
          campaignId
        )}`
      : `${ACCESSTRADE_DEEPLINK_BASE}/${encodeURIComponent(pubId)}`;

    const atUrl = new URL(deepLinkPath);
    atUrl.searchParams.set("url", targetTikTokUrl);
    atUrl.searchParams.set("utm_source", cleanSub1);
    atUrl.searchParams.set("utm_medium", "dealping_tiktok_cps20");
    atUrl.searchParams.set("utm_campaign", campaignId || "tiktok_shop_cps_20");
    atUrl.searchParams.set("utm_content", cleanSub2);
    atUrl.searchParams.set("sub1", cleanSub1);
    atUrl.searchParams.set("sub2", cleanSub2);
    atUrl.searchParams.set("sub_id1", cleanSub1);
    atUrl.searchParams.set("sub_id2", cleanSub2);
    return atUrl.toString();
  }

  // Fallback khi môi trường local chưa điền ACCESSTRADE_PUB_ID:
  // Vẫn gắn đầy đủ tham số tracking AccessTrade TikTok Shop CPS 20% và sub_id1/sub_id2 vào link
  try {
    const fallbackObj = new URL(targetTikTokUrl);
    fallbackObj.searchParams.set("sub_id1", cleanSub1);
    fallbackObj.searchParams.set("sub_id2", cleanSub2);
    fallbackObj.searchParams.set("sub1", cleanSub1);
    fallbackObj.searchParams.set("sub2", cleanSub2);
    fallbackObj.searchParams.set("utm_source", "accesstrade_tiktok_cps20");
    fallbackObj.searchParams.set("utm_medium", "dealping");
    fallbackObj.searchParams.set("utm_content", `${cleanSub1}-${cleanSub2}`);
    return fallbackObj.toString();
  } catch (e) {
    return targetTikTokUrl;
  }
}

/**
 * 3. HÀM ĐA SÀN HỢP NHẤT (SHOPEE + TIKTOK SHOP ACCESSTRADE + LAZADA):
 * Khi user dán link Shopee hay TikTok Shop vào đều sinh ra link mua hàng có gắn mã tracking hoàn tiền chuẩn.
 */
function attachMultiPlatformSubIds(rawUrl, userId, trackingId) {
  if (!rawUrl) return rawUrl;
  const platform = detectPlatformFromUrl(rawUrl);

  if (platform === "TIKTOK") {
    return attachTikTokAccessTradeSubIds(rawUrl, userId, trackingId);
  }

  if (platform === "LAZADA") {
    const cleanSub1 = sanitizeSubId(userId) || "guest";
    const cleanSub2 = sanitizeSubId(trackingId) || "dealping";
    try {
      const lzUrl = new URL(rawUrl);
      if (process.env.LAZADA_APP_KEY) lzUrl.searchParams.set("lkid", process.env.LAZADA_APP_KEY);
      lzUrl.searchParams.set("sub_id1", cleanSub1);
      lzUrl.searchParams.set("sub_id2", cleanSub2);
      return lzUrl.toString();
    } catch (e) {
      return rawUrl;
    }
  }

  return attachShopeeSubIds(rawUrl, userId, trackingId);
}

/**
 * Dựng long-link affiliate chuẩn an_redir của Shopee 2026
 */
function buildShopeeAnRedirLink(originUrl, userId, trackingId, affiliateId = null) {
  const affId = affiliateId || process.env.SHOPEE_AFFILIATE_ID;
  const directLinkWithSub = attachShopeeSubIds(originUrl, userId, trackingId);
  if (!affId) return directLinkWithSub;

  try {
    const parsedOrigin = new URL(originUrl);
    const cleanOrigin = `${parsedOrigin.origin}${parsedOrigin.pathname}`;
    const sub1 = (sanitizeSubId(userId) || "guest").replace(/-/g, "_");
    const sub2 = (sanitizeSubId(trackingId) || "dealping").replace(/-/g, "_");
    const subId = `${sub1}-${sub2}`;

    const redirUrl = new URL("https://s.shopee.vn/an_redir");
    redirUrl.searchParams.set("origin_link", cleanOrigin);
    redirUrl.searchParams.set("affiliate_id", String(affId));
    redirUrl.searchParams.set("sub_id", subId);
    redirUrl.searchParams.set("sub_id1", sanitizeSubId(userId) || "guest");
    redirUrl.searchParams.set("sub_id2", sanitizeSubId(trackingId) || "dealping");
    return redirUrl.toString();
  } catch (e) {
    return directLinkWithSub;
  }
}

/**
 * Tạo chữ ký xác thực Shopee Affiliate Open API (SHA256)
 */
function buildAuthorization(appId, secret, payload, timestamp) {
  const signatureBase = `${appId}${timestamp}${payload}${secret}`;
  const signature = crypto.createHash("sha256").update(signatureBase).digest("hex");
  return `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`;
}

/**
 * Gọi Shopee Open API GraphQL `generateShortLink` với mảng subIds = [userId, trackingId]
 */
async function generateShopeeShortLink(originUrl, userId, trackingId) {
  const appId = process.env.SHOPEE_API_APP_ID;
  const secret = process.env.SHOPEE_API_SECRET;
  const sub1 = sanitizeSubId(userId) || "guest";
  const sub2 = sanitizeSubId(trackingId) || "dealping";
  const fallbackUrl = attachShopeeSubIds(originUrl, sub1, sub2);

  if (!appId || !secret || !originUrl) {
    return {
      shortLink: fallbackUrl,
      affiliateUrl: fallbackUrl,
      subIds: [sub1, sub2],
      source: "local_subid_builder",
    };
  }

  try {
    let cleanUrl = removeParam(originUrl, "sp_atk");
    cleanUrl = removeParam(cleanUrl, "xptdk");

    const payloadObj = {
      query:
        "mutation GenerateShortLink($originUrl: String!, $subIds: [String]) { generateShortLink(input: {originUrl: $originUrl, subIds: $subIds}) { shortLink } }",
      variables: {
        originUrl: cleanUrl,
        subIds: [sub1, sub2],
      },
    };
    const payload = JSON.stringify(payloadObj);
    const timestamp = Math.floor(Date.now() / 1000);
    const authorization = buildAuthorization(appId, secret, payload, timestamp);

    const response = await axios.post(SHOPEE_GRAPHQL_URL, payload, {
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      timeout: 8000,
    });

    const shortLink = response.data?.data?.generateShortLink?.shortLink;
    if (shortLink) {
      return {
        shortLink,
        affiliateUrl: fallbackUrl,
        subIds: [sub1, sub2],
        source: "shopee_open_api_graphql",
      };
    }
  } catch (err) {
    console.warn("[Cashback] Shopee GraphQL generateShortLink fallback:", err.message);
  }

  return {
    shortLink: fallbackUrl,
    affiliateUrl: fallbackUrl,
    subIds: [sub1, sub2],
    source: "local_subid_builder",
  };
}

/**
 * Bóc tách hoa hồng và tính Hoàn Tiền cho TikTok Shop (Chiến dịch TikTok Shop CPS 20% trên AccessTrade)
 */
async function extractTikTokCommission(urlOrItemId, options = {}) {
  const userId = options.userId || "guest";
  const trackingId = options.trackingId || `tt_${Date.now()}`;
  const cashbackShareRate =
    options.cashbackShareRate !== undefined
      ? Number(options.cashbackShareRate)
      : Number(process.env.CASHBACK_USER_SHARE_RATE || 0.5);

  let price = Number(options.price) || 0;
  let productName = options.productName || "Sản phẩm TikTok Shop";
  let imageUrl = options.imageUrl || null;
  let itemId = options.itemId || null;
  let resolvedUrl = String(urlOrItemId || "");

  if (price <= 0 && resolvedUrl.startsWith("http")) {
    try {
      const parsed = await parseProductLink(resolvedUrl);
      itemId = parsed.itemId || itemId;
      resolvedUrl = parsed.resolvedUrl || resolvedUrl;
      const ttInfo = await tiktokPriceService.fetchCurrentPrice(
        resolvedUrl,
        itemId,
        String(urlOrItemId)
      );
      if (ttInfo) {
        price = Number(ttInfo.price) || 0;
        productName = ttInfo.productName || productName;
        imageUrl = ttInfo.imageUrl || imageUrl;
      }
    } catch (e) {}
  }

  // Chiến dịch TikTok Shop CPS lên tới 20% trên AccessTrade (mức hoa hồng hiệu dụng trung bình 10%-20%)
  const effectiveCampaignRate = Number(options.commissionRate) || 0.1; // 10% trung bình của khung CPS 20%
  const totalCommission = price > 0 ? Math.round(price * effectiveCampaignRate) : 0;
  const cashbackAmount =
    totalCommission > 0
      ? Math.round(totalCommission * cashbackShareRate)
      : price > 0
      ? Math.round(price * 0.05)
      : 0;

  const affiliateUrl = attachTikTokAccessTradeSubIds(
    resolvedUrl || `https://www.tiktok.com/view/item/${itemId || ""}`,
    userId,
    trackingId
  );

  return {
    platform: "TIKTOK",
    network: "ACCESSTRADE",
    campaignName: "TikTok Shop CPS 20% (AccessTrade)",
    itemId: itemId ? String(itemId) : null,
    shopId: null,
    productName,
    price,
    imageUrl,
    isXtra: true,
    hasSellerCommission: true,
    hasShopeeCommission: false,
    maxCommissionRatePercent: TIKTOK_CPS_MAX_RATE * 100, // 20%
    totalRatePercent: Number((effectiveCampaignRate * 100).toFixed(1)),
    sellerComFinal: totalCommission,
    shopeeComFinal: 0,
    totalCommission,
    cashbackAmount,
    subId1: sanitizeSubId(userId) || "guest",
    subId2: sanitizeSubId(trackingId) || "dealping",
    affiliateUrl,
  };
}

/**
 * Bóc tách dữ liệu Hoa Hồng Xtra Shopee (hoặc tự động chuyển sang TikTok Shop CPS 20% nếu URL là TikTok)
 */
async function extractXtraCommission(itemIdOrUrl, options = {}) {
  if (
    itemIdOrUrl &&
    typeof itemIdOrUrl === "string" &&
    detectPlatformFromUrl(itemIdOrUrl) === "TIKTOK"
  ) {
    return extractTikTokCommission(itemIdOrUrl, options);
  }

  const apiKey = process.env.ADDLIVETAG_API_KEY;
  const userId = options.userId || "guest";
  const trackingId = options.trackingId || `trk_${Date.now()}`;
  const cashbackShareRate =
    options.cashbackShareRate !== undefined
      ? Number(options.cashbackShareRate)
      : Number(process.env.CASHBACK_USER_SHARE_RATE || 0.7);

  let itemId = null;
  let resolvedUrl = null;

  if (itemIdOrUrl && /^\d+$/.test(String(itemIdOrUrl).trim())) {
    itemId = String(itemIdOrUrl).trim();
  } else if (itemIdOrUrl) {
    try {
      const parsed = await parseProductLink(String(itemIdOrUrl));
      itemId = parsed.itemId;
      resolvedUrl = parsed.resolvedUrl;
      if (parsed.platform === "TIKTOK") {
        return extractTikTokCommission(resolvedUrl || itemIdOrUrl, {
          ...options,
          itemId,
        });
      }
    } catch (e) {
      resolvedUrl = String(itemIdOrUrl);
    }
  }

  const queryParams = {};
  if (itemId) queryParams.item_id = itemId;
  else if (resolvedUrl) queryParams.url = resolvedUrl;

  if (options.baseRate) queryParams.base_rate = options.baseRate;
  if (options.cap) queryParams.cap = options.cap;
  if (process.env.SHOPEE_AFFILIATE_ID) queryParams.affid = process.env.SHOPEE_AFFILIATE_ID;
  queryParams.sub1 = sanitizeSubId(userId) || "guest";
  queryParams.sub2 = sanitizeSubId(trackingId) || "dealping";
  if (apiKey) queryParams.key = apiKey;

  try {
    const response = await axios.get(ADDLIVETAG_PRODUCT_API, {
      headers: apiKey ? { "X-API-Key": apiKey } : {},
      params: queryParams,
      timeout: 8000,
    });

    const data = response.data || {};
    const product = data.productInfo || data.data || data;

    const price = Number(product.price) || Number(options.price) || 0;
    const isXtra = Boolean(product.isXtra || product.hasSellerCommission);
    const hasSellerCommission = Boolean(product.hasSellerCommission || product.isXtra);
    const hasShopeeCommission = Boolean(product.hasShopeeCommission);
    const sellerComFinal = Number(product.sellerComFinal) || 0;
    const shopeeComFinal = Number(product.shopeeComFinal) || 0;
    const totalCommission =
      Number(product.commission) || sellerComFinal + shopeeComFinal;

    const sellerRatePercent = Number(product.sellerRatePercent) || 0;
    const shopeeRatePercent = Number(product.shopeeRatePercent) || 0;
    const totalRatePercent =
      Number(product.totalRatePercent) || sellerRatePercent + shopeeRatePercent;

    const estimatedCashback =
      totalCommission > 0
        ? Math.round(totalCommission * cashbackShareRate)
        : price > 0
        ? Math.min(40000, Math.round(price * 0.05))
        : 0;

    const originLink =
      product.originLink ||
      product.productLink ||
      resolvedUrl ||
      (product.shopId && (product.itemId || itemId)
        ? `https://shopee.vn/product/${product.shopId}/${product.itemId || itemId}`
        : null);

    const affiliateUrl = originLink
      ? attachShopeeSubIds(originLink, userId, trackingId)
      : product.affLink || null;

    return {
      platform: "SHOPEE",
      network: "SHOPEE_AFFILIATE",
      campaignName: isXtra ? "Shopee Hoa Hồng Xtra" : "Shopee Affiliate",
      itemId: String(product.itemId || itemId || ""),
      shopId: product.shopId ? String(product.shopId) : null,
      productName: product.productName || product.name || "Sản phẩm Shopee",
      shopName: product.shopName || null,
      price,
      imageUrl: product.imageUrl || null,
      rating: product.rating ? Number(product.rating) : null,
      isXtra,
      hasSellerCommission,
      hasShopeeCommission,
      sellerComFinal,
      shopeeComFinal,
      totalCommission,
      sellerRatePercent,
      shopeeRatePercent,
      totalRatePercent,
      capRaw: Number(product.capRaw) || 40000,
      isCapped: Boolean(product.isCapped),
      cashbackAmount: estimatedCashback,
      subId1: sanitizeSubId(userId) || "guest",
      subId2: sanitizeSubId(trackingId) || "dealping",
      affiliateUrl,
      anRedirUrl: originLink
        ? buildShopeeAnRedirLink(originLink, userId, trackingId)
        : null,
    };
  } catch (err) {
    const fallbackOrigin =
      resolvedUrl || (itemId ? `https://shopee.vn/product/0/${itemId}` : "");
    const fallbackPrice = Number(options.price) || 0;
    return {
      platform: "SHOPEE",
      network: "SHOPEE_AFFILIATE",
      itemId: itemId ? String(itemId) : null,
      shopId: null,
      productName: "Sản phẩm Shopee",
      price: fallbackPrice,
      isXtra: false,
      hasSellerCommission: false,
      hasShopeeCommission: false,
      sellerComFinal: 0,
      shopeeComFinal: 0,
      totalCommission: 0,
      cashbackAmount: fallbackPrice > 0 ? Math.round(fallbackPrice * 0.05) : 0,
      subId1: sanitizeSubId(userId) || "guest",
      subId2: sanitizeSubId(trackingId) || "dealping",
      affiliateUrl: fallbackOrigin
        ? attachShopeeSubIds(fallbackOrigin, userId, trackingId)
        : null,
      anRedirUrl: fallbackOrigin
        ? buildShopeeAnRedirLink(fallbackOrigin, userId, trackingId)
        : null,
    };
  }
}

/**
 * Tạo đơn Hoàn Tiền trong bảng CashbackOrder (mặc định status = "PENDING")
 */
async function createCashbackOrder({
  userId,
  orderId,
  cashbackAmount,
  trackingId = null,
  itemId = null,
  productName = null,
  productUrl = null,
  affiliateUrl = null,
  commissionRaw = null,
  isXtra = false,
  status = "PENDING",
}) {
  if (!userId) {
    throw new Error("Thiếu userId khi tạo CashbackOrder");
  }

  let user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        id: userId,
        email: `guest_${userId.substring(0, 8)}_${Date.now()}@dealping.com`,
      },
    });
  }

  const finalOrderId =
    orderId && String(orderId).trim()
      ? String(orderId).trim()
      : `DP_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

  const finalAffiliateUrl =
    affiliateUrl ||
    (productUrl
      ? attachMultiPlatformSubIds(productUrl, userId, trackingId || finalOrderId)
      : null);

  // Bảo đảm bản ghi User tồn tại để không dính lỗi khóa ngoại FK khi guest/user cục bộ tạo đơn
  const safeUserId = String(userId).trim();
  let resolvedUserId = safeUserId;
  const existingUser = await prisma.user.findUnique({ where: { id: safeUserId } });
  if (!existingUser) {
    const fallbackEmail = `${sanitizeSubId(safeUserId) || "guest"}@wallet.dealping.local`;
    const byEmail = await prisma.user.findUnique({ where: { email: fallbackEmail } });
    if (byEmail) {
      resolvedUserId = byEmail.id;
    } else {
      const createdUser = await prisma.user.create({
        data: { id: safeUserId, email: fallbackEmail },
      });
      resolvedUserId = createdUser.id;
    }
  }

  const record = await prisma.cashbackOrder.upsert({
    where: { orderId: finalOrderId },
    update: {
      cashbackAmount: Number(cashbackAmount) || 0,
      ...(commissionRaw !== null ? { commissionRaw: Number(commissionRaw) } : {}),
      ...(productName ? { productName } : {}),
      ...(finalAffiliateUrl ? { affiliateUrl: finalAffiliateUrl } : {}),
      isXtra: Boolean(isXtra),
      status: status || "PENDING",
    },
    create: {
      userId: resolvedUserId,
      trackingId: trackingId ? String(trackingId) : null,
      orderId: finalOrderId,
      itemId: itemId && /^\d+$/.test(String(itemId)) ? BigInt(itemId) : null,
      productName: productName || "Đơn hàng Hoàn Tiền DealPing",
      productUrl: productUrl || null,
      affiliateUrl: finalAffiliateUrl,
      cashbackAmount: Number(cashbackAmount) || 0,
      commissionRaw: commissionRaw !== null ? Number(commissionRaw) : null,
      isXtra: Boolean(isXtra),
      status: status || "PENDING",
    },
  });

  return serializeCashbackOrder(record);
}

async function listUserCashbackOrders(userId) {
  if (!userId) return { orders: [], summary: { totalPending: 0, totalApproved: 0, count: 0 } };

  const orders = await prisma.cashbackOrder.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });

  const serialized = orders.map(serializeCashbackOrder);
  let totalPending = 0;
  let totalApproved = 0;

  for (const o of serialized) {
    if (o.status === "PENDING") totalPending += o.cashbackAmount;
    if (o.status === "APPROVED" || o.status === "COMPLETED" || o.status === "PAID") {
      totalApproved += o.cashbackAmount;
    }
  }

  return {
    orders: serialized,
    summary: {
      count: serialized.length,
      totalPending,
      totalApproved,
    },
  };
}

function serializeCashbackOrder(order) {
  if (!order) return null;
  return {
    ...order,
    itemId: order.itemId ? order.itemId.toString() : null,
    cashbackAmount:
      order.cashbackAmount && typeof order.cashbackAmount.toNumber === "function"
        ? order.cashbackAmount.toNumber()
        : Number(order.cashbackAmount || 0),
    commissionRaw:
      order.commissionRaw && typeof order.commissionRaw.toNumber === "function"
        ? order.commissionRaw.toNumber()
        : order.commissionRaw !== null && order.commissionRaw !== undefined
        ? Number(order.commissionRaw)
        : null,
  };
}

module.exports = {
  removeParam,
  detectPlatformFromUrl,
  attachShopeeSubIds,
  attachTikTokAccessTradeSubIds,
  attachMultiPlatformSubIds,
  buildShopeeSubIdLink: attachShopeeSubIds,
  generateCashbackLink: attachMultiPlatformSubIds,
  buildShopeeAnRedirLink,
  buildAuthorization,
  generateShopeeShortLink,
  extractTikTokCommission,
  extractXtraCommission,
  extractMultiPlatformCommission: extractXtraCommission,
  createCashbackOrder,
  listUserCashbackOrders,
  serializeCashbackOrder,
};
