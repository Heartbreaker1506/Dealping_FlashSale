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
const {
  seedCatalog,
  isCleanFashionRecord,
  isPlaceholderImageUrl,
} = require("../scripts/seedCatalog");
const http = require("node:http");
const app = require("../src/app");
const arTryOnService = require("../src/services/arTryOn.service");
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
      itemId: "4b",
      shopId: "10",
      platform: "SHOPEE",
      category: "Thời trang",
      productName: "[THẮT EO] Áo Thun Ôm Body Cotton Mịn Co Giãn",
      shopName: "KENCO Official",
      rating: 4.96,
      price: 49700,
      productUrl: "https://shopee.vn/product/10/4b",
      tags: ["thời trang nữ", "áo", "áo thun"],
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
    enrichImages: false,
  });

  assert.equal(seeded.importedCount, 1);
  assert.equal(seeded.items[0].itemId, "88888888");
  assert.equal(seeded.items[0].price, 179000);
  assert.equal(
    seeded.items[0].imageUrl,
    "https://down-vn.img.susercontent.com/file/vn-11134207-excelimg01"
  );

  // Chặn ảnh lọ Vitamin / placeholder cũ
  assert.equal(
    isPlaceholderImageUrl("https://cf.shopee.vn/file/49119e891a44fa135f5f6f5fd4cfc747"),
    true
  );
  assert.equal(
    isPlaceholderImageUrl("https://cf.shopee.vn/file/vn-11134207-81ztc-mq72d0gn4b2818"),
    false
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

test("/preview giữ đúng giá niêm yết 494k khi voucherPending=true (không trừ ảo sellerComFinal thành 454k)", async (t) => {
  const { requestWorkerLivePrice } = require("../src/routes/worker.routes");
  assert.equal(typeof requestWorkerLivePrice, "function");

  t.mock.method(axios, "get", async (url) => {
    if (String(url).includes("product-data.php")) {
      return {
        data: {
          productInfo: {
            productName: "Áo Khoác Nam Kaki 2 Lớp",
            price: 494000,
            originalPrice: 590000,
            imageUrl: "https://cf.shopee.vn/file/vn-11134207-real-494k",
            isXtra: true,
            sellerComFinal: 40000,
          },
        },
      };
    }
    return { data: {} };
  });

  t.mock.method(shopeePriceService, "fetchBeeCost90dStats", async () => ({
    min90dPrice: 449000,
    median90dPrice: 494000,
    max90dPrice: 590000,
    isFakeSale: false,
    priceHistory: { labels: ["7d trước", "Hôm nay"], price: [494000, 494000] },
  }));

  const preview = await trackingItemsService.previewTrackingItem(
    "https://shopee.vn/Ao-Khoac-Nam-i.218394012.999888777"
  );

  assert.equal(preview.voucherPending, true);
  assert.equal(preview.voucherPrice, null);
  assert.equal(preview.currentPrice, 494000);
  assert.equal(preview.price, 494000);
});

test("TTS Service: ưu tiên VieNeu-TTS-v3-Turbo (48kHz @gradio/client + HF_TOKEN), fallback Edge-TTS SSML khi quá tải", async (t) => {
  const ssmlBody = ttsService.buildVietnameseSsmlContent(
    "Áo thun 100% Cotton <Siêu Mát>, giá chỉ 149.000đ. Chốt ngay!"
  );
  assert.match(ssmlBody, /149\.000đ\.?<break time="280ms"\/>/);
  assert.match(ssmlBody, /&lt;Siêu Mát&gt;,<break time="160ms"\/>/);

  // Tự map legacy voice Edge-TTS sang preset nữ Việt của VieNeu-TTS
  assert.equal(ttsService.resolveVieNeuVoice("vi-VN-HoaiMyNeural"), "Ngọc Huyền");
  assert.equal(ttsService.resolveVieNeuVoice("Mai Anh"), "Mai Anh");

  const prevHfToken = process.env.HF_TOKEN;
  const prevElevenKey = process.env.ELEVENLABS_API_KEY;
  process.env.HF_TOKEN = "hf_test_priority_token";
  process.env.ELEVENLABS_API_KEY = "test_eleven_key_123";
  const origLoadClient = ttsService.gradioRuntime.loadClient;

  t.after(() => {
    ttsService.gradioRuntime.loadClient = origLoadClient;
    if (prevHfToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = prevHfToken;
    if (prevElevenKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevElevenKey;
  });

  // Mock header RIFF....WAVE như audio thật từ VieNeu-TTS-v3-Turbo (48kHz)
  const fakeWavBuffer = Buffer.concat([
    Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt ", "binary"),
    Buffer.from("VIENEU-MOCK-48KHZ-WAV"),
  ]);
  let vieNeuShouldFail = false;

  ttsService.gradioRuntime.loadClient = async () => ({
    handle_file: (x) => x,
    Client: {
      connect: async (spaceUrl, opts) => {
        assert.match(spaceUrl, /pnnbao-ump-vieneu-tts-v3-turbo\.hf\.space/);
        assert.deepEqual(opts, { token: "hf_test_priority_token" });
        return {
          predict: async (endpoint, payload) => {
            assert.equal(endpoint, "/synthesize");
            assert.equal(payload.voice, "Ngọc Huyền");
            assert.equal(payload.ref_audio, null);
            assert.ok(!/deal\s*ping/i.test(payload.text));
            if (vieNeuShouldFail) {
              throw new Error("HuggingFace VieNeu queue overloaded");
            }
            assert.match(payload.text, /Điu Ping/);
            return {
              data: [
                {
                  url: "https://pnnbao-ump-vieneu-tts-v3-turbo.hf.space/gradio_api/file=/tmp/mock_vieneu.wav",
                },
                "RTF: 0.59",
              ],
            };
          },
        };
      },
    },
  });

  t.mock.method(axios, "get", async (url, config) => {
    if (String(url).includes("pnnbao-ump-vieneu-tts-v3-turbo.hf.space")) {
      assert.equal(config.headers.Authorization, "Bearer hf_test_priority_token");
      return {
        headers: { "content-type": "application/octet-stream" },
        data: fakeWavBuffer,
      };
    }
    return { data: Buffer.from("FALLBACK-VI-MP3") };
  });

  const vieNeuRes = await ttsService.synthesizeSpeech({
    text: "Chào bạn, DealPing đang săn deal áo thun siêu hời nè!",
    voice: "vi-VN-HoaiMyNeural",
  });
  assert.equal(vieNeuRes.provider, "vieneu-tts");
  assert.equal(vieNeuRes.voice, "Ngọc Huyền");
  assert.equal(vieNeuRes.mimeType, "audio/wav");
  assert.match(vieNeuRes.dataUrl, /^data:audio\/wav;base64,/);

  // Giả lập Space VieNeu-TTS quá tải -> fallback mượt sang Edge-TTS / Google VI không văng 500
  vieNeuShouldFail = true;
  const fallbackRes = await ttsService.synthesizeSpeech({
    text: "Câu thứ hai khi VieNeu Space đang bận hàng đợi.",
    voice: "vi-VN-HoaiMyNeural",
  });
  assert.ok(fallbackRes.audioBuffer.length > 0);
  assert.notEqual(fallbackRes.provider, "vieneu-tts");
  assert.equal(fallbackRes.mimeType, "audio/mpeg");

  // Nếu gọi explicit provider="elevenlabs" mà bị 402 paid_plan_required -> KHÔNG rơi về giọng Mỹ EXAVITQu4vr4xnSDxMaL,
  // tự rơi về VieNeu-TTS (khi hoạt động) hoặc Edge-TTS tiếng Việt
  vieNeuShouldFail = false;
  t.mock.method(axios, "post", async (url) => {
    if (String(url).includes("EXAVITQu4vr4xnSDxMaL")) {
      throw new Error("Không được fallback về giọng Mỹ EXAVITQu4vr4xnSDxMaL");
    }
    const err402 = new Error("Request failed with status code 402");
    err402.response = {
      status: 402,
      data: Buffer.from(JSON.stringify({ detail: { code: "paid_plan_required" } })),
    };
    throw err402;
  });
  const noAmericanAccentRes = await ttsService.synthesizeSpeech({
    text: "Chào bạn, DealPing kiểm tra fallback không ngọng tiếng Việt.",
    provider: "elevenlabs",
    elevenLabsVoiceId: "Na15FlRRkMEDtEW4nVVP",
  });
  assert.equal(noAmericanAccentRes.provider, "vieneu-tts");

  const formattedPronunciation = ttsService.sanitizeSpeechText("Áo giá 149k giảm 20% so với 90d");
  assert.equal(formattedPronunciation, "Áo giá 149 nghìn giảm 20 phần trăm so với 90 ngày");
});

test("POST /api/ar/try-on & arTryOn.service: SSRF guard, Gemini 2.5 Flash Image (IMAGE+TEXT) & fallback không treo 60s", async (t) => {
  await assert.rejects(
    () =>
      arTryOnService.prepareImageForVton("http://127.0.0.1:8080/secret.png", "personImage"),
    (err) => err.statusCode === 403
  );

  const prevGemini = process.env.GEMINI_API_KEY;
  const prevFashn = process.env.FASHN_API_KEY;
  const prevRep = process.env.REPLICATE_API_TOKEN;
  process.env.GEMINI_API_KEY = "test_gemini_ar_key";
  delete process.env.FASHN_API_KEY;
  delete process.env.REPLICATE_API_TOKEN;

  t.after(() => {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevFashn === undefined) delete process.env.FASHN_API_KEY;
    else process.env.FASHN_API_KEY = prevFashn;
    if (prevRep === undefined) delete process.env.REPLICATE_API_TOKEN;
    else process.env.REPLICATE_API_TOKEN = prevRep;
  });

  t.mock.method(axios, "get", async (url, config) => {
    if (String(url).includes("down-vn.img.susercontent.com")) {
      assert.equal(config.headers.Referer, "https://shopee.vn/");
      return {
        headers: { "content-type": "image/jpeg" },
        data: Buffer.from("MOCK-SHOPEE-SHIRT-JPEG"),
      };
    }
    throw new Error(`Unexpected GET ${url}`);
  });

  let geminiCalls = 0;
  t.mock.method(axios, "post", async (url, payload) => {
    const urlStr = String(url);
    if (urlStr.includes("gemini-2.5-flash-image:generateContent")) {
      geminiCalls++;
      assert.ok(urlStr.includes("key=test_gemini_ar_key"));
      assert.deepEqual(payload.generationConfig.responseModalities, ["IMAGE", "TEXT"]);
      const parts = payload.contents?.[0]?.parts || [];
      assert.equal(parts.length, 3);
      assert.ok(parts[1]?.inlineData?.data);
      assert.ok(parts[2]?.inlineData?.data);
      if (geminiCalls === 1) {
        return {
          data: {
            candidates: [
              {
                content: {
                  parts: [
                    { text: "Fitted outfit" },
                    {
                      inlineData: {
                        mimeType: "image/png",
                        data: Buffer.from("MOCK-GEMINI-TRYON-PNG").toString("base64"),
                      },
                    },
                  ],
                },
              },
            ],
          },
        };
      }
      const err429 = new Error("Request failed with status code 429");
      err429.response = {
        status: 429,
        data: { error: { message: "Quota exceeded" } },
      };
      throw err429;
    }
    if (urlStr.includes("api.replicate.com/v1/predictions")) {
      return {
        data: {
          id: "rep-fallback-1",
          status: "succeeded",
          output: ["https://replicate.delivery/mock_fallback.png"],
        },
      };
    }
    throw new Error(`Unexpected POST ${url}`);
  });

  // Lần 1: Gọi HTTP POST /api/ar/try-on qua Express (>130KB base64) -> gọi gemini-2.5-flash-image trả về data:image/png;base64,...
  const largeBase64Payload = "A".repeat(140000);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = server.address().port;

  const res = await fetch(`http://127.0.0.1:${port}/api/ar/try-on`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      personImage: `data:image/png;base64,${largeBase64Payload}`,
      garmentImageUrl: "https://down-vn.img.susercontent.com/file/vn-11134207-7ras8-md1ko4wd5qosc4",
      category: "tops",
    }),
  });
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.success, true);
  assert.equal(json.provider, "gemini");
  assert.match(json.resultImageUrl, /^data:image\/png;base64,/);

  // Lần 2: Gemini 429 và có REPLICATE_API_TOKEN -> fallback nhanh sang Replicate (không đụng HuggingFace Space)
  process.env.REPLICATE_API_TOKEN = "r8_test_fallback";
  const repFallback = await arTryOnService.generateVirtualTryOn({
    personImage: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
    garmentImage: "https://down-vn.img.susercontent.com/file/vn-11134207-7ras8-md1ko4wd5qosc4",
  });
  assert.equal(repFallback.provider, "replicate");
  assert.equal(repFallback.resultImageUrl, "https://replicate.delivery/mock_fallback.png");
});

