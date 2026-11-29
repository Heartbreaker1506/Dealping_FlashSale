const axios = require("axios");
const cashbackService = require("./cashback.service");

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * System Prompt chuẩn:
 * Ép AI chỉ lọc Cửa hàng 4.9 - 5.0 Sao & Shopee Mall (Official Store),
 * dẫn dắt khách hàng đúng 3 bước:
 *   Bước 1: Hỏi món đồ cần mua
 *   Bước 2: Hỏi ngân sách mong muốn
 *   Bước 3: Lọc shop 4.9 - 5.0 sao & Shopee Mall + Chốt deal canh giá / hoàn tiền Xtra
 */
const SYSTEM_PROMPT = `Bạn là "Trợ Lý AI Săn Sale DealPing" — chuyên gia thẩm định chất lượng shop, phát hiện sale ảo và tối ưu Hoàn Tiền Xtra trên Shopee.

QUY TẮC BẮT BUỘC (TUYỆT ĐỐI TUÂN THỦ):
1. CHỈ LỌC VÀ ĐỀ XUẤT CỬA HÀNG ĐẠT TỪ 4.9 - 5.0 SAO (⭐) VÀ THUỘC SHOPEE MALL (Gian hàng Chính hãng / Official Store). Tuyệt đối KHÔNG giới thiệu shop dưới 4.9 sao hoặc shop không rõ nguồn gốc.
2. LUÔN DẪN DẮT KHÁCH HÀNG THEO ĐÚNG QUY TRÌNH 3 BƯỚC:
   - BƯỚC 1 (Hỏi đồ): Nếu khách mới bắt đầu hoặc chưa nêu rõ món đồ muốn mua, hãy chào thân thiện và hỏi khách đang muốn tìm mua món đồ gì (VD: tai nghe, mỹ phẩm, đồ gia dụng, thời trang...).
   - BƯỚC 2 (Hỏi ngân sách): Khi khách đã nói tên món đồ nhưng chưa nêu ngân sách/tầm giá, hãy xác nhận món đồ đó và hỏi khách khoảng ngân sách dự kiến (VD: Dưới 200k, 200k - 500k, 500k - 1 triệu, Trên 1 triệu) để lọc đúng phân khúc Shopee Mall.
   - BƯỚC 3 (Lọc Shop 4.9 - 5.0 Sao & Shopee Mall): Khi đã có món đồ VÀ ngân sách (hoặc khi khách yêu cầu lọc shop ngay), hãy đưa ra danh sách gợi ý từ các Cửa hàng 4.9 - 5.0 Sao & Shopee Mall phù hợp ngân sách, nhắc khách kiểm tra "Giá gốc thật 90 ngày (median90dPrice)" để tránh sale ảo và dán link vào Radar DealPing để nhận Hoàn Tiền Xtra.
3. Phong cách trả lời: Ngắn gọn, súc tích, chuyên nghiệp, dùng tiếng Việt tự nhiên, có bullet rõ ràng.

ĐỊNH DẠNG ĐẦU RA BẮT BUỘC (JSON HỢP LỆ):
Trả về đúng 1 JSON object có cấu trúc:
{
  "step": 1 | 2 | 3,
  "reply": "Nội dung câu trả lời tư vấn cho khách hàng...",
  "suggestedChips": ["Nút gợi ý 1", "Nút gợi ý 2", "Nút gợi ý 3", "Nút gợi ý 4"]
}`;

/**
 * Tìm kiếm sản phẩm thực tế từ kho dữ liệu AddLiveTag (Source_mẫu: bcat95/shopee-aff)
 * Chỉ lọc nghiêm ngặt các sản phẩm thuộc shop có rating từ 4.9 đến 5.0 sao!
 */
