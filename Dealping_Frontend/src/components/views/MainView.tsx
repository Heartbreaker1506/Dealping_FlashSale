import React, { useEffect, useMemo, useRef, useState } from "react"
import { BubbleData, SpotlightStep, View } from "../../types"
import { UnlockModal, BumpSheet, SlotControlModal } from "../modals"
import { ARTryOnProduct } from "../modals/ARTryOnModal"
import { InspectPrefillHint, SlotItemState } from "../../hooks/useTrackingSlots"
import {
  handleImageErrorWithProxy,
  preloadBackgroundRemoval,
  pricingService,
  urlParserService,
} from "../../services"
import { BePingVisor, useBePingVoice } from "../mascot"
import { FramelessSlotWheel } from "../slots"
import {
  buildDrumSlotOptions,
  computeSlotAnalytics,
  formatCompactK,
  getBePingPriceAdvice,
} from "./v7SpatialHelpers"

interface MainViewProps {
  bubbles: BubbleData[]
  onPopBubble: (id: number) => void
  onExpireBubble?: (id: number) => void
  bubblesPopped: number
  spotlightStep: SpotlightStep
  slot1InputRef?: React.RefObject<HTMLInputElement | null>
  slot1: SlotItemState
  slot2: SlotItemState
  slot3: SlotItemState
  slot2BubbleUnlocked: boolean
  slot3Unlocked: boolean
  activeCount: number
  maxSlots: number
  onInputChange: (slotNum: number, v: string) => void
  onInspectPrice?: (
    slotNum: number,
    overrideUrl?: string,
    prefillProduct?: InspectPrefillHint
  ) => Promise<SlotItemState | null>
  onTargetPriceChange: (slotNum: number, v: string) => void
  onUpdateTargetPriceInDb?: (
    newPrice: number,
    explicitSlotNum?: number
  ) => Promise<void>
  onVariantSelect: (slotNum: number, v: string, price?: number) => void
  onPaste: (slotNum: number) => void
  onActivate: (slotNum: number) => Promise<void> | void
  onRemove: (slotNum: number) => void
  onViewDetails: (slotNum: number) => void
  onTestAlarm: () => void
  alarmLoading: boolean
  isMenuOpen: boolean
  onToggleMenu: () => void
  onNavigate: (view: View) => void
  canLeaveFeedback: boolean
  onOpenFeedback: () => void
  onBlockedFeedbackClick: () => void
  showUnlockModal: boolean
  onCloseUnlockModal: () => void
  showBumpSheet: boolean
  onCloseBumpSheet: () => void
  isDark?: boolean
  onToggleTheme?: () => void
  onRestartTutorial?: () => void
  onOpenAIChat?: () => void
  onOpenARModal?: (product: ARTryOnProduct | null, slotNum?: number) => void
  externalInspectRequest?: {
    slotNum: number
    url: string
    prefill?: InspectPrefillHint
    nonce: number
  } | null
}

type FeaturePillar = "history" | "cashback" | "wardrobe"

