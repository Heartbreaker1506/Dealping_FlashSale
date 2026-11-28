import React, { useEffect, useMemo, useState } from "react"
import { BubbleData, SpotlightStep, View } from "../../types"
import { UnlockModal, BumpSheet } from "../modals"
import { SlotItemState } from "../../hooks/useTrackingSlots"
import { pricingService } from "../../services"
import { BePingVisor, useBePingVoice } from "../mascot"
import { FramelessSlotWheel } from "../slots"
import {
  buildDrumSlotOptions,
  computeSlotAnalytics,
  formatCompactK,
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
  onTargetPriceChange: (slotNum: number, v: string) => void
  onVariantSelect: (slotNum: number, v: string, price?: number) => void
  onPaste: (slotNum: number) => void
  onActivate: (slotNum: number) => void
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
}

type FeaturePillar = "history" | "cashback" | "wardrobe"

export function MainView({
  slot1InputRef,
  slot1,
  slot2,
  slot3,
  slot2BubbleUnlocked,
  slot3Unlocked,
  onInputChange,
  onPaste,
  onActivate,
  onViewDetails,
  onNavigate,
  onOpenFeedback,
  showUnlockModal,
  onCloseUnlockModal,
  showBumpSheet,
  onCloseBumpSheet,
}: MainViewProps) {
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  )

  const [selectedSlotIdx, setSelectedSlotIdx] = useState(0)
  const [isWheelOpen, setIsWheelOpen] = useState(false)
  const [showProductCard, setShowProductCard] = useState(false)
  const [activeWardrobePreview, setActiveWardrobePreview] = useState(false)
  const [connectedBanner, setConnectedBanner] = useState(false)

  const {
    isSpeaking,
    promptText,
    subHint,
    wordPulseBoostRef,
    speakWithLipSync,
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

  const drumSlots = useMemo(
    () =>
      buildDrumSlotOptions(
        slot1,
        slot2,
        slot3,
        slot2BubbleUnlocked,
        slot3Unlocked
      ),
    [slot1, slot2, slot3, slot2BubbleUnlocked, slot3Unlocked]
  )

  const selectedSlotOption = drumSlots[selectedSlotIdx] || drumSlots[0]
  const mappedRealSlotNum =
    selectedSlotOption.slotNum <= 3 ? selectedSlotOption.slotNum : 1
  const activeSlotState =
    mappedRealSlotNum === 2
      ? slot2
      : mappedRealSlotNum === 3
        ? slot3
        : slot1

  const analytics = useMemo(
    () => computeSlotAnalytics(activeSlotState, mappedRealSlotNum),
    [activeSlotState, mappedRealSlotNum]
  )

  // Keep product card visible whenever real tracking is active in the selected slot
  const shouldShowMobileCard = showProductCard || analytics.hasProduct

  const handleSlotInputEdit = (val: string) => {
    if (selectedSlotOption.slotNum > 3) {
      setSelectedSlotIdx(0)
      onInputChange(1, val)
    } else {
      onInputChange(selectedSlotOption.slotNum, val)
    }
  }

  const handleConfirmLink = () => {
    if (selectedSlotOption.slotNum === 3 && !slot3Unlocked) {
      setIsWheelOpen(false)
      speakWithLipSync(
        "Slot 03 đang chờ mở khóa. Hãy gửi một đánh giá ngắn để mở khóa Slot 03 miễn phí nhé!",
        "Gửi 1 Đánh Giá để mở khóa miễn phí Slot 03!",
        "Nhấp để mở mục Đánh Giá"
      )
      onOpenFeedback()
      return
    }

    if (selectedSlotOption.slotNum > 3) {
      setIsWheelOpen(false)
      setSelectedSlotIdx(0)
      speakWithLipSync(
        "Các Slot mở rộng VIP đang đồng bộ. Bé Ping chuyển bạn về Slot 01 sẵn sàng nhé!",
        "Đã chuyển sang Slot 01 để dán link nhanh!"
      )
      return
    }

    const trimmed = activeSlotState.input.trim()
    setIsWheelOpen(false)

    if (!trimmed) {
      speakWithLipSync(
        "Bạn hãy dán đường link Shopee, TikTok hoặc Lazada vào thanh bên dưới để Bé Ping kết nối nhé!",
        "Dán link sản phẩm vào thanh dưới để Bé Ping phân tích!",
        "Hỗ trợ Shopee • TikTok Shop • Lazada"
      )
      return
    }

    setShowProductCard(true)
    setConnectedBanner(true)
    void onActivate(mappedRealSlotNum)

    speakWithLipSync(
      `Đã lưu link vào ${selectedSlotOption.label}. Bạn muốn xem lịch sử giá chín mươi ngày hay mặc thử vào tủ đồ?`,
      `Đã lưu vào ${selectedSlotOption.label}! Xem Lịch Sử Giá hay Mặc Thử?`,
      "Đã kết nối Lịch Sử Giá 90d • Hoàn Tiền • Tủ Đồ 3D"
    )
  }

  const handleActivateFeature = (feat: FeaturePillar) => {
    if (feat === "history") {
      if (analytics.hasProduct && analytics.currentPrice > 0) {
        const minTxt = formatCompactK(analytics.min90)
        const nowTxt = formatCompactK(analytics.currentPrice)
        const maxTxt = formatCompactK(analytics.max90)
        const badgeTxt = analytics.isFakeHike
          ? "Cảnh báo có dấu hiệu nâng giá ảo!"
          : "Giá hiện tại đang ở vùng rất tốt!"
        speakWithLipSync(
          `Lịch sử giá chín mươi ngày: Giá đáy ${minTxt}, hiện tại ${nowTxt}. ${badgeTxt}`,
          `Lịch sử giá 90 ngày: Đáy ${minTxt} • Nay ${nowTxt} • Đỉnh ${maxTxt}`,
          badgeTxt
        )
      } else {
        speakWithLipSync(
          "Lịch sử giá chín mươi ngày: Hãy dán link sản phẩm để Bé Ping kiểm tra ngay biểu đồ đáy và đỉnh!",
          "Dán link để soi Lịch Sử Giá 90 Ngày chuẩn xác!",
          "Tự động phát hiện nâng giá ảo"
        )
      }
      return
    }

    if (feat === "cashback") {
      if (analytics.hasProduct && analytics.cashbackAmount > 0) {
        const cbFormatted = pricingService.formatVND(analytics.cashbackAmount)
        speakWithLipSync(
          `Đơn hàng này dự kiến được hoàn tiền ${cbFormatted} trực tiếp về ví thông qua mã Sub ID Shopee Mall.`,
          `Hoàn tiền dự kiến: +${cbFormatted} về ví của bạn`,
          "Tự động gắn mã Sub-ID Shopee Mall"
        )
      } else {
        speakWithLipSync(
          "Hoàn tiền Shopee Mall tự động trích hoa hồng trực tiếp về ví của bạn cho mỗi đơn hàng hợp lệ.",
          "Hoàn Tiền Shopee Mall • Trích hoa hồng trực tiếp về ví",
          "Tự động gắn mã Sub-ID Shopee Mall"
        )
      }
      return
    }

    if (feat === "wardrobe") {
      setActiveWardrobePreview((prev) => !prev)
      if (analytics.hasProduct) {
        speakWithLipSync(
          `Bạn có muốn mặc thử ${analytics.name} vào tủ đồ ba đê không?`,
          `Tủ đồ 3D: Sẵn sàng ướm thử ${analytics.name}!`,
          "Camera AR 60FPS & tách nền tự động"
        )
      } else {
        speakWithLipSync(
          "Tủ đồ ba đê cho phép ướm thử quần áo trực tiếp lên người theo thời gian thực.",
          "Tủ Đồ 3D (Mặc Thử): Ướm thử trực tiếp lên người",
          "Dán link áo/quần để tách nền tự động"
        )
      }
    }
  }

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
              onClick={() => setIsWheelOpen(false)}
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
                wordPulseBoostRef={wordPulseBoostRef}
                onTap={triggerWelcomeSpeech}
                size="mobile"
              />

              <p className="mt-5 text-sm font-semibold text-white text-center tracking-tight px-3 transition-all">
                {promptText}
              </p>
              <span className="text-[11px] text-cyan-300/80 mt-1 font-medium text-center px-3">
                {subHint}
              </span>

              {/* Active Product Recommendation / Tracked Pill Card */}
              {shouldShowMobileCard && analytics.hasProduct && (
                <div className="mt-4 w-full glass-surface p-3 rounded-2xl border border-cyan-400/30 transition-all">
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="font-semibold text-cyan-300">
                      ⭐ {analytics.tiers?.alreadyDiscountedPct ? `Đã giảm -${analytics.tiers.alreadyDiscountedPct}%` : "Shop Đề Xuất 90d"}
                    </span>
                    <button
                      type="button"
                      onClick={() => onViewDetails(mappedRealSlotNum)}
                      className={`text-[10px] font-semibold underline-offset-2 hover:underline cursor-pointer ${
                        analytics.isFakeHike ? "text-rose-400" : "text-emerald-400"
                      }`}
                    >
                      {analytics.isFakeHike ? "⚠️ Nghi nâng giá" : "Đáy 90 ngày • Chi tiết →"}
                    </button>
                  </div>
                  <div className="flex items-center gap-3 bg-slate-900/80 p-2 rounded-xl border border-white/10">
                    {activeSlotState.imageUrl ? (
                      <img
                        src={activeSlotState.imageUrl}
                        alt={analytics.name}
                        className="w-10 h-10 rounded-lg object-cover bg-slate-800 shrink-0"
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
                    <button
                      type="button"
                      onClick={() => handleActivateFeature("wardrobe")}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-400 text-slate-950 font-bold text-[10px] tactile-btn shrink-0 cursor-pointer"
                    >
                      Mặc Thử
                    </button>
                  </div>
                </div>
              )}

              {/* Optional 3D Wardrobe Quick Strip when tapped */}
              {activeWardrobePreview && !isWheelOpen && (
                <div className="mt-2.5 w-full px-3 py-2 rounded-xl bg-violet-500/15 border border-violet-400/35 flex items-center justify-between text-[11px] text-violet-200">
                  <span>
                    🧥 Tủ Đồ 3D:{" "}
                    {analytics.hasProduct
                      ? "Đã nạp mẫu sẵn sàng AR Camera"
                      : "Sẵn sàng tách nền áo tự động"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveWardrobePreview(false)}
                    className="text-violet-300 font-bold px-1.5 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>

            {/* BOTTOM: FRAMELESS iOS SLOT WHEEL + 3 BOTTOM FEATURE BUTTONS */}
            <div className="relative z-30 space-y-3 pt-2 pb-1">
              <FramelessSlotWheel
                slots={drumSlots}
                selectedIndex={selectedSlotIdx}
                onSelectIndex={(idx) => setSelectedSlotIdx(idx)}
                inputValue={activeSlotState.input}
                onInputChange={handleSlotInputEdit}
                onConfirmSave={handleConfirmLink}
                onMicAction={triggerWelcomeSpeech}
                isWheelOpen={isWheelOpen}
                onOpenWheel={() => setIsWheelOpen(true)}
                onCloseWheel={() => setIsWheelOpen(false)}
                inputRef={!isDesktopViewport ? slot1InputRef : undefined}
                isSending={activeSlotState.sending}
                isPreviewLoading={activeSlotState.previewLoading}
              />

              {/* 3 PILLAR BUTTONS — DIMMED 80-85% + BLUR 4PX WHILE SCROLLING SLOTS */}
              <div
                className={`grid grid-cols-3 gap-2 pt-0.5 transition-all duration-300 ${
                  isWheelOpen
                    ? "opacity-15 blur-[4px] pointer-events-none"
                    : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    handleActivateFeature("history")
                    if (analytics.hasProduct) {
                      onViewDetails(mappedRealSlotNum)
                    } else {
                      onNavigate("price_chart")
                    }
                  }}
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
            {/* Active Slot Status Indicator (Top Left inside Stage) */}
            <div className="absolute top-6 left-8 z-40 flex items-center gap-2">
              <span className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-white/5 border border-white/10 text-cyan-300">
                {selectedSlotOption.label} •{" "}
                {analytics.hasProduct ? "Đang theo dõi" : "Sẵn sàng"}
              </span>
            </div>

            {/* Active Connection Quick Chip at Top Right */}
            {analytics.hasProduct && (
              <div className="absolute top-6 right-8 z-40 flex items-center gap-2">
                <span className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 max-w-[260px] truncate">
                  ✓ {analytics.name}
                </span>
                <button
                  type="button"
                  onClick={() => onViewDetails(mappedRealSlotNum)}
                  className="px-3 py-1.5 rounded-full text-[11px] font-bold bg-white/10 hover:bg-white/20 text-white border border-white/15 transition cursor-pointer"
                >
                  Chi tiết & Nấc Giá →
                </button>
              </div>
            )}

            {/* 3D LAYERED STAGE: 3 BEHIND MODULES (z-10, negative translateZ) + BE PING ORB (z-30) */}
            <div className="relative flex items-center justify-center w-full h-full">
              {/* KHUNG 1 — SAU LƯNG BÊN TRÁI (z-10): Lịch Sử Giá 90 Ngày */}
              <div
                onClick={() => {
                  handleActivateFeature("history")
                }}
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
                        Soi đáy & canh giá tự động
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
                            ? "🔴 Dấu hiệu nâng giá ảo"
                            : "🟢 Vùng giá tốt / Đáy 90d"}
                        </span>
                        {analytics.tiers && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onViewDetails(mappedRealSlotNum)
                            }}
                            className="text-cyan-300 hover:underline font-semibold cursor-pointer"
                          >
                            Nấc 1: {formatCompactK(analytics.tiers.nac1_price)}
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between items-center text-[10px] text-slate-400 mb-1.5">
                        <span>
                          Đáy: <strong className="text-cyan-300">Sẵn sàng</strong>
                        </span>
                        <span>
                          Nay: <strong className="text-emerald-400">Chờ link</strong>
                        </span>
                        <span>Đỉnh: 90 ngày</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div className="w-[28%] h-full bg-gradient-to-r from-cyan-400 to-emerald-400 opacity-70" />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* KHUNG 2 — SAU LƯNG BÊN PHẢI (z-10): Hoàn Tiền Shopee Mall */}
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
                      Hoàn Tiền Shopee Mall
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
                        lại cho đơn này
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {connectedBanner || activeSlotState.affiliateUrl
                          ? "Đã gắn mã Sub-ID Shopee Mall"
                          : "Tự động gắn mã Sub-ID khi săn deal"}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] text-emerald-400 font-bold">
                        Hoàn ~6.5% giá trị đơn hàng
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Tự động gắn mã Sub-ID Shopee Mall
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* KHUNG 3 — SAU LƯNG PHÍA TRÊN (z-10): Tủ Đồ 3D (Mặc Thử) */}
              <div
                onClick={() => handleActivateFeature("wardrobe")}
                className="card-behind-top cursor-pointer absolute z-10 w-80 glass-surface px-5 py-3.5 pb-9 rounded-3xl border border-white/10 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-400 shrink-0 overflow-hidden">
                  {activeSlotState.imageUrl ? (
                    <img
                      src={activeSlotState.imageUrl}
                      alt={analytics.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <svg
                      className="w-4 h-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
                    </svg>
                  )}
                </div>
                <div className="text-left min-w-0 flex-1">
                  <h4 className="text-xs font-bold text-white">
                    Tủ Đồ 3D (Mặc Thử)
                  </h4>
                  {analytics.hasProduct ? (
                    <p className="text-[10px] text-violet-300 font-semibold truncate">
                      {activeWardrobePreview
                        ? "Đã nạp mẫu thử AR Camera 60FPS!"
                        : `Sẵn sàng tách nền: ${analytics.name}`}
                    </p>
                  ) : (
                    <p className="text-[10px] text-slate-400">
                      Ướm thử quần áo trực tiếp lên người
                    </p>
                  )}
                </div>
              </div>

              {/* FOREGROUND ORB: ĐẦU BÉ PING NỔI Ở TIỀN CẢNH (z-30) */}
              <div
                id="radar-header-area"
                className="relative z-30 flex flex-col items-center justify-center text-center mt-6"
              >
                <BePingVisor
                  isSpeaking={isSpeaking}
                  wordPulseBoostRef={wordPulseBoostRef}
                  onTap={triggerWelcomeSpeech}
                  size="desktop"
                />

                <h3 className="mt-4 text-base font-bold text-white tracking-tight bg-[#060911]/90 px-4 py-1.5 rounded-full border border-white/10 backdrop-blur-md shadow-lg max-w-lg truncate">
                  {promptText}
                </h3>
                <span className="text-[11px] text-slate-400 mt-1">
                  {subHint}
                </span>
              </div>
            </div>

            {/* THANH DÁN LINK & CHỌN SLOT Ở ĐÁY KHÔNG GIAN (z-40) */}
            <div className="absolute bottom-5 z-40 w-full max-w-2xl px-4">
              <div className="glass-surface p-2 rounded-2xl border border-white/20 flex items-center gap-2 shadow-2xl">
                {/* Compact Slot Switcher */}
                <select
                  aria-label="Chọn Slot"
                  value={mappedRealSlotNum}
                  onChange={(e) => {
                    const nextNum = Number(e.target.value)
                    setSelectedSlotIdx(nextNum - 1)
                  }}
                  className="bg-slate-950/90 border border-white/15 rounded-xl px-3 py-3 text-xs font-bold text-cyan-300 focus:outline-none focus:border-cyan-400 cursor-pointer shrink-0"
                >
                  <option value={1}>Slot 01</option>
                  <option value={2}>Slot 02</option>
                  <option value={3}>
                    Slot 03 {!slot3Unlocked ? "(VIP)" : ""}
                  </option>
                </select>

                <input
                  id="webLinkInput"
                  ref={isDesktopViewport ? slot1InputRef : undefined}
                  type="text"
                  value={activeSlotState.input}
                  onChange={(e) => handleSlotInputEdit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      handleConfirmLink()
                    }
                  }}
                  placeholder="Dán link Shopee / TikTok / Lazada để kết nối đồng thời 3 tính năng..."
                  className="flex-1 min-w-0 bg-slate-950/85 border border-white/10 rounded-xl px-4 py-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                />

                <button
                  type="button"
                  onClick={() => onPaste(mappedRealSlotNum)}
                  className="px-3 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 font-semibold text-xs tactile-btn whitespace-nowrap cursor-pointer border border-white/10"
                  title="Dán link từ Clipboard"
                >
                  Dán
                </button>

                <button
                  type="button"
                  onClick={handleConfirmLink}
                  disabled={activeSlotState.sending}
                  className="px-5 py-3 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs tactile-btn whitespace-nowrap cursor-pointer shadow-lg shadow-cyan-500/20 disabled:opacity-60"
                >
                  {activeSlotState.sending || activeSlotState.previewLoading
                    ? "Đang kết nối..."
                    : "Kết Nối 3 Tính Năng"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unlock Modal (10 bubbles / slot progress) */}
      <UnlockModal isOpen={showUnlockModal} onClose={onCloseUnlockModal} />

      {/* Bump Sheet Reassurance */}
      <BumpSheet
        isOpen={showBumpSheet}
        onClose={onCloseBumpSheet}
        slot3Unlocked={slot3Unlocked}
        onOpenFeedback={onOpenFeedback}
        slot1Variant={slot1.variant}
      />
    </div>
  )
}