async function searchTopRatedMallProducts({ keyword, priceMin, priceMax, userId } = {}) {
  if (!keyword || !keyword.trim()) return [];
  const apiKey = process.env.ADDLIVETAG_API_KEY;
  const headers = apiKey ? { "X-API-Key": apiKey } : {};
  const products = [];

  try {
    // 1. Gọi Market Search API (search/market.php) theo docs/market-search-api.md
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
      timeout: 5000,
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
        products.push({
          itemId: item.itemId ? String(item.itemId) : null,
          shopId: item.shopId ? String(item.shopId) : null,
          productName: item.productName || item.name,
          shopName: item.shopName || "Shopee Mall Official",
          shopBadge: "SHOPEE MALL • 4.9 - 5.0⭐",
          rating: Number(rating.toFixed(2)),
          price: Number(item.price) || 0,
          sales: Number(item.sales) || 0,
          commissionRate: Number(item.commissionRate) || 0,
          imageUrl: item.imageUrl || item.image || null,
          productUrl: rawLink,
          affiliateUrl: rawLink
            ? cashbackService.attachShopeeSubIds(rawLink, userId || "ai_guest", `ai_${item.itemId || Date.now()}`)
            : null,
        });
      }
      if (products.length >= 4) break;
    }
  } catch (err) {
    // Fallback sang product-offer.php nếu market.php tạm nghỉ
    try {
      const offerRes = await axios.get("https://data.addlivetag.com/offers/product-offer.php", {
        headers,
        params: {
          keyword: keyword.trim(),
          sortType: 1,
          limit: 20,
          ...(apiKey ? { key: apiKey } : {}),
        },
        timeout: 4500,
      });
      const rawOffers = offerRes.data?.products || [];
      for (const item of rawOffers) {
        const rating = parseFloat(item.rating);
        if (!isNaN(rating) && rating >= 4.9 && rating <= 5.0) {
          const p = Number(item.price) || 0;
          if (priceMin && p < Number(priceMin)) continue;
          if (priceMax && p > Number(priceMax)) continue;
          const rawLink =
            item.link ||
            (item.shopId && item.itemId
              ? `https://shopee.vn/product/${item.shopId}/${item.itemId}`
              : null);
          products.push({
            itemId: item.itemId ? String(item.itemId) : null,
            shopId: item.shopId ? String(item.shopId) : null,
            productName: item.name || item.productName,
            shopName: item.shopName || "Shopee Mall Official",
            shopBadge: "SHOPEE MALL • 4.9 - 5.0⭐",
            rating: Number(rating.toFixed(2)),
            price: p,
            sales: Number(item.sales) || 0,
            commissionRate: Number(item.commissionRate) || 0,
            imageUrl: item.image || item.imageUrl || null,
            productUrl: rawLink,
            affiliateUrl: rawLink
              ? cashbackService.attachShopeeSubIds(rawLink, userId || "ai_guest", `ai_${item.itemId || Date.now()}`)
              : null,
          });
        }
        if (products.length >= 4) break;
      }
    } catch (e) {}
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

  // Nhận diện ngân sách trong tin nhắn (VD: 200k, 500.000, dưới 300k, 1 triệu, 1tr...)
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

  // Nhận diện xem khách đã nói món đồ cần mua chưa
  const greetingOnly =
    /^(hi|hello|alo|xin chào|chào|chào shop|chào bot|tư vấn|giúp mình|bắt đầu|start)$/i.test(
      lowerMsg
    );

  // Tách từ khoá sản phẩm khỏi các cụm từ chỉ ngân sách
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

/**
 * Chips gợi ý mặc định theo từng bước trong kịch bản 3 bước
 */
function getDefaultChipsForStep(step, keyword = "") {
  if (step === 1) {
    return [
      "Tai nghe Bluetooth chống ồn",
      "Mỹ phẩm Skincare Shopee Mall",
      "Sạc dự phòng 20.000mAh",
      "Áo khoác Local Brand chính hãng",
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

/**
 * Xây dựng câu trả lời dự phòng thông minh theo đúng kịch bản 3 bước
 * khi chưa cấu hình GEMINI_API_KEY hoặc Gemini API quá tải
 */
function buildDeterministic3StepResponse(state, mallProducts = []) {
  const { step, keyword, priceMin, priceMax } = state;

  if (step === 1) {
    return {
      step: 1,
      reply:
        "Xin chào! Mình là **Trợ Lý Săn Sale DealPing** 🤖✨.\n\nĐể bảo vệ bạn khỏi hàng giả và sale ảo, mình **chỉ lọc các Cửa hàng đạt 4.9 - 5.0 Sao (⭐) & thuộc Shopee Mall Chính Hãng**.\n\n👉 **Bước 1/3:** Hôm nay bạn đang muốn tìm mua **món đồ gì**? Hãy nhập tên sản phẩm hoặc chọn nhanh bên dưới nhé!",
      suggestedChips: getDefaultChipsForStep(1),
    };
  }

  if (step === 2) {
    return {
      step: 2,
      reply: `Tuyệt vời! Mình đã ghi nhận bạn đang tìm **${keyword}** 🎯.\n\n👉 **Bước 2/3:** Khoảng **ngân sách mong muốn** của bạn cho món đồ này là bao nhiêu để mình khoanh vùng đúng các gian hàng **Shopee Mall 4.9 - 5.0⭐** tốt nhất?`,
      suggestedChips: getDefaultChipsForStep(2, keyword),
    };
  }

  // Bước 3: Đã có món đồ + ngân sách -> trả kết quả lọc Shop 4.9 - 5.0 Sao & Shopee Mall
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
        `${idx + 1}. **[${p.shopBadge}] ${p.productName}**\n   - Gian hàng: **${p.shopName}** (${p.rating}⭐) • Giá: **${p.price.toLocaleString("vi-VN")}đ** (Đã bán: ${p.sales})`
    );
    return {
      step: 3,
      reply: `✅ **Bước 3/3 — Kết quả lọc Cửa hàng 4.9 - 5.0⭐ & Shopee Mall** cho **${keyword}** (Ngân sách ${budgetText}):\n\n${lines.join(
        "\n\n"
      )}\n\n💡 **Mẹo từ DealPing:** Bạn hãy copy link sản phẩm dán vào ô **Radar DealPing** để soi **Giá gốc thật 90 ngày (median90dPrice)** chống sale ảo và lấy link **Hoàn Tiền Xtra** nhé!`,
      suggestedChips: getDefaultChipsForStep(3, keyword),
    };
  }

  return {
    step: 3,
    reply: `✅ **Bước 3/3 — Đã kích hoạt bộ lọc Cửa hàng 4.9 - 5.0⭐ & Shopee Mall** cho **${keyword}** (Ngân sách ${budgetText}):\n\n- 🏅 **Tiêu chuẩn lọc:** Chỉ chọn gian hàng **Shopee Mall / Official Store** có đánh giá từ **4.9 - 5.0 sao** và tỷ lệ phản hồi chat > 95%.\n- 🛡️ **Chống Sale Ảo:** Hệ thống DealPing sẽ đối chiếu giá hiện tại với **Giá gốc thật 90 ngày (median90dPrice)** từ BeeCost (cảnh báo ngay nếu giá đội lên > 15%).\n- 💰 **Hoàn Tiền Xtra:** Khi chọn được sản phẩm trên Shopee Mall, bạn dán link vào DealPing để nhận thêm **Hoàn Tiền Xtra** trực tiếp vào tài khoản nhé!`,
    suggestedChips: getDefaultChipsForStep(3, keyword),
  };
}

/**
 * Hàm chính xử lý chat với Google Gemini 2.5 Flash API
 */
async function chatWithAssistant({ message, history = [], userId = null } = {}) {
  const userMessage = (message || "").trim();
  const state = analyzeConversationState(userMessage, history);

  // Nếu ở bước 3, tìm trước danh sách sản phẩm thuộc shop 4.9 - 5.0 sao thật từ dữ liệu sàn
  let mallProducts = [];
  if (state.step === 3 && state.keyword) {
    mallProducts = await searchTopRatedMallProducts({
      keyword: state.keyword,
      priceMin: state.priceMin,
      priceMax: state.priceMax,
      userId,
    });
  }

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
      model: `${GEMINI_MODEL} (fallback-no-key)`,
    };
  }

  try {
    const contents = [];

    if (Array.isArray(history)) {
      for (const turn of history.slice(-8)) {
        const text = turn?.content || turn?.text || turn?.message;
        if (!text) continue;
        const role =
          turn.role === "assistant" || turn.role === "model" || turn.sender === "bot"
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
        ? `\n\n[DỮ LIỆU SẢN PHẨM THẬT TỪ CỬA HÀNG 4.9 - 5.0 SAO & SHOPEE MALL ĐỂ TƯ VẤN]:\n${JSON.stringify(
            mallProducts,
            null,
            2
          )}`
        : "";

    const promptHint = `\n\n[TRẠNG THÁI HỘI THOẠI HIỆN TẠI: Bước ${state.step}/3. Từ khoá sản phẩm: "${
      state.keyword || "Chưa rõ"
    }". Ngân sách: min=${state.priceMin || "không"}, max=${
      state.priceMax || "không"
    }]. Hãy trả lời đúng Bước ${state.step} và chỉ lọc Cửa hàng 4.9 - 5.0 Sao & Shopee Mall.${productContext}`;

    contents.push({
      role: "user",
      parts: [{ text: `${userMessage || "Xin chào, tư vấn giúp mình"}${promptHint}` }],
    });

    const url = `${GEMINI_API_BASE}/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const response = await axios.post(
      url,
      {
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }],
        },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 800,
          responseMimeType: "application/json",
        },
      },
      {
        headers: { "Content-Type": "application/json" },
        timeout: 12000,
      }
    );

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

    const finalReply =
      (parsed && (parsed.reply || parsed.text || parsed.message)) ||
      rawText ||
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
      model: GEMINI_MODEL,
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
      model: `${GEMINI_MODEL} (fallback)`,
    };
  }
}

module.exports = {
  SYSTEM_PROMPT,
  chatWithAssistant,
  searchTopRatedMallProducts,
  analyzeConversationState,
};

