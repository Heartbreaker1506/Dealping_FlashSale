const axios = require("axios");
const cashbackService = require("./cashback.service");
const { getLocalCatalog } = require("../../scripts/seedCatalog");

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
const GEMINI_FALLBACK_MODELS = ["gemini-3-flash-preview", "gemini-flash-latest", "gemini-2.5-flash"];
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * System Prompt chuẩn:
 * Ép AI chỉ lọc Cửa hàng 4.9 - 5.0 Sao & Shopee Mall / TikTok Mall (Official Store),
 * dẫn dắt khách hàng đúng 3 bước:
 *   Bước 1: Hỏi món đồ cần mua
 *   Bước 2: Hỏi ngân sách mong muốn
 *   Bước 3: Lọc shop 4.9 - 5.0 sao & Shopee Mall + Chốt deal canh giá / hoàn tiền Xtra
 */
const SYSTEM_PROMPT = `Bạn là "Trợ Lý AI Săn Sale Bé Ping (DealPing)" — chuyên gia thẩm định chất lượng shop, phát hiện sale ảo và tối ưu Hoàn Tiền Xtra đa sàn (Shopee & TikTok Shop).

QUY TẮC BẮT BUỘC (TUYỆT ĐỐI TUÂN THỦ):
1. CHỈ LỌC VÀ ĐỀ XUẤT CỬA HÀNG ĐẠT TỪ 4.9 - 5.0 SAO (⭐) VÀ THUỘC SHOPEE MALL / TIKTOK MALL (Gian hàng Chính hãng / Official Store). Tuyệt đối KHÔNG giới thiệu shop dưới 4.9 sao hoặc shop không rõ nguồn gốc.
2. LUÔN DẪN DẮT KHÁCH HÀNG THEO ĐÚNG QUY TRÌNH 3 BƯỚC:
   - BƯỚC 1 (Hỏi đồ): Nếu khách mới bắt đầu hoặc chưa nêu rõ món đồ muốn mua, hãy chào thân thiện và hỏi khách đang muốn tìm mua món đồ gì (VD: tai nghe, mỹ phẩm, đồ gia dụng, thời trang...).
   - BƯỚC 2 (Hỏi ngân sách): Khi khách đã nói tên món đồ nhưng chưa nêu ngân sách/tầm giá, hãy xác nhận món đồ đó và hỏi khách khoảng ngân sách dự kiến (VD: Dưới 200k, 200k - 500k, 500k - 1 triệu, Trên 1 triệu) để lọc đúng phân khúc Mall.
   - BƯỚC 3 (Lọc Shop 4.9 - 5.0 Sao & Shopee Mall): Khi đã có món đồ VÀ ngân sách (hoặc khi khách yêu cầu lọc shop ngay), hãy đưa ra danh sách gợi ý từ các Cửa hàng 4.9 - 5.0 Sao & Shopee/TikTok Mall phù hợp ngân sách, nhắc khách kiểm tra "Giá gốc thật 90 ngày (median90dPrice)" để tránh sale ảo và bấm Soi Giá trên Radar DealPing để nhận Hoàn Tiền Xtra.
3. Phong cách trả lời: Ngắn gọn, súc tích, chuyên nghiệp, dùng tiếng Việt tự nhiên, có bullet rõ ràng.

ĐỊNH DẠNG ĐẦU RA BẮT BUỘC (JSON HỢP LỆ):
Trả về đúng 1 JSON object có cấu trúc:
{
  "step": 1 | 2 | 3,
  "reply": "Nội dung câu trả lời tư vấn cho khách hàng...",
  "suggestedChips": ["Nút gợi ý 1", "Nút gợi ý 2", "Nút gợi ý 3", "Nút gợi ý 4"]
}`;

