const axios = require("axios");
const prisma = require("../config/prisma");
const { getCachedVoucherPrice, updateCachedProductMeta } = require("../routes/worker.routes");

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
 * Gọi thẳng API gốc của BeeCost (apiv3.beecost.vn) lấy lịch sử giá 90 ngày
 * Port từ Source_mẫu: KhoiCanDev/beecost-firefox-extension (popup.svelte)
 * Có fallback sang AddLiveTag price-tracking/history.php nếu BeeCost chưa có sản phẩm.
 */
async function fetchBeeCost90dStats({ productUrl, itemId, shopId, currentPrice = 0 } = {}) {
  let prices = [];
  let timestamps = [];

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

  // 1. Thử gọi trực tiếp apiv3.beecost.vn theo quy trình 2 bước của KhoiCanDev/beecost-firefox-extension
  if (cleanUrl) {
    try {
      const searchUrl = `https://apiv3.beecost.vn/search/product?product_url=${encodeURIComponent(
        cleanUrl
      )}`;
      const searchRes = await axios.get(searchUrl, {
        headers: beecostHeaders,
        timeout: 4000,
      });

      const productBase = searchRes.data?.data?.product_base;
      const productId =
        productBase?.product_base_id ||
        (itemId && shopId ? `1__${itemId}__${shopId}` : null);
      const productPrice = productBase?.price || currentPrice || 0;

      if (productId) {
        const historyUrl = `https://apiv3.beecost.vn/product/history_price?product_base_id=${encodeURIComponent(
          productId
        )}&price_current=${encodeURIComponent(productPrice)}`;
        const historyRes = await axios.get(historyUrl, {
          headers: beecostHeaders,
          timeout: 4000,
        });

        const itemHistory = historyRes.data?.data?.product_history_data?.item_history;
        if (itemHistory && Array.isArray(itemHistory.price) && itemHistory.price.length > 0) {
          prices = itemHistory.price;
          timestamps = Array.isArray(itemHistory.price_ts) ? itemHistory.price_ts : [];
        }
      }
    } catch (beecostErr) {
      // Nếu bước 1 search/product lỗi nhưng có itemId + shopId, thử gọi thẳng history_price với 1__{itemId}__{shopId}
      if (itemId && shopId && prices.length === 0) {
        try {
          const fallbackBaseId = `1__${itemId}__${shopId}`;
          const historyUrl = `https://apiv3.beecost.vn/product/history_price?product_base_id=${encodeURIComponent(
            fallbackBaseId
          )}&price_current=${encodeURIComponent(currentPrice || 0)}`;
          const historyRes = await axios.get(historyUrl, {
            headers: beecostHeaders,
            timeout: 3500,
          });
          const itemHistory = historyRes.data?.data?.product_history_data?.item_history;
          if (itemHistory && Array.isArray(itemHistory.price) && itemHistory.price.length > 0) {
            prices = itemHistory.price;
            timestamps = Array.isArray(itemHistory.price_ts) ? itemHistory.price_ts : [];
          }
        } catch (e) {}
      }
    }
  }

  // 2. Fallback sang kho lịch sử giá 90 ngày của AddLiveTag (Source_mẫu bcat95/shopee-aff) nếu BeeCost không có data
  if (prices.length === 0 && itemId) {
    try {
      const historyData = await fetchPriceHistory(itemId);
      if (historyData && Array.isArray(historyData.price) && historyData.price.length > 0) {
        prices = historyData.price;
      }
    } catch (e) {}
  }

  // Lọc các mức giá hợp lệ (> 0) trong 90 ngày gần nhất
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
      validPrices = recentPrices.length > 0 ? recentPrices : prices.map(Number).filter((p) => p > 0);
    } else {
      validPrices = prices.map(Number).filter((p) => p > 0);
    }
  }

  if (validPrices.length === 0) {
    return {
      min90dPrice: null,
      median90dPrice: null,
      max90dPrice: null,
      isFakeSale: false,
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

  return {
    min90dPrice,
    median90dPrice,
    max90dPrice,
    isFakeSale,
  };
}

/**
 * Lấy giá và thông tin sản phẩm Shopee qua AddLiveTag API
 * @param {string|number} itemId 
 * @param {string|number} shopId 
 * @param {string} url 
 * @returns 
 */
async function fetchCurrentPrice(itemId, shopId, url = "") {
  const apiKey = process.env.ADDLIVETAG_API_KEY;

  if (!itemId) {
    return defaultFallback();
  }

  try {
    const apiUrl = `https://data.addlivetag.com/product-data/product-data.php?item_id=${itemId}`;
    const response = await axios.get(apiUrl, {
      headers: apiKey ? { "X-API-Key": apiKey } : {},
      params: apiKey ? { key: apiKey } : {}, // Gửi kèm query string dự phòng
      timeout: 15000,
    });

    const data = response.data;
    console.log("[Shopee API Response]:", JSON.stringify(data).slice(0, 300));

    // Nếu API trả về object có productInfo, data, hoặc trả trực tiếp
    const product = data.productInfo ? data.productInfo : data.data ? data.data : data;

    // API có thể trả về trường 'name' hoặc 'productName'
    const name = product.productName || product.name;
    const priceVal = product.price;

    if (product && (priceVal !== undefined || name)) {
      // Sửa bug bắt giá mồi Shopee: Đổi thứ tự ưu tiên thành parseFloat(priceVal) || parseFloat(minPrice)
      const minPrice =
        product.priceStats && product.priceStats.minPrice > 0 ? product.priceStats.minPrice : null;
      const price =
        parseFloat(product.flashSalePrice) || parseFloat(priceVal) || parseFloat(minPrice) || 0;
      const productName = name || "Sản phẩm Shopee";
      const imageUrl = product.imageUrl || product.image || product.image_url || null;

      // Kiểm tra nếu itemId đang có giá mới trong processedVoucherCache (< 30 phút)
      // thì KHÔNG được ghi đè cột price của ShopeeProductCache
      const cachedVoucherPrice = getCachedVoucherPrice(itemId);
      const hasFreshVoucher = Boolean(cachedVoucherPrice && cachedVoucherPrice > 0);
      const effectivePrice = hasFreshVoucher ? cachedVoucherPrice : price;

      // Lưu/Cập nhật bản ghi cache vào DB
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

      let rawModels =
        product.models ||
        (product.item && product.item.models) ||
        (data.data && data.data.item && data.data.item.models) ||
        product.variations ||
        [];

      const variants = rawModels
        .map((m) => {
          let p = m.price || m.original_price || m.current_price;
          if (p && p > 100000) p = p / 100000;
          return {
            modelId: m.modelid || m.id || m.variation_id || m.name,
            name: m.name || m.variation_name || m.model_name || "Mẫu",
            price: p || priceVal,
            stock: m.stock || m.normal_stock || 0,
          };
        })
        .filter((v) => v.name && v.price > 0);

      const rawOriginal =
        product.priceStats && product.priceStats.maxPrice > 0
          ? product.priceStats.maxPrice
          : product.latestPriceHistory?.originalPrice || product.price;
      const originalPrice = parseFloat(rawOriginal) || price;
      const finalVariants =
        variants.length > 0 ? variants : product.variants || product.tier_variations || [];

      // Bóc dữ liệu Hoa hồng Xtra từ bcat95/shopee-aff (product-data-api.md)
      const apiIsXtra = Boolean(product.isXtra || product.hasSellerCommission);
      const apiSellerComFinal = Number(product.sellerComFinal) || 0;
      const apiShopeeComFinal = Number(product.shopeeComFinal) || 0;
      const apiTotalCommission =
        Number(product.commission) || apiSellerComFinal + apiShopeeComFinal;

      updateCachedProductMeta(itemId, {
        productName,
        imageUrl,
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

    // CƠ CHẾ FALLBACK: Truy vấn vào Cache DB nếu API AddLiveTag chết
    try {
      const cachedVoucherPrice = getCachedVoucherPrice(itemId);
      const cached = await prisma.shopeeProductCache.findUnique({
        where: { itemId: BigInt(itemId) },
      });

      if (cached || cachedVoucherPrice) {
        console.log(`[Shopee Fallback] Dùng data dự phòng cho itemId ${itemId}`);
        const dbPrice = cached ? Number(cached.price) || 0 : 0;
        const effectivePrice = cachedVoucherPrice || dbPrice;
        return {
          price: effectivePrice,
          currentPrice: effectivePrice,
          originalPrice: dbPrice || effectivePrice,
          voucherPrice: cachedVoucherPrice || null,
          productName: (cached && cached.productName) || "Đang cập nhật...",
          imageUrl: (cached && cached.imageUrl) || null,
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

  return defaultFallback();
}

function defaultFallback() {
  return {
    price: 0,
    currentPrice: 0,
    originalPrice: 0,
    voucherPrice: null,
    productName: "Đang cập nhật...",
    imageUrl: null,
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
 * @param {Array<string|number>} itemIds 
 * @returns {Promise<Object>} Map { itemId: productData }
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
      // API có thể trả về mảng hoặc object key-value, xử lý cả 2
      const results = Array.isArray(items) ? items : Object.values(items);
      for (const entry of results) {
        const item = entry?.productInfo || entry;
        // Có thể API dùng 'item_id' hoặc 'itemId'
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

          // Kiểm tra nếu itemId đang có giá mới trong processedVoucherCache (< 30 phút)
          // thì KHÔNG ghi đè cột price của ShopeeProductCache và lấy voucherPrice trả về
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

          // Upsert db (không ghi đè price nếu đang có giá mới trong processedVoucherCache < 30 phút)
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
    // CƠ CHẾ FALLBACK: Truy vấn vào Cache DB cho danh sách itemIds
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
 * Lấy lịch sử giá để vẽ biểu đồ (từ data.addlivetag.com/price-tracking/history.php)
 * @param {string|number} itemId 
 * @returns {Promise<Object>} { labels: [], price: [] }
 */
async function fetchPriceHistory(itemId) {
  const apiKey = process.env.ADDLIVETAG_API_KEY;
  if (!itemId) return { labels: [], price: [] };

  try {
    const apiUrl = `https://data.addlivetag.com/price-tracking/history.php?item_ids=${itemId}&days=90&changes_only=1&format=chart`;
    const response = await axios.get(apiUrl, {
      headers: apiKey ? { "X-API-Key": apiKey } : {},
      params: apiKey ? { key: apiKey } : {},
      timeout: 10000,
    });

    if (response.data) {
      const data = response.data.data || response.data;
      // Hỗ trợ cả cấu trúc items[0].price.chart (theo docs/price-history-api.md) và cấu trúc phẳng
      const chartNode =
        data?.items?.[0]?.price?.chart ||
        data?.price?.chart ||
        data;
      const labels = chartNode?.labels || [];
      const price = chartNode?.price || [];

      if (labels.length > 0 && price.length > 0) {
        return { labels, price };
      }
    }
  } catch (err) {
    console.error(`[Shopee History API Error] Lỗi khi lấy lịch sử giá cho ${itemId}:`, err.message);
  }
  return { labels: [], price: [] };
}

module.exports = {
  fetchCurrentPrice,
  fetchBatchPrices,
  fetchPriceHistory,
  fetchBeeCost90dStats,
  findMedian,
  findMin,
  findMinMax,
};
