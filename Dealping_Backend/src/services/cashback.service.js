const axios = require("axios");
const crypto = require("crypto");
const prisma = require("../config/prisma");
const { parseProductLink } = require("./linkParser.service");

const SHOPEE_GRAPHQL_URL = "https://open-api.affiliate.shopee.vn/graphql";
const ADDLIVETAG_PRODUCT_API = "https://data.addlivetag.com/product-data/product-data.php";

/**
 * Xoá tham số tracking rác khỏi URL Shopee (sp_atk, xptdk)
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
 * Tự động gắn ?sub_id1={userId}&sub_id2={trackingId} vào link Shopee để theo dõi Hoàn Tiền Xtra.
 * Kết hợp chuẩn Sub-ID của bcat95/shopee-aff (product-data-api.md & bc-custom-link/link.php).
 *
 * @param {string} rawUrl Link Shopee gốc
 * @param {string} userId ID người dùng (sub_id1)
 * @param {string} trackingId ID theo dõi / đơn hàng (sub_id2)
 * @returns {string} Link Shopee đã gắn sub_id1 và sub_id2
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

    // Chuẩn hoá sub_id ghép nối theo quy ước Shopee Affiliate (bcat95/shopee-aff):
    // Ký tự '-' bên trong 1 sub đổi thành '_' để Shopee không hiểu nhầm vị trí sub mới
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
    return `${rawUrl}${separator}sub_id1=${encodeURIComponent(cleanSub1)}&sub_id2=${encodeURIComponent(
      cleanSub2
    )}`;
  }
}

/**
 * Dựng long-link affiliate chuẩn an_redir của Shopee 2026
 * Port từ Source_mẫu: bcat95/shopee-aff (product-data-api.md dòng 190-224)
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
 * Port nguyên bản từ Source_mẫu: bcat95/shopee-aff (Code/nodejs/index.js dòng 93-97)
 */
function buildAuthorization(appId, secret, payload, timestamp) {
  const signatureBase = `${appId}${timestamp}${payload}${secret}`;
  const signature = crypto.createHash("sha256").update(signatureBase).digest("hex");
  return `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`;
}

/**
 * Gọi Shopee Open API GraphQL `generateShortLink` với mảng subIds = [userId, trackingId]
 * Port từ Source_mẫu: bcat95/shopee-aff (bc-custom-link/func.php & Code/nodejs/index.js)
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
      timeout: 10000,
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
 * Bóc tách dữ liệu Hoa Hồng Xtra (Seller Commission + Shopee Commission)
 * Port từ Source_mẫu: bcat95/shopee-aff (Code/data-api/index.js & product-data-api.md)
 *
 * Quy tắc hoa hồng trong bcat95/shopee-aff:
 * - Hoa hồng Shopee cơ bản (shopeeComFinal): bị giới hạn cap 40.000 VNĐ & tối đa 8% giá SP.
 * - Hoa hồng Seller Xtra (sellerComFinal): KHÔNG BỊ CAP, tính trực tiếp theo sellerRate.
 * - Tổng hoa hồng (commission) = sellerComFinal + shopeeComFinal.
 */
async function extractXtraCommission(itemIdOrUrl, options = {}) {
  const apiKey = process.env.ADDLIVETAG_API_KEY;
  const userId = options.userId || "guest";
  const trackingId = options.trackingId || `trk_${Date.now()}`;
  const cashbackShareRate =
    options.cashbackShareRate !== undefined
      ? Number(options.cashbackShareRate)
      : Number(process.env.CASHBACK_USER_SHARE_RATE || 0.7); // Mặc định hoàn 70% hoa hồng cho user

  let itemId = null;
  let resolvedUrl = null;

  if (itemIdOrUrl && /^\d+$/.test(String(itemIdOrUrl).trim())) {
    itemId = String(itemIdOrUrl).trim();
  } else if (itemIdOrUrl) {
    try {
      const parsed = await parseProductLink(String(itemIdOrUrl));
      itemId = parsed.itemId;
      resolvedUrl = parsed.resolvedUrl;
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
      timeout: 12000,
    });

    const data = response.data || {};
    const product = data.productInfo || data.data || data;

    const price = Number(product.price) || 0;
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

    // Nếu API trả tổng hoa hồng > 0 thì tính cashbackAmount theo tỷ lệ chia sẻ;
    // nếu sản phẩm chưa có sẵn dữ liệu commission nhưng có giá, ước tính mức hoàn tiền cơ bản
    const estimatedCashback =
      totalCommission > 0
        ? Math.round(totalCommission * cashbackShareRate)
        : price > 0
        ? Math.min(40000, Math.round(price * 0.035 * cashbackShareRate))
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
    return {
      itemId: itemId ? String(itemId) : null,
      shopId: null,
      productName: "Sản phẩm Shopee",
      price: 0,
      isXtra: false,
      hasSellerCommission: false,
      hasShopeeCommission: false,
      sellerComFinal: 0,
      shopeeComFinal: 0,
      totalCommission: 0,
      cashbackAmount: 0,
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
 * Tạo đơn Hoàn Tiền Xtra trong bảng CashbackOrder (mặc định status = "PENDING")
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

  // Đảm bảo user tồn tại trong bảng users (hỗ trợ cả guest userId)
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
      : `SP_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

  const finalAffiliateUrl =
    affiliateUrl ||
    (productUrl ? attachShopeeSubIds(productUrl, userId, trackingId || finalOrderId) : null);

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
      userId,
      trackingId: trackingId ? String(trackingId) : null,
      orderId: finalOrderId,
      itemId: itemId && /^\d+$/.test(String(itemId)) ? BigInt(itemId) : null,
      productName: productName || "Đơn hàng Hoàn Tiền Xtra Shopee",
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

/**
 * Lấy danh sách đơn Hoàn Tiền Xtra của người dùng
 */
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
  attachShopeeSubIds,
  buildShopeeSubIdLink: attachShopeeSubIds,
  generateCashbackLink: attachShopeeSubIds,
  buildShopeeAnRedirLink,
  buildAuthorization,
  generateShopeeShortLink,
  extractXtraCommission,
  createCashbackOrder,
  listUserCashbackOrders,
  serializeCashbackOrder,
};

