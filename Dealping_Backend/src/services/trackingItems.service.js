const crypto = require("crypto");
const prisma = require("../config/prisma");
const ApiError = require("../utils/ApiError");
const { parseProductLink, extractProductNameFromUrl } = require("./linkParser.service");
const shopeePriceService = require("./shopeePriceService");
const tiktokPriceService = require("./tiktokPriceService");
const lazadaPriceService = require("./lazadaPriceService");
const cashbackService = require("./cashback.service");
const {
  enqueueShopeeTask,
  requestWorkerLivePrice,
  getCachedVoucherPrice,
  getCachedVoucherData,
  updateCachedProductMeta,
  isItemPendingOrInFlight,
} = require("../routes/worker.routes");

/**
 * unlockedSlot2 = false -> tối đa 1 item
 * unlockedSlot2 = true  -> tối đa 2 item (hard cap theo yêu cầu)
 */
function getMaxSlots(user) {
  return user.unlockedSlot2 ? 2 : 1;
}

async function createTrackingItem({
  userId,
  shopeeUrl, // frontend vẫn gửi shopeeUrl hoặc productUrl
  productUrl,
  targetPrice,
  variantName,
  selectedModelId,
  productName: inputProductName,
  originalPrice: inputOriginalPrice,
  imageUrl: inputImageUrl,
}) {
  const finalUrl = shopeeUrl || productUrl;
  if (!userId || !finalUrl || targetPrice === undefined) {
    throw new ApiError(400, "Thiếu userId, productUrl hoặc targetPrice");
  }

  let user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        id: userId,
        email: `guest_${userId.substring(0, 8)}@dealping.com`,
      },
    });
  }

  const currentCount = await prisma.trackingItem.count({ where: { userId } });

  if (currentCount >= 3) {
    const oldestItem = await prisma.trackingItem.findFirst({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });
    if (oldestItem) {
      await prisma.trackingItem.delete({ where: { id: oldestItem.id } });
    }
  }

  const { platform, itemId, shopId, resolvedUrl } = await parseProductLink(finalUrl);

  const existingWhere = itemId
    ? { userId, itemId: BigInt(itemId) }
    : { userId, productUrl: resolvedUrl };

  const existing = await prisma.trackingItem.findFirst({
    where: existingWhere,
  });

  if (existing) {
    const updateData = { targetPrice, variantName, lastCheckedAt: new Date() };
    if (inputImageUrl) {
      updateData.imageUrl = inputImageUrl;
    }
    const updated = await prisma.trackingItem.update({
      where: { id: existing.id },
      data: updateData,
    });
    return serializeItem(updated);
  }

  const trackingId = crypto.randomUUID();
  let currentPrice = inputOriginalPrice || null;
  let productName = inputProductName?.trim() || null;

  // Hỗ trợ tự động tạo link Hoàn Tiền đa sàn (Shopee Sub-ID Xtra + TikTok Shop AccessTrade CPS 20% + Lazada)
  const affiliateUrl = cashbackService.attachMultiPlatformSubIds(
    resolvedUrl || finalUrl,
    userId,
    trackingId
  );

  let imageUrl = inputImageUrl || null;
  let voucherPrice = null;
  let variants = [];

  try {
    if (platform === "SHOPEE") {
      if (itemId) {
        enqueueShopeeTask(itemId, resolvedUrl || finalUrl);
      }
      const priceInfo = await shopeePriceService.fetchCurrentPrice(itemId, shopId, resolvedUrl);
      if (!currentPrice && priceInfo.price > 0) currentPrice = priceInfo.price;
      if (!productName) productName = priceInfo.productName;
      if (priceInfo.imageUrl) {
        imageUrl = urlImageUrls[0] || priceInfo.imageUrl;
        images = mergeImagesList(images, priceInfo.images, priceInfo.imageUrl);
      }
      variants = priceInfo.variants || [];
      // Use actual voucher/commission data from API only — no guessing
      if (priceInfo.isXtra && Number(priceInfo.sellerComFinal) > 0) {
        const voucherDiscount = Math.floor(Number(priceInfo.sellerComFinal) / 10000) * 10000;
        voucherPrice = voucherDiscount > 0 ? Number(priceInfo.price) - voucherDiscount : null;
      }
      // Ưu tiên giá sau voucher từ máy trạm (Worker Extension DOM) nếu có trong RAM Cache (< 30 phút).
      // Đã xóa đoạn lấy dbCache.price cũ đè vào workerVoucher để trị dứt điểm bug bắt giá mồi cũ.
      const workerVoucher = getCachedVoucherPrice(itemId);
      if (workerVoucher && workerVoucher > 0) {
        voucherPrice = workerVoucher;
        currentPrice = workerVoucher;
      }
    } else if (platform === "TIKTOK") {
      const priceInfo = await tiktokPriceService.fetchCurrentPrice(resolvedUrl || finalUrl, itemId, finalUrl);
      if (!currentPrice && priceInfo.price > 0) currentPrice = priceInfo.price;
      if (!productName) productName = priceInfo.productName;
      if (priceInfo.imageUrl) imageUrl = priceInfo.imageUrl;
    } else if (platform === "LAZADA") {
      const priceInfo = await lazadaPriceService.fetchCurrentPrice(resolvedUrl);
      if (!currentPrice && priceInfo.price > 0) currentPrice = priceInfo.price;
      if (!productName) productName = priceInfo.productName;
      if (priceInfo.imageUrl) imageUrl = priceInfo.imageUrl;
    }
  } catch (err) {
    console.error("Error fetching price in create:", err.message);
  }

  if (!productName || productName === "Không thể lấy tên sản phẩm") {
    productName = extractProductNameFromUrl(resolvedUrl) || "Sản phẩm theo dõi";
  }

  const item = await prisma.trackingItem.create({
    data: {
      id: trackingId,
      userId,
      productName,
      itemId: itemId ? BigInt(itemId) : null,
      shopId: shopId ? BigInt(shopId) : null,
      originalPrice: currentPrice,
      targetPrice,
      productUrl: resolvedUrl,
      imageUrl: imageUrl,
      platform: platform || "SHOPEE",
      affiliateUrl: affiliateUrl,
      status: "TRACKING",
      variantName,
      selectedModelId: selectedModelId ? BigInt(selectedModelId) : null,
      lastCheckedAt: new Date(),
    },
  });

  const serialized = serializeItem(item);
  serialized.imageUrl = imageUrl;
  serialized.voucherPrice = voucherPrice;
  serialized.affiliateUrl = affiliateUrl;
  return serialized;
}

