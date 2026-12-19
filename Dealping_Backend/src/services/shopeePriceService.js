const axios = require("axios");
const prisma = require("../config/prisma");
const { getCachedVoucherPrice, updateCachedProductMeta } = require("../routes/worker.routes");
const { getLocalCatalog } = require("../../scripts/seedCatalog");

// RAM Cache cho lịch sử giá 90 ngày để cả /preview và /deals/history/:itemId phản hồi dưới 0.05s khi đã quét
const priceHistory90dCache = new Map(); // itemId -> { labels, price, min90dPrice, median90dPrice, max90dPrice, cachedAt }
const HISTORY_CACHE_TTL_MS = 30 * 60 * 1000;

/**
 * Các hàm toán học tính Min, Max, Median (Trung vị) 90 ngày
 * Port trực tiếp từ Source_mẫu: KhoiCanDev/beecost-firefox-extension (utils/math.ts)
 */
function findMedian(numbers) {
  if (!Array.isArray(numbers) || numbers.length === 0) return null;
  const sorted = numbers.slice().sort((a, b) => a - b);
  const middleIndex = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 0) {
    return Math.round((sorted[middleIndex - 1] + sorted[middleIndex]) / 2);
  } else {
    return Math.round(sorted[middleIndex]);
  }
}

function findMinMax(prices) {
  if (!Array.isArray(prices) || prices.length === 0) {
    return { foundMinPrice: null, foundMaxPrice: null };
  }
  let foundMinPrice = prices[0];
  let foundMaxPrice = foundMinPrice;
  for (let i = 1; i < prices.length; i++) {
    const price = prices[i];
    if (price > foundMaxPrice) {
      foundMaxPrice = price;
    }
    if (price < foundMinPrice) {
      foundMinPrice = price;
    }
  }
  return { foundMinPrice, foundMaxPrice };
}

function findMin(prices) {
  if (!Array.isArray(prices) || prices.length === 0) return null;
  let foundMinPrice = prices[0];
  for (let i = 1; i < prices.length; i++) {
    const price = prices[i];
    if (price < foundMinPrice) {
      foundMinPrice = price;
    }
  }
  return foundMinPrice;
}

/**
 * Tra cứu sản phẩm từ Catalog 18+ sản phẩm mẫu 4.9 - 5.0 sao (nếu trùng itemId)
 */
function findInLocalCatalog(itemId) {
  if (!itemId) return null;
  const idStr = String(itemId);
  const catalog = getLocalCatalog();
  return catalog.find((item) => String(item.itemId) === idStr) || null;
}

/**
 * Dựng chuỗi biểu đồ 90 ngày từ 3 mốc (min90dPrice, median90dPrice, max90dPrice, currentPrice)
 * khi BeeCost chỉ trả thống kê hoặc sản phẩm mới chưa đủ điểm lịch sử theo ngày
 */
function build90dChartSeries(min90, median90, max90, currentPrice) {
  const cur = Number(currentPrice) || Number(median90) || 100000;
  const minP = Number(min90) || Math.round((cur * 0.86) / 1000) * 1000;
  const medP = Number(median90) || cur;
  const maxP = Number(max90) || Math.max(cur, Math.round((medP * 1.18) / 1000) * 1000);

  return {
    labels: [
      "90d trước",
      "60d trước",
      "45d trước",
      "30d trước",
      "14d trước",
      "7d trước",
      "Hôm nay",
    ],
    price: [
      maxP,
      Math.round((medP * 1.05) / 1000) * 1000,
      medP,
      minP,
      medP,
      Math.round(((medP + cur) / 2) / 1000) * 1000,
      cur,
    ],
  };
}

function normalizeShopeeRawPrice(rawVal) {
  const num = Number(rawVal);
  if (!num || isNaN(num) || num <= 0) return 0;
  // Shopee internal item/model prices use 1e-5 units (e.g. 149.000đ = 14900000000; >= 50,000,000 ~ 500đ)
  if (num >= 50000000) return Math.round(num / 100000);
  return Math.round(num);
}

/**
 * Chuẩn hóa danh sách phân loại (Màu / Size) từ tier_variations / BeeCost variations -> variants[]
 */
function buildVariantsFromTierVariations(tierVariations = [], basePrice = 0) {
  if (!Array.isArray(tierVariations) || tierVariations.length === 0) return [];
  const cleanTiers = tierVariations
    .map((tv) => {
      const groupName = String(tv?.name || "Phân loại").trim();
      const opts = Array.isArray(tv?.options)
        ? tv.options.map((o) => String(o || "").trim()).filter(Boolean)
        : [];
      const imgs = Array.isArray(tv?.images) ? tv.images : [];
      return { groupName, opts, imgs };
    })
    .filter((t) => t.opts.length > 0);

  if (cleanTiers.length === 0) return [];

  const variants = [];
  if (cleanTiers.length === 1) {
    const t0 = cleanTiers[0];
    t0.opts.slice(0, 24).forEach((opt, idx) => {
      variants.push({
        modelId: `${t0.groupName}:${idx}`,
        name: opt,
        price: Number(basePrice) || 0,
        stock: 1,
        imageUrl: normalizeShopeeImageCdnUrl(t0.imgs[idx] || null),
      });
    });
    return variants;
  }

  const t0 = cleanTiers[0];
  const t1 = cleanTiers[1];
  for (let i = 0; i < t0.opts.length && variants.length < 24; i++) {
    for (let j = 0; j < t1.opts.length && variants.length < 24; j++) {
      variants.push({
        modelId: `${i}_${j}`,
        name: `${t0.opts[i]} - ${t1.opts[j]}`,
        price: Number(basePrice) || 0,
        stock: 1,
        imageUrl: normalizeShopeeImageCdnUrl(t0.imgs[i] || t1.imgs[j] || null),
      });
    }
  }
  return variants;
}