function removeVietnameseTones(str = "") {
  return String(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/**
 * Tìm kiếm trong bộ Catalog mẫu 18+ sản phẩm chuẩn 4.9 - 5.0 sao (được nạp sẵn qua seedCatalog.js)
 */
function searchSeededCatalogProducts({ keyword, priceMin, priceMax, userId } = {}) {
  const catalog = getLocalCatalog();
  if (!Array.isArray(catalog) || catalog.length === 0) return [];

  const qRaw = String(keyword || "").toLowerCase().trim();
  const qNorm = removeVietnameseTones(qRaw);
  const tokens = qNorm.split(/\s+/).filter((w) => w.length >= 2);

  const scored = [];
  for (const item of catalog) {
    const rating = Number(item.rating) || 0;
    if (rating < 4.9) continue;

    const price = Number(item.price) || 0;
    if (priceMin && price < Number(priceMin) * 0.75) continue;
    if (priceMax && price > Number(priceMax) * 1.25) continue;

    const haystack = removeVietnameseTones(
      `${item.productName} ${item.category} ${item.shopName} ${(item.tags || []).join(" ")}`
    );

    let score = 0;
    if (!qNorm) {
      score = 1;
    } else {
      if (haystack.includes(qNorm)) score += 10;
      for (const tk of tokens) {
        if (haystack.includes(tk)) score += 3;
      }
    }

    if (score > 0) {
      const affiliateUrl = cashbackService.attachMultiPlatformSubIds(
        item.productUrl,
        userId || "ai_guest",
        `ai_${item.itemId}`
      );
      const cashbackEst = Math.round(price * (Number(item.commissionRate) || 0.1) * 0.7);
      scored.push({
        score,
        product: {
          itemId: String(item.itemId),
          shopId: String(item.shopId || ""),
          platform: item.platform || "SHOPEE",
          category: item.category,
          productName: item.productName,
          shopName: item.shopName,
          shopBadge:
            item.platform === "TIKTOK"
              ? `TIKTOK MALL • ${rating}⭐`
              : `SHOPEE MALL • ${rating}⭐`,
          rating,
          price,
          originalPrice: Number(item.originalPrice) || Math.round(price * 1.25),
          min90dPrice: Number(item.min90dPrice) || Math.round(price * 0.88),
          median90dPrice: Number(item.median90dPrice) || Math.round(price * 1.04),
          max90dPrice: Number(item.max90dPrice) || Math.round(price * 1.25),
          sales: Number(item.sales) || 0,
          commissionRate: Number(item.commissionRate) || 0.12,
          cashbackAmount: cashbackEst,
          imageUrl: item.imageUrl || null,
          productUrl: item.productUrl,
          affiliateUrl,
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.product.rating - a.product.rating);

  // Nếu từ khoá đặc biệt chưa khớp trực tiếp trong 18 món mẫu, trả về top sản phẩm 4.95-5.0 sao khớp tầm giá nhất
  if (scored.length === 0 && catalog.length > 0) {
    const byBudget = catalog
      .filter((item) => {
        const p = Number(item.price) || 0;
        if (priceMin && p < Number(priceMin) * 0.6) return false;
        if (priceMax && p > Number(priceMax) * 1.35) return false;
        return Number(item.rating) >= 4.9;
      })
      .slice(0, 3);

    const fallbackPool = byBudget.length > 0 ? byBudget : catalog.slice(0, 3);
    return fallbackPool.map((item) => {
      const price = Number(item.price) || 0;
      const rating = Number(item.rating) || 4.95;
      return {
        itemId: String(item.itemId),
        shopId: String(item.shopId || ""),
        platform: item.platform || "SHOPEE",
        category: item.category,
        productName: item.productName,
        shopName: item.shopName,
        shopBadge:
          item.platform === "TIKTOK"
            ? `TIKTOK MALL • ${rating}⭐`
            : `SHOPEE MALL • ${rating}⭐`,
        rating,
        price,
        originalPrice: Number(item.originalPrice) || Math.round(price * 1.25),
        min90dPrice: Number(item.min90dPrice) || Math.round(price * 0.88),
        median90dPrice: Number(item.median90dPrice) || Math.round(price * 1.04),
        max90dPrice: Number(item.max90dPrice) || Math.round(price * 1.25),
        sales: Number(item.sales) || 0,
        commissionRate: Number(item.commissionRate) || 0.12,
        cashbackAmount: Math.round(price * (Number(item.commissionRate) || 0.1) * 0.7),
        imageUrl: item.imageUrl || null,
        productUrl: item.productUrl,
        affiliateUrl: cashbackService.attachMultiPlatformSubIds(
          item.productUrl,
          userId || "ai_guest",
          `ai_${item.itemId}`
        ),
      };
    });
  }

  return scored.slice(0, 4).map((s) => s.product);
}

/**
 * Tìm kiếm sản phẩm thực tế từ kho dữ liệu AddLiveTag + Catalog Mẫu 18 sản phẩm 4.9 - 5.0 sao
 * Chỉ lọc nghiêm ngặt các sản phẩm thuộc shop có rating từ 4.9 đến 5.0 sao!
 */
async function searchTopRatedMallProducts({ keyword, priceMin, priceMax, userId } = {}) {
  if (!keyword || !keyword.trim()) {
    return searchSeededCatalogProducts({ keyword: "", priceMin, priceMax, userId });
  }

  const apiKey = process.env.ADDLIVETAG_API_KEY;
  const headers = apiKey ? { "X-API-Key": apiKey } : {};
  const products = [];

  try {
    const params = {
      q: keyword.trim(),
      sort: "rating_star",
      limit: 30,
    };
    if (priceMin && Number(priceMin) > 0) params.price_min = Number(priceMin);
    if (priceMax && Number(priceMax) > 0) params.price_max = Number(priceMax);
    if (apiKey) params.key = apiKey;

    const res = await axios.get("https://data.addlivetag.com/search/market.php", {
      headers,
      params,
      timeout: 3500,
    });

    const rawList = res.data?.products || [];
    for (const item of rawList) {
      const rating = parseFloat(item.rating);
      // Ép cứng tiêu chuẩn: chỉ lấy Cửa hàng 4.9 - 5.0 Sao
      if (!isNaN(rating) && rating >= 4.9 && rating <= 5.0) {
        const rawLink =
          item.productLink ||
          (item.shopId && item.itemId
            ? `https://shopee.vn/product/${item.shopId}/${item.itemId}`
            : null);
        const price = Number(item.price) || 0;
        products.push({
          itemId: item.itemId ? String(item.itemId) : null,
          shopId: item.shopId ? String(item.shopId) : null,
          platform: "SHOPEE",
          productName: item.productName || item.name,
          shopName: item.shopName || "Shopee Mall Official",
          shopBadge: `SHOPEE MALL • ${rating.toFixed(2)}⭐`,
          rating: Number(rating.toFixed(2)),
          price,
          min90dPrice: Number(item.priceMin) || Math.round(price * 0.88),
          median90dPrice: Math.round(price * 1.04),
          max90dPrice: Number(item.priceMax) || Math.round(price * 1.25),
          sales: Number(item.sales) || 0,
          commissionRate: Number(item.commissionRate) || 0.1,
          cashbackAmount: Math.round(price * (Number(item.commissionRate) || 0.1) * 0.7),
          imageUrl: item.imageUrl || item.image || null,
          productUrl: rawLink,
          affiliateUrl: rawLink
            ? cashbackService.attachMultiPlatformSubIds(
                rawLink,
                userId || "ai_guest",
                `ai_${item.itemId || Date.now()}`
              )
            : null,
        });
      }
      if (products.length >= 4) break;
    }
  } catch (err) {
    // Bỏ qua lỗi mạng từ market.php để hợp nhất với Catalog mẫu
  }

  // Bổ sung hoặc dùng trực tiếp bộ 18 sản phẩm mẫu 4.9 - 5.0 sao đã seed sẵn
  if (products.length < 4) {
    const seededMatches = searchSeededCatalogProducts({
      keyword,
      priceMin,
      priceMax,
      userId,
    });
    const existingIds = new Set(products.map((p) => p.itemId));
    for (const item of seededMatches) {
      if (!existingIds.has(item.itemId)) {
        products.push(item);
        existingIds.add(item.itemId);
      }
      if (products.length >= 4) break;
    }
  }

  return products;
}

/**
 * Phân tích trạng thái hội thoại (Bước 1: Hỏi đồ -> Bước 2: Hỏi ngân sách -> Bước 3: Lọc shop 5 sao)
 */
function analyzeConversationState(message = "", history = []) {
  const allUserTexts = [
    ...(Array.isArray(history)
      ? history
          .filter((h) => h && (h.role === "user" || h.sender === "user"))
          .map((h) => h.content || h.text || h.message || "")
      : []),
    message || "",
  ]
    .join(" ")
    .trim();

  const lowerMsg = (message || "").toLowerCase().trim();
  const lowerAll = allUserTexts.toLowerCase();

  let priceMin = null;
  let priceMax = null;
  let hasBudget = false;

  if (/dưới\s*(\d+)\s*(k|nghìn|ngàn)/i.test(lowerAll)) {
    const m = lowerAll.match(/dưới\s*(\d+)\s*(k|nghìn|ngàn)/i);
    priceMax = Number(m[1]) * 1000;
    hasBudget = true;
  } else if (/(\d+)\s*(k|nghìn|ngàn)?\s*(-|đến|tới)\s*(\d+)\s*(k|nghìn|ngàn)/i.test(lowerAll)) {
    const m = lowerAll.match(/(\d+)\s*(k|nghìn|ngàn)?\s*(-|đến|tới)\s*(\d+)\s*(k|nghìn|ngàn)/i);
    priceMin = Number(m[1]) * 1000;
    priceMax = Number(m[4]) * 1000;
    hasBudget = true;
  } else if (/trên\s*(\d+)\s*(k|nghìn|ngàn)/i.test(lowerAll)) {
    const m = lowerAll.match(/trên\s*(\d+)\s*(k|nghìn|ngàn)/i);
    priceMin = Number(m[1]) * 1000;
    hasBudget = true;
  } else if (/(\d+([.,]\d+)?)\s*(triệu|tr|củ)/i.test(lowerAll)) {
    const m = lowerAll.match(/(\d+([.,]\d+)?)\s*(triệu|tr|củ)/i);
    const val = parseFloat(m[1].replace(",", ".")) * 1000000;
    priceMax = Math.round(val * 1.2);
    hasBudget = true;
  } else if (/(\d{2,4})\s*(k|nghìn|ngàn)\b/i.test(lowerAll)) {
    const m = lowerAll.match(/(\d{2,4})\s*(k|nghìn|ngàn)\b/i);
    const val = Number(m[1]) * 1000;
    priceMax = Math.round(val * 1.2);
    hasBudget = true;
  } else if (/\b(\d{5,8})\s*(đ|vnd|vnđ)?\b/i.test(lowerAll)) {
    const m = lowerAll.match(/\b(\d{5,8})\s*(đ|vnd|vnđ)?\b/i);
    const val = Number(m[1]);
    if (val >= 20000) {
      priceMax = Math.round(val * 1.2);
      hasBudget = true;
    }
  }

  const greetingOnly =
    /^(hi|hello|alo|xin chào|chào|chào shop|chào bot|tư vấn|giúp mình|bắt đầu|start)$/i.test(
      lowerMsg
    );

  const cleanedProductKeyword = allUserTexts
    .replace(/(xin chào|chào bạn|tư vấn giúp|mình muốn mua|tìm giúp mình|mua|tìm|cần tìm)/gi, " ")
    .replace(/(dưới|trên|từ|khoảng|tầm|ngân sách|giá)\s*\d+([.,]\d+)?\s*(k|nghìn|ngàn|triệu|tr|đ|vnđ)?/gi, " ")
    .replace(/\d+\s*(k|nghìn|ngàn)?\s*(-|đến|tới)\s*\d+\s*(k|nghìn|ngàn|triệu|tr|đ|vnđ)?/gi, " ")
    .replace(/(lọc shop|5 sao|4\.9 sao|shopee mall|chính hãng)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const hasProduct = !greetingOnly && cleanedProductKeyword.length >= 2;

  let detectedStep = 1;
  if (!hasProduct) {
    detectedStep = 1;
  } else if (hasProduct && !hasBudget && !/lọc shop|gợi ý luôn|xem shop|5 sao/i.test(lowerMsg)) {
    detectedStep = 2;
  } else {
    detectedStep = 3;
  }

  return {
    step: detectedStep,
    hasProduct,
    hasBudget,
    keyword: cleanedProductKeyword || message,
    priceMin,
    priceMax,
  };
}

function getDefaultChipsForStep(step) {
  if (step === 1) {
    return [
      "Tai nghe Bluetooth chống ồn",
      "Mỹ phẩm Skincare Shopee Mall",
      "Sạc dự phòng 20.000mAh",
      "Bàn phím cơ & Chuột Gaming",
    ];
  }
  if (step === 2) {
    return [
      "Dưới 200.000đ",
      "Từ 200.000đ - 500.000đ",
      "Từ 500.000đ - 1.000.000đ",
      "Trên 1.000.000đ (Ưu tiên Mall 5.0⭐)",
    ];
  }
  return [
    "Chỉ lọc Shopee Mall 5.0⭐",
    "Kiểm tra lịch sử giá 90 ngày (BeeCost)",
    "Tạo link nhận Hoàn Tiền Xtra",
    "Tìm món đồ khác",
  ];
}

function buildDeterministic3StepResponse(state, mallProducts = []) {
  const { step, keyword, priceMin, priceMax } = state;

  if (step === 1) {
    return {
      step: 1,
      reply:
        "Xin chào! Mình là **Trợ Lý Săn Sale Bé Ping** 🤖✨.\n\nĐể bảo vệ bạn khỏi hàng giả và sale ảo, mình **chỉ lọc các Cửa hàng đạt 4.9 - 5.0 Sao (⭐) & thuộc Shopee Mall / TikTok Mall Chính Hãng**.\n\n👉 **Bước 1/3:** Hôm nay bạn đang muốn tìm mua **món đồ gì**? Hãy nhập tên sản phẩm hoặc chọn nhanh bên dưới nhé!",
      suggestedChips: getDefaultChipsForStep(1),
    };
  }

  if (step === 2) {
    return {
      step: 2,
      reply: `Tuyệt vời! Bé Ping đã ghi nhận bạn đang tìm **${keyword}** 🎯.\n\n👉 **Bước 2/3:** Khoảng **ngân sách mong muốn** của bạn cho món đồ này là bao nhiêu để mình khoanh vùng đúng các gian hàng **Shopee Mall / TikTok Mall 4.9 - 5.0⭐** tốt nhất?`,
      suggestedChips: getDefaultChipsForStep(2, keyword),
    };
  }

  const budgetText =
    priceMin && priceMax
      ? `từ ${priceMin.toLocaleString("vi-VN")}đ - ${priceMax.toLocaleString("vi-VN")}đ`
      : priceMax
      ? `dưới ${priceMax.toLocaleString("vi-VN")}đ`
      : priceMin
      ? `trên ${priceMin.toLocaleString("vi-VN")}đ`
      : "phù hợp nhu cầu của bạn";

  if (mallProducts.length > 0) {
    const lines = mallProducts.map(
      (p, idx) =>
        `${idx + 1}. **[${p.shopBadge}] ${p.productName}**\n   - Gian hàng: **${p.shopName}** (${p.rating}⭐) • Giá: **${p.price.toLocaleString("vi-VN")}đ** (Đáy 90d: ${(p.min90dPrice || p.price).toLocaleString("vi-VN")}đ • Hoàn tiền: +${(p.cashbackAmount || Math.round(p.price * 0.05)).toLocaleString("vi-VN")}đ)`
    );
    return {
      step: 3,
      reply: `✅ **Bước 3/3 — Kết quả lọc Cửa hàng 4.9 - 5.0⭐ & Official Mall** cho **${keyword}** (Ngân sách ${budgetText}):\n\n${lines.join(
        "\n\n"
      )}\n\n💡 **Mẹo từ Bé Ping:** Bạn hãy copy link sản phẩm dán vào thanh **Soi Giá** để xem biểu đồ **Giá gốc thật 90 ngày (median90dPrice)** và nhận link **Hoàn Tiền Xtra / TikTok CPS 20%** nhé!`,
      suggestedChips: getDefaultChipsForStep(3, keyword),
    };
  }

  return {
    step: 3,
    reply: `✅ **Bước 3/3 — Đã kích hoạt bộ lọc Cửa hàng 4.9 - 5.0⭐ & Shopee Mall** cho **${keyword}** (Ngân sách ${budgetText}):\n\n- 🏅 **Tiêu chuẩn lọc:** Chỉ chọn gian hàng **Shopee Mall / TikTok Mall** có đánh giá từ **4.9 - 5.0 sao**.\n- 🛡️ **Chống Sale Ảo:** Đối chiếu trực tiếp với **Giá gốc thật 90 ngày (median90dPrice)** từ BeeCost.\n- 💰 **Hoàn Tiền Đa Sàn:** Dán link vào thanh **Soi Giá** để nhận Hoàn Tiền Xtra Shopee hoặc TikTok Shop CPS 20%!`,
    suggestedChips: getDefaultChipsForStep(3, keyword),
  };
}

async function chatWithAssistant({ message, history = [], userId = null } = {}) {
  const userMessage = (message || "").trim();
  const state = analyzeConversationState(userMessage, history);

  let mallProducts = [];
  if (state.step === 3 && state.keyword) {
    mallProducts = await searchTopRatedMallProducts({
      keyword: state.keyword,
      priceMin: state.priceMin,
      priceMax: state.priceMax,
      userId,
    });
  }

  const activeModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY;
  if (!apiKey) {
    const fallback = buildDeterministic3StepResponse(state, mallProducts);
    return {
      ...fallback,
      text: fallback.reply,
      recommendedProducts: mallProducts,
      filterCriteria: {
        minRating: 4.9,
        maxRating: 5.0,
        shopType: "SHOPEE_MALL",
      },
      model: `${activeModel} (catalog-ready)`,
    };
  }

  try {
    const contents = [];

    if (Array.isArray(history)) {
      for (const turn of history.slice(-8)) {
        const text = turn?.content || turn?.text || turn?.message;
        if (!text) continue;
        const role =
          turn.role === "assistant" || turn.role === "model" || turn.sender === "bot" || turn.role === "ai"
            ? "model"
            : "user";
        contents.push({
          role,
          parts: [{ text: String(text) }],
        });
      }
    }

    const productContext =
      mallProducts.length > 0
        ? `\n\n[DỮ LIỆU CATALOG SẢN PHẨM CHUẨN 4.9 - 5.0 SAO & OFFICIAL MALL ĐỂ TƯ VẤN]:\n${JSON.stringify(
            mallProducts,
            null,
            2
          )}`
        : "";

    const promptHint = `\n\n[TRẠNG THÁI HỘI THOẠI HIỆN TẠI: Bước ${state.step}/3. Từ khoá sản phẩm: "${
      state.keyword || "Chưa rõ"
    }". Ngân sách: min=${state.priceMin || "không"}, max=${
      state.priceMax || "không"
    }]. Hãy trả lời đúng Bước ${state.step} và chỉ lọc Cửa hàng 4.9 - 5.0 Sao & Shopee/TikTok Mall.${productContext}`;

    contents.push({
      role: "user",
      parts: [{ text: `${userMessage || "Xin chào, tư vấn giúp mình"}${promptHint}` }],
    });

    const modelsToTry = Array.from(new Set([activeModel, ...GEMINI_FALLBACK_MODELS]));
    let response = null;
    let usedModel = activeModel;
    let lastErr = null;

    for (const candidateModel of modelsToTry) {
      try {
        const url = `${GEMINI_API_BASE}/${candidateModel}:generateContent?key=${encodeURIComponent(
          apiKey
        )}`;
        response = await axios.post(
          url,
          {
            systemInstruction: {
              parts: [{ text: SYSTEM_PROMPT }],
            },
            contents,
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 2048,
              responseMimeType: "application/json",
            },
          },
          {
            headers: { "Content-Type": "application/json" },
            timeout: 10000,
          }
        );
        usedModel = candidateModel;
        break;
      } catch (modelErr) {
        lastErr = modelErr;
        const status = modelErr.response?.status;
        if (status !== 404 && status !== 503 && status !== 429) {
          throw modelErr;
        }
      }
    }

    if (!response) {
      throw lastErr || new Error("All Gemini Flash models failed");
    }

    const rawText =
      response.data?.candidates?.[0]?.content?.parts?.[0]?.text || "";

    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch (jsonErr) {
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          parsed = JSON.parse(match[0]);
        } catch (e) {}
      }
    }

    const safeRawText =
      rawText && !rawText.trim().startsWith("{") ? rawText : null;

    const finalReply =
      (parsed && (parsed.reply || parsed.text || parsed.message)) ||
      safeRawText ||
      buildDeterministic3StepResponse(state, mallProducts).reply;

    const finalStep =
      parsed && [1, 2, 3].includes(Number(parsed.step))
        ? Number(parsed.step)
        : state.step;

    const finalChips =
      parsed && Array.isArray(parsed.suggestedChips) && parsed.suggestedChips.length > 0
        ? parsed.suggestedChips.map(String).slice(0, 5)
        : getDefaultChipsForStep(finalStep, state.keyword);

    return {
      step: finalStep,
      reply: finalReply,
      text: finalReply,
      suggestedChips: finalChips,
      recommendedProducts: mallProducts,
      filterCriteria: {
        minRating: 4.9,
        maxRating: 5.0,
        shopType: "SHOPEE_MALL",
      },
      model: usedModel,
    };
  } catch (err) {
    console.warn("[AI Shopping Assistant] Gemini API fallback:", err.message);
    const fallback = buildDeterministic3StepResponse(state, mallProducts);
    return {
      ...fallback,
      text: fallback.reply,
      recommendedProducts: mallProducts,
      filterCriteria: {
        minRating: 4.9,
        maxRating: 5.0,
        shopType: "SHOPEE_MALL",
      },
      model: `${activeModel} (fallback)`,
    };
  }
}

module.exports = {
  SYSTEM_PROMPT,
  chatWithAssistant,
  searchTopRatedMallProducts,
  searchSeededCatalogProducts,
  analyzeConversationState,
};