export function MainView({
  slot1InputRef,
  slot1,
  slot2,
  slot3,
  onInputChange,
  onInspectPrice,
  onTargetPriceChange,
  onUpdateTargetPriceInDb,
  onVariantSelect,
  onActivate,
  onRemove,
  onOpenFeedback,
  showUnlockModal,
  onCloseUnlockModal,
  showBumpSheet,
  onCloseBumpSheet,
  onOpenAIChat,
  onOpenARModal,
  externalInspectRequest,
}: MainViewProps) {
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  )

  const [selectedSlotIdx, setSelectedSlotIdx] = useState(0)
  const [isWheelOpen, setIsWheelOpen] = useState(false)
  const [controlModalSlot, setControlModalSlot] = useState<number | null>(null)
  const handledInspectNonceRef = useRef<number>(0)

  const {
    isSpeaking,
    promptText,
    subHint,
    audioBarsRef,
    speakWithLipSync,
    setPromptDisplay,
    triggerWelcomeSpeech,
  } = useBePingVoice()

  useEffect(() => {
    if (typeof window === "undefined") return
    const mq = window.matchMedia("(min-width: 1024px)")
    const onChange = (e: MediaQueryListEvent) => setIsDesktopViewport(e.matches)
    setIsDesktopViewport(mq.matches)
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [])

  // Silently preload background removal model in idle time to make 3D AR instant
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void preloadBackgroundRemoval()
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!externalInspectRequest) return
    if (externalInspectRequest.nonce <= handledInspectNonceRef.current) return
    handledInspectNonceRef.current = externalInspectRequest.nonce

    const targetNum =
      externalInspectRequest.slotNum >= 1 && externalInspectRequest.slotNum <= 3
        ? externalInspectRequest.slotNum
        : 1
    setSelectedSlotIdx(targetNum - 1)
    void handleSoiGia(
      targetNum,
      externalInspectRequest.url,
      externalInspectRequest.prefill
    )
  }, [externalInspectRequest])

  const drumSlots = useMemo(
    () => buildDrumSlotOptions(slot1, slot2, slot3),
    [slot1, slot2, slot3]
  )

  const getSlotByNum = (num: number): SlotItemState => {
    if (num === 2) return slot2
    if (num === 3) return slot3
    return slot1
  }

  const selectedSlotOption = drumSlots[selectedSlotIdx] || drumSlots[0]
  const mappedRealSlotNum =
    selectedSlotOption.slotNum <= 3 ? selectedSlotOption.slotNum : 1
  const activeSlotState = getSlotByNum(mappedRealSlotNum)

  const analytics = useMemo(
    () => computeSlotAnalytics(activeSlotState, mappedRealSlotNum),
    [activeSlotState, mappedRealSlotNum]
  )

  // Keep Bé Ping prompt synchronized whenever selected slot's DB data hydrates or changes
  useEffect(() => {
    if (analytics.hasProduct && analytics.currentPrice > 0) {
      const advice = getBePingPriceAdvice(analytics)
      setPromptDisplay(advice.displayPrompt, advice.subHint)
    } else if (!analytics.hasProduct) {
      setPromptDisplay(
        "Hôm nay bạn cần mua món gì?",
        "Chạm vào Bé Ping hoặc dán link Shopee rồi bấm Soi Giá"
      )
    }
  }, [
    mappedRealSlotNum,
    analytics.hasProduct,
    analytics.currentPrice,
    analytics.isNearBottom,
    analytics.min90,
    analytics.max90,
    setPromptDisplay,
  ])

  const selectSlotByIndex = (nextIdx: number, shouldSpeak: boolean) => {
    setSelectedSlotIdx(nextIdx)
    const option = drumSlots[nextIdx] || drumSlots[0]
    const realNum = option.slotNum <= 3 ? option.slotNum : 1
    const nextState = getSlotByNum(realNum)
    const nextAnalytics = computeSlotAnalytics(nextState, realNum)
    const advice = getBePingPriceAdvice(nextAnalytics)

    if (shouldSpeak && nextAnalytics.hasProduct && nextAnalytics.currentPrice > 0) {
      speakWithLipSync(advice.speechText, advice.displayPrompt, advice.subHint)
    } else {
      setPromptDisplay(advice.displayPrompt, advice.subHint)
    }
  }

  const handleSlotInputEdit = (val: string) => {
    const clean = val.includes("http") ? urlParserService.extractUrl(val) : val
    if (selectedSlotOption.slotNum > 3) {
      setSelectedSlotIdx(0)
      onInputChange(1, clean)
    } else {
      onInputChange(mappedRealSlotNum, clean)
    }
  }

  const handleSoiGia = async (
    explicitSlotNum?: number,
    explicitUrl?: string,
    prefillProduct?: InspectPrefillHint
  ) => {
    if (!explicitSlotNum && selectedSlotOption.slotNum > 3) {
      setSelectedSlotIdx(0)
      setIsWheelOpen(false)
      speakWithLipSync(
        "Slot mở rộng sắp ra mắt! Mình đã chuyển về Slot 01 sẵn sàng cho bạn rồi nhé.",
        "Đã chuyển sang Slot 01!"
      )
      return
    }

    const targetSlotNum = explicitSlotNum ?? mappedRealSlotNum
    const rawInput = (explicitUrl ?? getSlotByNum(targetSlotNum).input).trim()
    setIsWheelOpen(false)

    if (!rawInput) {
      speakWithLipSync(
        "Hãy dán link sản phẩm Shopee vào ô này rồi bấm Soi Giá để mình kiểm tra lịch sử 90 ngày giúp bạn nhé!",
        "Hãy dán link Shopee rồi bấm Soi Giá!",
        "Hỗ trợ Shopee • TikTok Shop • Lazada"
      )
      const targetEl = document.getElementById(
        isDesktopViewport ? "webLinkInput" : "mainAndroidInput"
      )
      targetEl?.focus()
      return
    }

    if (explicitUrl) {
      onInputChange(targetSlotNum, explicitUrl)
    }

    // Step 1: Call Backend API (/preview + /deals/history) and attach to exact Slot
    const inspected = onInspectPrice
      ? await onInspectPrice(targetSlotNum, rawInput, prefillProduct)
      : getSlotByNum(targetSlotNum)

    const resolvedSlot = inspected || getSlotByNum(targetSlotNum)
    const freshAnalytics = computeSlotAnalytics(resolvedSlot, targetSlotNum)
    const advice = getBePingPriceAdvice(freshAnalytics)

    // Step 2 & 3: Trigger Bé Ping voice & waveform + pop up control modal
    speakWithLipSync(advice.speechText, advice.displayPrompt, advice.subHint)
    setControlModalSlot(targetSlotNum)
  }

  const handleActivateFeature = (feat: FeaturePillar) => {
    if (feat === "history") {
      const advice = getBePingPriceAdvice(analytics)
      speakWithLipSync(advice.speechText, advice.displayPrompt, advice.subHint)
      if (analytics.hasProduct) {
        setControlModalSlot(mappedRealSlotNum)
      }
      return
    }

    if (feat === "cashback") {
      if (analytics.hasProduct && analytics.buyUrl) {
        const cbFormatted =
          analytics.cashbackAmount > 0
            ? pricingService.formatVND(analytics.cashbackAmount)
            : `${analytics.cashbackRatePct}%`
        speakWithLipSync(
          `Đơn hàng này được hoàn tiền cộng ${analytics.cashbackRatePct} phần trăm, tương đương ${cbFormatted}. Đang mở trang mua hàng cho bạn!`,
          `Hoàn tiền +${analytics.cashbackRatePct}% (${cbFormatted}) — Đang mở sàn mua hàng!`
        )
        window.open(analytics.buyUrl, "_blank", "noopener,noreferrer")
      } else {
        speakWithLipSync(
          `Hãy dán link và bấm Soi Giá trước để mình tính hoàn tiền cộng ${analytics.cashbackRatePct} phần trăm và mở link mua hàng nhé!`,
          `Dán link & Soi Giá để mở link nhận hoàn tiền +${analytics.cashbackRatePct}%!`
        )
      }
      return
    }

    if (feat === "wardrobe") {
      speakWithLipSync(
        analytics.hasProduct
          ? `Đang mở Tủ Đồ 3D AR để tách nền và ướm thử ${analytics.name} nhé!`
          : "Đang mở Tủ Đồ 3D AR! Bạn có thể bật camera, tải ảnh hoặc thử ngay mẫu đồ!",
        analytics.hasProduct
          ? `Đang mở 3D AR cho ${analytics.name}`
          : "Tủ Đồ 3D AR — Tách nền & ướm thử tức thì",
        "Proxy CORS + AI Tách Nền + Camera Khóa Vai"
      )
      onOpenARModal?.(
        analytics.hasProduct
          ? {
              productName: analytics.name,
              imageUrl: activeSlotState.imageUrl ?? undefined,
              images: activeSlotState.images,
              price: analytics.currentPrice,
              buyUrl: analytics.buyUrl,
            }
          : null,
        mappedRealSlotNum
      )
    }
  }

  // Modal state bound strictly to whichever Slot opened the control popup
  const modalSlotState =
    controlModalSlot !== null ? getSlotByNum(controlModalSlot) : activeSlotState
  const modalAnalytics = useMemo(
    () =>
      computeSlotAnalytics(
        modalSlotState,
        controlModalSlot !== null ? controlModalSlot : mappedRealSlotNum
      ),
    [modalSlotState, controlModalSlot, mappedRealSlotNum]
  )

  return (
    <div className="flex-1 flex flex-col w-full relative z-10 overflow-x-hidden">
      {/* =================================================================== */}
      {/* 1. MÀN MOBILE (EXTENSION / APP): KHÔNG KHUNG HỘP + FRAMELESS WHEEL  */}
      {/* =================================================================== */}
      {!isDesktopViewport ? (
        <div
          data-dark-surface="true"
          className="relative flex-1 w-full max-w-md mx-auto flex flex-col justify-between px-4 sm:px-5 pt-1 pb-4 overflow-hidden"
        >
          {/* Dark Blurred Backdrop when Drum Wheel is open (Tap to dismiss) */}
          {isWheelOpen && (
            <div
              onClick={() => {
                setIsWheelOpen(false)
                selectSlotByIndex(selectedSlotIdx, true)
              }}
              className="fixed inset-0 z-20 bg-black/70 backdrop-blur-[4px] transition-opacity duration-300"
            />
          )}

          {/* CENTER: ĐẦU BÉ PING CỬ ĐỘNG & NHÉP MIỆNG 60FPS */}
          <div
            id="radar-header-area"
            className={`relative z-10 flex-1 flex flex-col items-center justify-center my-auto transition-all duration-300 ${
              isWheelOpen
                ? "opacity-20 blur-[4px] scale-95 pointer-events-none"
                : ""
            }`}
          >
            <BePingVisor
              isSpeaking={isSpeaking}
              audioBarsRef={audioBarsRef}
              onTap={triggerWelcomeSpeech}
              size="mobile"
            />

            <p className="mt-4 text-sm font-semibold text-white text-center tracking-tight px-3 transition-all">
              {promptText}
            </p>
            <span className="text-[11px] text-cyan-300/80 mt-1 font-medium text-center px-3">
              {subHint}
            </span>

            {onOpenAIChat && (
              <button
                type="button"
                onClick={onOpenAIChat}
                className="mt-2.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-cyan-500/20 to-violet-500/25 hover:from-cyan-500/30 hover:to-violet-500/35 border border-cyan-400/40 text-[11px] font-bold text-cyan-200 shadow-md active:scale-95 transition cursor-pointer"
              >
                💬 Hỏi Bé Ping AI • Lọc shop 4.9–5.0⭐
              </button>
            )}

            {/* Concise Active Slot Product Pill Card */}
            {analytics.hasProduct && (
              <div
                onClick={() => setControlModalSlot(mappedRealSlotNum)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setControlModalSlot(mappedRealSlotNum)
                  }
                }}
                className="mt-4 w-full glass-surface p-3 rounded-2xl border border-cyan-400/30 transition-all cursor-pointer active:scale-98"
              >
                <div className="flex items-center justify-between text-[11px] mb-1.5">
                  <span className="font-semibold text-cyan-300">
                    Slot 0{mappedRealSlotNum} • Lịch Sử 90 Ngày
                  </span>
                  <span
                    className={`text-[10px] font-bold ${
                      analytics.isFakeHike ? "text-rose-400" : "text-emerald-400"
                    }`}
                  >
                    {analytics.isFakeHike
                      ? "🔴 Giá neo cao"
                      : "🟢 Vùng đáy hời"}{" "}
                    • Mở bảng chọn →
                  </span>
                </div>
                <div className="flex items-center gap-3 bg-slate-900/80 p-2 rounded-xl border border-white/10">
                  {activeSlotState.imageUrl ? (
                    <img
                      src={activeSlotState.imageUrl}
                      alt={analytics.name}
                      className="w-10 h-10 rounded-lg object-cover bg-slate-800 shrink-0"
                      onError={(e) =>
                        handleImageErrorWithProxy(
                          e.currentTarget,
                          activeSlotState.imageUrl
                        )
                      }
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-slate-800 flex items-center justify-center text-base shrink-0">
                      🛍️
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {analytics.name}
                    </p>
                    <p className="text-[11px] text-emerald-400 font-bold">
                      {analytics.currentPrice > 0
                        ? pricingService.formatVND(analytics.currentPrice)
                        : "Đang quét giá..."}{" "}
                      {analytics.cashbackAmount > 0 && (
                        <span className="text-[10px] text-slate-400 font-normal">
                          (Hoàn +{formatCompactK(analytics.cashbackAmount)})
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* BOTTOM: FRAMELESS iOS SLOT WHEEL + 3 BOTTOM FEATURE BUTTONS */}
          <div className="relative z-30 space-y-3 pt-2 pb-1">
            <FramelessSlotWheel
              slots={drumSlots}
              selectedIndex={selectedSlotIdx}
              onSelectIndex={(idx, settled) =>
                selectSlotByIndex(idx, Boolean(settled))
              }
              inputValue={activeSlotState.input}
              onInputChange={handleSlotInputEdit}
              onInspectPrice={() => void handleSoiGia()}
              isWheelOpen={isWheelOpen}
              onOpenWheel={() => setIsWheelOpen(true)}
              onCloseWheel={() => {
                setIsWheelOpen(false)
                selectSlotByIndex(selectedSlotIdx, true)
              }}
              inputRef={!isDesktopViewport ? slot1InputRef : undefined}
              isSending={activeSlotState.sending}
              isPreviewLoading={activeSlotState.previewLoading}
            />

            {/* 3 PILLAR BUTTONS — DIMMED 80-85% + BLUR 4PX WHILE SCROLLING SLOTS */}
            <div
              className={`grid grid-cols-3 gap-2 pt-0.5 transition-all duration-300 ${
                isWheelOpen ? "opacity-15 blur-[4px] pointer-events-none" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => handleActivateFeature("history")}
                className="tactile-btn glass-surface py-2.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-1 border border-white/10 hover:border-cyan-400/40 cursor-pointer"
              >
                <svg
                  className="w-4 h-4 text-cyan-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M3 3v18h18" />
                  <path d="m19 9-5 5-4-4-3 3" />
                </svg>
                <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">
                  Lịch Sử Giá
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleActivateFeature("cashback")}
                className="tactile-btn glass-surface py-2.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-1 border border-white/10 hover:border-emerald-400/40 cursor-pointer"
              >
                <svg
                  className="w-4 h-4 text-emerald-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
                  <path d="M12 18V6" />
                </svg>
                <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">
                  Hoàn Tiền
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleActivateFeature("wardrobe")}
                className="tactile-btn glass-surface py-2.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-1 border border-white/10 hover:border-violet-400/40 cursor-pointer"
              >
                <svg
                  className="w-4 h-4 text-violet-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
                </svg>
                <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">
                  Tủ Đồ
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ================================================================= */
        /* 2. MÀN DESKTOP WEB: SPATIAL 3D (3 KHỐI SAU LƯNG z-10, ORB z-30)   */
        /* ================================================================= */
        <div className="flex-1 w-full max-w-6xl mx-auto px-4 lg:px-8 py-4 flex flex-col justify-center">
          <div
            data-dark-surface="true"
            className="perspective-stage relative w-full h-[calc(100vh-92px)] min-h-[560px] max-h-[680px] rounded-[36px] border border-white/10 glass-surface overflow-hidden flex items-center justify-center p-8"
          >
            {/* 3D LAYERED STAGE: 3 BEHIND MODULES (z-10, negative translateZ) + BE PING ORB (z-30) */}
            <div className="relative flex items-center justify-center w-full h-full">
              {/* KHUNG 1 — SAU LƯNG BÊN TRÁI (z-10): Lịch Sử Giá 90 Ngày */}
              <div
                onClick={() => handleActivateFeature("history")}
                className="card-behind-left cursor-pointer absolute z-10 w-80 glass-surface p-5 pr-14 rounded-3xl border border-white/10"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-400 shrink-0">
                      <svg
                        className="w-4 h-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="M3 3v18h18" />
                        <path d="m19 9-5 5-4-4-3 3" />
                      </svg>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">
                        Lịch Sử Giá 90 Ngày
                      </h4>
                      <p className="text-[10px] text-slate-400">
                        Slot 0{mappedRealSlotNum} • Soi đáy & canh giá
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 pt-2.5 border-t border-white/10 text-[11px] text-slate-300">
                  {analytics.hasProduct && analytics.currentPrice > 0 ? (
                    <>
                      <div className="flex justify-between items-center text-[10px] text-slate-400 mb-1.5">
                        <span>
                          Đáy:{" "}
                          <strong className="text-cyan-300 font-bold">
                            {pricingService.formatVND(analytics.min90)}
                          </strong>
                        </span>
                        <span>
                          Nay:{" "}
                          <strong className="text-emerald-400 font-bold">
                            {pricingService.formatVND(analytics.currentPrice)}
                          </strong>
                        </span>
                        <span>Đỉnh: {formatCompactK(analytics.max90)}</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 ${
                            analytics.isFakeHike
                              ? "bg-gradient-to-r from-amber-400 to-rose-500"
                              : "bg-gradient-to-r from-cyan-400 to-emerald-400"
                          }`}
                          style={{ width: `${analytics.progressPct}%` }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px]">
                        <span
                          className={`font-bold ${
                            analytics.isFakeHike
                              ? "text-rose-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {analytics.isFakeHike
                            ? "🔴 Neo giá cao"
                            : "🟢 Vùng đáy 90d"}
                        </span>
                        <span className="text-cyan-300 font-semibold">
                          Bấm để chọn Nấc Giá →
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between items-center text-[10px] text-slate-400 mb-1.5">
                        <span>
                          Đáy:{" "}
                          <strong className="text-cyan-300">Sẵn sàng</strong>
                        </span>
                        <span>
                          Nay:{" "}
                          <strong className="text-emerald-400">Chờ link</strong>
                        </span>
                        <span>Đỉnh: 90d</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div className="w-[28%] h-full bg-gradient-to-r from-cyan-400 to-emerald-400 opacity-70" />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* KHUNG 2 — SAU LƯNG BÊN PHẢI (z-10): Hoàn Tiền (+5%) */}
              <div
                onClick={() => handleActivateFeature("cashback")}
                className="card-behind-right cursor-pointer absolute z-10 w-80 glass-surface p-5 pl-14 rounded-3xl border border-white/10"
              >
                <div className="flex items-center gap-2.5 mb-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
                    <svg
                      className="w-4 h-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
                      <path d="M12 18V6" />
                    </svg>
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Hoàn Tiền Đa Sàn (+{analytics.cashbackRatePct}%)
                    </h4>
                    <p className="text-[10px] text-slate-400">
                      Trích hoa hồng trực tiếp về ví
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 pt-2.5 border-t border-white/10 text-[11px] text-slate-300">
                  {analytics.hasProduct && analytics.cashbackAmount > 0 ? (
                    <>
                      <p className="text-[11px] text-emerald-400 font-bold">
                        +{pricingService.formatVND(analytics.cashbackAmount)} hoàn
                        lại (+{analytics.cashbackRatePct}%)
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Bấm để mở ngay link mua hàng →
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] text-emerald-400 font-bold">
                        Hoàn +5% giá trị đơn hàng
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Soi Giá xong bấm để mở link mua
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* KHUNG 3 — SAU LƯNG PHÍA TRÊN (z-10): Tủ Đồ 3D (Sắp ra mắt) */}
              <div
                onClick={() => handleActivateFeature("wardrobe")}
                className="card-behind-top cursor-pointer absolute z-10 w-80 glass-surface px-5 py-3.5 pb-9 rounded-3xl border border-white/10 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-400 shrink-0 overflow-hidden">
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
                  </svg>
                </div>
                <div className="text-left min-w-0 flex-1">
                  <h4 className="text-xs font-bold text-white">Tủ Đồ 3D AR</h4>
                  <p className="text-[10px] text-violet-300 font-semibold truncate">
                    {analytics.hasProduct
                      ? "Tách nền PNG & ướm thử ngay →"
                      : "Mặc thử 3D AI qua Camera →"}
                  </p>
                </div>
              </div>

              {/* FOREGROUND ORB: ĐẦU BÉ PING NỔI Ở TIỀN CẢNH (z-30) */}
              <div
                id="radar-header-area"
                className="relative z-30 flex flex-col items-center justify-center text-center mt-6"
              >
                <BePingVisor
                  isSpeaking={isSpeaking}
                  audioBarsRef={audioBarsRef}
                  onTap={triggerWelcomeSpeech}
                  size="desktop"
                />

                <h3 className="mt-3 text-base font-bold text-white tracking-tight bg-[#060911]/90 px-4 py-1.5 rounded-full border border-white/10 backdrop-blur-md shadow-lg max-w-xl truncate">
                  {promptText}
                </h3>
                <span className="text-[11px] text-slate-300 mt-1 max-w-md truncate">
                  {subHint}
                </span>

                {onOpenAIChat && (
                  <button
                    type="button"
                    onClick={onOpenAIChat}
                    className="mt-2.5 px-4 py-1.5 rounded-full bg-gradient-to-r from-cyan-500/20 to-violet-500/25 hover:from-cyan-500/30 hover:to-violet-500/35 border border-cyan-400/45 text-xs font-bold text-cyan-200 shadow-lg active:scale-95 transition cursor-pointer"
                  >
                    💬 Hỏi Bé Ping AI • Lọc shop 4.9–5.0⭐
                  </button>
                )}
              </div>
            </div>

            {/* THANH DÁN LINK & CHỌN SLOT Ở ĐÁY KHÔNG GIAN (z-40) */}
            <div className="absolute bottom-5 z-40 w-full max-w-2xl px-4">
              <div className="glass-surface p-2 rounded-2xl border border-white/20 flex items-center gap-2 shadow-2xl">
                <select
                  aria-label="Chọn Slot"
                  value={mappedRealSlotNum}
                  onChange={(e) => {
                    const nextNum = Number(e.target.value)
                    selectSlotByIndex(nextNum - 1, true)
                  }}
                  onWheel={(e) => {
                    e.preventDefault()
                    const nextIdx =
                      e.deltaY > 0
                        ? (mappedRealSlotNum % 3)
                        : ((mappedRealSlotNum + 1) % 3)
                    selectSlotByIndex(nextIdx, false)
                  }}
                  className="bg-slate-950/90 border border-white/15 rounded-xl px-3 py-3 text-xs font-bold text-cyan-300 focus:outline-none focus:border-cyan-400 cursor-pointer shrink-0"
                >
                  <option value={1}>Slot 01</option>
                  <option value={2}>Slot 02</option>
                  <option value={3}>Slot 03</option>
                </select>

                <input
                  id="webLinkInput"
                  ref={isDesktopViewport ? slot1InputRef : undefined}
                  type="text"
                  value={activeSlotState.input}
                  onChange={(e) => handleSlotInputEdit(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData("text")
                    if (pasted) {
                      e.preventDefault()
                      handleSlotInputEdit(pasted)
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      void handleSoiGia()
                    }
                  }}
                  placeholder="Dán link Shopee vào đây..."
                  className="flex-1 min-w-0 bg-slate-950/85 border border-white/10 rounded-xl px-4 py-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                />

                <button
                  type="button"
                  onClick={() => void handleSoiGia()}
                  disabled={activeSlotState.sending || activeSlotState.previewLoading}
                  className="px-5 py-3 rounded-xl bg-cyan-400 text-slate-950 font-extrabold text-xs tactile-btn whitespace-nowrap cursor-pointer shadow-lg shadow-cyan-500/20 disabled:opacity-60 flex items-center gap-1.5 shrink-0"
                  title="Soi giá 90 ngày & bật cảnh báo"
                >
                  {activeSlotState.sending || activeSlotState.previewLoading ? (
                    <>
                      <span className="inline-block w-3.5 h-3.5 border-2 border-slate-950/30 border-t-slate-950 rounded-full animate-spin" />
                      <span>Đang soi...</span>
                    </>
                  ) : (
                    <>
                      <svg
                        className="w-3.5 h-3.5 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                      >
                        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                        <line x1="12" x2="12" y1="19" y2="22" />
                      </svg>
                      <span>Soi Giá</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Control Modal: 90d Price Chart + Tiers (Nấc 1 / Nấc 2) + Custom Target + 24/7 Tracking / Buy / Swap */}
      <SlotControlModal
        isOpen={controlModalSlot !== null}
        onClose={() => setControlModalSlot(null)}
        slotNum={controlModalSlot ?? mappedRealSlotNum}
        slot={modalSlotState}
        analytics={modalAnalytics}
        onTargetPriceChange={(v) =>
          onTargetPriceChange(controlModalSlot ?? mappedRealSlotNum, v)
        }
        onVariantSelect={(variant, price) =>
          onVariantSelect(controlModalSlot ?? mappedRealSlotNum, variant, price)
        }
        onActivateTracking={async () => {
          const targetSlotNum = controlModalSlot ?? mappedRealSlotNum
          if (modalSlotState.active && modalSlotState.itemId && onUpdateTargetPriceInDb) {
            const parsedTarget = pricingService.parseVND(modalSlotState.targetPrice)
            if (parsedTarget > 0) {
              await onUpdateTargetPriceInDb(parsedTarget, targetSlotNum)
            }
          } else {
            await onActivate(targetSlotNum)
          }
          setControlModalSlot(null)
        }}
        onOpenStore={() => {
          if (modalAnalytics.buyUrl) {
            window.open(modalAnalytics.buyUrl, "_blank", "noopener,noreferrer")
          }
        }}
        onChangeProduct={() => {
          const targetSlotNum = controlModalSlot ?? mappedRealSlotNum
          onRemove(targetSlotNum)
          setControlModalSlot(null)
        }}
        onOpenAR={() => {
          const targetSlotNum = controlModalSlot ?? mappedRealSlotNum
          setControlModalSlot(null)
          onOpenARModal?.(
            modalAnalytics.hasProduct
              ? {
                  productName: modalAnalytics.name,
                  imageUrl: modalSlotState.imageUrl ?? undefined,
                  images: modalSlotState.images,
                  price: modalAnalytics.currentPrice,
                  buyUrl: modalAnalytics.buyUrl,
                }
              : null,
            targetSlotNum
          )
        }}
      />

      {/* Unlock Modal */}
      <UnlockModal isOpen={showUnlockModal} onClose={onCloseUnlockModal} />

      {/* Bump Sheet Reassurance */}
      <BumpSheet
        isOpen={showBumpSheet}
        onClose={onCloseBumpSheet}
        slot3Unlocked={true}
        onOpenFeedback={onOpenFeedback}
        slot1Variant={slot1.variant}
      />
    </div>
  )
}
