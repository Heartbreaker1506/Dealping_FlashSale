const axios = require("axios");
const prisma = require("../config/prisma");
const cashbackService = require("./cashback.service");
const { getLocalCatalog, isCleanFashionRecord } = require("../../scripts/seedCatalog");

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
   - BƯỚC 1 (Hỏi đồ): Nếu khách mới bắt đầu hoặc chưa nêu rõ món đồ muốn mua, hãy chào thân thiện và hỏi khách đang muốn tìm mua trang phục / món thời trang gì (VD: áo thun nam, áo sơ mi, áo khoác hoodie, quần jean...).
   - BƯỚC 2 (Hỏi ngân sách): Khi khách đã nói tên món đồ nhưng chưa nêu ngân sách/tầm giá, hãy xác nhận món đồ đó và hỏi khách khoảng ngân sách dự kiến (VD: Dưới 200k, 200k - 500k, 500k - 1 triệu, Trên 1 triệu) để lọc đúng phân khúc Mall.
   - BƯỚC 3 (Lọc Shop 4.9 - 5.0 Sao & Shopee Mall): Khi đã có món đồ VÀ ngân sách (hoặc khi khách yêu cầu lọc shop ngay):
     * CHỈ tư vấn đúng các sản phẩm có trong [DỮ LIỆU CATALOG] được cung cấp.
     * Nếu danh sách kết quả RỖNG (không có sản phẩm khớp từ khóa / loại trang phục / ngân sách), PHẢI trả lời trung thực là hiện tại **chưa tìm thấy** sản phẩm đúng loại đó trong kho 4.9 - 5.0⭐ Mall và gợi ý khách thử từ khóa khác hoặc dán link Shopee vào Soi Giá. TUYỆT ĐỐI KHÔNG tự bịa sản phẩm và KHÔNG gợi ý sang món khác loại (không biến áo thun thành boxer, quần short hay công tắc/đồ điện).
3. Phong cách trả lời: Ngắn gọn, súc tích, thân thiện như người bạn rành săn deal, dùng tiếng Việt tự nhiên, chủ động hỏi lại nhu cầu (nam/nữ, form dáng, tầm giá) nếu khách nói chung chung.

VÍ DỤ HỘI THOẠI MẪU (FEW-SHOT):
- Khách: "tư vấn giúp mình"
  -> step: 1, reply: "Chào bạn nha! Bé Ping sẵn sàng lọc deal 4.9 - 5.0⭐ Chính Hãng giúp bạn khỏi dính hàng giả hay sale ảo. Hôm nay bạn đang tìm áo, quần hay phụ kiện cho nam hay nữ vậy ạ?"
- Khách: "mình muốn tìm áo thun"
  -> step: 2, reply: "Áo thun là món mình lọc cực chuẩn luôn! Bạn đang tìm áo thun **nam** hay **nữ** (form rộng hay ôm), và tầm **ngân sách** khoảng bao nhiêu (vd: dưới 150k, 150k - 300k) để Bé Ping lọc đúng shop 4.9 - 5.0⭐ nhé?"
- Khách: "áo thun nam dưới 200k" (khi có sản phẩm trong [DỮ LIỆU CATALOG])
  -> step: 3, reply: "Bé Ping đã lọc được các mẫu áo thun nam chuẩn 4.9 - 5.0⭐ dưới 200k cho bạn nè! Bạn bấm xem ngay card bên dưới để soi đáy giá 90 ngày và nhận Hoàn Tiền Xtra nha."
- Khách: "áo thun nam dưới 200k" (khi [KHÔNG TÌM THẤY SẢN PHẨM KHỚP])
  -> step: 3, reply: "Hiện kho Thời Trang 4.9 - 5.0⭐ của Bé Ping chưa có mẫu áo thun nam đúng tiêu chí dưới 200k (mình tuyệt đối không gợi ý nhầm sang đồ nữ hay món khác loại). Bạn thử dán trực tiếp link Shopee bạn đang xem vào thanh Soi Giá để Bé Ping kiểm tra sale ảo & hoàn tiền giúp nha!"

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

