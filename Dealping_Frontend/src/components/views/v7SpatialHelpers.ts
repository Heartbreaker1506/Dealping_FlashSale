import { SlotItemState } from "../../hooks/useTrackingSlots"
import { pricingService, urlParserService, PriceTiers } from "../../services"
import { DrumSlotOption } from "../slots"

export interface SlotAnalytics {
  slotNum: number
  hasProduct: boolean
  name: string
  currentPrice: number
  originalPrice: number
  tiers: PriceTiers | null
  min90: number
  median90?: number
  max90: number
  hasLiveHistory: boolean
  progressPct: number
  isFakeHike: boolean
  isNearBottom: boolean
  cashbackAmount: number
  cashbackRatePct: number
  buyUrl: string
}

export function formatCompactK(vnd: number): string {
  if (!vnd || vnd <= 0) return "0đ"
  if (vnd >= 1000000) {
    const tr = vnd / 1000000
    return `${Number.isInteger(tr) ? tr : tr.toFixed(1)}tr`
  }
  if (vnd >= 1000) {
    return `${Math.round(vnd / 1000)}k`
  }
  return `${vnd}đ`
}

export interface BePingAdviceResult {
  speechText: string
  displayPrompt: string
  subHint: string
}

/**
 * Generates consistent Bé Ping voice guidance (vi-VN) matching whether the selected product
 * is currently high above its 90d bottom or sitting in a good/bottom buy zone.
 */
export function getBePingPriceAdvice(analytics: SlotAnalytics): BePingAdviceResult {
  if (!analytics.hasProduct || analytics.currentPrice <= 0) {
    return {
      speechText:
        "Hãy dán link sản phẩm Shopee vào ô bên dưới rồi bấm Soi Giá để mình kiểm tra lịch sử 90 ngày giúp bạn nhé!",
      displayPrompt: "Dán link sản phẩm và bấm Soi Giá!",
      subHint: "Hỗ trợ Shopee • TikTok Shop • Lazada",
    }
  }

  if (analytics.isNearBottom) {
    return {
      speechText:
        "Giá hôm nay đang ở vùng đáy 90 ngày rất hời! Bạn có thể bấm mua liền hoặc bật theo dõi ngay!",
      displayPrompt: "Giá hôm nay đang ở vùng đáy 90 ngày rất hời!",
      subHint: `Đáy 90d: ${formatCompactK(analytics.min90)} • Hiện tại: ${formatCompactK(analytics.currentPrice)}`,
    }
  }

  return {
    speechText:
      "Giá hiện tại đang neo khá cao so với đáy 90 ngày, mình khuyên bạn chưa nên mua vội! Hãy chọn nấc canh giá bên dưới để mình rình giúp nhé!",
    displayPrompt: "Giá đang neo cao so với đáy 90 ngày, chưa nên mua vội!",
    subHint: `Đáy 90d: ${formatCompactK(analytics.min90)} • Hiện tại: ${formatCompactK(analytics.currentPrice)} • Đỉnh: ${formatCompactK(analytics.max90)}`,
  }
}

/**
 * Extracts normalized pricing, 90-day history bar, fake-hike detection,
 * and cashback estimate for any SlotItemState (ưu tiên 3 mốc BeeCost 90d từ Backend /preview).
 */
