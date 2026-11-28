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
  max90: number
  hasLiveHistory: boolean
  progressPct: number
  isFakeHike: boolean
  isNearBottom: boolean
  cashbackAmount: number
  isClothingItem: boolean
}

const CLOTHING_RE = /(áo|quần|váy|đầm|hoodie|polo|jacket|vest|shirt|tee|jeans|coat|dress)/i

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

/**
 * Extracts normalized pricing, 90-day history bar, fake-hike detection,
 * cashback commission estimate, and 3D wardrobe readiness for any SlotItemState.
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
    slot.priceHistory?.price?.filter((p) => Number.isFinite(p) && p > 0) || []
  const hasLiveHistory = histPrices.length > 0

  let min90 = 0
  let max90 = 0
  if (hasLiveHistory) {
    min90 = Math.min(...histPrices)
    max90 = Math.max(...histPrices)
    if (currentPrice > 0) {
      min90 = Math.min(min90, currentPrice)
      max90 = Math.max(max90, currentPrice)
    }
  } else if (currentPrice > 0) {
    min90 = tiers?.nac2_price || Math.round((currentPrice * 0.88) / 1000) * 1000
    max90 = Math.max(
      originalPrice,
      Math.round((currentPrice * 1.28) / 1000) * 1000
    )
  }

  const progressPct =
    max90 > min90 && currentPrice > 0
      ? Math.min(
          96,
          Math.max(10, Math.round(((currentPrice - min90) / (max90 - min90)) * 100))
        )
      : 28

  const isFakeHike =
    hasProduct &&
    hasLiveHistory &&
    (originalPrice > max90 * 1.15 || (currentPrice > min90 * 1.25 && progressPct > 70))

  const isNearBottom =
    hasProduct &&
    currentPrice > 0 &&
    !isFakeHike &&
    (progressPct <= 35 || Boolean(tiers?.alreadyDiscountedPct && tiers.alreadyDiscountedPct >= 15))

  const cashbackAmount =
    currentPrice > 0
      ? Math.max(2000, Math.round((currentPrice * 0.065) / 500) * 500)
      : 0

  return {
    slotNum,
    hasProduct,
    name: rawName || `Món Slot 0${slotNum}`,
    currentPrice,
    originalPrice,
    tiers,
    min90,
    max90,
    hasLiveHistory,
    progressPct,
    isFakeHike,
    isNearBottom,
    cashbackAmount,
    isClothingItem: CLOTHING_RE.test(rawName || ""),
  }
}

export function buildDrumSlotOptions(
  slot1: SlotItemState,
  slot2: SlotItemState,
  slot3: SlotItemState,
  slot2Unlocked: boolean,
  slot3Unlocked: boolean
): DrumSlotOption[] {
  const describe = (
    slot: SlotItemState,
    num: number,
    locked: boolean,
    lockedDesc: string
  ): DrumSlotOption => {
    const a = computeSlotAnalytics(slot, num)
    let desc = "Đang trống (Sẵn sàng)"
    if (a.hasProduct) {
      desc = a.currentPrice
        ? `${a.name} (${formatCompactK(a.currentPrice)})`
        : a.name
    } else if (locked) {
      desc = lockedDesc
    }
    return {
      slotNum: num,
      label: `Slot 0${num}`,
      desc,
      link: slot.input || "",
      active: slot.active,
      isLocked: locked,
    }
  }

  return [
    describe(slot1, 1, false, "Đang trống (Sẵn sàng)"),
    describe(slot2, 2, !slot2Unlocked && !slot2.active, "Đang trống (Sẵn sàng)"),
    describe(slot3, 3, !slot3Unlocked && !slot3.active, "Mở khóa Slot 03 VIP"),
    {
      slotNum: 4,
      label: "Slot 04",
      desc: "Hàng chờ đa sàn (VIP)",
      link: "",
      isLocked: true,
    },
    {
      slotNum: 5,
      label: "Slot 05",
      desc: "Mở khóa thêm Slot",
      link: "",
      isLocked: true,
    },
  ]
}