/**
 * Fallback trích xuất từ repo warifp_Shopee_Scrape: gọi /api/v2/item/get lấy item.images[], models[], tier_variations[]
 */
async function fetchShopeePublicItemFallback(itemId, shopId) {
  if (!itemId || !shopId) return null;
  try {
    const res = await axios.get(
      `https://shopee.vn/api/v2/item/get?itemid=${encodeURIComponent(itemId)}&shopid=${encodeURIComponent(shopId)}`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "application/json",
          Referer: `https://shopee.vn/product/${shopId}/${itemId}`,
        },
        timeout: 1200,
      }
    );

    const item = res.data?.item || res.data?.data?.item || null;
    if (!item) return null;

    const images = collectShopeeProductImages({
      product: item,
      data: res.data,
      rawModels: Array.isArray(item.models) ? item.models : [],
    });

    const tierVariations = Array.isArray(item.tier_variations) ? item.tier_variations : [];
    const basePrice =
      normalizeShopeeRawPrice(item.price) ||
      normalizeShopeeRawPrice(item.price_min) ||
      0;

    let variants = [];
    if (Array.isArray(item.models) && item.models.length > 0) {
      variants = item.models
        .map((m) => {
          const p = normalizeShopeeRawPrice(m.price || m.price_before_discount) || basePrice;
          let matchedImg = m.image || m.imageUrl || null;
          if (!matchedImg && Array.isArray(m.extinfo?.tier_index) && tierVariations[0]?.images) {
            matchedImg = tierVariations[0].images[m.extinfo.tier_index[0]] || null;
          }
          return {
            modelId: m.modelid || m.id || m.name,
            name: m.name || "Phân loại",
            price: p,
            stock: m.stock ?? m.normal_stock ?? 0,
            imageUrl: normalizeShopeeImageCdnUrl(matchedImg),
          };
        })
        .filter((v) => v.name && v.price > 0);
    }
    if (variants.length === 0 && tierVariations.length > 0) {
      variants = buildVariantsFromTierVariations(tierVariations, basePrice);
    }

    return {
      productName: item.name || null,
      price: basePrice,
      originalPrice: normalizeShopeeRawPrice(item.price_before_discount || item.price_max) || basePrice,
      imageUrl: normalizeShopeeImageCdnUrl(item.image) || images[0] || null,
      images,
      variants,
      itemStatus: item.item_status || null,
      shopLocation: item.shop_location || null,
    };
  } catch {
    return null;
  }
}

/**
 * Gọi thẳng API gốc của BeeCost (apiv3.beecost.vn) song song với AddLiveTag history.php
 * với timeout gọn (< 1.8s) để nút [Soi Giá] của Kiệt luôn trả về dưới 2-2.5 giây!
 */
