const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const axios = require("axios");
const XLSX = require("xlsx");

const {
  searchSeededCatalogProducts,
  scoreStrictFashionMatch,
  chatWithAssistant,
} = require("../src/services/aiShoppingAssistant.service");
const { seedCatalog, isCleanFashionRecord } = require("../scripts/seedCatalog");
const shopeePriceService = require("../src/services/shopeePriceService");
const trackingItemsService = require("../src/services/trackingItems.service");
const ttsService = require("../src/services/tts.service");

test("Lọc từ khóa AI: hỏi áo thun nam chỉ trả áo thun, loại bỏ công tắc/boxer/quần short và không có thì báo không tìm thấy", async (t) => {
  const mixedPool = [
    {
      itemId: "1",
      shopId: "10",
      platform: "SHOPEE",
      category: "Thời trang",
      productName: "Công Tắc Điện Thông Minh 2 Nút Wifi",
      shopName: "SmartHome Mall",
      rating: 4.98,
      price: 150000,
      productUrl: "https://shopee.vn/product/10/1",
      tags: ["cong tac", "ao thun"],
    },
    {
      itemId: "2",
      shopId: "10",
      platform: "SHOPEE",
      category: "Thời trang",
      productName: "Quần Lót Boxer Nam Cotton Co Giãn",
      shopName: "Underwear Mall",
      rating: 4.97,
      price: 120000,
      productUrl: "https://shopee.vn/product/10/2",
      tags: ["boxer", "nam"],
    },
    {
      itemId: "3",
      shopId: "10",
      platform: "SHOPEE",
      category: "Thời trang",
      productName: "Quần Short Kaki Nam Đứng Form",
      shopName: "Short Mall",
      rating: 4.96,
      price: 199000,
      productUrl: "https://shopee.vn/product/10/3",
      tags: ["quan short", "nam"],
    },
    {
      itemId: "4",
      shopId: "10",
      platform: "SHOPEE",
      category: "Thời trang",
      productName: "Áo Thun Nữ Croptop Ôm Body",
      shopName: "Lady Mall",
      rating: 4.95,
      price: 140000,
      productUrl: "https://shopee.vn/product/10/4",
      tags: ["ao thun", "nu"],
    },
    {
      itemId: "5",
      shopId: "10",
      platform: "SHOPEE",
      category: "Thời trang",
      productName: "Áo Thun Nam Coolmate 100% Cotton Compact",
      shopName: "Coolmate Official Store",
      rating: 4.98,
      price: 149000,
      productUrl: "https://shopee.vn/product/10/5",
      tags: ["ao thun", "nam"],
    },
  ];

  const matched = searchSeededCatalogProducts({
    keyword: "áo thun nam",
    priceMax: 300000,
    catalogItems: mixedPool,
  });

  assert.equal(matched.length, 1);
  assert.equal(matched[0].itemId, "5");

  // Không khớp món nào (ví dụ tìm áo vest da cá sấu) -> tuyệt đối trả [], không nhả bừa pool
  const noMatch = searchSeededCatalogProducts({
    keyword: "áo vest nhung đỏ",
    catalogItems: mixedPool,
  });
  assert.equal(noMatch.length, 0);
  assert.equal(scoreStrictFashionMatch(mixedPool[0], "áo thun nam"), 0);
  assert.equal(scoreStrictFashionMatch(mixedPool[1], "áo thun nam"), 0);

  // Kiểm tra chatWithAssistant khi không tìm thấy sản phẩm -> báo rõ không tìm thấy
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevAddLiveTagKey = process.env.ADDLIVETAG_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.mock.method(axios, "get", async () => ({ data: { products: [] } }));
  t.after(() => {
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevAddLiveTagKey !== undefined) process.env.ADDLIVETAG_API_KEY = prevAddLiveTagKey;
  });

  const chatResult = await chatWithAssistant({
    message: "tìm áo vest nhung dưới 300k",
    history: [],
  });
  assert.equal(chatResult.recommendedProducts.length, 0);
  assert.match(chatResult.reply, /Không tìm thấy sản phẩm phù hợp/i);
});