export function computeSlotAnalytics(
  slot: SlotItemState,
  slotNum: number
): SlotAnalytics {
  const rawName =
    slot.productName && !slot.productName.startsWith("Món ")
      ? slot.productName
      : slot.previewName || urlParserService.extractCleanProductName(slot.input)

  const parsedCurrent =
    slot.voucherPrice && slot.voucherPrice > 0
      ? slot.voucherPrice
      : slot.basePrice > 0
        ? slot.basePrice
        : pricingService.parseVND(slot.previewPrice || slot.productPrice)

  const currentPrice = parsedCurrent > 0 ? parsedCurrent : 0
  const originalPrice =
    slot.originalPrice > currentPrice ? slot.originalPrice : currentPrice

  const hasProduct = Boolean(
    slot.active ||
      slot.input.trim().length > 5 ||
      currentPrice > 0 ||
      Boolean(slot.previewName)
  )

  const tiers =
    currentPrice > 0
      ? pricingService.calculateTiers(
          originalPrice,
          currentPrice,
          slot.voucherPrice
        )
      : null

  const histPrices =
    slot.priceHistory?.price?.map(Number).filter((p) => Number.isFinite(p) && p > 0) || []
  const hasLiveHistory = histPrices.length >= 2

  let min90 = Number(slot.min90dPrice) > 0 ? Number(slot.min90dPrice) : 0
  const median90 = Number(slot.median90dPrice) > 0 ? Number(slot.median90dPrice) : 0
  let max90 = Number(slot.max90dPrice) > 0 ? Number(slot.max90dPrice) : 0
  let isFakeHike = Boolean(slot.isFakeSale)
  let isNearBottom = false

  if (currentPrice > 0) {
    if (min90 > 0 && max90 > 0) {
      min90 = Math.min(min90, currentPrice)
      max90 = Math.max(max90, currentPrice)
      const range = Math.max(1, max90 - min90)
      const pct = ((currentPrice - min90) / range) * 100
      isNearBottom = currentPrice <= min90 * 1.05 || pct <= 28
      isFakeHike =
        Boolean(slot.isFakeSale) ||
        (!isNearBottom &&
          ((median90 > 0 && currentPrice > median90 * 1.15) || pct >= 68))
    } else if (hasLiveHistory) {
      const histMin = Math.min(...histPrices)
      const histMax = Math.max(...histPrices)
      min90 = Math.min(histMin, currentPrice)
      max90 = Math.max(histMax, currentPrice)

      const range = Math.max(1, max90 - min90)
      const pct = ((currentPrice - min90) / range) * 100

      isNearBottom = currentPrice <= histMin * 1.05 || pct <= 28
      isFakeHike =
        Boolean(slot.isFakeSale) ||
        (!isNearBottom && (originalPrice > histMax * 1.15 || pct >= 68))
    } else {
      max90 = Math.max(originalPrice, currentPrice)
      if (slot.voucherPrice && slot.voucherPrice > 0 && slot.voucherPrice <= currentPrice) {
        min90 = slot.voucherPrice
        isNearBottom = true
      } else if (tiers?.isDeepDiscount) {
        min90 = tiers.nac2_price || Math.round((currentPrice * 0.9) / 1000) * 1000
        isNearBottom = true
      } else {
        min90 = Math.round((currentPrice * 0.76) / 1000) * 1000
        max90 = Math.max(max90, Math.round((currentPrice * 1.15) / 1000) * 1000)
        isFakeHike = true
      }
    }
  }

  const progressPct =
    max90 > min90 && currentPrice > 0
      ? Math.min(
          95,
          Math.max(8, Math.round(((currentPrice - min90) / (max90 - min90)) * 100))
        )
      : 28

  // Ưu tiên mức hoàn tiền Xtra / TikTok CPS từ Backend trả về, fallback +5%
  const cashbackAmount =
    slot.cashbackAmount && Number(slot.cashbackAmount) > 0
      ? Number(slot.cashbackAmount)
      : currentPrice > 0
        ? Math.round(currentPrice * 0.05)
        : 0

  const cashbackRatePct =
    slot.cashbackRatePercent && Number(slot.cashbackRatePercent) > 0
      ? Number(slot.cashbackRatePercent)
      : currentPrice > 0 && cashbackAmount > 0
        ? Math.max(1, Math.round((cashbackAmount / currentPrice) * 100))
        : 5

  return {
    slotNum,
    hasProduct,
    name: rawName || `Slot 0${slotNum}`,
    currentPrice,
    originalPrice,
    tiers,
    min90,
    median90: median90 || undefined,
    max90,
    hasLiveHistory,
    progressPct,
    isFakeHike,
    isNearBottom,
    cashbackAmount,
    cashbackRatePct,
    buyUrl: slot.affiliateUrl || slot.input || "",
  }
}

export function buildDrumSlotOptions(
  slot1: SlotItemState,
  slot2: SlotItemState,
  slot3: SlotItemState
): DrumSlotOption[] {
  const describe = (slot: SlotItemState, num: number): DrumSlotOption => {
    const a = computeSlotAnalytics(slot, num)
    let desc = "Đang trống (Sẵn sàng)"
    if (a.hasProduct) {
      desc = a.currentPrice
        ? `${a.name} (${formatCompactK(a.currentPrice)})`
        : a.name
    }
    return {
      slotNum: num,
      label: `Slot 0${num}`,
      desc,
      link: slot.input || "",
      active: slot.active,
      isLocked: false,
    }
  }

  return [
    describe(slot1, 1),
    describe(slot2, 2),
    describe(slot3, 3),
    {
      slotNum: 4,
      label: "Slot 04",
      desc: "Mở rộng sắp ra mắt",
      link: "",
      isLocked: true,
    },
    {
      slotNum: 5,
      label: "Slot 05",
      desc: "Mở rộng sắp ra mắt",
      link: "",
      isLocked: true,
    },
  ]
}