test("Shopee scraper fallback (warifp_Shopee_Scrape + BeeCost): giữ nguyên giá 149000, trích xuất images[] và variants[]", async (t) => {
  assert.equal(shopeePriceService.normalizeShopeeRawPrice(149000), 149000);
  assert.equal(shopeePriceService.normalizeShopeeRawPrice(14900000000), 149000);

  const builtVariants = shopeePriceService.buildVariantsFromTierVariations(
    [
      { name: "Màu sắc", options: ["ĐEN", "TRẮNG"], images: ["img-den", "img-trang"] },
      { name: "Size", options: ["M", "L"] },
    ],
    149000
  );
  assert.equal(builtVariants.length, 4);
  assert.equal(builtVariants[0].name, "ĐEN - M");
  assert.equal(builtVariants[0].imageUrl, "https://down-vn.img.susercontent.com/file/img-den");

  t.mock.method(axios, "get", async (url) => {
    if (String(url).includes("shopee.vn/api/v2/item/get")) {
      return {
        data: {
          item: {
            name: "Áo Thun Cotton 250gsm",
            price: 14900000000,
            price_before_discount: 19900000000,
            image: "hash-main",
            images: ["hash-main", "hash-2", "hash-3"],
            tier_variations: [{ name: "Màu", options: ["Đen"], images: ["hash-den"] }],
            models: [
              {
                modelid: 55501,
                name: "Đen, L",
                price: 14900000000,
                stock: 20,
                extinfo: { tier_index: [0] },
              },
            ],
            item_status: "normal",
          },
        },
      };
    }
    return { data: {} };
  });

  const scraped = await shopeePriceService.fetchShopeePublicItemFallback("12345", "67890");
  assert.equal(scraped.price, 149000);
  assert.equal(scraped.images.length, 4);
  assert.equal(scraped.variants.length, 1);
  assert.equal(scraped.variants[0].name, "Đen, L");
  assert.equal(scraped.variants[0].imageUrl, "https://down-vn.img.susercontent.com/file/hash-den");
});