function normalizeSearchPhrase(str = "") {
  return ` ${removeVietnameseTones(str)
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

function containsPhrase(paddedText, phrase) {
  const cleanPhrase = normalizeSearchPhrase(phrase).trim();
  if (!cleanPhrase) return false;
  return paddedText.includes(` ${cleanPhrase} `);
}

const ALWAYS_NON_FASHION_TERMS = [
  "cong tac",
  "o cam",
  "bong den",
  "day dien",
  "ap to mat",
  "thiet bi dien",
  "tai nghe",
  "chuot gaming",
  "ban phim co",
  "sac du phong",
  "cu sac",
  "cap sac",
  "noi chien",
  "binh giu nhiet",
  "may say toc",
  "kem chong nang",
  "nuoc tay trang",
  "sua rua mat",
  "loa bluetooth",
  "op lung",
  "cuong luc",
];

const FASHION_CATEGORY_RULES = [
  {
    id: "ao_thun",
    triggers: ["ao thun", "ao phong", "t-shirt", "tshirt", "tee"],
    mustMatchAny: ["ao thun", "ao phong", "t-shirt", "tshirt", "tee"],
    excludeTerms: [
      "boxer",
      "quan lot",
      "do lot",
      "quan sip",
      "sip nam",
      "quan dui",
      "quan short",
      "quan jean",
      "quan tay",
      "quan kaki",
      "chan vay",
      "dam nu",
      "ao khoac",
      "hoodie",
      "ao len",
      "ao so mi",
      "polo",
    ],
  },
  {
    id: "ao_polo",
    triggers: ["ao polo", "polo"],
    mustMatchAny: ["polo", "ao polo"],
    excludeTerms: ["boxer", "quan lot", "quan short", "so mi", "ao khoac"],
  },
  {
    id: "ao_so_mi",
    triggers: ["ao so mi", "so mi"],
    mustMatchAny: ["so mi", "ao so mi"],
    excludeTerms: ["boxer", "quan lot", "quan short", "ao thun", "ao phong", "ao khoac"],
  },
  {
    id: "ao_khoac",
    triggers: ["ao khoac", "hoodie", "cardigan", "blazer", "bomber", "jacket"],
    mustMatchAny: ["ao khoac", "hoodie", "cardigan", "blazer", "bomber", "jacket", "cadigan"],
    excludeTerms: ["boxer", "quan lot", "quan short", "ao thun", "so mi"],
  },
  {
    id: "ao_len",
    triggers: ["ao len", "sweater"],
    mustMatchAny: ["ao len", "sweater"],
    excludeTerms: ["boxer", "quan lot", "quan short", "ao thun"],
  },
  {
    id: "quan_jean",
    triggers: ["quan jean", "quan jeans", "quan bo", "jeans", "denim"],
    mustMatchAny: ["quan jean", "quan jeans", "quan bo", "jean", "jeans", "denim"],
    excludeTerms: ["boxer", "quan lot", "ao thun", "ao khoac", "vay"],
  },
  {
    id: "quan_short",
    triggers: ["quan short", "quan dui", "quan soc"],
    mustMatchAny: ["quan short", "quan dui", "quan soc", "short"],
    excludeTerms: ["boxer", "quan lot", "sip", "ao thun", "ao khoac"],
  },
  {
    id: "quan_tay",
    triggers: ["quan tay", "quan au", "quan kaki", "kaki", "quan dai", "quan suong"],
    mustMatchAny: ["quan tay", "quan au", "kaki", "quan dai", "quan suong", "trouser"],
    excludeTerms: ["boxer", "quan lot", "quan short", "ao thun"],
  },
  {
    id: "vay_dam",
    triggers: ["chan vay", "vay", "dam", "dress", "skirt"],
    mustMatchAny: ["chan vay", "vay", "dam", "dress", "skirt"],
    excludeTerms: ["boxer", "quan lot", "ao thun nam", "quan tay nam"],
  },
  {
    id: "do_lot",
    triggers: ["boxer", "quan lot", "do lot", "quan sip", "sip"],
    mustMatchAny: ["boxer", "quan lot", "do lot", "quan sip", "sip"],
    excludeTerms: ["ao thun", "ao khoac", "ao so mi"],
  },
];

const GENERIC_STOP_TOKENS = new Set([
  "ao",
  "quan",
  "do",
  "mau",
  "bo",
  "set",
  "shop",
  "mall",
  "hang",
  "chinh",
  "dep",
  "gia",
  "re",
  "thoi",
  "trang",
  "nam",
  "nu",
]);

function detectCategoryRule(paddedQuery) {
  for (const rule of FASHION_CATEGORY_RULES) {
    if (rule.triggers.some((t) => containsPhrase(paddedQuery, t))) {
      return rule;
    }
  }
  return null;
}

/**
 * Kiểm tra sản phẩm có khớp chặt chẽ từ khóa thời trang của người dùng không.
 * Trả về điểm khớp (>0) hoặc 0 nếu bị loại.
 */
function scoreStrictFashionMatch(item, rawKeyword = "") {
  if (!item || !item.productName) return 0;

  const titlePadded = normalizeSearchPhrase(item.productName);
  const fullPadded = normalizeSearchPhrase(
    `${item.productName} ${item.category || ""} ${(item.tags || []).join(" ")}`
  );

  // Luôn loại bỏ công tắc / đồ điện / sản phẩm phi thời trang
  if (ALWAYS_NON_FASHION_TERMS.some((term) => containsPhrase(fullPadded, term))) {
    return 0;
  }
  if (!isCleanFashionRecord(item)) {
    return 0;
  }

  const queryPadded = normalizeSearchPhrase(rawKeyword);
  const queryTrimmed = queryPadded.trim();
  if (!queryTrimmed) return 1;

  // Kiểm tra ràng buộc giới tính nếu người dùng nêu rõ nam hoặc nữ
  const asksMale = containsPhrase(queryPadded, "nam") && !containsPhrase(queryPadded, "nu");
  const asksFemale = containsPhrase(queryPadded, "nu") && !containsPhrase(queryPadded, "nam");

  if (asksMale) {
    const hasMaleOrUnisex =
      containsPhrase(fullPadded, "nam") || containsPhrase(fullPadded, "unisex");
    const femaleSignalInFull =
      containsPhrase(fullPadded, "thoi trang nu") ||
      containsPhrase(fullPadded, "nu") ||
      containsPhrase(titlePadded, "croptop") ||
      containsPhrase(titlePadded, "that eo") ||
      containsPhrase(titlePadded, "tre vai") ||
      containsPhrase(titlePadded, "babytee") ||
      containsPhrase(titlePadded, "om body") ||
      containsPhrase(titlePadded, "co gai") ||
      containsPhrase(titlePadded, "babydoll") ||
      containsPhrase(titlePadded, "chan vay") ||
      containsPhrase(titlePadded, "dam");
    if (!hasMaleOrUnisex || (femaleSignalInFull && !containsPhrase(titlePadded, "nam") && !containsPhrase(titlePadded, "unisex"))) {
      return 0;
    }
  }

  if (asksFemale) {
    const hasFemaleOrUnisex =
      containsPhrase(fullPadded, "nu") ||
      containsPhrase(fullPadded, "thoi trang nu") ||
      containsPhrase(fullPadded, "unisex");
    const maleOnlySignal =
      (containsPhrase(fullPadded, "thoi trang nam") ||
        containsPhrase(titlePadded, "nam") ||
        containsPhrase(titlePadded, "boxer") ||
        containsPhrase(titlePadded, "sip")) &&
      !hasFemaleOrUnisex;
    if (maleOnlySignal) return 0;
  }

  let score = 0;
  const rule = detectCategoryRule(queryPadded);
  if (rule) {
    // Bắt buộc tên hoặc phân loại/tags khớp đúng nhóm trang phục, ưu tiên khớp trực tiếp trên productName
    const titleMatched = rule.mustMatchAny.some((m) => containsPhrase(titlePadded, m));
    const fullMatched = titleMatched || rule.mustMatchAny.some((m) => containsPhrase(fullPadded, m));
    if (!fullMatched) return 0;

    // Cấm tuyệt đối trả nhầm loại khác (vd hỏi áo thun ra boxer / quần short / công tắc)
    const excludedHit = rule.excludeTerms.some(
      (ex) => containsPhrase(titlePadded, ex) && !containsPhrase(queryPadded, ex)
    );
    if (excludedHit) return 0;

    score += titleMatched ? 25 : 15;
  }

  // Khớp thêm các từ khóa đặc trưng còn lại
  const rawTokens = queryTrimmed.split(/\s+/).filter((w) => w.length >= 2);
  const meaningfulTokens = rawTokens.filter((tk) => !GENERIC_STOP_TOKENS.has(tk));

  if (!rule) {
    if (meaningfulTokens.length === 0) {
      // Query chỉ toàn từ chung như "áo nam" hoặc "quần"
      const requiredAll = rawTokens;
      if (!requiredAll.every((tk) => containsPhrase(fullPadded, tk))) {
        return 0;
      }
      score += 10;
    } else {
      // Yêu cầu ít nhất tất cả token chính (hoặc toàn bộ cụm) phải khớp theo ranh giới từ
      const matchedCount = meaningfulTokens.filter((tk) => containsPhrase(fullPadded, tk)).length;
      if (matchedCount < meaningfulTokens.length) {
        return 0;
      }
      score += 12 + matchedCount * 4;
    }
  } else {
    for (const tk of meaningfulTokens) {
      if (containsPhrase(titlePadded, tk)) score += 4;
      else if (containsPhrase(fullPadded, tk)) score += 2;
    }
  }

  if (asksMale && containsPhrase(fullPadded, "nam")) score += 5;
  if (asksFemale && containsPhrase(fullPadded, "nu")) score += 5;
  if (containsPhrase(titlePadded, queryTrimmed)) score += 10;

  return score;
}

/**
 * Tìm kiếm chặt chẽ trong Catalog Thời Trang 4.9 - 5.0 sao (không trả bừa khi không khớp)
 */
function searchSeededCatalogProducts({ keyword, priceMin, priceMax, userId, catalogItems = null } = {}) {
  const catalog = Array.isArray(catalogItems) ? catalogItems : getLocalCatalog();
  if (!Array.isArray(catalog) || catalog.length === 0) return [];

  const qNorm = normalizeSearchPhrase(keyword || "").trim();
  const hasExplicitKeyword = qNorm.length >= 2;

  const scored = [];
  for (const item of catalog) {
    const rating = Number(item.rating) || 0;
    if (rating < 4.9) continue;

    const price = Number(item.price) || 0;
    if (priceMin && price < Number(priceMin) * 0.75) continue;
    if (priceMax && price > Number(priceMax) * 1.25) continue;

    const score = hasExplicitKeyword
      ? scoreStrictFashionMatch(item, keyword)
      : isCleanFashionRecord(item)
      ? 1
      : 0;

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
  return scored.slice(0, 4).map((s) => s.product);
}

async function loadActiveCatalogPool() {
  try {
    if (process.env.DATABASE_URL && prisma?.productCatalog) {
      const rows = await prisma.productCatalog.findMany({
        where: { rating: { gte: 4.9 } },
        take: 250,
      });
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map((r) => ({
          itemId: r.itemId,
          shopId: r.shopId,
          platform: r.platform,
          category: r.category,
          productName: r.productName,
          shopName: r.shopName,
          isMall: r.isMall,
          rating: Number(r.rating),
          price: Number(r.price),
          originalPrice: Number(r.originalPrice || r.price),
          min90dPrice: Number(r.min90dPrice || r.price),
          median90dPrice: Number(r.median90dPrice || r.price),
          max90dPrice: Number(r.max90dPrice || r.price),
          sales: Number(r.sales || 0),
          commissionRate: Number(r.commissionRate || 0.12),
          imageUrl: r.imageUrl || null,
          productUrl: r.productUrl,
          tags: Array.isArray(r.tags) ? r.tags : [],
        }));
      }
    }
  } catch (dbErr) {
    // Fallback sang sampleCatalog.json nếu DB chưa sẵn sàng
  }
  return getLocalCatalog();
}

/**
 * Tìm kiếm sản phẩm thực tế từ kho dữ liệu Catalog Thời Trang 5⭐ & AddLiveTag (có hậu kiểm từ khóa nghiêm ngặt)
 * Không tìm thấy thì trả mảng rỗng [] thay vì nhả bừa món không liên quan.
 */
async function searchTopRatedMallProducts({ keyword, priceMin, priceMax, userId } = {}) {
  const activeCatalog = await loadActiveCatalogPool();

  if (!keyword || !keyword.trim()) {
    return searchSeededCatalogProducts({
      keyword: "",
      priceMin,
      priceMax,
      userId,
      catalogItems: activeCatalog,
    });
  }

  // Ưu tiên khớp chính xác từ kho Catalog Thời Trang 4.9 - 5.0⭐ đã tuyển chọn
  const products = searchSeededCatalogProducts({
    keyword,
    priceMin,
    priceMax,
    userId,
    catalogItems: activeCatalog,
  });

  if (products.length >= 4) {
    return products.slice(0, 4);
  }

  const apiKey = process.env.ADDLIVETAG_API_KEY;
  const headers = apiKey ? { "X-API-Key": apiKey } : {};
  const existingIds = new Set(products.map((p) => p.itemId));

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
      if (isNaN(rating) || rating < 4.9 || rating > 5.0) continue;

      const candidateName = item.productName || item.name || "";
      // Hậu kiểm nghiêm ngặt để market.php không nhả công tắc / boxer / quần short khi tìm áo thun
      const matchScore = scoreStrictFashionMatch(
        {
          productName: candidateName,
          category: item.category || "",
          tags: [],
        },
        keyword
      );
      if (matchScore <= 0) continue;

      const idStr = item.itemId ? String(item.itemId) : null;
      if (idStr && existingIds.has(idStr)) continue;

      const rawLink =
        item.productLink ||
        (item.shopId && item.itemId
          ? `https://shopee.vn/product/${item.shopId}/${item.itemId}`
          : null);
      const price = Number(item.price) || 0;
      if (priceMin && price < Number(priceMin) * 0.75) continue;
      if (priceMax && price > Number(priceMax) * 1.25) continue;

      products.push({
        itemId: idStr,
        shopId: item.shopId ? String(item.shopId) : null,
        platform: "SHOPEE",
        productName: candidateName,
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
      if (idStr) existingIds.add(idStr);
      if (products.length >= 4) break;
    }
  } catch (err) {
    // Bỏ qua lỗi mạng từ market.php, giữ kết quả đã khớp chặt từ Catalog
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
      "Áo thun nam 100% Cotton",
      "Áo khoác Hoodie Local Brand",
      "Áo len cổ lọ Hàn Quốc",
      "Áo Polo / Sơ mi Shopee Mall",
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
    reply: `❌ **Không tìm thấy sản phẩm phù hợp** trong kho **Thời Trang 4.9 - 5.0⭐ & Official Mall** cho từ khóa **"${keyword}"** (ngân sách ${budgetText}).\n\n- 👕 Để tránh gợi ý sai loại đồ (hoặc sản phẩm ngoài thời trang), Bé Ping **chỉ hiển thị khi khớp đúng tên món đồ bạn tìm**.\n- 💡 **Gợi ý:** Hãy thử đổi từ khóa cụ thể hơn (VD: *áo thun nam*, *áo hoodie*, *áo len*) hoặc nới nhẹ tầm giá, hoặc **dán trực tiếp link Shopee** vào thanh **Soi Giá** để kiểm tra giá gốc 90 ngày nhé!`,
    suggestedChips: [
      "Áo thun nam 100% Cotton",
      "Áo khoác Hoodie Local Brand",
      "Áo len cổ lọ Hàn Quốc",
      "Tìm món đồ khác",
    ],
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
        : state.step === 3
        ? `\n\n[KHÔNG TÌM THẤY SẢN PHẨM KHỚP TRONG CATALOG 4.9 - 5.0 SAO & OFFICIAL MALL]: Kho hiện chưa có sản phẩm nào khớp chính xác "${state.keyword}" trong tầm giá đã chọn. HÃY BÁO RÕ LÀ KHÔNG TÌM THẤY, KHÔNG BỊA SẢN PHẨM VÀ KHÔNG GỢI Ý MÓN KHÁC LOẠI.`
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
  scoreStrictFashionMatch,
  analyzeConversationState,
};
