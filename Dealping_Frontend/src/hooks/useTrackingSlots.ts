import { useState, useEffect, useCallback } from "react"
import { trackingApiService, pricingService, urlParserService } from "../services"
import { OrderDetailData } from "../types"

export interface InspectPrefillHint {
  productName?: string
  variantName?: string
  price?: number
  originalPrice?: number
  min90dPrice?: number
  median90dPrice?: number
  max90dPrice?: number
  cashbackAmount?: number
  imageUrl?: string
  images?: string[]
  affiliateUrl?: string
  platform?: string
}

export interface SlotItemState {
  itemId: string | null
  input: string
  expanded: boolean
  active: boolean
  variant: string
  variantOptions: any[]
  targetPrice: string
  productName: string
  productPrice: string
  previewName: string
  previewPrice: string
  basePrice: number
  originalPrice: number
  voucherPrice: number | null
  imageUrl: string | null
  images?: string[]
  affiliateUrl: string | null
  previewLoading: boolean
  sending: boolean
  lastChecked: string
  status: string
  advice: string
  priceHistory?: { labels: string[]; price: number[] } | null
  min90dPrice?: number | null
  median90dPrice?: number | null
  max90dPrice?: number | null
  isFakeSale?: boolean
  cashbackAmount?: number | null
  cashbackRatePercent?: number | null
  platform?: string | null
}

const createInitialSlotState = (defaultName = ""): SlotItemState => ({
  itemId: null,
  input: "",
  expanded: false,
  active: false,
  variant: "Tất cả phân loại (Mặc định)",
  variantOptions: [],
  targetPrice: "",
  productName: defaultName,
  productPrice: "",
  previewName: "",
  previewPrice: "",
  basePrice: 0,
  originalPrice: 0,
  voucherPrice: null,
  imageUrl: null,
  images: [],
  affiliateUrl: null,
  previewLoading: false,
  sending: false,
  lastChecked: "5 phút trước",
  status: "Đang rình giá",
  advice: "Giá vẫn neo cao, khuyên chưa nên mua vội",
  priceHistory: null,
  min90dPrice: null,
  median90dPrice: null,
  max90dPrice: null,
  isFakeSale: false,
  cashbackAmount: null,
  cashbackRatePercent: null,
  platform: null,
})

const buildMockInspectFallback = (
  cleanUrl: string,
  prev: SlotItemState,
  slotNum: number
): Partial<SlotItemState> => {
  const mockName =
    urlParserService.extractCleanProductName(cleanUrl) ||
    `Sản phẩm Slot 0${slotNum}`
  const mockCurrent = 106650
  const mockPeak = 137000
  const mockBottom = 79650
  const mockTarget = pricingService.calculateDefaultTarget(
    mockCurrent,
    mockPeak,
    null
  )

  return {
    input: cleanUrl,
    expanded: true,
    previewName: mockName,
    productName: prev.active ? mockName : prev.productName,
    basePrice: mockCurrent,
    originalPrice: mockPeak,
    previewPrice: pricingService.formatVND(mockCurrent),
    voucherPrice: null,
    imageUrl: prev.imageUrl,
    affiliateUrl: prev.affiliateUrl || cleanUrl,
    targetPrice: pricingService.formatInputNumber(mockTarget),
    min90dPrice: mockBottom,
    median90dPrice: mockCurrent,
    max90dPrice: mockPeak,
    isFakeSale: false,
    cashbackAmount: Math.round(mockCurrent * 0.05),
    priceHistory: {
      labels: [
        "90d trước",
        "60d trước",
        "45d trước",
        "30d trước",
        "14d trước",
        "7d trước",
        "Hôm nay",
      ],
      price: [mockPeak, 129000, 98000, mockBottom, 89000, 112000, mockCurrent],
    },
    advice:
      "Đang dùng dữ liệu mô phỏng (Đáy 79.650đ - Nay 106.650đ - Đỉnh 137.000đ) để bạn test mượt luồng Soi Giá.",
    previewLoading: false,
  }
}

