const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const cashbackService = require("../services/cashback.service");

const router = express.Router();

/**
 * POST /api/cashback/generate-link
 * Tự động gắn ?sub_id1={userId}&sub_id2={trackingId} vào link Shopee và bóc Hoa Hồng Xtra
 */
router.post(
  "/generate-link",
  asyncHandler(async (req, res) => {
    const { url, shopeeUrl, itemId, userId, trackingId } = req.body || {};
    const targetUrl = url || shopeeUrl;

    if (!targetUrl && !itemId) {
      return res.status(400).json({
        success: false,
        message: "Thiếu đường dẫn sản phẩm Shopee (url) hoặc itemId",
      });
    }

    const xtraInfo = await cashbackService.extractXtraCommission(targetUrl || itemId, {
      userId: userId || "guest",
      trackingId: trackingId || `trk_${Date.now()}`,
    });

    const subIdUrl = targetUrl
      ? cashbackService.attachShopeeSubIds(
          targetUrl,
          userId || "guest",
          trackingId || xtraInfo.itemId || "dealping"
        )
      : xtraInfo.affiliateUrl;

    return res.status(200).json({
      success: true,
      affiliateUrl: subIdUrl,
      cashbackAmount: xtraInfo.cashbackAmount,
      isXtra: xtraInfo.isXtra,
      sellerComFinal: xtraInfo.sellerComFinal,
      shopeeComFinal: xtraInfo.shopeeComFinal,
      totalCommission: xtraInfo.totalCommission,
      data: {
        ...xtraInfo,
        affiliateUrl: subIdUrl,
      },
    });
  })
);

/**
 * POST /api/cashback/orders
 * Tạo đơn Hoàn Tiền Xtra mới trong bảng CashbackOrder (status mặc định: PENDING)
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
    let finalCommissionRaw = commissionRaw !== null && commissionRaw !== undefined ? Number(commissionRaw) : null;
    let finalIsXtra = Boolean(isXtra);
    let finalProductName = productName || null;

    // Nếu chưa truyền cashbackAmount nhưng có productUrl hoặc itemId, tự động bóc Hoa hồng Xtra
    if ((finalCashbackAmount === null || isNaN(finalCashbackAmount)) && (productUrl || itemId)) {
      const xtra = await cashbackService.extractXtraCommission(productUrl || itemId, {
        userId,
        trackingId,
      });
      finalCashbackAmount = xtra.cashbackAmount;
      finalCommissionRaw = xtra.totalCommission;
      finalIsXtra = xtra.isXtra;
      if (!finalProductName) finalProductName = xtra.productName;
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
 * Lấy danh sách đơn Hoàn Tiền Xtra của user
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