test("Auth verify-token (19/12), Cashback Wallet (20/12), Extension sync & /health (22/12)", async (t) => {
  const firebaseAuth = require("../src/services/firebaseAuth");
  const prisma = require("../src/config/prisma");
  const cashbackService = require("../src/services/cashback.service");
  const { getCachedVoucherData } = require("../src/routes/worker.routes");

  t.mock.method(firebaseAuth.admin, "auth", () => ({
    verifyIdToken: async (tok) => {
      assert.equal(tok, "mock-google-id-token");
      return {
        uid: "fb-uid-1",
        email: "kiet.test@dealping.vn",
        name: "Kiệt Trần",
        picture: "https://lh3.googleusercontent.com/avatar.png",
      };
    },
  }));

  const origUser = prisma.user;
  const origCashbackOrder = prisma.cashbackOrder;
  const origShopeeCache = prisma.shopeeProductCache;
  const origTrackingItem = prisma.trackingItem;

  Object.defineProperties(prisma, {
    user: {
      configurable: true,
      value: {
        findUnique: async ({ where }) => {
          if (where.email === "kiet.test@dealping.vn") {
            return { id: "user-uuid-123", email: "kiet.test@dealping.vn", unlockedSlot2: true };
          }
          return null;
        },
        create: async ({ data }) => ({
          id: data.id || "guest-uuid-999",
          email: data.email,
          unlockedSlot2: false,
        }),
      },
    },
    cashbackOrder: {
      configurable: true,
      value: {
        upsert: async ({ create }) => ({
          id: "cb-order-1",
          userId: create.userId,
          orderId: create.orderId,
          itemId: create.itemId,
          productName: create.productName,
          cashbackAmount: create.cashbackAmount,
          commissionRaw: create.commissionRaw,
          isXtra: create.isXtra,
          status: create.status,
        }),
        findMany: async () => [
          {
            id: "cb-order-1",
            userId: "guest_local_99",
            orderId: "ORD_99",
            itemId: 50162542024n,
            productName: "Chân Váy Xếp Ly",
            cashbackAmount: 12000,
            commissionRaw: 17000,
            isXtra: true,
            status: "PENDING",
          },
        ],
      },
    },
    shopeeProductCache: {
      configurable: true,
      value: { upsert: async () => ({}) },
    },
    trackingItem: {
      configurable: true,
      value: { findMany: async () => [] },
    },
  });

  t.after(() => {
    Object.defineProperties(prisma, {
      user: { configurable: true, value: origUser },
      cashbackOrder: { configurable: true, value: origCashbackOrder },
      shopeeProductCache: { configurable: true, value: origShopeeCache },
      trackingItem: { configurable: true, value: origTrackingItem },
    });
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. /health (22/12)
  const healthRes = await fetch(`${baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.status, "ok");
  assert.equal(typeof healthJson.uptimeSeconds, "number");

  // 2. POST /api/auth/verify-token trả đầy đủ userId, email, name, avatar (19/12)
  const authRes = await fetch(`${baseUrl}/api/auth/verify-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: "mock-google-id-token" }),
  });
  assert.equal(authRes.status, 200);
  const authJson = await authRes.json();
  assert.equal(authJson.success, true);
  assert.equal(authJson.userId, "user-uuid-123");
  assert.equal(authJson.email, "kiet.test@dealping.vn");
  assert.equal(authJson.name, "Kiệt Trần");
  assert.equal(authJson.avatar, "https://lh3.googleusercontent.com/avatar.png");
  assert.equal(authJson.user.userId, "user-uuid-123");
  assert.equal(authJson.user.name, "Kiệt Trần");

  // 3. Cashback Orders API (20/12) - không crash P2003 với userId guest mới
  const cbCreate = await cashbackService.createCashbackOrder({
    userId: "guest_local_99",
    orderId: "ORD_99",
    itemId: "50162542024",
    productName: "Chân Váy Xếp Ly",
    cashbackAmount: 12000,
  });
  assert.equal(cbCreate.cashbackAmount, 12000);

  const cbListRes = await fetch(`${baseUrl}/api/cashback/orders?userId=guest_local_99`);
  assert.equal(cbListRes.status, 200);
  const cbListJson = await cbListRes.json();
  assert.equal(cbListJson.success, true);
  assert.equal(cbListJson.summary.totalPending, 12000);

  // 4. Chrome Extension sync (20/12) lưu variants[] + images[] + userId
  const extRes = await fetch(`${baseUrl}/api/worker/sync-extension`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId: "user-uuid-123",
      itemId: "50162542024",
      productName: "Chân Váy Xếp Ly Vitex",
      detectedPrice: 116580,
      originalStrikePrice: 133657,
      variantName: "MÀU ĐEN - M 46-51kg",
      variants: [
        { modelId: "m1", name: "MÀU ĐEN - S", price: 116580 },
        { modelId: "m2", name: "MÀU ĐEN - M 46-51kg", price: 116580 },
      ],
      images: ["https://down-vn.img.susercontent.com/file/img-vay-1"],
    }),
  });
  assert.equal(extRes.status, 200);
  const extJson = await extRes.json();
  assert.equal(extJson.synced, true);
  const cached = getCachedVoucherData("50162542024");
  assert.equal(cached.voucherPrice, 116580);
  assert.equal(cached.variants.length, 2);
  assert.equal(cached.userId, "user-uuid-123");
});