async function listTrackingItems(userId) {
  if (!userId) throw new ApiError(400, "Thiếu userId");
  const items = await prisma.trackingItem.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return items.map(serializeItem);
}

async function deleteTrackingItem(id, userId) {
  const item = await prisma.trackingItem.findUnique({ where: { id } });
  if (!item || item.userId !== userId) {
    throw new ApiError(404, "Không tìm thấy item để xoá");
  }
  await prisma.trackingItem.delete({ where: { id } });
}

function formatTimeAgo(date) {
  if (!date) return "Vừa xong";
  const now = new Date();
  const past = new Date(date);
  const diffMs = now.getTime() - past.getTime();

  if (isNaN(diffMs) || diffMs < 30 * 1000) {
    return "Vừa xong";
  }
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffMin < 1) return "Vừa xong";
  if (diffMin < 60) return `${diffMin} phút trước`;
  if (diffHour < 24) return `${diffHour} giờ trước`;
  if (diffDay < 30) return `${diffDay} ngày trước`;
  return `${Math.floor(diffDay / 30)} tháng trước`;
}

function serializeItem(item) {
  const lastCheckedAtDate = item.lastCheckedAt || item.createdAt || new Date();
  const lastCheckedAgo = formatTimeAgo(lastCheckedAtDate);

  let displayStatus = "monitoring";
  let statusLabel = "Đang rình giá";
  let advice = "Giá vẫn neo cao, khuyên chưa nên mua vội";

  if (item.status === "TARGET_HIT") {
    displayStatus = "target_hit";
    statusLabel = "Đã sập giá";
    advice = "Giá đã chạm đáy mục tiêu, nên mua ngay kẻo lỡ!";
  } else if (item.status === "PAUSED") {
    displayStatus = "paused";
    statusLabel = "Tạm dừng";
    advice = "Đang tạm dừng theo dõi sản phẩm này";
  }

  return {
    ...item,
    itemId: item.itemId?.toString() ?? null,
    shopId: item.shopId?.toString() ?? null,
    selectedModelId: item.selectedModelId?.toString() ?? null,
    rawStatus: item.status,
    status: displayStatus,
    statusLabel,
    statusText: statusLabel,
    advice,
    recommendation: advice,
    lastCheckedAt: lastCheckedAtDate instanceof Date ? lastCheckedAtDate.toISOString() : new Date(lastCheckedAtDate).toISOString(),
    lastCheckedAgo,
    lastCheckedText: lastCheckedAgo,
  };
}

