import React, { useEffect, useMemo, useRef, useState } from "react"
import { Mic, MicOff, Search, Shirt, ShoppingBag, Volume2, X } from "lucide-react"
import { BubbleData, SpotlightStep, View } from "../../types"
import { UnlockModal, BumpSheet, SlotControlModal } from "../modals"
import { ARTryOnProduct } from "../modals/ARTryOnModal"
import { InspectPrefillHint, SlotItemState, useVoiceAssistant } from "../../hooks"
import {
  getProxiedImageUrl,
  handleImageErrorWithProxy,
  openBuyLinkAndTrackCashback,
  preloadBackgroundRemoval,
  pricingService,
  trackingApiService,
  urlParserService,
} from "../../services"
import { BePingVisor, useBePingVoice } from "../mascot"
import { FramelessSlotWheel } from "../slots"
import { Cute3DFeatureIcon } from "../ui"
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
  onOpenWallet?: () => void
  externalInspectRequest?: {
    slotNum: number
    url: string
    prefill?: InspectPrefillHint
    nonce: number
  } | null
  justLoggedInNonce?: number
  authDisplayName?: string
}

const PROACTIVE_GREETING_TEXT =
  "Gọi 'DealPing ơi' để mình trả lời nhé! Dán link món đồ ở dưới để soi giá hôm nay nè!"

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
  onOpenWallet,
  externalInspectRequest,
  justLoggedInNonce = 0,
  authDisplayName,
}: MainViewProps) {
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  )

  const [selectedSlotIdx, setSelectedSlotIdx] = useState(0)
  const [isWheelOpen, setIsWheelOpen] = useState(false)
  const [controlModalSlot, setControlModalSlot] = useState<number | null>(null)
  const [showGreetingBubble, setShowGreetingBubble] = useState(true)
  const [greetingText, setGreetingText] = useState(() =>
    authDisplayName
      ? `Chào ${authDisplayName}, gọi 'DealPing ơi' để mình trả lời nhé! Dán link món đồ ở dưới để soi giá hôm nay nè!`
      : PROACTIVE_GREETING_TEXT
  )
  const handledInspectNonceRef = useRef<number>(0)
  const handledLoginNonceRef = useRef<number>(0)

  const {
    isSpeaking,
    promptText,
    subHint,
    audioBarsRef,
    speakWithLipSync,
    setPromptDisplay,
    triggerWelcomeSpeech,
    stopSpeaking,
  } = useBePingVoice()

  const voice = useVoiceAssistant({
    isSpeaking,
    speakWithLipSync,
    setPromptDisplay,
    stopSpeaking,
  })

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

  // Proactive greeting popup + voice right after signing in with Google or signing out
  useEffect(() => {
    if (!authDisplayName) {
      setGreetingText(PROACTIVE_GREETING_TEXT)
    }
    if (!justLoggedInNonce || justLoggedInNonce <= handledLoginNonceRef.current) {
      return
    }
    handledLoginNonceRef.current = justLoggedInNonce
    const prefix = authDisplayName ? `Chào ${authDisplayName}` : "Chào bạn"
    const msg = `${prefix}, gọi 'DealPing ơi' để mình trả lời nhé! Dán link món đồ ở dưới để soi giá hôm nay nè!`
    setGreetingText(msg)
    setShowGreetingBubble(true)
    speakWithLipSync(
      msg,
      "Gọi 'DealPing ơi' để mình trả lời nhé!",
      "Đã đăng nhập • Bấm Mic nói thẳng hoặc dán link bên dưới"
    )
  }, [justLoggedInNonce, authDisplayName, speakWithLipSync])

  const handleToggleGreetingVoice = () => {
    if (isSpeaking) {
      stopSpeaking()
      return
    }
    speakWithLipSync(
      greetingText,
      "Gọi 'DealPing ơi' để mình trả lời nhé!",
      "Đang phát giọng nói AI • Chạm lại Bé Ping để dừng"
    )
  }

  const handleToggleVoiceMic = () => {
    if (voice.isListening) {
      voice.stopListening(true)
      return
    }
    setShowGreetingBubble(false)
    void voice.startVoiceListening({ keepWakeMode: true })
  }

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
      stopSpeaking()
      onOpenWallet?.()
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
              isListening={voice.isListening}
              audioBarsRef={audioBarsRef}
              onTap={showGreetingBubble ? handleToggleGreetingVoice : triggerWelcomeSpeech}
              onToggleGreetingVoice={handleToggleGreetingVoice}
              onMicTap={handleToggleVoiceMic}
              size="mobile"
              greetingText={showGreetingBubble ? greetingText : null}
              onDismissGreeting={() => setShowGreetingBubble(false)}
            />

            <p className="mt-3 text-sm font-bold text-white drop-shadow-[0_2px_10px_rgba(8,145,178,0.45)] text-center tracking-tight px-3 transition-all">
              {voice.liveTranscript && voice.isListening
                ? `🎙️ "${voice.liveTranscript}"`
                : promptText}
            </p>
            <span className="text-[11px] text-cyan-200/90 mt-1 font-medium text-center px-3 drop-shadow">
              {subHint}
            </span>

            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={voice.isProcessingVoice}
                onClick={handleToggleVoiceMic}
                className={`glass-pill-3d px-3.5 py-1.5 rounded-full text-[11px] font-extrabold flex items-center gap-1.5 active:scale-95 transition cursor-pointer disabled:opacity-60 ${
                  voice.isListening
                    ? "bg-rose-500/80 border-rose-300 text-white animate-pulse shadow-[0_0_20px_rgba(244,63,94,0.6)]"
                    : "text-cyan-100 border-cyan-300/45 hover:brightness-110"
                }`}
              >
                {voice.isListening ? (
                  <>
                    <MicOff className="w-3.5 h-3.5" />
                    <span>Đang nghe... (Chạm dừng)</span>
                  </>
                ) : voice.isProcessingVoice ? (
                  <span>⏳ Bé Ping đang tìm...</span>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Nói "DealPing ơi"</span>
                  </>
                )}
              </button>

              {onOpenAIChat && (
                <button
                  type="button"
                  onClick={() => {
                    voice.stopListening(true)
                    stopSpeaking()
                    onOpenAIChat()
                  }}
                  className="glass-pill-3d px-3.5 py-1.5 rounded-full text-[11px] font-bold text-cyan-100 hover:brightness-110 active:scale-95 transition cursor-pointer"
                >
                  💬 Chat AI 4.9⭐
                </button>
              )}
            </div>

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
                className="mt-4 w-full glass-card-3d glass-card-3d-cyan p-3 rounded-[24px] transition-all cursor-pointer active:scale-98"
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

            {/* 3 PILLAR BUTTONS — CUTE 3D GLASSMORPHISM, DIMMED WHILE SCROLLING SLOTS */}
            <div
              className={`grid grid-cols-3 gap-2.5 pt-0.5 transition-all duration-300 ${
                isWheelOpen ? "opacity-15 blur-[4px] pointer-events-none" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => handleActivateFeature("history")}
                className="tactile-btn glass-card-3d glass-card-3d-cyan py-2.5 px-2 rounded-[22px] flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
              >
                <Cute3DFeatureIcon kind="history" size="sm" />
                <span className="text-[11px] font-bold text-white drop-shadow whitespace-nowrap">
                  Lịch Sử Giá
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleActivateFeature("cashback")}
                className="tactile-btn glass-card-3d glass-card-3d-emerald py-2.5 px-2 rounded-[22px] flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
              >
                <Cute3DFeatureIcon kind="cashback" size="sm" />
                <span className="text-[11px] font-bold text-white drop-shadow whitespace-nowrap">
                  Hoàn Tiền
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleActivateFeature("wardrobe")}
                className="tactile-btn glass-card-3d glass-card-3d-violet py-2.5 px-2 rounded-[22px] flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
              >
                <Cute3DFeatureIcon kind="wardrobe" size="sm" />
                <span className="text-[11px] font-bold text-white drop-shadow whitespace-nowrap">
                  Tủ Đồ AR
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ================================================================= */
        /* 2. MÀN DESKTOP WEB: SPATIAL 3D (TRANSPARENT STAGE — NEBULA CLEAR) */
        /* ================================================================= */
        <div className="flex-1 w-full max-w-6xl mx-auto px-4 lg:px-8 py-3 flex flex-col justify-center">
          <div
            data-dark-surface="true"
            className="perspective-stage relative w-full h-[calc(100vh-88px)] min-h-[560px] max-h-[700px] rounded-[36px] border border-white/15 bg-transparent overflow-hidden flex items-center justify-center p-8"
          >
            {/* 3D LAYERED STAGE: 3 CUTE 3D GLASS MODULES (z-10) + BE PING (z-30) */}
            <div className="relative flex items-center justify-center w-full h-full">
              {/* KHUNG 1 — SAU LƯNG BÊN TRÁI (z-10): Lịch Sử Giá 90 Ngày */}
              <div
                onClick={() => handleActivateFeature("history")}
                className="card-behind-left glass-card-3d glass-card-3d-cyan cursor-pointer absolute z-10 w-[290px] p-5 rounded-[28px]"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-3">
                    <Cute3DFeatureIcon kind="history" />
                    <div>
                      <h4 className="text-xs font-extrabold text-white drop-shadow">
                        Lịch Sử Giá 90 Ngày
                      </h4>
                      <p className="text-[10px] text-cyan-100/80 font-medium">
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
                className="card-behind-right glass-card-3d glass-card-3d-emerald cursor-pointer absolute z-10 w-[290px] p-5 rounded-[28px]"
              >
                <div className="flex items-center gap-3 mb-2">
                  <Cute3DFeatureIcon kind="cashback" />
                  <div>
                    <h4 className="text-xs font-extrabold text-white drop-shadow">
                      Hoàn Tiền Đa Sàn (+{analytics.cashbackRatePct}%)
                    </h4>
                    <p className="text-[10px] text-emerald-100/80 font-medium">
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
                        Bấm để mở Ví Hoàn Tiền & lịch sử đơn →
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] text-emerald-400 font-bold">
                        Hoàn +5% giá trị đơn hàng
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Bấm để xem Ví Hoàn Tiền theo tài khoản →
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* KHUNG 3 — SAU LƯNG PHÍA TRÊN (z-10): Tủ Đồ 3D AR */}
              <div
                onClick={() => handleActivateFeature("wardrobe")}
                className="card-behind-top glass-card-3d glass-card-3d-violet cursor-pointer absolute z-10 w-[290px] px-5 py-3.5 rounded-[28px] flex items-center gap-3"
              >
                <Cute3DFeatureIcon kind="wardrobe" />
                <div className="text-left min-w-0 flex-1">
                  <h4 className="text-xs font-extrabold text-white drop-shadow">
                    Tủ Đồ 3D AR
                  </h4>
                  <p className="text-[10px] text-fuchsia-100/90 font-semibold truncate">
                    {analytics.hasProduct
                      ? "Tách nền PNG & ướm thử ngay →"
                      : "Mặc thử 3D AI qua Camera →"}
                  </p>
                </div>
              </div>

              {/* FOREGROUND ORB: ĐẦU BÉ PING NỔI Ở TIỀN CẢNH (z-30) */}
              <div
                id="radar-header-area"
                className="relative z-30 flex flex-col items-center justify-center text-center mt-8"
              >
                <BePingVisor
                  isSpeaking={isSpeaking}
                  isListening={voice.isListening}
                  audioBarsRef={audioBarsRef}
                  onTap={showGreetingBubble ? handleToggleGreetingVoice : triggerWelcomeSpeech}
                  onToggleGreetingVoice={handleToggleGreetingVoice}
                  onMicTap={handleToggleVoiceMic}
                  size="desktop"
                  greetingText={showGreetingBubble ? greetingText : null}
                  onDismissGreeting={() => setShowGreetingBubble(false)}
                />

                <h3 className="mt-3 text-base font-bold text-white tracking-tight glass-pill-3d px-5 py-1.5 rounded-full max-w-xl truncate">
                  {voice.liveTranscript && voice.isListening
                    ? `🎙️ "${voice.liveTranscript}"`
                    : promptText}
                </h3>
                <span className="text-[11px] text-cyan-100/90 mt-1 max-w-md truncate drop-shadow">
                  {subHint}
                </span>

                <div className="mt-2.5 flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={voice.isProcessingVoice}
                    onClick={handleToggleVoiceMic}
                    className={`glass-pill-3d px-4 py-1.5 rounded-full text-xs font-extrabold shadow-lg flex items-center gap-1.5 active:scale-95 transition cursor-pointer disabled:opacity-60 ${
                      voice.isListening
                        ? "bg-rose-500/85 border-rose-300 text-white animate-pulse shadow-[0_0_24px_rgba(244,63,94,0.65)]"
                        : "text-cyan-100 border-cyan-300/50 hover:brightness-110"
                    }`}
                  >
                    {voice.isListening ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>Đang nghe... (Bấm dừng)</span>
                      </>
                    ) : voice.isProcessingVoice ? (
                      <span>⏳ Bé Ping đang tìm...</span>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-cyan-300" />
                        <span>Nói "DealPing ơi"</span>
                      </>
                    )}
                  </button>

                  {onOpenAIChat && (
                    <button
                      type="button"
                      onClick={() => {
                        voice.stopListening(true)
                        stopSpeaking()
                        onOpenAIChat()
                      }}
                      className="glass-pill-3d px-4 py-1.5 rounded-full text-xs font-bold text-cyan-100 hover:brightness-110 shadow-lg active:scale-95 transition cursor-pointer"
                    >
                      💬 Hỏi Bé Ping AI • Lọc shop 4.9–5.0⭐
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* THANH DÁN LINK & CHỌN SLOT Ở ĐÁY KHÔNG GIAN (z-40) */}
            <div className="absolute bottom-5 z-40 w-full max-w-2xl px-4">
              <div className="glass-card-3d glass-card-3d-cyan p-2 rounded-[24px] flex items-center gap-2 shadow-2xl">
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
                  className="bg-slate-950/55 border border-white/20 rounded-xl px-3 py-3 text-xs font-bold text-cyan-200 focus:outline-none focus:border-cyan-400 cursor-pointer shrink-0 backdrop-blur-md"
                >
                  <option value={1} className="bg-slate-900">Slot 01</option>
                  <option value={2} className="bg-slate-900">Slot 02</option>
                  <option value={3} className="bg-slate-900">Slot 03</option>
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
                  className="flex-1 min-w-0 bg-slate-950/45 border border-white/15 rounded-xl px-4 py-3 text-xs text-white placeholder-slate-300/75 focus:outline-none focus:border-cyan-400 backdrop-blur-md"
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
            void openBuyLinkAndTrackCashback({
              buyUrl: modalAnalytics.buyUrl,
              productName: modalAnalytics.name,
              cashbackAmount: modalAnalytics.cashbackAmount,
              userId: trackingApiService.getUserId(),
            })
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

      {/* Voice Permission Guide Modal/Overlay if Microphone was blocked or unavailable */}
      {voice.micPermissionGuide && (
        <div
          data-dark-surface="true"
          onClick={() => voice.setMicPermissionGuide(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#090F1E]/95 border border-amber-400/45 p-5 shadow-2xl text-white space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-amber-300">
                  🎙️ {voice.micPermissionGuide.title}
                </h3>
                <p className="text-xs text-slate-200 mt-1 leading-relaxed">
                  {voice.micPermissionGuide.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => voice.setMicPermissionGuide(null)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-xs cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <ol className="space-y-1.5 text-xs text-cyan-100 list-decimal pl-4 leading-snug bg-white/5 p-3 rounded-2xl border border-white/10">
              {voice.micPermissionGuide.steps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  voice.setMicPermissionGuide(null)
                  void voice.startVoiceListening({ keepWakeMode: true })
                }}
                className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-400 to-violet-500 text-slate-950 font-extrabold text-xs cursor-pointer active:scale-95 transition"
              >
                🔄 Xin lại quyền Micro
              </button>
              <button
                type="button"
                onClick={() => {
                  voice.setMicPermissionGuide(null)
                  onOpenAIChat?.()
                }}
                className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs cursor-pointer active:scale-95 transition"
              >
                💬 Mở Chat gõ chữ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Voice AI Quick Reply + Filtered Products Panel (hands-free results right on Home) */}
      {(voice.lastReplyText || voice.asrNotice) && !voice.micPermissionGuide && (
        <div
          data-dark-surface="true"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[94vw] max-w-lg max-h-[65dvh] rounded-[26px] bg-[#080D1C]/95 border border-cyan-400/45 shadow-[0_24px_65px_rgba(6,182,212,0.32)] backdrop-blur-xl text-white flex flex-col overflow-hidden animate-fade-in"
        >
          <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-gradient-to-r from-cyan-500/15 to-violet-500/15 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-cyan-200 truncate">
                🎙️ {voice.lastQuery ? `Bạn hỏi: "${voice.lastQuery}"` : "Trợ lý giọng nói Bé Ping"}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {voice.lastReplyText && (
                <button
                  type="button"
                  onClick={() => {
                    if (isSpeaking) stopSpeaking()
                    else speakWithLipSync(voice.lastReplyText)
                  }}
                  className="px-2 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-[10px] font-bold text-cyan-100 flex items-center gap-1 cursor-pointer"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>{isSpeaking ? "Dừng" : "Nghe lại"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleToggleVoiceMic}
                className={`px-2 py-1 rounded-full border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                  voice.isListening
                    ? "bg-rose-500 text-white border-rose-300 animate-pulse"
                    : "bg-violet-500/25 border-violet-300/45 text-violet-100"
                }`}
              >
                <Mic className="w-3 h-3" />
                <span>{voice.isListening ? "Đang nghe..." : "Hỏi tiếp"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  voice.clearVoiceResult()
                  voice.setAsrNotice(null)
                }}
                aria-label="Đóng câu trả lời giọng nói"
                className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="p-3.5 overflow-y-auto space-y-2.5">
            {voice.asrNotice && (
              <p className="text-xs text-amber-300 leading-snug">{voice.asrNotice}</p>
            )}
            {voice.lastReplyText && (
              <p className="text-xs text-slate-100 leading-relaxed whitespace-pre-line">
                {voice.lastReplyText.replace(/\*\*/g, "")}
              </p>
            )}

            {voice.lastProducts.length > 0 && (
              <div className="space-y-2 pt-1">
                {voice.lastProducts.slice(0, 4).map((prod, idx) => {
                  const buyUrl = prod.affiliateUrl || prod.productUrl || ""
                  const thumbUrl = prod.imageUrl
                    ? getProxiedImageUrl(prod.imageUrl)
                    : ""
                  return (
                    <div
                      key={prod.itemId || `voice-prod-${idx}`}
                      className="p-2.5 rounded-2xl bg-white/5 border border-white/10 space-y-2"
                    >
                      <div className="flex items-center gap-2.5">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={prod.productName}
                            className="w-12 h-12 rounded-xl object-cover bg-slate-800 shrink-0"
                            onError={(e) =>
                              handleImageErrorWithProxy(
                                e.currentTarget,
                                prod.imageUrl
                              )
                            }
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-slate-800 flex items-center justify-center shrink-0">
                            <ShoppingBag className="w-5 h-5 text-slate-400" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-[11.5px] font-bold text-white truncate">
                            {prod.productName}
                          </p>
                          <div className="flex items-baseline gap-2 mt-0.5">
                            <span className="text-xs font-black text-emerald-400">
                              {pricingService.formatVND(prod.price)}
                            </span>
                            {prod.shopBadge && (
                              <span className="text-[10px] text-amber-300 font-semibold truncate">
                                {prod.shopBadge}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const inspectUrl = (
                              prod.productUrl ||
                              prod.affiliateUrl ||
                              ""
                            ).trim()
                            voice.clearVoiceResult()
                            if (inspectUrl) {
                              void handleSoiGia(mappedRealSlotNum, inspectUrl, {
                                productName: prod.productName,
                                price: prod.price,
                                originalPrice: prod.originalPrice,
                                min90dPrice: prod.min90dPrice,
                                median90dPrice: prod.median90dPrice,
                                max90dPrice: prod.max90dPrice,
                                cashbackAmount: prod.cashbackAmount,
                                imageUrl: prod.imageUrl,
                                images: prod.images,
                                affiliateUrl: prod.affiliateUrl || prod.productUrl,
                                platform: prod.platform,
                              })
                            }
                          }}
                          className="py-1.5 px-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-bold text-[10.5px] flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Search className="w-3 h-3" /> Soi Giá
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            voice.clearVoiceResult()
                            onOpenARModal?.(
                              {
                                productName: prod.productName,
                                imageUrl: prod.imageUrl,
                                images: prod.images,
                                galleryUrls: prod.galleryUrls,
                                price: prod.price,
                                buyUrl: prod.affiliateUrl || prod.productUrl,
                              },
                              mappedRealSlotNum
                            )
                          }}
                          className="py-1.5 px-2 rounded-xl bg-violet-500/20 border border-violet-400/40 text-violet-200 font-bold text-[10.5px] flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Shirt className="w-3 h-3" /> Thử AR
                        </button>
                        <button
                          type="button"
                          disabled={!buyUrl}
                          onClick={() => {
                            if (buyUrl) {
                              void openBuyLinkAndTrackCashback({
                                buyUrl,
                                productName: prod.productName,
                                cashbackAmount: prod.cashbackAmount,
                                userId: trackingApiService.getUserId(),
                              })
                            }
                          }}
                          className="py-1.5 px-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold text-[10.5px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <ShoppingBag className="w-3 h-3" /> Hoàn Tiền
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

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