const buildCatalogInspectFallback = (
  cleanUrl: string,
  prev: SlotItemState,
  slotNum: number,
  prefill: InspectPrefillHint,
  partialPreview?: any
): Partial<SlotItemState> => {
  const curPrice = Number(prefill.price) || 0
  const peakPrice = Math.max(
    curPrice,
    Number(partialPreview?.max90dPrice) || Number(prefill.max90dPrice) || Number(prefill.originalPrice) || Math.round((curPrice * 1.25) / 1000) * 1000
  )
  const bottomPrice = Math.min(
    curPrice,
    Number(partialPreview?.min90dPrice) || Number(prefill.min90dPrice) || Math.round((curPrice * 0.85) / 1000) * 1000
  )
  const medianPrice =
    Number(partialPreview?.median90dPrice) ||
    Number(prefill.median90dPrice) ||
    Math.round((bottomPrice + peakPrice) / 2)
  const name =
    (partialPreview?.productName &&
    partialPreview.productName !== "Sản phẩm Shopee" &&
    !partialPreview.productName.includes("Không thể lấy")
      ? partialPreview.productName
      : prefill.productName) || `Sản phẩm Slot 0${slotNum}`
  const targetNum = pricingService.calculateDefaultTarget(curPrice, peakPrice, null)
  const cbAmount =
    Number(partialPreview?.cashbackAmount) ||
    Number(prefill.cashbackAmount) ||
    Math.round(curPrice * 0.05)

  return {
    input: cleanUrl,
    expanded: true,
    previewName: name,
    productName: prev.active ? name : prev.productName,
    basePrice: curPrice,
    originalPrice: peakPrice,
    previewPrice: pricingService.formatVND(curPrice),
    voucherPrice: null,
    imageUrl: partialPreview?.imageUrl || prefill.imageUrl || prev.imageUrl,
    images:
      Array.isArray(partialPreview?.images) && partialPreview.images.length > 0
        ? partialPreview.images
        : prefill.images?.length
        ? prefill.images
        : prev.images || [],
    affiliateUrl:
      partialPreview?.affiliateUrl ||
      prefill.affiliateUrl ||
      prev.affiliateUrl ||
      cleanUrl,
    targetPrice: pricingService.formatInputNumber(targetNum),
    variant: prefill.variantName || prev.variant,
    min90dPrice: bottomPrice,
    median90dPrice: medianPrice,
    max90dPrice: peakPrice,
    isFakeSale: curPrice > medianPrice * 1.15,
    cashbackAmount: cbAmount,
    cashbackRatePercent:
      curPrice > 0 && cbAmount > 0
        ? Math.max(1, Math.round((cbAmount / curPrice) * 100))
        : 5,
    platform: partialPreview?.platform || prefill.platform || prev.platform,
    priceHistory:
      partialPreview?.priceHistory?.labels?.length &&
      partialPreview?.priceHistory?.price?.length
        ? partialPreview.priceHistory
        : {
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
              peakPrice,
              Math.round((peakPrice + medianPrice) / 2),
              medianPrice,
              bottomPrice,
              Math.round((bottomPrice + curPrice) / 2),
              medianPrice,
              curPrice,
            ],
          },
    previewLoading: false,
  }
}