async function getTrackingItemHistory(id) {
  const item = await prisma.trackingItem.findUnique({ where: { id } });
  if (!item) {
    throw new ApiError(404, "Không tìm thấy item");
  }

  const history = await prisma.priceHistory.findMany({
    where: { trackingItemId: id },
    orderBy: { timestamp: "desc" },
  });

  return history;
}

async function getTrackingItemChartHistory(id) {
  const item = await prisma.trackingItem.findUnique({ where: { id } });
  if (!item) {
    throw new ApiError(404, "Không tìm thấy item");
  }

  if (item.platform === "SHOPEE" && item.itemId) {
    return await shopeePriceService.fetchPriceHistory(item.itemId.toString());
  }

  return { labels: [], price: [] };
}

async function listBatchTrackingItems(userId) {
  if (!userId) throw new ApiError(400, "Thiếu userId");

  const items = await prisma.trackingItem.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });

  if (items.length === 0) return [];

  const shopeeItemIds = items
    .filter((item) => item.platform === "SHOPEE" && item.itemId)
    .map((item) => item.itemId.toString());

  let batchPrices = {};
  if (shopeeItemIds.length > 0) {
    batchPrices = await shopeePriceService.fetchBatchPrices(shopeeItemIds);
  }

  return items.map((item) => {
    const serialized = serializeItem(item);

    if (item.platform === "SHOPEE" && item.itemId) {
      const cachedVoucher = getCachedVoucherPrice(item.itemId);
      if (cachedVoucher) {
        serialized.voucherPrice = cachedVoucher;
      }
      const liveData = batchPrices[item.itemId.toString()];
      if (liveData) {
        let livePrice = liveData.price;

        if (item.selectedModelId && liveData.variants && liveData.variants.length > 0) {
          const selectedVariant = liveData.variants.find(
            (v) => v.modelId && v.modelId.toString() === item.selectedModelId.toString()
          );
          if (selectedVariant && selectedVariant.price > 0) {
            livePrice = selectedVariant.price;
          }
        }

        serialized.livePrice = cachedVoucher || livePrice;
        serialized.liveProductName = liveData.productName;
        serialized.liveImageUrl = liveData.imageUrl;
        serialized.lastCheckedAt = new Date().toISOString();
        serialized.lastCheckedAgo = "Vừa xong";
        serialized.lastCheckedText = "Vừa xong";

        prisma.trackingItem
          .update({
            where: { id: item.id },
            data: { lastCheckedAt: new Date() },
          })
          .catch(() => {});
      }
    }

    return serialized;
  });
}

