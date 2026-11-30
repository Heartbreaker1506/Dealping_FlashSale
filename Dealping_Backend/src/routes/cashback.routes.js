const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const cashbackService = require("../services/cashback.service");

const router = express.Router();

/**
 * POST /api/cashback/generate-link
 * Tự động tạo link hoàn tiền đa sàn (Shopee Sub-ID Xtra + TikTok Shop AccessTrade CPS 20%)
 */
router.post(
  "/generate-link",
  asyncHandler(async (req, res) => {
    const { url, shopeeUrl, tiktokUrl, productUrl, itemId, userId, trackingId, price } =
      req.body || {};
    const targetUrl = url || shopeeUrl || tiktokUrl || productUrl;

    if (!targetUrl && !itemId) {
      return res.status(400).json({
        success: false,
        message: "Thiếu đường dẫn sản phẩm (Shopee / TikTok Shop) hoặc itemId",
      });
    }

    const commissionInfo = await cashbackService.extractMultiPlatformCommission(
      targetUrl || itemId,
      {
        userId: userId || "guest",
        trackingId: trackingId || `trk_${Date.now()}`,
        price,
      }
    );

    const subIdUrl = targetUrl
      ? cashbackService.attachMultiPlatformSubIds(
          targetUrl,
          userId || "guest",
          trackingId || commissionInfo.itemId || "dealping"
        )
      : commissionInfo.affiliateUrl;

    return res.status(200).json({
      success: true,
      platform: commissionInfo.platform,
      network: commissionInfo.network,
      campaignName: commissionInfo.campaignName,
      affiliateUrl: subIdUrl,
      cashbackAmount: commissionInfo.cashbackAmount,
      isXtra: commissionInfo.isXtra,
      sellerComFinal: commissionInfo.sellerComFinal,
      shopeeComFinal: commissionInfo.shopeeComFinal,
      totalCommission: commissionInfo.totalCommission,
      data: {
        ...commissionInfo,
        affiliateUrl: subIdUrl,
      },
    });
  })
);

/**
 * POST /api/cashback/orders
 * Tạo đơn Hoàn Tiền mới trong bảng CashbackOrder (status mặc định: PENDING)
 */
router.post(
  "/orders",
  asyncHandler(async (req, res) => {
    const {
      userId,
      orderId,
      cashbackAmount,
      trackingId,
      itemId,
      productName,
      productUrl,
      affiliateUrl,
      commissionRaw,
      isXtra,
      status,
    } = req.body || {};

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Thiếu userId",
      });
    }

    let finalCashbackAmount = cashbackAmount !== undefined ? Number(cashbackAmount) : null;
    let finalCommissionRaw =
      commissionRaw !== null && commissionRaw !== undefined ? Number(commissionRaw) : null;
    let finalIsXtra = Boolean(isXtra);
    let finalProductName = productName || null;

    if ((finalCashbackAmount === null || isNaN(finalCashbackAmount)) && (productUrl || itemId)) {
      const info = await cashbackService.extractMultiPlatformCommission(productUrl || itemId, {
        userId,
        trackingId,
      });
      finalCashbackAmount = info.cashbackAmount;
      finalCommissionRaw = info.totalCommission;
      finalIsXtra = info.isXtra;
      if (!finalProductName) finalProductName = info.productName;
    }

    const order = await cashbackService.createCashbackOrder({
      userId,
      orderId,
      cashbackAmount: finalCashbackAmount || 0,
      trackingId,
      itemId,
      productName: finalProductName,
      productUrl,
      affiliateUrl,
      commissionRaw: finalCommissionRaw,
      isXtra: finalIsXtra,
      status: status || "PENDING",
    });

    return res.status(201).json({
      success: true,
      data: order,
    });
  })
);

/**
 * GET /api/cashback/orders?userId=...
 * Lấy danh sách đơn Hoàn Tiền của user
 */
router.get(
  "/orders",
  asyncHandler(async (req, res) => {
    const { userId } = req.query;
    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Thiếu userId",
      });
    }

    const result = await cashbackService.listUserCashbackOrders(String(userId));
    return res.status(200).json({
      success: true,
      ...result,
      data: result.orders,
    });
  })
);

module.exports = router;