test("seedCatalog đọc được file Excel .xlsx và lọc sạch sản phẩm phi thời trang", async (t) => {
  assert.equal(
    isCleanFashionRecord({
      category: "Điện gia dụng",
      productName: "Công tắc điện thông minh",
      tags: [],
    }),
    false
  );
  assert.equal(
    isCleanFashionRecord({
      category: "Thời trang",
      productName: "Áo Thun Nam Cotton",
      tags: ["ao thun"],
    }),
    true
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dealping-xlsx-"));
  const xlsxPath = path.join(tmpDir, "phuc_fashion.xlsx");
  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const rows = [
    {
      "Tên sản phẩm": "Áo Thun Nam Premium Cotton 250gsm",
      Giá: "179.000",
      "Đánh giá": "4.98",
      "Tên shop": "Coolmate Official Mall",
      "Danh mục": "Thời trang",
      "Link Shopee":
        "https://shopee.vn/Ao-Thun-Nam-i.218394012.88888888?image_ids=vn-11134207-excelimg01",
    },
    {
      "Tên sản phẩm": "Công Tắc Ổ Cắm Điện Âm Tường",
      Giá: "89.000",
      "Đánh giá": "4.99",
      "Tên shop": "Electric Mall",
      "Danh mục": "Thiết bị điện",
      "Link Shopee": "https://shopee.vn/product/111/99999999",
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "Fashion5Star");
  XLSX.writeFile(wb, xlsxPath);

  const seeded = await seedCatalog(xlsxPath, {
    syncDb: false,
    saveJson: false,
    fashionOnly: true,
  });

  assert.equal(seeded.importedCount, 1);
  assert.equal(seeded.items[0].itemId, "88888888");
  assert.equal(seeded.items[0].price, 179000);
  assert.equal(
    seeded.items[0].imageUrl,
    "https://down-vn.img.susercontent.com/file/vn-11134207-excelimg01"
  );
});

test("/api/tracking-items/preview (previewTrackingItem) ưu tiên image_ids từ URL Shopee và trả kèm mảng images[]", async (t) => {
  t.mock.method(axios, "get", async (url) => {
    if (String(url).includes("product-data.php")) {
      return {
        data: {
          productInfo: {
            productName: "Áo Thun Nam Local Brand Form Boxy",
            price: 189000,
            imageUrl: "https://cf.shopee.vn/file/vn-11134207-shopthumb-000",
            images: [
              "vn-11134207-shopthumb-000",
              "vn-11134207-extra-002",
            ],
            isXtra: true,
          },
        },
      };
    }
    return { data: {} };
  });

  t.mock.method(shopeePriceService, "fetchBeeCost90dStats", async () => ({
    min90dPrice: 159000,
    median90dPrice: 189000,
    max90dPrice: 230000,
    isFakeSale: false,
    priceHistory: { labels: ["7d trước", "Hôm nay"], price: [189000, 189000] },
  }));

  const targetImgId = "vn-11134207-7ras8-md1ko4wd5qosc4";
  const preview = await trackingItemsService.previewTrackingItem(
    `https://shopee.vn/Ao-Thun-Nam-Local-Brand-i.218394012.777666555?image_ids=${targetImgId}`
  );

  assert.equal(
    preview.imageUrl,
    `https://down-vn.img.susercontent.com/file/${targetImgId}`
  );
  assert.ok(Array.isArray(preview.images));
  assert.equal(preview.images[0], preview.imageUrl);
  assert.ok(preview.images.length >= 2);
});

test("TTS Service: SSML giữ nguyên giá tiền 149.000đ, escape XML và ElevenLabs ưu tiên + fallback Edge-TTS khi 429", async (t) => {
  const ssmlBody = ttsService.buildVietnameseSsmlContent(
    "Áo thun 100% Cotton <Siêu Mát>, giá chỉ 149.000đ. Chốt ngay!"
  );
  assert.match(ssmlBody, /149\.000đ\.?<break time="280ms"\/>/);
  assert.match(ssmlBody, /&lt;Siêu Mát&gt;,<break time="160ms"\/>/);

  const prevKey = process.env.ELEVENLABS_API_KEY;
  process.env.ELEVENLABS_API_KEY = "test_eleven_key_123";
  t.after(() => {
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
  });

  const fakeMp3 = Buffer.from("ID3-MOCK-ELEVENLABS-MP3");
  let callCount = 0;
  t.mock.method(axios, "post", async (url, payload, config) => {
    callCount++;
    assert.ok(String(url).includes("api.elevenlabs.io/v1/text-to-speech/"));
    assert.equal(payload.model_id, "eleven_multilingual_v2");
    assert.equal(config.headers["xi-api-key"], "test_eleven_key_123");
    if (callCount === 1) {
      return { data: fakeMp3 };
    }
    const quotaErr = new Error("Request failed with status code 429");
    quotaErr.response = { status: 429 };
    throw quotaErr;
  });

  const elevenRes = await ttsService.synthesizeSpeech({
    text: "Chào bạn, áo thun đang giảm giá siêu hời nè!",
    voice: "vi-VN-HoaiMyNeural",
  });
  assert.equal(elevenRes.provider, "elevenlabs");
  assert.equal(elevenRes.audioBuffer.toString(), "ID3-MOCK-ELEVENLABS-MP3");

  // Giả lập hết quota ElevenLabs (429) -> fallback mượt sang Edge-TTS / Google VI không văng 500
  // Mock axios.get để Google fallback hoạt động offline an toàn nếu môi trường test chặn WS ngoài
  t.mock.method(axios, "get", async () => ({
    data: Buffer.from("FALLBACK-VI-MP3"),
  }));

  const fallbackRes = await ttsService.synthesizeSpeech({
    text: "Câu thứ hai khi ElevenLabs hết quota 10.000 ký tự.",
    voice: "vi-VN-HoaiMyNeural",
  });
  assert.ok(fallbackRes.audioBuffer.length > 0);
  assert.notEqual(fallbackRes.provider, "elevenlabs");
});