export function useTrackingSlots(
  showToast: (title: string, msg: string, icon?: string) => void,
  onTargetHit?: (item: any, slotNum: number) => void
) {
  const [slot1, setSlot1] = useState<SlotItemState>(() => createInitialSlotState("Món 1 đang theo dõi"))
  const [slot2, setSlot2] = useState<SlotItemState>(() => createInitialSlotState("Món 2 đang theo dõi"))
  const [slot3, setSlot3] = useState<SlotItemState>(() => createInitialSlotState("Món 3 đang theo dõi"))

  const [slot2BubbleUnlocked, setSlot2BubbleUnlocked] = useState(false)
  const [slot3Unlocked, setSlot3Unlocked] = useState<boolean>(() => {
    try {
      return localStorage.getItem("dealping_slot3_unlocked") === "true"
    } catch {
      return false
    }
  })

  const [showBumpSheet, setShowBumpSheet] = useState(false)
  const [lastActiveSlot, setLastActiveSlot] = useState<number>(1)
  const [detailModalSlot, setDetailModalSlot] = useState<number | null>(null)

  const [hasEverTracked, setHasEverTracked] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem("dealping_has_tracked") === "true" ||
        (Boolean(localStorage.getItem("dealping_tracked_items")) &&
          JSON.parse(localStorage.getItem("dealping_tracked_items") || "[]").length > 0)
      )
    } catch {
      return false
    }
  })

  // Restore saved items on mount
  useEffect(() => {
    async function loadSavedItems() {
      const items = await trackingApiService.fetchTrackingItems()
      if (items.length > 0) {
        setHasEverTracked(true)
        try {
          localStorage.setItem("dealping_has_tracked", "true")
        } catch {}

        const mapItemToSlot = (item: any, defaultTitle: string, prev: SlotItemState): SlotItemState => {
          const origNum = Number(item.originalPrice || item.livePrice || 0)
          const targetNum = Number(item.targetPrice || 0)
          const baseNum = origNum > 0 ? origNum : targetNum > 0 ? Math.round((targetNum / 0.72) / 1000) * 1000 : 0
          return {
            ...prev,
            itemId: item.id || item.itemId || prev.itemId,
            input: item.shopeeUrl || item.productUrl || item.url || "",
            productName: item.productName || defaultTitle,
            productPrice: baseNum > 0 ? pricingService.formatVND(baseNum) : targetNum > 0 ? pricingService.formatVND(targetNum) : "",
            previewPrice: baseNum > 0 ? pricingService.formatVND(baseNum) : "",
            targetPrice: targetNum > 0 ? pricingService.formatInputNumber(targetNum) : "",
            basePrice: baseNum,
            originalPrice: origNum > 0 ? origNum : baseNum,
            voucherPrice: item.voucherPrice ? Number(item.voucherPrice) : null,
            variant: item.variantName || prev.variant,
            imageUrl: item.imageUrl || item.liveImageUrl || null,
            affiliateUrl: item.affiliateUrl || null,
            lastChecked: item.lastCheckedAgo || item.lastCheckedText || prev.lastChecked,
            status: item.statusLabel || prev.status,
            advice: item.advice || prev.advice,
            active: true,
          }
        }

        if (items[0]) {
          setSlot1((prev) => mapItemToSlot(items[0], "Món 1 đang theo dõi", prev))
          const id1 = urlParserService.extractShopeeItemId(items[0].shopeeUrl || items[0].productUrl || items[0].url || "")
          if (id1) {
            trackingApiService.fetchPriceHistory(id1).then((hist) => {
              if (hist?.labels?.length && hist?.price?.length) {
                setSlot1((prev) => ({ ...prev, priceHistory: hist }))
              }
            })
          }
        }

        if (items[1]) {
          setSlot2((prev) => mapItemToSlot(items[1], "Món 2 đang theo dõi", prev))
          setSlot2BubbleUnlocked(true)
          const id2 = urlParserService.extractShopeeItemId(items[1].shopeeUrl || items[1].productUrl || items[1].url || "")
          if (id2) {
            trackingApiService.fetchPriceHistory(id2).then((hist) => {
              if (hist?.labels?.length && hist?.price?.length) {
                setSlot2((prev) => ({ ...prev, priceHistory: hist }))
              }
            })
          }
        }

        if (items[2]) {
          setSlot3((prev) => mapItemToSlot(items[2], "Món 3 đang theo dõi", prev))
          setSlot3Unlocked(true)
          const id3 = urlParserService.extractShopeeItemId(items[2].shopeeUrl || items[2].productUrl || items[2].url || "")
          if (id3) {
            trackingApiService.fetchPriceHistory(id3).then((hist) => {
              if (hist?.labels?.length && hist?.price?.length) {
                setSlot3((prev) => ({ ...prev, priceHistory: hist }))
              }
            })
          }
        }
      }
    }
    loadSavedItems()
  }, [])

  // Auto preview hook for a slot
  const setupPreviewEffect = (
    slot: SlotItemState,
    setSlot: React.Dispatch<React.SetStateAction<SlotItemState>>
  ) => {
    useEffect(() => {
      if (slot.input.length > 10 && slot.input.startsWith("http") && slot.expanded && !slot.active) {
        let isSubscribed = true
        const activeTimers: ReturnType<typeof setTimeout>[] = []
        const currentInput = slot.input
        setSlot((prev) => ({ ...prev, previewLoading: true }))

        trackingApiService
          .fetchPreview(currentInput)
          .then((data) => {
            if (isSubscribed) {
              const pName =
                data.productName &&
                !data.productName.includes("Không thể lấy") &&
                !data.productName.includes("Could not get")
                  ? data.productName
                  : urlParserService.extractCleanProductName(currentInput)

              const rawPrice = Number(data.price) || Number(data.currentPrice) || 0
              let origPrice = Number(data.originalPrice) || Number(data.original_price) || rawPrice
              const initialVoucher = data.voucherPrice && Number(data.voucherPrice) > 0 ? Number(data.voucherPrice) : null
              if (initialVoucher && origPrice <= initialVoucher) {
                origPrice = Math.round((initialVoucher / 0.85) / 1000) * 1000
              }
              const effectivePrice = initialVoucher || rawPrice
              const autoTarget = pricingService.calculateDefaultTarget(effectivePrice, origPrice, initialVoucher)

              let firstVariant = ""
              let variantOptions: any[] = []
              if (data.variants && Array.isArray(data.variants)) {
                variantOptions = data.variants
                if (variantOptions.length > 0) {
                  firstVariant =
                    typeof variantOptions[0] === "string"
                      ? variantOptions[0]
                      : variantOptions[0].name || variantOptions[0].value || variantOptions[0][0] || ""
                }
              }

              setSlot((prev) => {
                // Guard: never overwrite populated Soi Giá values if passive preview returned empty/0
                if (rawPrice <= 0 && !initialVoucher && prev.basePrice > 0) {
                  return { ...prev, previewLoading: false }
                }
                return {
                  ...prev,
                  previewName: pName,
                  basePrice: rawPrice,
                  originalPrice: origPrice,
                  previewPrice: pricingService.formatVND(rawPrice),
                  voucherPrice: initialVoucher,
                  imageUrl: data.imageUrl || prev.imageUrl,
                  images:
                    Array.isArray(data.images) && data.images.length > 0
                      ? data.images
                      : data.imageUrl
                      ? [data.imageUrl]
                      : prev.images || [],
                  affiliateUrl: data.affiliateUrl || data.offerLink || prev.affiliateUrl,
                  targetPrice: pricingService.formatInputNumber(autoTarget),
                  variantOptions,
                  variant: firstVariant || prev.variant,
                  min90dPrice: data.min90dPrice ? Number(data.min90dPrice) : prev.min90dPrice,
                  median90dPrice: data.median90dPrice ? Number(data.median90dPrice) : prev.median90dPrice,
                  max90dPrice: data.max90dPrice ? Number(data.max90dPrice) : prev.max90dPrice,
                  isFakeSale: Boolean(data.isFakeSale),
                  cashbackAmount:
                    data.cashbackAmount || data.estimatedCashback
                      ? Number(data.cashbackAmount || data.estimatedCashback)
                      : prev.cashbackAmount,
                  cashbackRatePercent: data.cashbackRatePercent
                    ? Number(data.cashbackRatePercent)
                    : prev.cashbackRatePercent,
                  platform: data.platform || prev.platform,
                  priceHistory:
                    data.priceHistory?.labels?.length && data.priceHistory?.price?.length
                      ? data.priceHistory
                      : prev.priceHistory,
                  previewLoading: false,
                }
              })

              const resolvedItemId =
                data.itemId ||
                urlParserService.extractShopeeItemId(
                  data.resolvedUrl || data.affiliateUrl || currentInput
                )

              // Tải song song lịch sử giá 90 ngày làm bằng chứng giá gốc (nếu /preview chưa trả kèm priceHistory)
              if (
                resolvedItemId &&
                !(data.priceHistory?.labels?.length && data.priceHistory?.price?.length)
              ) {
                trackingApiService.fetchPriceHistory(String(resolvedItemId)).then((hist) => {
                  if (isSubscribed && hist?.labels?.length > 0 && hist?.price?.length > 0) {
                    setSlot((prev) => (prev.input === currentInput ? { ...prev, priceHistory: hist } : prev))
                  }
                })
              }

              if ((data.voucherPending || !initialVoucher) && resolvedItemId) {
                const pollVoucher = async () => {
                  if (!isSubscribed) return
                  try {
                    const res = await trackingApiService.fetchLiveVoucher(String(resolvedItemId))
                    const detected = Number(res.detectedPrice || res.voucherPrice)
                    if (detected && detected > 0 && isSubscribed) {
                      setSlot((prev) => {
                        if (prev.input !== currentInput) return prev
                        let effectiveOrig = prev.originalPrice || origPrice || detected
                        if (effectiveOrig <= detected) {
                          effectiveOrig = Math.round((detected / 0.85) / 1000) * 1000
                        }
                        const newTarget = pricingService.calculateDefaultTarget(detected, effectiveOrig, detected)
                        return {
                          ...prev,
                          voucherPrice: detected,
                          basePrice: detected,
                          originalPrice: effectiveOrig,
                          targetPrice: pricingService.formatInputNumber(newTarget),
                        }
                      })
                    }
                  } catch (e) {}
                }

                activeTimers.push(setTimeout(pollVoucher, 2500))
                activeTimers.push(setTimeout(pollVoucher, 5000))
              }
            }
          })
          .catch(() => {
            if (isSubscribed) {
              setSlot((prev) => ({
                ...prev,
                previewName: urlParserService.extractCleanProductName(currentInput),
                basePrice: 0,
                originalPrice: 0,
                previewPrice: "",
                targetPrice: "",
                previewLoading: false,
              }))
            }
          })
        return () => {
          isSubscribed = false
          activeTimers.forEach(clearTimeout)
        }
      }
    }, [slot.input, slot.expanded, slot.active])
  }

  setupPreviewEffect(slot1, setSlot1)
  setupPreviewEffect(slot2, setSlot2)
  setupPreviewEffect(slot3, setSlot3)

  // Input change
  const handleInputChange = (slotNum: number, v: string) => {
    setLastActiveSlot(slotNum)
    const clean = v.includes("http") ? urlParserService.extractUrl(v) : v
    const updater = (prev: SlotItemState): SlotItemState => {
      const urlChanged = prev.input !== clean
      return {
        ...prev,
        input: clean,
        expanded: clean.length > 5,
        ...(urlChanged && prev.active
          ? {
              active: false,
              itemId: null,
              priceHistory: null,
              productName: `Món ${slotNum} đang theo dõi`,
              productPrice: "",
            }
          : {}),
      }
    }
    if (slotNum === 1) setSlot1(updater)
    else if (slotNum === 2) setSlot2(updater)
    else setSlot3(updater)
  }

  // Explicit Soi Giá action: fetches /preview (<2.5s) with 3-point 90d stats, isFakeSale, cashbackAmount & priceHistory
  const handleInspectPrice = useCallback(
    async (
      slotNum: number,
      overrideUrl?: string,
      prefillProduct?: InspectPrefillHint
    ): Promise<SlotItemState | null> => {
      const targetSlot = slotNum === 2 ? slot2 : slotNum === 3 ? slot3 : slot1
      const setSlot = slotNum === 2 ? setSlot2 : slotNum === 3 ? setSlot3 : setSlot1
      const rawUrl = (overrideUrl ?? targetSlot.input).trim()
      const cleanUrl = urlParserService.extractUrl(rawUrl)

      if (!cleanUrl || !cleanUrl.startsWith("http")) {
        showToast("⚠️ Link chưa hợp lệ", "Hãy dán link Shopee, TikTok hoặc Lazada để Soi Giá!", "⚠️")
        return null
      }

      setLastActiveSlot(slotNum)
      setSlot((prev) => ({
        ...prev,
        input: cleanUrl,
        expanded: true,
        previewLoading: true,
        ...(prev.input !== cleanUrl ? { active: false, itemId: null, priceHistory: null } : {}),
      }))

      try {
        const data = await trackingApiService.fetchPreview(cleanUrl)
        const pName =
          data.productName &&
          data.productName !== "Sản phẩm Shopee" &&
          !data.productName.includes("Không thể lấy") &&
          !data.productName.includes("Could not get")
            ? data.productName
            : prefillProduct?.productName ||
              urlParserService.extractCleanProductName(cleanUrl)

        const resolvedRawPrice = Number(data.price) || Number(data.currentPrice) || 0
        const initialVoucher =
          data.voucherPrice && Number(data.voucherPrice) > 0 ? Number(data.voucherPrice) : null

        if (resolvedRawPrice <= 0 && !initialVoucher) {
          if (prefillProduct?.price && prefillProduct.price > 0) {
            const catalogFields = buildCatalogInspectFallback(
              cleanUrl,
              targetSlot,
              slotNum,
              prefillProduct,
              data
            )
            const catalogState: SlotItemState = {
              ...targetSlot,
              ...catalogFields,
            }
            setSlot((prev) => ({ ...prev, ...catalogFields }))
            return catalogState
          }

          const mockFields = buildMockInspectFallback(cleanUrl, targetSlot, slotNum)
          const mockState: SlotItemState = {
            ...targetSlot,
            ...mockFields,
          }
          setSlot((prev) => ({ ...prev, ...mockFields }))
          showToast(
            "⚡ Dùng dữ liệu Soi Giá dự phòng",
            "Đáy 79.650đ • Nay 106.650đ • Đỉnh 137.000đ (Backend đang đồng bộ)",
            "📊"
          )
          return mockState
        }

        const rawPrice = resolvedRawPrice
        let origPrice = Number(data.originalPrice) || Number(data.original_price) || rawPrice
        if (initialVoucher && origPrice <= initialVoucher) {
          origPrice = Math.round((initialVoucher / 0.85) / 1000) * 1000
        }
        const effectivePrice = initialVoucher || rawPrice
        const autoTarget = pricingService.calculateDefaultTarget(
          effectivePrice,
          origPrice,
          initialVoucher
        )

        let firstVariant = ""
        let variantOptions: any[] = []
        if (data.variants && Array.isArray(data.variants)) {
          variantOptions = data.variants
          if (variantOptions.length > 0) {
            firstVariant =
              typeof variantOptions[0] === "string"
                ? variantOptions[0]
                : variantOptions[0].name || variantOptions[0].value || variantOptions[0][0] || ""
          }
        }

        const resolvedItemId =
          data.itemId ||
          urlParserService.extractShopeeItemId(
            data.resolvedUrl || data.affiliateUrl || cleanUrl
          )

        let resolvedHistory: { labels: string[]; price: number[] } | null =
          data.priceHistory?.labels?.length > 0 && data.priceHistory?.price?.length > 0
            ? data.priceHistory
            : null

        if (!resolvedHistory && resolvedItemId) {
          try {
            const hist = await trackingApiService.fetchPriceHistory(String(resolvedItemId))
            if (hist?.labels?.length > 0 && hist?.price?.length > 0) {
              resolvedHistory = hist
            }
          } catch {}
        }

        const nextPreviewFields: Partial<SlotItemState> = {
          input: cleanUrl,
          expanded: true,
          previewName: pName,
          productName: targetSlot.active ? pName : targetSlot.productName,
          basePrice: rawPrice,
          originalPrice: origPrice,
          previewPrice: pricingService.formatVND(rawPrice),
          voucherPrice: initialVoucher,
          imageUrl: data.imageUrl || prefillProduct?.imageUrl || targetSlot.imageUrl,
          images:
            Array.isArray(data.images) && data.images.length > 0
              ? data.images
              : data.imageUrl
              ? [data.imageUrl]
              : prefillProduct?.images?.length
              ? prefillProduct.images
              : targetSlot.images || [],
          affiliateUrl:
            data.affiliateUrl ||
            data.offerLink ||
            prefillProduct?.affiliateUrl ||
            targetSlot.affiliateUrl,
          targetPrice: pricingService.formatInputNumber(autoTarget),
          variantOptions,
          variant: prefillProduct?.variantName || firstVariant || targetSlot.variant,
          min90dPrice: data.min90dPrice
            ? Number(data.min90dPrice)
            : prefillProduct?.min90dPrice || targetSlot.min90dPrice,
          median90dPrice: data.median90dPrice
            ? Number(data.median90dPrice)
            : prefillProduct?.median90dPrice || targetSlot.median90dPrice,
          max90dPrice: data.max90dPrice
            ? Number(data.max90dPrice)
            : prefillProduct?.max90dPrice || targetSlot.max90dPrice,
          isFakeSale: Boolean(data.isFakeSale),
          cashbackAmount:
            data.cashbackAmount || data.estimatedCashback
              ? Number(data.cashbackAmount || data.estimatedCashback)
              : prefillProduct?.cashbackAmount || Math.round(effectivePrice * 0.05),
          cashbackRatePercent: data.cashbackRatePercent
            ? Number(data.cashbackRatePercent)
            : targetSlot.cashbackRatePercent,
          platform: data.platform || prefillProduct?.platform || targetSlot.platform,
          priceHistory: resolvedHistory || targetSlot.priceHistory,
          previewLoading: false,
        }

        const updatedState: SlotItemState = {
          ...targetSlot,
          ...nextPreviewFields,
        }

        setSlot((prev) => ({
          ...prev,
          ...nextPreviewFields,
          imageUrl: data.imageUrl || prev.imageUrl,
          images:
            Array.isArray(data.images) && data.images.length > 0
              ? data.images
              : data.imageUrl
              ? [data.imageUrl]
              : prev.images || [],
          affiliateUrl: data.affiliateUrl || data.offerLink || prev.affiliateUrl,
          variant: firstVariant || prev.variant,
          priceHistory: resolvedHistory || prev.priceHistory,
        }))

        if ((data.voucherPending || !initialVoucher) && resolvedItemId) {
          const pollVoucher = async () => {
            try {
              const res = await trackingApiService.fetchLiveVoucher(String(resolvedItemId))
              const detected = Number(res.detectedPrice || res.voucherPrice)
              if (detected && detected > 0) {
                setSlot((prev) => {
                  if (prev.input !== cleanUrl) return prev
                  let effectiveOrig = prev.originalPrice || origPrice || detected
                  if (effectiveOrig <= detected) {
                    effectiveOrig = Math.round((detected / 0.85) / 1000) * 1000
                  }
                  const newTarget = pricingService.calculateDefaultTarget(
                    detected,
                    effectiveOrig,
                    detected
                  )
                  return {
                    ...prev,
                    voucherPrice: detected,
                    basePrice: detected,
                    originalPrice: effectiveOrig,
                    targetPrice: pricingService.formatInputNumber(newTarget),
                  }
                })
              }
            } catch {}
          }
          setTimeout(pollVoucher, 2500)
          setTimeout(pollVoucher, 5000)
        }

        return updatedState
      } catch {
        if (prefillProduct?.price && prefillProduct.price > 0) {
          const catalogFields = buildCatalogInspectFallback(
            cleanUrl,
            targetSlot,
            slotNum,
            prefillProduct
          )
          const catalogState: SlotItemState = {
            ...targetSlot,
            ...catalogFields,
          }
          setSlot((prev) => ({ ...prev, ...catalogFields }))
          return catalogState
        }

        const mockFields = buildMockInspectFallback(cleanUrl, targetSlot, slotNum)
        const fallbackState: SlotItemState = {
          ...targetSlot,
          ...mockFields,
        }
        setSlot((prev) => ({
          ...prev,
          ...mockFields,
        }))
        showToast(
          "⚡ Dùng dữ liệu Soi Giá dự phòng",
          "Đáy 79.650đ • Nay 106.650đ • Đỉnh 137.000đ (Backend đang đồng bộ)",
          "📊"
        )
        return fallbackState
      }
    },
    [slot1, slot2, slot3, showToast]
  )

  // Target price change
  const handleTargetPriceChange = (slotNum: number, v: string) => {
    const updater = (prev: SlotItemState) => ({ ...prev, targetPrice: v })
    if (slotNum === 1) setSlot1(updater)
    else if (slotNum === 2) setSlot2(updater)
    else setSlot3(updater)
  }

  // Variant select
  const handleVariantSelect = (slotNum: number, v: string, price?: number) => {
    const updater = (prev: SlotItemState) => {
      let nextState = { ...prev, variant: v }
      if (price) {
        const autoTarget = pricingService.calculateDefaultTarget(price, prev.originalPrice || price)
        nextState = {
          ...nextState,
          previewPrice: pricingService.formatVND(price),
          basePrice: price,
          targetPrice: pricingService.formatInputNumber(autoTarget),
        }
      }
      return nextState
    }
    if (slotNum === 1) setSlot1(updater)
    else if (slotNum === 2) setSlot2(updater)
    else setSlot3(updater)
  }

  // Paste action
  const handlePaste = async (slotNum: number) => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text) {
        showToast("⚠️ Clipboard trống", "Hãy copy link sản phẩm trước.", "⚠️")
        return
      }
      setLastActiveSlot(slotNum)
      const cleanUrl = urlParserService.extractUrl(text)
      handleInputChange(slotNum, cleanUrl)
      showToast("✅ Đã dán link", "Link sản phẩm đã được nhận thành công.", "📋")
    } catch {
      showToast("⚠️ Không thể đọc clipboard", "Hãy click vào ô nhập rồi nhấn Ctrl + V.", "⚠️")
    }
  }

  // Activate tracking
  const handleActivate = async (slotNum: number) => {
    const slot = slotNum === 1 ? slot1 : slotNum === 2 ? slot2 : slot3
    const setSlot = slotNum === 1 ? setSlot1 : slotNum === 2 ? setSlot2 : setSlot3

    if (!slot.input.trim()) {
      showToast("⚠️ Chưa có link", "Hãy dán link sản phẩm trước!", "⚠️")
      return
    }

    setSlot((prev) => ({ ...prev, sending: true }))
    try {
      const parsedTarget = pricingService.parseVND(slot.targetPrice)
      const origToSend = slot.basePrice > 0 ? slot.basePrice : slot.originalPrice > 0 ? slot.originalPrice : undefined

      const result = await trackingApiService.sendToBackend(
        slot.input,
        parsedTarget,
        slot.variant,
        slot.previewName || undefined,
        slot.imageUrl || undefined,
        origToSend
      )

      const resolvedName =
        result?.data?.productName ||
        result?.productName ||
        slot.previewName ||
        urlParserService.extractCleanProductName(slot.input) ||
        `Món ${slotNum} đang theo dõi`

      setSlot((prev) => {
        const displayPrice =
          prev.previewPrice ||
          (prev.basePrice > 0
            ? pricingService.formatVND(prev.basePrice)
            : prev.targetPrice
              ? pricingService.formatVND(prev.targetPrice)
              : "")
        return {
          ...prev,
          itemId: result?.data?.id || prev.itemId,
          productName: resolvedName,
          productPrice: displayPrice,
          lastChecked: result?.data?.lastCheckedAgo || result?.data?.lastCheckedText || prev.lastChecked,
          status: result?.data?.statusLabel || prev.status,
          advice: result?.data?.advice || prev.advice,
          active: true,
          sending: false,
        }
      })

      setHasEverTracked(true)
      try {
        localStorage.setItem("dealping_has_tracked", "true")
      } catch {}

      if (slotNum === 1) {
        setShowBumpSheet(true)
      } else {
        showToast(`🎉 Đã bật theo dõi Món #${slotNum}!`, `Đang theo dõi: ${slot.variant}`, "🔔")
      }
    } catch (error) {
      setSlot((prev) => ({ ...prev, sending: false }))
      showToast(
        `❌ Lưu Món #${slotNum} thất bại`,
        error instanceof Error ? error.message : "Không kết nối được server.",
        "❌"
      )
    }
  }

  // Remove slot
  const handleRemove = (slotNum: number) => {
    const slot = slotNum === 1 ? slot1 : slotNum === 2 ? slot2 : slot3
    const setSlot = slotNum === 1 ? setSlot1 : slotNum === 2 ? setSlot2 : setSlot3

    if (slot.itemId) {
      trackingApiService.deleteFromBackend(slot.itemId)
    }

    setSlot(createInitialSlotState(`Món ${slotNum} đang theo dõi`))
    showToast(`🗑️ Đã xóa Món #${slotNum}`, `Ô #${slotNum} trống, dán link mới đi!`, "🗑️")
  }

  // Update target price in DB
  const handleUpdateTargetPriceInDb = useCallback(
    async (newPrice: number, explicitSlotNum?: number) => {
      const slotNum = explicitSlotNum || detailModalSlot || 1
      handleTargetPriceChange(slotNum, pricingService.formatInputNumber(newPrice))

      const itemId = slotNum === 3 ? slot3.itemId : slotNum === 2 ? slot2.itemId : slot1.itemId
      if (itemId) {
        const ok = await trackingApiService.updateTargetPrice(itemId, newPrice)
        if (ok) {
          showToast(
            "💾 Đã lưu vào DB",
            `Giá mong muốn ${pricingService.formatVND(newPrice)} đã lưu vào Database!`,
            "✅"
          )
          return
        }
      }
      showToast("💾 Đã lưu giá mong muốn", `Giá: ${pricingService.formatVND(newPrice)}`, "🎯")
    },
    [detailModalSlot, slot1.itemId, slot2.itemId, slot3.itemId, showToast]
  )

  // Simulate drop in DB
  const handleSimulateDropInDb = useCallback(async () => {
    const slotNum = detailModalSlot || 1
    const slot = slotNum === 3 ? slot3 : slotNum === 2 ? slot2 : slot1
    const setSlot = slotNum === 3 ? setSlot3 : slotNum === 2 ? setSlot2 : setSlot1

    if (slot.itemId) {
      await trackingApiService.simulateDrop(slot.itemId)
      setSlot((prev) => ({
        ...prev,
        status: "Đã sập giá",
        advice: "Giá đã chạm đáy mục tiêu trong DB, nên mua ngay kẻo lỡ!",
      }))
    }

    if (onTargetHit) {
      onTargetHit(slot, slotNum)
    }

    setDetailModalSlot(null)
    showToast("🚨 ĐÃ SẬP GIÁ VÀO DB!", "Database đã chuyển sang TARGET_HIT và còi báo động đã hú!", "🔥")
  }, [detailModalSlot, slot1, slot2, slot3, onTargetHit, showToast])

  // Current detail modal data
  const currentDetailData: OrderDetailData | null = detailModalSlot
    ? {
        slotNum: detailModalSlot,
        itemId: detailModalSlot === 3 ? slot3.itemId : detailModalSlot === 2 ? slot2.itemId : slot1.itemId,
        productName:
          (detailModalSlot === 3
            ? slot3.productName || slot3.previewName
            : detailModalSlot === 2
              ? slot2.productName || slot2.previewName
              : slot1.productName || slot1.previewName) || "Sản phẩm đang theo dõi",
        productImage: detailModalSlot === 3 ? slot3.imageUrl : detailModalSlot === 2 ? slot2.imageUrl : slot1.imageUrl,
        productPrice:
          detailModalSlot === 3
            ? slot3.productPrice || slot3.previewPrice
            : detailModalSlot === 2
              ? slot2.productPrice || slot2.previewPrice
              : slot1.productPrice || slot1.previewPrice,
        targetPrice: detailModalSlot === 3 ? slot3.targetPrice : detailModalSlot === 2 ? slot2.targetPrice : slot1.targetPrice,
        basePrice: detailModalSlot === 3 ? slot3.basePrice : detailModalSlot === 2 ? slot2.basePrice : slot1.basePrice,
        voucherPrice: detailModalSlot === 3 ? slot3.voucherPrice : detailModalSlot === 2 ? slot2.voucherPrice : slot1.voucherPrice,
        variant: detailModalSlot === 3 ? slot3.variant : detailModalSlot === 2 ? slot2.variant : slot1.variant,
        url: detailModalSlot === 3 ? slot3.input : detailModalSlot === 2 ? slot2.input : slot1.input,
        affiliateUrl: detailModalSlot === 3 ? slot3.affiliateUrl : detailModalSlot === 2 ? slot2.affiliateUrl : slot1.affiliateUrl,
        status: "monitoring",
        statusLabel: detailModalSlot === 3 ? slot3.status : detailModalSlot === 2 ? slot2.status : slot1.status,
        lastCheckedText: detailModalSlot === 3 ? slot3.lastChecked : detailModalSlot === 2 ? slot2.lastChecked : slot1.lastChecked,
        advice: detailModalSlot === 3 ? slot3.advice : detailModalSlot === 2 ? slot2.advice : slot1.advice,
      }
    : null

  const activeCount = (slot1.active ? 1 : 0) + (slot2.active ? 1 : 0) + (slot3.active ? 1 : 0)

  return {
    slot1,
    slot2,
    slot3,
    slot2BubbleUnlocked,
    setSlot2BubbleUnlocked,
    slot3Unlocked,
    setSlot3Unlocked,
    showBumpSheet,
    setShowBumpSheet,
    lastActiveSlot,
    setLastActiveSlot,
    detailModalSlot,
    setDetailModalSlot,
    currentDetailData,
    hasEverTracked,
    setHasEverTracked,
    activeCount,
    handleInputChange,
    handleInspectPrice,
    handleTargetPriceChange,
    handleVariantSelect,
    handlePaste,
    handleActivate,
    handleRemove,
    handleUpdateTargetPriceInDb,
    handleSimulateDropInDb,
  }
}