/**
 * POST /api/tracking-items/preview
 * Tối ưu cho nút [Soi Giá] V7 của Kiệt:
 * - Luôn trả về dưới 2-2.5 giây
 * - Đầy đủ 3 mốc giá 90 ngày (min90dPrice, median90dPrice, max90dPrice) + priceHistory { labels, price }
 * - Cờ cảnh báo sale ảo isFakeSale (true nếu giá hiện tại > median90dPrice trên 15%)
 * - Link Affiliate đa sàn (Shopee Sub-ID + TikTok Shop AccessTrade CPS 20%) & ước tính hoàn tiền cashbackAmount
 */
async function previewTrackingItem(urlParams, options = {}) {
  const finalUrl = urlParams;
  if (!finalUrl) throw new ApiError(400, "Thiếu đường dẫn sản phẩm");

  const {
    platform,
    itemId,
    shopId,
    resolvedUrl,
    urlImageIds = [],
    urlImageUrls = [],
    vModelId = null,
  } = await parseProductLink(finalUrl);

  let productName = null;
  let currentPrice = null;
  let imageUrl = urlImageUrls[0] || null;
  let images = [...urlImageUrls];
  let voucherPrice = null;
  let voucherPending = false;
  let variants = [];
  let isXtra = false;
  let sellerComFinal = 0;

  const mergeImagesList = (...sources) => {
    const out = [];
    const seen = new Set();
    for (const src of sources) {
      const arr = Array.isArray(src) ? src : src ? [src] : [];
      for (const item of arr) {
        if (typeof item !== "string" || !item.trim()) continue;
        const clean = item.trim();
        const key = clean.replace(/^https?:\/\/(cf\.shopee\.vn|down-vn\.img\.susercontent\.com)\/file\//i, "");
        if (!seen.has(key)) {
          seen.add(key);
          out.push(clean);
        }
      }
    }
    return out;
  };

  const previewUserId = options.userId || "preview_user";
  const previewTrackingId = itemId ? `soi_${itemId}` : `soi_${Date.now()}`;
  const affiliateUrl = cashbackService.attachMultiPlatformSubIds(
    resolvedUrl || finalUrl,
    previewUserId,
    previewTrackingId
  );

  let originalPrice = null;
  let min90dPrice = null;
  let median90dPrice = null;
  let max90dPrice = null;
  let isFakeSale = false;
  let priceHistory = { labels: [], price: [] };

  // 1. Ngay khi tách được itemId và resolvedUrl: kiểm tra ngay getCachedVoucherPrice(itemId).
  // Nếu đã có sẵn trong Cache (< 30 phút) -> Trả kết quả ngay lập tức trong 0.05s!
  if (platform === "SHOPEE" && itemId) {
    const cachedVoucherPrice = getCachedVoucherPrice(itemId);
    if (cachedVoucherPrice && cachedVoucherPrice > 0) {
      const cachedData = getCachedVoucherData(itemId) || {};
      const detectedPrice = Number(cachedVoucherPrice);
      const cachedName =
        cachedData.productName &&
        cachedData.productName !== "Không thể lấy tên sản phẩm" &&
        cachedData.productName !== "Đang cập nhật..."
          ? cachedData.productName
          : extractProductNameFromUrl(resolvedUrl) || "Sản phẩm theo dõi";
      const cachedOriginalPrice =
        cachedData.originalStrikePrice && Number(cachedData.originalStrikePrice) > detectedPrice
          ? Number(cachedData.originalStrikePrice)
          : Math.max(Number(cachedData.originalPrice || 0), Math.round(detectedPrice * 1.15));

      min90dPrice = cachedData.min90dPrice ?? null;
      median90dPrice = cachedData.median90dPrice ?? null;
      max90dPrice = cachedData.max90dPrice ?? null;

      if (median90dPrice === null) {
        try {
          const stats90d = await shopeePriceService.fetchBeeCost90dStats({
            productUrl: resolvedUrl || finalUrl,
            itemId,
            shopId,
            currentPrice: detectedPrice,
          });
          min90dPrice = stats90d.min90dPrice;
          median90dPrice = stats90d.median90dPrice;
          max90dPrice = stats90d.max90dPrice;
          if (stats90d.priceHistory?.labels?.length) {
            priceHistory = stats90d.priceHistory;
          }
          updateCachedProductMeta(itemId, { min90dPrice, median90dPrice, max90dPrice });
        } catch (e) {}
      } else {
        priceHistory = shopeePriceService.build90dChartSeries(
          min90dPrice,
          median90dPrice,
          max90dPrice,
          detectedPrice
        );
      }

      isFakeSale = Boolean(
        detectedPrice > 0 &&
          median90dPrice &&
          median90dPrice > 0 &&
          detectedPrice > median90dPrice * 1.15
      );

      const cashbackAmount = Math.round(detectedPrice * 0.05);

      const resolvedCacheImages = mergeImagesList(urlImageUrls, cachedData.images, cachedData.imageUrl);
      const resolvedCachePrimaryImage =
        urlImageUrls[0] || cachedData.imageUrl || resolvedCacheImages[0] || null;

      return {
        productName: cachedName,
        currentPrice: detectedPrice,
        originalPrice: cachedOriginalPrice,
        price: detectedPrice,
        resolvedUrl,
        platform,
        variants: cachedData.variants || [],
        imageUrl: resolvedCachePrimaryImage,
        images: resolvedCacheImages,
        voucherPrice: detectedPrice,
        voucherPending: false,
        affiliateUrl,
        itemId: itemId.toString(),
        min90dPrice,
        median90dPrice,
        max90dPrice,
        isFakeSale,
        cashbackAmount,
        estimatedCashback: cashbackAmount,
        cashbackRatePercent: 5,
        priceHistory,
      };
    }
  }

  try {
    if (platform === "SHOPEE") {
      // 2. Nếu chưa có trong Cache -> Lập tức gọi SONG SONG (Promise.all) với timeout < 1.8s - 2.2s
      const [workerData, priceInfo, beecostStats] = await Promise.all([
        itemId
          ? requestWorkerLivePrice(itemId, resolvedUrl || finalUrl, 1800)
          : Promise.resolve(null),
        shopeePriceService.fetchCurrentPrice(itemId, shopId, resolvedUrl, {
          urlImageIds,
          urlImageUrls,
          vModelId,
        }),
        shopeePriceService
          .fetchBeeCost90dStats({
            productUrl: resolvedUrl || finalUrl,
            itemId,
            shopId,
          })
          .catch(() => ({
            min90dPrice: null,
            median90dPrice: null,
            max90dPrice: null,
            isFakeSale: false,
            priceHistory: { labels: [], price: [] },
          })),
      ]);

      if (beecostStats) {
        min90dPrice = beecostStats.min90dPrice;
        median90dPrice = beecostStats.median90dPrice;
        max90dPrice = beecostStats.max90dPrice;
        if (beecostStats.priceHistory?.labels?.length) {
          priceHistory = beecostStats.priceHistory;
        }
        if (Array.isArray(beecostStats.images) && beecostStats.images.length > 0) {
          images = mergeImagesList(images, beecostStats.images);
        }
        if (Array.isArray(beecostStats.variants) && beecostStats.variants.length > 0) {
          variants = beecostStats.variants;
        }
      }

      if (priceInfo) {
        currentPrice = priceInfo.price;
        originalPrice = priceInfo.originalPrice || currentPrice;
        productName = priceInfo.productName;
        images = mergeImagesList(urlImageUrls, priceInfo.images, beecostStats?.images, priceInfo.imageUrl);
        imageUrl = urlImageUrls[0] || priceInfo.imageUrl || images[0] || null;
        if (Array.isArray(priceInfo.variants) && priceInfo.variants.length > 0) {
          variants = priceInfo.variants;
        } else if (Array.isArray(beecostStats?.variants) && beecostStats.variants.length > 0) {
          variants = beecostStats.variants.map((v) => ({
            ...v,
            price: Number(v.price) > 0 ? v.price : currentPrice,
          }));
        } else {
          variants = [];
        }
        isXtra = Boolean(priceInfo.isXtra);
        sellerComFinal = Number(priceInfo.sellerComFinal) || 0;

        if (itemId) {
          updateCachedProductMeta(itemId, {
            productName: priceInfo.productName,
            imageUrl,
            images,
            variants,
            originalPrice: priceInfo.originalPrice || priceInfo.price || 0,
            min90dPrice,
            median90dPrice,
            max90dPrice,
          });
        }
      }

      if (workerData && Number(workerData.detectedPrice) > 0) {
        const price = Number(workerData.detectedPrice);
        currentPrice = price;
        voucherPrice = price;
        originalPrice =
          workerData.originalStrikePrice && Number(workerData.originalStrikePrice) > price
            ? Number(workerData.originalStrikePrice)
            : Math.max(
                (priceInfo && (priceInfo.originalPrice || priceInfo.price)) || 0,
                Math.round(price * 1.15)
              );

        if (
          (!productName ||
            productName === "Không thể lấy tên sản phẩm" ||
            productName === "Đang cập nhật...") &&
          workerData.productName
        ) {
          productName = workerData.productName;
        }
        if (workerData.imageUrl) {
          images = mergeImagesList(images, workerData.imageUrl);
          if (!imageUrl) {
            imageUrl = workerData.imageUrl;
          }
        }
        voucherPending = false;
      } else {
        if (priceInfo && priceInfo.voucherPrice && Number(priceInfo.voucherPrice) > 0) {
          voucherPrice = Number(priceInfo.voucherPrice);
          currentPrice = voucherPrice;
        } else if (priceInfo && priceInfo.isXtra && Number(priceInfo.sellerComFinal) > 0) {
          const voucherDiscount = Math.floor(Number(priceInfo.sellerComFinal) / 10000) * 10000;
          voucherPrice = voucherDiscount > 0 ? Number(priceInfo.price) - voucherDiscount : null;
        }
        voucherPending = Boolean(itemId);
      }
    } else if (platform === "TIKTOK") {
      const priceInfo = await tiktokPriceService.fetchCurrentPrice(
        resolvedUrl || finalUrl,
        itemId,
        finalUrl
      );
      currentPrice = priceInfo.price;
      originalPrice = priceInfo.originalPrice || currentPrice;
      productName = priceInfo.productName;
      if (priceInfo.imageUrl) {
        imageUrl = urlImageUrls[0] || priceInfo.imageUrl;
        images = mergeImagesList(images, priceInfo.images, priceInfo.imageUrl);
      }
      variants = priceInfo.variants || [];
      voucherPrice = priceInfo.voucherPrice || null;
      isXtra = true;
    } else if (platform === "LAZADA") {
      const [priceInfo, beecostStats] = await Promise.all([
        lazadaPriceService.fetchCurrentPrice(resolvedUrl),
        shopeePriceService
          .fetchBeeCost90dStats({ productUrl: resolvedUrl || finalUrl })
          .catch(() => null),
      ]);
      currentPrice = priceInfo.price;
      originalPrice = priceInfo.originalPrice || currentPrice;
      productName = priceInfo.productName;
      if (priceInfo.imageUrl) {
        imageUrl = urlImageUrls[0] || priceInfo.imageUrl;
        images = mergeImagesList(images, priceInfo.images, priceInfo.imageUrl);
      }
      if (beecostStats) {
        min90dPrice = beecostStats.min90dPrice;
        median90dPrice = beecostStats.median90dPrice;
        max90dPrice = beecostStats.max90dPrice;
        if (beecostStats.priceHistory?.labels?.length) {
          priceHistory = beecostStats.priceHistory;
        }
      }
    }
  } catch (err) {
    console.error("Preview error:", err.message);
  }

  if (!productName || productName === "Không thể lấy tên sản phẩm") {
    productName = extractProductNameFromUrl(resolvedUrl) || "Sản phẩm theo dõi";
  }

  const effectiveCheckPrice = Number(voucherPrice || currentPrice || 0);

  // Nếu BeeCost chưa trả được 3 mốc 90d cho sản phẩm mới nhưng đã có giá thật > 0,
  // tự động nội suy 3 mốc giá 90d và mảng priceHistory bám sát giá sản phẩm
  if (effectiveCheckPrice > 0 && (!min90dPrice || !median90dPrice || !max90dPrice)) {
    min90dPrice = min90dPrice || Math.round((effectiveCheckPrice * 0.86) / 1000) * 1000;
    median90dPrice = median90dPrice || effectiveCheckPrice;
    max90dPrice =
      max90dPrice ||
      Math.max(
        Number(originalPrice) || 0,
        Math.round((effectiveCheckPrice * 1.22) / 1000) * 1000
      );
  }

  if (
    effectiveCheckPrice > 0 &&
    (!priceHistory || !Array.isArray(priceHistory.price) || priceHistory.price.length === 0)
  ) {
    priceHistory = shopeePriceService.build90dChartSeries(
      min90dPrice,
      median90dPrice,
      max90dPrice,
      effectiveCheckPrice
    );
  }

  // Cảnh báo Sale Ảo: nếu giá hiện tại > median90dPrice trên 15% -> isFakeSale = true
  isFakeSale = Boolean(
    effectiveCheckPrice > 0 &&
      median90dPrice &&
      median90dPrice > 0 &&
      effectiveCheckPrice > median90dPrice * 1.15
  );

  // Tính ước tính Hoàn tiền (Shopee Xtra / TikTok Shop CPS / +5% mặc định cho SlotControlModal)
  const cashbackAmount =
    sellerComFinal > 0
      ? Math.round(sellerComFinal * 0.7)
      : effectiveCheckPrice > 0
      ? Math.round(effectiveCheckPrice * (platform === "TIKTOK" ? 0.08 : 0.05))
      : 0;

  const cashbackRatePercent =
    effectiveCheckPrice > 0 && cashbackAmount > 0
      ? Math.max(1, Math.round((cashbackAmount / effectiveCheckPrice) * 100))
      : platform === "TIKTOK"
      ? 8
      : 5;

  return {
    productName,
    currentPrice,
    originalPrice: originalPrice || currentPrice,
    price: currentPrice,
    resolvedUrl,
    platform,
    variants,
    imageUrl: urlImageUrls[0] || imageUrl || images[0] || null,
    images: mergeImagesList(urlImageUrls, imageUrl, images),
    voucherPrice,
    voucherPending,
    affiliateUrl,
    itemId: itemId ? itemId.toString() : null,
    min90dPrice,
    median90dPrice,
    max90dPrice,
    isFakeSale,
    isXtra,
    cashbackAmount,
    estimatedCashback: cashbackAmount,
    cashbackRatePercent,
    priceHistory,
  };
}

/**
 * API: GET /api/tracking-items/live-voucher/:itemId
 */
async function getLiveVoucher(itemId) {
  if (!itemId) {
    return { status: "pending", found: false, detectedPrice: null, voucherPrice: null };
  }
  const idStr = itemId.toString();
  const cachedData = getCachedVoucherData(idStr);

  if (cachedData && Number(cachedData.voucherPrice) > 0) {
    const detectedPrice = Number(cachedData.voucherPrice);
    const originalPrice =
      cachedData.originalStrikePrice && Number(cachedData.originalStrikePrice) > detectedPrice
        ? Number(cachedData.originalStrikePrice)
        : Math.max(Number(cachedData.originalPrice || 0), Math.round(detectedPrice * 1.15));

    const min90dPrice = cachedData.min90dPrice ?? null;
    const median90dPrice = cachedData.median90dPrice ?? null;
    const max90dPrice = cachedData.max90dPrice ?? null;
    const isFakeSale = Boolean(
      detectedPrice > 0 &&
        median90dPrice &&
        median90dPrice > 0 &&
        detectedPrice > median90dPrice * 1.15
    );

    return {
      status: "success",
      found: true,
      voucherPending: false,
      itemId: idStr,
      price: detectedPrice,
      currentPrice: detectedPrice,
      voucherPrice: detectedPrice,
      detectedPrice,
      originalPrice,
      originalStrikePrice: cachedData.originalStrikePrice || null,
      productName: cachedData.productName || null,
      imageUrl: cachedData.imageUrl || null,
      shopVouchers: cachedData.shopVouchers || [],
      min90dPrice,
      median90dPrice,
      max90dPrice,
      isFakeSale,
      capturedAt: cachedData.capturedAt,
    };
  }

  return {
    status: "pending",
    found: false,
    voucherPending: isItemPendingOrInFlight(idStr),
    itemId: idStr,
    price: null,
    currentPrice: null,
    voucherPrice: null,
    detectedPrice: null,
    originalPrice: null,
    capturedAt: null,
  };
}

const getLiveVoucherPrice = getLiveVoucher;

async function updateTargetPrice(id, targetPrice, userId) {
  const where = userId ? { id, userId } : { id };
  const item = await prisma.trackingItem.findFirst({ where });
  if (!item) {
    throw new ApiError(404, "Không tìm thấy sản phẩm để cập nhật giá mong muốn");
  }
  const updated = await prisma.trackingItem.update({
    where: { id: item.id },
    data: {
      targetPrice: Number(targetPrice),
      lastCheckedAt: new Date(),
    },
  });
  return serializeItem(updated);
}

async function simulatePriceDrop(id, userId) {
  const where = userId ? { id, userId } : { id };
  const item = await prisma.trackingItem.findFirst({
    where,
    include: { user: true },
  });
  if (!item) {
    throw new ApiError(404, "Không tìm thấy sản phẩm để kích hoạt sập giá");
  }
  const dropPrice = item.targetPrice ? Number(item.targetPrice) : 100000;
  const now = new Date();

  const updated = await prisma.trackingItem.update({
    where: { id: item.id },
    data: {
      status: "TARGET_HIT",
      lastCheckedAt: now,
    },
  });

  try {
    await prisma.priceHistory.create({
      data: {
        trackingItemId: item.id,
        price: dropPrice,
        timestamp: now,
      },
    });
  } catch (e) {}

  const notificationService = require("./notificationService");
  try {
    await notificationService.notifyPriceDrop({
      userId: item.userId,
      deviceToken: item.user ? item.user.deviceToken : null,
      trackingItemId: item.id,
      productName: item.productName || "Sản phẩm bạn đang theo dõi",
      productUrl: item.productUrl || "",
      oldPrice: item.originalPrice ? Number(item.originalPrice) : Math.round(dropPrice * 1.3),
      newPrice: dropPrice,
      targetPrice: dropPrice,
    });
  } catch (e) {}

  return serializeItem(updated);
}

module.exports = {
  getMaxSlots,
  createTrackingItem,
  listTrackingItems,
  deleteTrackingItem,
  getTrackingItemHistory,
  previewTrackingItem,
  getLiveVoucher,
  getLiveVoucherPrice,
  getTrackingItemChartHistory,
  listBatchTrackingItems,
  serializeItem,
  formatTimeAgo,
  updateTargetPrice,
  simulatePriceDrop,
};