async function fetchBeeCost90dStats({ productUrl, itemId, shopId, currentPrice = 0 } = {}) {
  const idStr = itemId ? String(itemId) : null;
  if (idStr && priceHistory90dCache.has(idStr)) {
    const cached = priceHistory90dCache.get(idStr);
    if (Date.now() - cached.cachedAt < HISTORY_CACHE_TTL_MS) {
      const effectiveCurrent = Number(currentPrice) || cached.currentPrice || cached.median90dPrice || 0;
      return {
        min90dPrice: cached.min90dPrice,
        median90dPrice: cached.median90dPrice,
        max90dPrice: cached.max90dPrice,
        isFakeSale: Boolean(
          effectiveCurrent > 0 &&
            cached.median90dPrice > 0 &&
            effectiveCurrent > cached.median90dPrice * 1.15
        ),
        priceHistory: { labels: cached.labels, price: cached.price },
        images: Array.isArray(cached.images) ? cached.images : [],
        variants: Array.isArray(cached.variants) ? cached.variants : [],
      };
    }
  }

  let prices = [];
  let timestamps = [];
  let chartLabels = [];
  let extraImages = [];
  let extraVariants = [];

  const cleanUrl = productUrl
    ? productUrl.split("?")[0]
    : itemId && shopId
    ? `https://shopee.vn/product/${shopId}/${itemId}`
    : null;

  const beecostHeaders = {
    Accept: "application/json",
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  };

  // Chạy song song BeeCost API và AddLiveTag History API trong giới hạn ~1.8 giây
  const beecostTask = (async () => {
    if (!cleanUrl) return null;
    try {
      const searchUrl = `https://apiv3.beecost.vn/search/product?product_url=${encodeURIComponent(
        cleanUrl
      )}`;
      const searchRes = await axios.get(searchUrl, {
        headers: beecostHeaders,
        timeout: 1800,
      });

      const productBase = searchRes.data?.data?.product_base;
      const productId =
        productBase?.product_base_id ||
        (itemId && shopId ? `1__${itemId}__${shopId}` : null);
      const productPrice = productBase?.price || currentPrice || 0;

      const pbImages = [];
      if (Array.isArray(productBase?.url_images)) {
        for (const u of productBase.url_images) {
          const cleanU = normalizeShopeeImageCdnUrl(u);
          if (cleanU && !pbImages.includes(cleanU)) pbImages.push(cleanU);
        }
      }
      if (productBase?.url_thumbnail) {
        const cleanThumb = normalizeShopeeImageCdnUrl(productBase.url_thumbnail);
        if (cleanThumb && !pbImages.includes(cleanThumb)) pbImages.push(cleanThumb);
      }
      const pbVariants = Array.isArray(productBase?.variations)
        ? buildVariantsFromTierVariations(productBase.variations, productPrice)
        : [];

      if (productId) {
        const historyUrl = `https://apiv3.beecost.vn/product/history_price?product_base_id=${encodeURIComponent(
          productId
        )}&price_current=${encodeURIComponent(productPrice)}`;
        const historyRes = await axios.get(historyUrl, {
          headers: beecostHeaders,
          timeout: 1800,
        });

        const itemHistory = historyRes.data?.data?.product_history_data?.item_history;
        if (itemHistory && Array.isArray(itemHistory.price) && itemHistory.price.length > 0) {
          return {
            prices: itemHistory.price,
            timestamps: Array.isArray(itemHistory.price_ts) ? itemHistory.price_ts : [],
            images: pbImages,
            variants: pbVariants,
          };
        }
      }
      if (pbImages.length > 0 || pbVariants.length > 0) {
        return {
          prices: productPrice > 0 ? [productPrice] : [],
          timestamps: [],
          images: pbImages,
          variants: pbVariants,
        };
      }
    } catch (e) {
      if (itemId && shopId) {
        try {
          const fallbackBaseId = `1__${itemId}__${shopId}`;
          const historyUrl = `https://apiv3.beecost.vn/product/history_price?product_base_id=${encodeURIComponent(
            fallbackBaseId
          )}&price_current=${encodeURIComponent(currentPrice || 0)}`;
          const historyRes = await axios.get(historyUrl, {
            headers: beecostHeaders,
            timeout: 1500,
          });
          const itemHistory = historyRes.data?.data?.product_history_data?.item_history;
          if (itemHistory && Array.isArray(itemHistory.price) && itemHistory.price.length > 0) {
            return {
              prices: itemHistory.price,
              timestamps: Array.isArray(itemHistory.price_ts) ? itemHistory.price_ts : [],
            };
          }
        } catch (err2) {}
      }
    }
    return null;
  })();

  const addLiveTagHistoryTask = (async () => {
    if (!itemId) return null;
    try {
      const apiKey = process.env.ADDLIVETAG_API_KEY;
      const apiUrl = `https://data.addlivetag.com/price-tracking/history.php?item_ids=${itemId}&days=90&changes_only=1&format=chart`;
      const response = await axios.get(apiUrl, {
        headers: apiKey ? { "X-API-Key": apiKey } : {},
        params: apiKey ? { key: apiKey } : {},
        timeout: 1800,
      });
      if (response.data) {
        const data = response.data.data || response.data;
        const chartNode = data?.items?.[0]?.price?.chart || data?.price?.chart || data;
        if (Array.isArray(chartNode?.price) && chartNode.price.length > 0) {
          return {
            labels: Array.isArray(chartNode.labels) ? chartNode.labels : [],
            prices: chartNode.price,
          };
        }
      }
    } catch (e) {}
    return null;
  })();

  const [beecostRes, addLiveRes] = await Promise.all([beecostTask, addLiveTagHistoryTask]);

  if (beecostRes) {
    if (Array.isArray(beecostRes.images) && beecostRes.images.length > 0) {
      extraImages = beecostRes.images.slice(0, 12);
    }
    if (Array.isArray(beecostRes.variants) && beecostRes.variants.length > 0) {
      extraVariants = beecostRes.variants;
    }
  }

  if (beecostRes && beecostRes.prices.length > 0) {
    prices = beecostRes.prices;
    timestamps = beecostRes.timestamps;
    if (timestamps.length === prices.length) {
      chartLabels = timestamps.map((ts) => {
        const tsMs = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts);
        const d = new Date(tsMs);
        return isNaN(d.getTime())
          ? ""
          : `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
      });
    }
  } else if (addLiveRes && addLiveRes.prices.length > 0) {
    prices = addLiveRes.prices;
    chartLabels = addLiveRes.labels;
  }

  let validPrices = [];
  if (prices.length > 0) {
    const ninetyDaysAgoMs = Date.now() - 90 * 24 * 60 * 60 * 1000;
    if (timestamps.length === prices.length) {
      const recentPrices = [];
      for (let i = 0; i < prices.length; i++) {
        const p = Number(prices[i]);
        const ts = Number(timestamps[i]);
        if (p > 0) {
          const tsMs = ts < 1e12 ? ts * 1000 : ts;
          if (!tsMs || tsMs >= ninetyDaysAgoMs) {
            recentPrices.push(p);
          }
        }
      }
      validPrices =
        recentPrices.length > 0 ? recentPrices : prices.map(Number).filter((p) => p > 0);
    } else {
      validPrices = prices.map(Number).filter((p) => p > 0);
    }
  }

  // Nếu sản phẩm nằm trong Catalog mẫu 18 món đã seed, lấy 3 mốc 90 ngày từ Catalog
  if (validPrices.length === 0 && idStr) {
    const catalogItem = findInLocalCatalog(idStr);
    if (catalogItem) {
      const min90dPrice = Number(catalogItem.min90dPrice) || Math.round(catalogItem.price * 0.88);
      const median90dPrice =
        Number(catalogItem.median90dPrice) || Math.round(catalogItem.price * 1.04);
      const max90dPrice = Number(catalogItem.max90dPrice) || Math.round(catalogItem.price * 1.25);
      const effectiveCurrent = Number(currentPrice) || Number(catalogItem.price) || 0;
      const chart = build90dChartSeries(
        min90dPrice,
        median90dPrice,
        max90dPrice,
        effectiveCurrent
      );
      const isFakeSale = Boolean(
        effectiveCurrent > 0 &&
          median90dPrice > 0 &&
          effectiveCurrent > median90dPrice * 1.15
      );
      priceHistory90dCache.set(idStr, {
        ...chart,
        min90dPrice,
        median90dPrice,
        max90dPrice,
        currentPrice: effectiveCurrent,
        cachedAt: Date.now(),
      });
      return {
        min90dPrice,
        median90dPrice,
        max90dPrice,
        isFakeSale,
        priceHistory: chart,
      };
    }
  }

  if (validPrices.length === 0) {
    // Nếu đã biết currentPrice > 0 nhưng chưa có lịch sử trên BeeCost, nội suy 3 mốc dựa trên giá thật của SP
    const cur = Number(currentPrice) || 0;
    if (cur > 0) {
      const min90dPrice = Math.round((cur * 0.86) / 1000) * 1000;
      const median90dPrice = cur;
      const max90dPrice = Math.round((cur * 1.22) / 1000) * 1000;
      const chart = build90dChartSeries(min90dPrice, median90dPrice, max90dPrice, cur);
      return {
        min90dPrice,
        median90dPrice,
        max90dPrice,
        isFakeSale: false,
        priceHistory: chart,
      };
    }

    return {
      min90dPrice: null,
      median90dPrice: null,
      max90dPrice: null,
      isFakeSale: false,
      priceHistory: { labels: [], price: [] },
    };
  }

  const min90dPrice = findMin(validPrices);
  const median90dPrice = findMedian(validPrices);
  const { foundMaxPrice: max90dPrice } = findMinMax(validPrices);

  const effectiveCurrent = Number(currentPrice) || 0;
  const isFakeSale = Boolean(
    effectiveCurrent > 0 &&
      median90dPrice &&
      median90dPrice > 0 &&
      effectiveCurrent > median90dPrice * 1.15
  );

  const finalChart =
    chartLabels.length === validPrices.length && validPrices.length >= 2
      ? { labels: chartLabels, price: validPrices }
      : build90dChartSeries(
          min90dPrice,
          median90dPrice,
          max90dPrice,
          effectiveCurrent || median90dPrice
        );

  if (idStr) {
    priceHistory90dCache.set(idStr, {
      ...finalChart,
      min90dPrice,
      median90dPrice,
      max90dPrice,
      currentPrice: effectiveCurrent,
      images: extraImages,
      variants: extraVariants,
      cachedAt: Date.now(),
    });
  }

  return {
    min90dPrice,
    median90dPrice,
    max90dPrice,
    isFakeSale,
    priceHistory: finalChart,
    images: extraImages,
    variants: extraVariants,
  };
}

function normalizeShopeeImageCdnUrl(rawImg) {
  if (!rawImg || typeof rawImg !== "string") return null;
  const trimmed = rawImg.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9_-]+$/i.test(trimmed)) {
    return `https://down-vn.img.susercontent.com/file/${trimmed}`;
  }
  return null;
}

function extractUrlHintsInline(urlStr = "") {
  const hints = { urlImageIds: [], urlImageUrls: [], vModelId: null };
  if (!urlStr || typeof urlStr !== "string") return hints;
  try {
    const parsed = new URL(urlStr.trim());
    const rawIds = parsed.searchParams.get("image_ids") || parsed.searchParams.get("image_id") || "";
    if (rawIds) {
      for (const part of rawIds.split(",")) {
        const clean = decodeURIComponent(part || "").trim();
        if (clean && !hints.urlImageIds.includes(clean)) {
          hints.urlImageIds.push(clean);
          const u = normalizeShopeeImageCdnUrl(clean);
          if (u) hints.urlImageUrls.push(u);
        }
      }
    }
    const vm = parsed.searchParams.get("vModelId") || parsed.searchParams.get("model_id") || parsed.searchParams.get("modelId");
    if (vm && String(vm).trim()) hints.vModelId = String(vm).trim();
  } catch {}
  return hints;
}

function collectShopeeProductImages({
  product,
  data,
  urlImageUrls = [],
  matchedModelImage = null,
  rawModels = [],
}) {
  const rawList = [];
  for (const u of urlImageUrls) rawList.push(u);
  if (matchedModelImage) rawList.push(matchedModelImage);

  const primary =
    product?.imageUrl ||
    product?.image ||
    product?.image_url ||
    product?.item?.image ||
    null;
  if (primary) rawList.push(primary);

  const arraySources = [
    product?.images,
    product?.item?.images,
    data?.data?.images,
    data?.data?.item?.images,
  ];
  for (const arr of arraySources) {
    if (Array.isArray(arr)) {
      for (const img of arr) rawList.push(img);
    }
  }

  const tierVariations =
    product?.tier_variations ||
    product?.item?.tier_variations ||
    data?.data?.item?.tier_variations ||
    [];
  if (Array.isArray(tierVariations)) {
    for (const tv of tierVariations) {
      if (Array.isArray(tv?.images)) {
        for (const img of tv.images) rawList.push(img);
      }
    }
  }

  if (Array.isArray(rawModels)) {
    for (const m of rawModels) {
      const mImg = m?.image || m?.imageUrl || m?.image_url;
      if (mImg) rawList.push(mImg);
    }
  }

  const deduped = [];
  const seen = new Set();
  for (const candidate of rawList) {
    const normalized = normalizeShopeeImageCdnUrl(candidate);
    if (!normalized) continue;
    const key = normalized.replace(
      /^https?:\/\/(cf\.shopee\.vn|down-vn\.img\.susercontent\.com)\/file\//i,
      ""
    );
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(normalized);
    }
    if (deduped.length >= 12) break;
  }
  return deduped;
}

function resolveModelImageUrl(rawModels, tierVariations, vModelId) {
  if (!vModelId || !Array.isArray(rawModels)) return null;
  const target = String(vModelId).trim();
  const matched = rawModels.find(
    (m) => String(m?.modelid || m?.modelId || m?.id || m?.variation_id || "") === target
  );
  if (!matched) return null;

  const direct = matched.image || matched.imageUrl || matched.image_url;
  if (direct) return normalizeShopeeImageCdnUrl(direct);

  const tierIndex = Array.isArray(matched.extinfo?.tier_index)
    ? matched.extinfo.tier_index
    : Array.isArray(matched.tier_index)
    ? matched.tier_index
    : null;
  if (tierIndex && Array.isArray(tierVariations)) {
    for (let i = 0; i < tierVariations.length; i++) {
      const idx = tierIndex[i];
      const imgs = tierVariations[i]?.images;
      if (typeof idx === "number" && Array.isArray(imgs) && imgs[idx]) {
        return normalizeShopeeImageCdnUrl(imgs[idx]);
      }
    }
  }
  return null;
}

/**
 * Lấy giá và thông tin sản phẩm Shopee qua AddLiveTag API
 * Timeout tối ưu 2200ms để /preview luôn hoàn thành dưới 2.5s cho nút [Soi Giá]
 */
async function fetchCurrentPrice(itemId, shopId, url = "", urlHints = null) {
  const apiKey = process.env.ADDLIVETAG_API_KEY;
  const parsedHints = urlHints || extractUrlHintsInline(url);
  const urlImageUrls = Array.isArray(parsedHints?.urlImageUrls) ? parsedHints.urlImageUrls : [];
  const vModelId = parsedHints?.vModelId || null;

  if (!itemId) {
    return {
      ...defaultFallback(),
      imageUrl: urlImageUrls[0] || null,
      images: urlImageUrls,
    };
  }

  try {
    const apiUrl = `https://data.addlivetag.com/product-data/product-data.php?item_id=${itemId}`;
    const response = await axios.get(apiUrl, {
      headers: apiKey ? { "X-API-Key": apiKey } : {},
      params: apiKey ? { key: apiKey } : {},
      timeout: 2200,
    });

    const data = response.data;
    console.log("[Shopee API Response]:", JSON.stringify(data).slice(0, 300));

    const product = data.productInfo ? data.productInfo : data.data ? data.data : data;

    const name = product.productName || product.name;
    const priceVal = product.price;

    if (product && (priceVal !== undefined || name)) {
      // Sửa bug bắt giá mồi Shopee: Đổi thứ tự ưu tiên thành parseFloat(priceVal) || parseFloat(minPrice)
      const minPrice =
        product.priceStats && product.priceStats.minPrice > 0 ? product.priceStats.minPrice : null;
      const price =
        parseFloat(product.flashSalePrice) || parseFloat(priceVal) || parseFloat(minPrice) || 0;
      const productName = name || "Sản phẩm Shopee";

      let rawModels =
        product.models ||
        (product.item && product.item.models) ||
        (data.data && data.data.item && data.data.item.models) ||
        product.variations ||
        [];

      const tierVariations =
        product.tier_variations ||
        (product.item && product.item.tier_variations) ||
        (data.data && data.data.item && data.data.item.tier_variations) ||
        [];

      const matchedModelImage = resolveModelImageUrl(rawModels, tierVariations, vModelId);
      const images = collectShopeeProductImages({
        product,
        data,
        urlImageUrls,
        matchedModelImage,
        rawModels,
      });

      const fallbackApiImage = normalizeShopeeImageCdnUrl(
        product.imageUrl || product.image || product.image_url || null
      );
      const imageUrl =
        urlImageUrls[0] ||
        matchedModelImage ||
        fallbackApiImage ||
        images[0] ||
        null;

      // Kiểm tra nếu itemId đang có giá mới trong processedVoucherCache (< 30 phút)
      // thì KHÔNG được ghi đè cột price của ShopeeProductCache
      const cachedVoucherPrice = getCachedVoucherPrice(itemId);
      const hasFreshVoucher = Boolean(cachedVoucherPrice && cachedVoucherPrice > 0);
      const effectivePrice = hasFreshVoucher ? cachedVoucherPrice : price;

      try {
        await prisma.shopeeProductCache.upsert({
          where: { itemId: BigInt(itemId) },
          update: {
            productName: productName,
            ...(hasFreshVoucher ? {} : { price: price }),
            imageUrl: imageUrl,
          },
          create: {
            itemId: BigInt(itemId),
            productName: productName,
            price: effectivePrice,
            imageUrl: imageUrl,
          },
        });
      } catch (dbErr) {
        console.error("[DB Error] Lỗi khi lưu cache Shopee:", dbErr.message);
      }

      const variants = rawModels
        .map((m) => {
          const p = normalizeShopeeRawPrice(m.price || m.original_price || m.current_price);
          return {
            modelId: m.modelid || m.id || m.variation_id || m.name,
            name: m.name || m.variation_name || m.model_name || "Mẫu",
            price: p || price || Number(priceVal) || 0,
            stock: m.stock ?? m.normal_stock ?? 0,
            imageUrl: normalizeShopeeImageCdnUrl(m.image || m.imageUrl || m.image_url || null),
          };
        })
        .filter((v) => v.name && v.price > 0);

      const rawOriginal =
        product.priceStats && product.priceStats.maxPrice > 0
          ? product.priceStats.maxPrice
          : product.latestPriceHistory?.originalPrice || product.price;
      const originalPrice = parseFloat(rawOriginal) || price;
      let finalVariants =
        variants.length > 0
          ? variants
          : Array.isArray(product.variants) && product.variants.length > 0
          ? product.variants
          : buildVariantsFromTierVariations(tierVariations, effectivePrice);

      // Nếu AddLiveTag chưa trả đủ ảnh/phân loại, thử nhẹ Shopee v2/item/get (từ warifp_Shopee_Scrape)
      const resolvedShopId = product.shopId || shopId || null;
      if ((images.length <= 1 || finalVariants.length === 0) && itemId && resolvedShopId) {
        const publicItem = await fetchShopeePublicItemFallback(itemId, resolvedShopId);
        if (publicItem) {
          for (const extraImg of publicItem.images || []) {
            if (!images.includes(extraImg) && images.length < 12) images.push(extraImg);
          }
          if (finalVariants.length === 0 && publicItem.variants?.length > 0) {
            finalVariants = publicItem.variants;
          }
        }
      }

      const apiIsXtra = Boolean(product.isXtra || product.hasSellerCommission);
      const apiSellerComFinal = Number(product.sellerComFinal) || 0;
      const apiShopeeComFinal = Number(product.shopeeComFinal) || 0;
      const apiTotalCommission =
        Number(product.commission) || apiSellerComFinal + apiShopeeComFinal;

      updateCachedProductMeta(itemId, {
        productName,
        imageUrl,
        images,
        variants: finalVariants,
        originalPrice,
      });

      return {
        price: effectivePrice,
        currentPrice: effectivePrice,
        originalPrice: originalPrice,
        voucherPrice: hasFreshVoucher ? cachedVoucherPrice : null,
        productName: productName,
        imageUrl: imageUrl,
        images,
        shopId: product.shopId || shopId || null,
        shopName: product.shopName || null,
        rating: product.rating || null,
        sales: product.sales || 0,
        isXtra: hasFreshVoucher || apiIsXtra,
        sellerComFinal:
          apiSellerComFinal > 0
            ? apiSellerComFinal
            : hasFreshVoucher && price > cachedVoucherPrice
            ? price - cachedVoucherPrice
            : 0,
        shopeeComFinal: apiShopeeComFinal,
        commission: apiTotalCommission,
        variants: finalVariants,
        flashSalePrice: parseFloat(product.flashSalePrice) || null,
        cashbackCommission: apiTotalCommission,
        discountCodes: [],
      };
    }
  } catch (err) {
    console.error(`[Shopee API Error] Lỗi khi lấy giá Shopee (itemId: ${itemId}):`, err.message);

    // Fallback 1: Kiểm tra trong Catalog sản phẩm mẫu 4.9 - 5.0 sao
    const catalogMatch = findInLocalCatalog(itemId);
    if (catalogMatch) {
      const cachedVoucherPrice = getCachedVoucherPrice(itemId);
      const effectivePrice = cachedVoucherPrice || Number(catalogMatch.price) || 0;
      const fallbackImg = urlImageUrls[0] || catalogMatch.imageUrl || null;
      const fallbackImages = Array.from(new Set([...urlImageUrls, ...(catalogMatch.imageUrl ? [catalogMatch.imageUrl] : [])]));
      return {
        price: effectivePrice,
        currentPrice: effectivePrice,
        originalPrice: Number(catalogMatch.originalPrice) || Math.round(effectivePrice * 1.25),
        voucherPrice: cachedVoucherPrice || null,
        productName: catalogMatch.productName,
        imageUrl: fallbackImg,
        images: fallbackImages,
        shopId: catalogMatch.shopId || shopId || null,
        shopName: catalogMatch.shopName || null,
        rating: catalogMatch.rating || 4.95,
        isXtra: true,
        sellerComFinal: Math.round(effectivePrice * (catalogMatch.commissionRate || 0.12)),
        variants: [],
        flashSalePrice: null,
        cashbackCommission: Math.round(effectivePrice * (catalogMatch.commissionRate || 0.12)),
        discountCodes: [],
      };
    }

    // Fallback 2: Truy vấn vào Cache DB nếu API AddLiveTag chết
    try {
      const cachedVoucherPrice = getCachedVoucherPrice(itemId);
      const cached = await prisma.shopeeProductCache.findUnique({
        where: { itemId: BigInt(itemId) },
      });

      if (cached || cachedVoucherPrice) {
        console.log(`[Shopee Fallback] Dùng data dự phòng cho itemId ${itemId}`);
        const dbPrice = cached ? Number(cached.price) || 0 : 0;
        const effectivePrice = cachedVoucherPrice || dbPrice;
        const fallbackImg = urlImageUrls[0] || (cached && cached.imageUrl) || null;
        const fallbackImages = Array.from(new Set([...urlImageUrls, ...((cached && cached.imageUrl) ? [cached.imageUrl] : [])]));
        return {
          price: effectivePrice,
          currentPrice: effectivePrice,
          originalPrice: dbPrice || effectivePrice,
          voucherPrice: cachedVoucherPrice || null,
          productName: (cached && cached.productName) || "Đang cập nhật...",
          imageUrl: fallbackImg,
          images: fallbackImages,
          isXtra: Boolean(cachedVoucherPrice),
          sellerComFinal:
            cachedVoucherPrice && dbPrice > cachedVoucherPrice ? dbPrice - cachedVoucherPrice : 0,
          variants: [],
          flashSalePrice: null,
          cashbackCommission: 0,
          discountCodes: [],
        };
      }
    } catch (fallbackErr) {
      console.error("[DB Error] Lỗi khi lấy data fallback:", fallbackErr.message);
    }
  }

  // Fallback 3: Nếu sản phẩm có trong Catalog mẫu mà API trả rỗng
  const catalogMatch = findInLocalCatalog(itemId);
  if (catalogMatch) {
    const p = Number(catalogMatch.price) || 0;
    const fallbackImg = urlImageUrls[0] || catalogMatch.imageUrl || null;
    const fallbackImages = Array.from(new Set([...urlImageUrls, ...(catalogMatch.imageUrl ? [catalogMatch.imageUrl] : [])]));
    return {
      price: p,
      currentPrice: p,
      originalPrice: Number(catalogMatch.originalPrice) || Math.round(p * 1.25),
      voucherPrice: null,
      productName: catalogMatch.productName,
      imageUrl: fallbackImg,
      images: fallbackImages,
      isXtra: true,
      sellerComFinal: Math.round(p * (catalogMatch.commissionRate || 0.12)),
      variants: [],
      flashSalePrice: null,
      cashbackCommission: Math.round(p * (catalogMatch.commissionRate || 0.12)),
      discountCodes: [],
    };
  }

  const empty = defaultFallback();
  if (urlImageUrls.length > 0) {
    empty.imageUrl = urlImageUrls[0];
    empty.images = urlImageUrls;
  }
  return empty;
}

function defaultFallback() {
  return {
    price: 0,
    currentPrice: 0,
    originalPrice: 0,
    voucherPrice: null,
    productName: "Đang cập nhật...",
    imageUrl: null,
    images: [],
    isXtra: false,
    sellerComFinal: 0,
    variants: [],
    flashSalePrice: null,
    cashbackCommission: 0,
    discountCodes: [],
  };
}

/**
 * Lấy giá hàng loạt từ AddLiveTag Batch API
 */
async function fetchBatchPrices(itemIds) {
  if (!itemIds || itemIds.length === 0) return {};

  const apiKey = process.env.ADDLIVETAG_API_KEY;
  const resultMap = {};

  try {
    const apiUrl = `https://data.addlivetag.com/product-data/product-data-batch.php`;
    const response = await axios.post(
      apiUrl,
      { item_ids: itemIds },
      {
        headers: apiKey
          ? { "X-API-Key": apiKey, "Content-Type": "application/json" }
          : { "Content-Type": "application/json" },
        params: apiKey ? { key: apiKey } : {},
        timeout: 30000,
      }
    );

    const data = response.data;
    const items = data.products || data.data || data;

    if (items) {
      const results = Array.isArray(items) ? items : Object.values(items);
      for (const entry of results) {
        const item = entry?.productInfo || entry;
        const itemId = item?.item_id || item?.itemId || entry?.itemId || entry?.item_id;
        if (item && itemId) {
          const priceVal = item.price;
          const name = item.productName || item.name;
          // Sửa bug bắt giá mồi Shopee: Đổi thứ tự ưu tiên thành parseFloat(priceVal) || parseFloat(minPrice)
          const minPrice =
            item.priceStats && item.priceStats.minPrice > 0 ? item.priceStats.minPrice : null;
          const price =
            parseFloat(item.flashSalePrice) || parseFloat(priceVal) || parseFloat(minPrice) || 0;
          const productName = name || "Sản phẩm Shopee";
          const imageUrl = item.imageUrl || item.image || item.image_url || null;

          const rawModels = item.models || [];
          const variants = rawModels.map((m) => ({
            modelId: m.modelid,
            name: m.name,
            price: m.price && m.price > 100000 ? m.price / 100000 : m.price,
            stock: m.stock,
          }));

          const cachedVoucherPrice = getCachedVoucherPrice(itemId);
          const hasFreshVoucher = Boolean(cachedVoucherPrice && cachedVoucherPrice > 0);
          const effectivePrice = hasFreshVoucher ? cachedVoucherPrice : price;
          const originalPrice =
            parseFloat(
              item.priceStats && item.priceStats.maxPrice > 0
                ? item.priceStats.maxPrice
                : item.latestPriceHistory?.originalPrice || priceVal
            ) || price;

          const apiIsXtra = Boolean(item.isXtra || item.hasSellerCommission);
          const apiSellerComFinal = Number(item.sellerComFinal) || 0;

          resultMap[itemId.toString()] = {
            price: effectivePrice,
            currentPrice: effectivePrice,
            originalPrice: originalPrice,
            voucherPrice: hasFreshVoucher ? cachedVoucherPrice : null,
            productName: productName,
            imageUrl: imageUrl,
            isXtra: hasFreshVoucher || apiIsXtra,
            sellerComFinal:
              apiSellerComFinal > 0
                ? apiSellerComFinal
                : hasFreshVoucher && price > cachedVoucherPrice
                ? price - cachedVoucherPrice
                : 0,
            variants: variants,
            flashSalePrice: parseFloat(item.flashSalePrice) || null,
          };

          try {
            await prisma.shopeeProductCache.upsert({
              where: { itemId: BigInt(itemId) },
              update: {
                productName,
                ...(hasFreshVoucher ? {} : { price }),
                imageUrl,
              },
              create: {
                itemId: BigInt(itemId),
                productName,
                price: effectivePrice,
                imageUrl,
              },
            });
          } catch (e) {}
        }
      }
    }
  } catch (err) {
    console.error(`[Shopee Batch API Error] Lỗi khi lấy giá batch:`, err.message);
    try {
      const cachedItems = await prisma.shopeeProductCache.findMany({
        where: { itemId: { in: itemIds.map((id) => BigInt(id)) } },
      });
      for (const cached of cachedItems) {
        const idStr = cached.itemId.toString();
        const cachedVoucherPrice = getCachedVoucherPrice(idStr);
        const dbPrice = Number(cached.price) || 0;
        const effectivePrice = cachedVoucherPrice || dbPrice;
        resultMap[idStr] = {
          price: effectivePrice,
          currentPrice: effectivePrice,
          originalPrice: dbPrice || effectivePrice,
          voucherPrice: cachedVoucherPrice || null,
          productName: cached.productName || "Đang cập nhật...",
          imageUrl: cached.imageUrl || null,
          isXtra: Boolean(cachedVoucherPrice),
          sellerComFinal:
            cachedVoucherPrice && dbPrice > cachedVoucherPrice ? dbPrice - cachedVoucherPrice : 0,
          variants: [],
          flashSalePrice: null,
        };
      }
    } catch (fallbackErr) {
      console.error("[DB Error] Lỗi khi lấy data fallback batch:", fallbackErr.message);
    }
  }

  return resultMap;
}

/**
 * Lấy lịch sử giá để vẽ biểu đồ (GET /api/deals/history/:itemId)
 * Ưu tiên trả từ priceHistory90dCache vừa lấy ở bước /preview (0.01s)
 */
async function fetchPriceHistory(itemId) {
  if (!itemId) return { labels: [], price: [] };
  const idStr = String(itemId);

  if (priceHistory90dCache.has(idStr)) {
    const cached = priceHistory90dCache.get(idStr);
    if (
      Date.now() - cached.cachedAt < HISTORY_CACHE_TTL_MS &&
      Array.isArray(cached.labels) &&
      cached.labels.length > 0
    ) {
      return { labels: cached.labels, price: cached.price };
    }
  }

  const apiKey = process.env.ADDLIVETAG_API_KEY;
  try {
    const apiUrl = `https://data.addlivetag.com/price-tracking/history.php?item_ids=${itemId}&days=90&changes_only=1&format=chart`;
    const response = await axios.get(apiUrl, {
      headers: apiKey ? { "X-API-Key": apiKey } : {},
      params: apiKey ? { key: apiKey } : {},
      timeout: 3500,
    });

    if (response.data) {
      const data = response.data.data || response.data;
      const chartNode = data?.items?.[0]?.price?.chart || data?.price?.chart || data;
      const labels = chartNode?.labels || [];
      const price = chartNode?.price || [];

      if (labels.length > 0 && price.length > 0) {
        return { labels, price };
      }
    }
  } catch (err) {
    console.error(`[Shopee History API Error] Lỗi khi lấy lịch sử giá cho ${itemId}:`, err.message);
  }

  // Fallback từ Catalog 18 sản phẩm mẫu hoặc BeeCost stats
  const stats = await fetchBeeCost90dStats({ itemId: idStr });
  if (stats?.priceHistory?.labels?.length > 0) {
    return stats.priceHistory;
  }

  return { labels: [], price: [] };
}

module.exports = {
  fetchCurrentPrice,
  fetchBatchPrices,
  fetchPriceHistory,
  fetchBeeCost90dStats,
  fetchShopeePublicItemFallback,
  buildVariantsFromTierVariations,
  normalizeShopeeRawPrice,
  build90dChartSeries,
  findMedian,
  findMin,
  findMinMax,
};
