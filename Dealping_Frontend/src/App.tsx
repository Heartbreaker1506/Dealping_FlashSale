import { useState, useRef, useEffect } from "react"
import { getRank } from "./constants"
import {
  TopControlBar,
  ToastNotification,
  PushNotificationBanner,
} from "./components/common"
import { AppLayout } from "./components/layout"
import { ViewRouter } from "./components/views"
import { AppModalsContainer, AIChatDrawer } from "./components/modals"
import { AIRecommendedProduct } from "./components/modals/AIChatDrawer"
import { ARTryOnModal, ARTryOnProduct } from "./components/modals/ARTryOnModal"
import { CashbackWalletModal, WalletActiveBuyProduct } from "./components/modals/CashbackWalletModal"
import { GlowingOrb3D } from "./components/ui"
import {
  DealpingAuthUser,
  getStoredAuthSession,
  signInWithGooglePopup,
  signOutDealping,
  trackingApiService,
  unlockSharedAudioContext,
} from "./services"
import {
  useToast,
  useTutorial,
  useWishlist,
  usePriceChart,
  usePriceAlarm,
  useTrackingSlots,
  InspectPrefillHint,
  useRadarBubbles,
  useFeedback,
} from "./hooks"

export default function App() {
  // Mặc định mở giao diện Không gian Tối V7 (#060911)
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("dealping_theme_v7")
      return saved !== "light"
    } catch {
      return true
    }
  })

  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isAIChatOpen, setIsAIChatOpen] = useState(false)
  const [isARModalOpen, setIsARModalOpen] = useState(false)
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false)
  const [walletShowConfig, setWalletShowConfig] = useState(false)
  const [authUser, setAuthUser] = useState<DealpingAuthUser | null>(
    () => getStoredAuthSession()?.user || null
  )
  const [authLoading, setAuthLoading] = useState(false)
  const [justLoggedInNonce, setJustLoggedInNonce] = useState(0)
  const [arModalProduct, setArModalProduct] = useState<ARTryOnProduct | null>(
    null
  )
  const [arModalSlotNum, setArModalSlotNum] = useState<number>(1)
  const [externalInspectRequest, setExternalInspectRequest] = useState<{
    slotNum: number
    url: string
    prefill?: InspectPrefillHint
    nonce: number
  } | null>(null)
  const slot1InputRef = useRef<HTMLInputElement>(null)
  const phoneScreenRef = useRef<HTMLDivElement>(null)

  // 1. Toast Notification System
  const { toast, showToast } = useToast()

  const handleToggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev
      try {
        localStorage.setItem("dealping_theme_v7", next ? "dark" : "light")
      } catch {}
      showToast(
        next ? "🌙 Đã bật Không gian Tối (#060911)" : "☀️ Đã bật Chế độ Sáng (Light Mode)",
        next
          ? "Giao diện chuẩn DealPing V7 — bấm nút Sáng ở góc phải để đổi lại."
          : "Giao diện sáng rõ nét — bấm nút Tối ở góc phải để đổi lại.",
        next ? "🌙" : "☀️"
      )
      return next
    })
  }

  // 2. View Routing & Spotlight Tutorial Flow
  const {
    view,
    setView,
    spotlightStep,
    setSpotlightStep,
    enterMain,
    finishTutorial,
    restartTutorial,
  } = useTutorial()

  // 3. Price Drop Siren Alarm & Push Notification System
  const {
    alarmLoading,
    showAlarmModal,
    setShowAlarmModal,
    alarmData,
    pushNotification,
    setPushNotification,
    isAlarmFlashing,
    triggerPriceDropAlarm,
    triggerAlarmFromSlot,
    handleTestAlarm,
  } = usePriceAlarm(showToast)

  // 4. Tracking Slots Engine
  const {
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
    detailModalSlot,
    setDetailModalSlot,
    currentDetailData,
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
  } = useTrackingSlots(showToast, triggerAlarmFromSlot)

  // iOS Safari / Android passive first-gesture Web Audio unlock
  useEffect(() => {
    const unlockOnce = () => {
      unlockSharedAudioContext()
    }
    window.addEventListener("touchstart", unlockOnce, { once: true, passive: true })
    window.addEventListener("pointerdown", unlockOnce, { once: true, passive: true })
    return () => {
      window.removeEventListener("touchstart", unlockOnce)
      window.removeEventListener("pointerdown", unlockOnce)
    }
  }, [])

  // Sync current logged-in account to DealPing Extension bridge
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("dealping-auth-sync", {
        detail: {
          userId: authUser?.id || trackingApiService.getUserId(),
          email: authUser?.email || null,
          displayName: authUser?.displayName || null,
        },
      })
    )
  }, [authUser])

  // Receive 1-tap product pushes from DealPing Extension (bridge event or launch URL query)
  useEffect(() => {
    const dispatchExtensionPayload = (payload: any) => {
      const targetUrl = String(payload?.url || "").trim()
      if (!targetUrl || !targetUrl.startsWith("http")) return
      const targetSlot = !slot1.input.trim()
        ? 1
        : !slot2.input.trim()
          ? 2
          : !slot3.input.trim()
            ? 3
            : lastActiveSlot >= 1 && lastActiveSlot <= 3
              ? lastActiveSlot
              : 1

      if (view !== "main") {
        enterMain(false)
      }
      setIsAIChatOpen(false)
      setExternalInspectRequest({
        slotNum: targetSlot,
        url: targetUrl,
        prefill: {
          productName: payload.productName || undefined,
          variantName: payload.variantName || undefined,
          price: Number(payload.detectedPrice) > 0 ? Number(payload.detectedPrice) : undefined,
          originalPrice:
            Number(payload.originalStrikePrice) > 0
              ? Number(payload.originalStrikePrice)
              : undefined,
          imageUrl: payload.imageUrl || undefined,
          platform: payload.platform || undefined,
        },
        nonce: Date.now(),
      })
      showToast(
        "⚡ Đã nhận từ DealPing Extension!",
        `Đưa vào Slot 0${targetSlot}${payload.variantName ? ` (${payload.variantName})` : ""} và đang soi giá...`,
        "📌"
      )
    }

    const params = new URLSearchParams(window.location.search)
    if (params.get("dp_ext") === "1" && params.get("dp_url")) {
      dispatchExtensionPayload({
        url: params.get("dp_url"),
        productName: params.get("dp_name") || undefined,
        variantName: params.get("dp_variant") || undefined,
        detectedPrice: Number(params.get("dp_price") || 0),
        originalStrikePrice: Number(params.get("dp_orig") || 0),
        imageUrl: params.get("dp_img") || undefined,
        platform: params.get("dp_platform") || undefined,
      })
      const cleanPath = window.location.pathname || "/"
      window.history.replaceState({}, document.title, cleanPath)
    }

    const onExtPush = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail) {
        dispatchExtensionPayload(
          typeof detail === "string" ? JSON.parse(detail) : detail
        )
      }
    }
    window.addEventListener("dealping-extension-slot-push", onExtPush)
    return () => window.removeEventListener("dealping-extension-slot-push", onExtPush)
  }, [slot1.input, slot2.input, slot3.input, lastActiveSlot, view, enterMain, showToast])

  // 5. Radar Bubbles Mini-Game (Throttled & Auto-cleaned)
  const {
    bubbles,
    bubblesPopped,
    showUnlockModal,
    setShowUnlockModal,
    popBubble,
    removeBubble,
  } = useRadarBubbles(() => setSlot2BubbleUnlocked(true))

  // 6. Wishlist Data Sync
  const { wishlistItems, wishlistLoading } = useWishlist(
    view,
    setHasEverTracked
  )

  // 7. Dynamic Price Chart Engine
  const { analyzedCharts, isChartLoading } = usePriceChart({
    view,
    slot1,
    slot2,
    slot3,
  })

  // Quick analyze link directly from PriceChartView
  const handleQuickAnalyzeUrl = (url: string) => {
    handleInputChange(1, url)
    showToast(
      "📈 Đang phân tích biểu đồ giá",
      "Đã nạp sản phẩm vào Radar & cập nhật biểu đồ biến động giá!",
      "✨"
    )
  }

  // 8. Feedback & Slot 3 Unlock Engine
  const {
    trackedProducts,
    selectedProductId,
    setSelectedProductId,
    showFeedbackModal,
    setShowFeedbackModal,
    showSlot3Modal,
    setShowSlot3Modal,
    feedbackRating,
    setFeedbackRating,
    feedbackText,
    setFeedbackText,
    feedbackContact,
    setFeedbackContact,
    editingReviewId,
    reviews,
    isSendingFeedback,
    canLeaveFeedback,
    handleSendFeedback,
    handleStartEdit,
    handleCancelEdit,
    handleDeleteReview,
    handleBlockedFeedbackClick,
  } = useFeedback({
    showToast,
    slot1,
    slot2,
    slot3,
    wishlistItems,
    onUnlockSlot3: () => setSlot3Unlocked(true),
  })

  // Rank / Slots configuration
  const [friendsInvited] = useState(0)
  const currentRank = getRank(friendsInvited)
  const maxSlots = currentRank.slots

  const handleOpenARModal = (
    product: ARTryOnProduct | null,
    slotNum = lastActiveSlot
  ) => {
    setArModalProduct(product)
    setArModalSlotNum(slotNum)
    setIsARModalOpen(true)
  }

  const handleInspectFromAI = (prod: AIRecommendedProduct) => {
    const targetSlot =
      lastActiveSlot >= 1 && lastActiveSlot <= 3 ? lastActiveSlot : 1
    const inspectUrl = (prod.productUrl || prod.affiliateUrl || "").trim()
    setIsAIChatOpen(false)
    if (view !== "main") {
      setView("main")
    }
    if (!inspectUrl) {
      showToast(
        "⚠️ Sản phẩm chưa có link gốc",
        "Vui lòng mở trang sàn bằng nút Hoàn Tiền.",
        "⚠️"
      )
      return
    }
    setExternalInspectRequest({
      slotNum: targetSlot,
      url: inspectUrl,
      prefill: {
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
      },
      nonce: Date.now(),
    })
  }

  const handleTryARFromAI = (prod: AIRecommendedProduct) => {
    handleOpenARModal(
      {
        productName: prod.productName,
        imageUrl: prod.imageUrl,
        images: prod.images,
        galleryUrls: prod.galleryUrls,
        price: prod.price,
        buyUrl: prod.affiliateUrl || prod.productUrl,
      },
      lastActiveSlot >= 1 && lastActiveSlot <= 3 ? lastActiveSlot : 1
    )
  }

  const handleGoogleLogin = async () => {
    if (authLoading) return
    unlockSharedAudioContext()
    setAuthLoading(true)
    try {
      const session = await signInWithGooglePopup()
      setAuthUser(session.user)
      if (session.user.unlockedSlot2) {
        setSlot2BubbleUnlocked(true)
      }
      setJustLoggedInNonce(Date.now())
      setWalletShowConfig(false)
      if (view !== "main") {
        enterMain(false)
      }
      showToast(
        "🎉 Đăng nhập Google thành công!",
        `Xin chào ${session.user.displayName || session.user.email}`,
        "✨"
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : ""
      if (msg === "FIREBASE_CONFIG_MISSING") {
        setWalletShowConfig(true)
        setIsWalletModalOpen(true)
        showToast(
          "⚙️ Cần cấu hình Firebase Web",
          "Điền VITE_FIREBASE_* trong Ví Hoàn Tiền hoặc .env để bật Google Sign-In.",
          "⚙️"
        )
      } else {
        showToast(
          "⚠️ Đăng nhập chưa thành công",
          msg || "Vui lòng thử đăng nhập Google lại nhé!",
          "⚠️"
        )
      }
    } finally {
      setAuthLoading(false)
    }
  }

  const handleLogout = async () => {
    await signOutDealping()
    setAuthUser(null)
    showToast(
      "👋 Đã đăng xuất",
      "Tài khoản đã chuyển về chế độ Khách.",
      "👋"
    )
  }

  const activeWalletSlot =
    lastActiveSlot === 2 ? slot2 : lastActiveSlot === 3 ? slot3 : slot1
  const activeWalletBuyUrl =
    activeWalletSlot.affiliateUrl ||
    (activeWalletSlot.input && activeWalletSlot.input.startsWith("http")
      ? activeWalletSlot.input
      : "")
  const activeWalletPrice =
    activeWalletSlot.voucherPrice || activeWalletSlot.basePrice || 0
  const activeWalletProduct: WalletActiveBuyProduct | null =
    activeWalletBuyUrl && (activeWalletSlot.previewName || activeWalletSlot.productName)
      ? {
          productName:
            activeWalletSlot.previewName || activeWalletSlot.productName,
          buyUrl: activeWalletBuyUrl,
          cashbackAmount:
            activeWalletSlot.cashbackAmount &&
            activeWalletSlot.cashbackAmount > 0
              ? activeWalletSlot.cashbackAmount
              : Math.round(activeWalletPrice * 0.05),
          cashbackRatePct:
            activeWalletSlot.cashbackRatePercent &&
            activeWalletSlot.cashbackRatePercent > 0
              ? activeWalletSlot.cashbackRatePercent
              : 5,
        }
      : null

  return (
    <AppLayout
      phoneScreenRef={phoneScreenRef}
      isDark={isDark}
      isAlarmFlashing={isAlarmFlashing}
    >
      {/* Toast Notification */}
      <ToastNotification toast={toast} />

      {/* iOS Push Notification Banner */}
      <PushNotificationBanner
        notification={pushNotification}
        onOpenAlarm={() => {
          setShowAlarmModal(true)
          setPushNotification(null)
        }}
        onClose={() => setPushNotification(null)}
      />

      {/* Top Control Bar — Squircle Logo + DEALPING + Cashback Wallet & Google Login */}
      <TopControlBar
        isDark={isDark}
        onNavigate={(newView) => {
          setIsMenuOpen(false)
          setView(newView)
        }}
        authUser={authUser}
        authLoading={authLoading}
        onGoogleLogin={() => void handleGoogleLogin()}
        onLogout={() => void handleLogout()}
        onOpenWallet={() => {
          setWalletShowConfig(false)
          setIsWalletModalOpen(true)
        }}
      />

      {/* View Router */}
      <ViewRouter
        view={view}
        onNavigate={setView}
        onEnterMain={enterMain}
        onSpotlightStepChange={setSpotlightStep}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        onRestartTutorial={() => {
          setIsMenuOpen(false)
          restartTutorial()
        }}
        wishlistItems={wishlistItems}
        wishlistLoading={wishlistLoading}
        analyzedCharts={analyzedCharts}
        isChartLoading={isChartLoading}
        onQuickAnalyzeUrl={handleQuickAnalyzeUrl}
        currentRank={currentRank}
        friendsInvited={friendsInvited}
        maxSlots={maxSlots}
        isMenuOpen={isMenuOpen}
        onToggleMenu={() => setIsMenuOpen(!isMenuOpen)}
        bubbles={bubbles}
        onPopBubble={popBubble}
        onExpireBubble={removeBubble}
        bubblesPopped={bubblesPopped}
        showUnlockModal={showUnlockModal}
        onCloseUnlockModal={() => setShowUnlockModal(false)}
        spotlightStep={spotlightStep}
        slot1InputRef={slot1InputRef}
        slot1={slot1}
        slot2={slot2}
        slot3={slot3}
        slot2BubbleUnlocked={slot2BubbleUnlocked}
        slot3Unlocked={slot3Unlocked}
        activeCount={activeCount}
        onInputChange={handleInputChange}
        onInspectPrice={handleInspectPrice}
        onTargetPriceChange={handleTargetPriceChange}
        onUpdateTargetPriceInDb={handleUpdateTargetPriceInDb}
        onVariantSelect={handleVariantSelect}
        onPaste={handlePaste}
        onActivate={handleActivate}
        onRemove={handleRemove}
        onViewDetails={(num) => setDetailModalSlot(num)}
        showBumpSheet={showBumpSheet}
        onCloseBumpSheet={() => {
          setShowBumpSheet(false)
          showToast(
            "🔔 Đã bật Radar Món #1!",
            `Đang theo dõi: ${slot1.variant}`
          )
        }}
        onTestAlarm={() => handleTestAlarm(slot1, slot2, lastActiveSlot)}
        alarmLoading={alarmLoading}
        trackedProducts={trackedProducts}
        selectedProductId={selectedProductId}
        onSelectProduct={setSelectedProductId}
        reviews={reviews}
        feedbackRating={feedbackRating}
        onRatingChange={setFeedbackRating}
        feedbackText={feedbackText}
        onFeedbackTextChange={setFeedbackText}
        contact={feedbackContact}
        onContactChange={setFeedbackContact}
        editingReviewId={editingReviewId}
        onSendFeedback={handleSendFeedback}
        onStartEditReview={handleStartEdit}
        onCancelEditReview={handleCancelEdit}
        onDeleteReview={handleDeleteReview}
        isSendingFeedback={isSendingFeedback}
        canLeaveFeedback={canLeaveFeedback}
        onOpenFeedback={() => setView("feedback")}
        onBlockedFeedbackClick={() => setView("feedback")}
        onOpenAIChat={() => setIsAIChatOpen(true)}
        onOpenARModal={handleOpenARModal}
        onOpenWallet={() => {
          setWalletShowConfig(false)
          setIsWalletModalOpen(true)
        }}
        externalInspectRequest={externalInspectRequest}
        justLoggedInNonce={justLoggedInNonce}
        authDisplayName={authUser?.displayName || authUser?.email?.split("@")[0]}
      />

      {/* Floating AI 3D Launcher (only for secondary sub-views outside main/onboarding) */}
      {view !== "main" && view !== "onboarding" && view !== "welcome" && !isAIChatOpen && (
        <button
          data-dark-surface="true"
          type="button"
          onClick={() => setIsAIChatOpen(true)}
          className="fixed bottom-5 right-5 z-40 group flex items-center space-x-2 px-3 py-2 rounded-full bg-[#070A12]/95 border border-cyan-400/40 shadow-[0_10px_30px_rgba(6,182,212,0.35)] backdrop-blur-xl active:scale-95 transition-all duration-150 cursor-pointer"
          title="Mở Trợ Lý AI 3D DealPing"
        >
          <GlowingOrb3D size="sm" />
          <span className="hidden sm:inline text-xs font-black text-white pr-1">
            AI 3D
          </span>
        </button>
      )}

      {/* AI 3D Slide-Up Drawer */}
      <AIChatDrawer
        isOpen={isAIChatOpen}
        onClose={() => setIsAIChatOpen(false)}
        slot1={slot1}
        slot2={slot2}
        slot3={slot3}
        activeSlotNum={lastActiveSlot}
        onInspectProduct={handleInspectFromAI}
        onTryARProduct={handleTryARFromAI}
      />

      {/* Unified 3D AR Virtual Try-On Modal (z-[60] stacks smoothly over AI Chat or Main) */}
      <ARTryOnModal
        isOpen={isARModalOpen}
        onClose={() => setIsARModalOpen(false)}
        product={arModalProduct}
        slotNum={arModalSlotNum}
      />

      {/* Cashback Wallet & Google Sign-In Modal */}
      <CashbackWalletModal
        isOpen={isWalletModalOpen}
        onClose={() => {
          setIsWalletModalOpen(false)
          setWalletShowConfig(false)
        }}
        authUser={authUser}
        authLoading={authLoading}
        onGoogleLogin={handleGoogleLogin}
        onLogout={handleLogout}
        initialShowConfig={walletShowConfig}
        activeBuyProduct={activeWalletProduct}
      />

      {/* Consolidated Modals */}
      <AppModalsContainer
        detailModalSlot={detailModalSlot}
        setDetailModalSlot={setDetailModalSlot}
        currentDetailData={currentDetailData}
        slot1={slot1}
        slot2={slot2}
        slot3={slot3}
        handleRemove={handleRemove}
        handleUpdateTargetPriceInDb={handleUpdateTargetPriceInDb}
        handleSimulateDropInDb={handleSimulateDropInDb}
        showAlarmModal={showAlarmModal}
        setShowAlarmModal={setShowAlarmModal}
        alarmData={alarmData}
        triggerPriceDropAlarm={triggerPriceDropAlarm}
        showFeedbackModal={showFeedbackModal}
        setShowFeedbackModal={setShowFeedbackModal}
        feedbackRating={feedbackRating}
        setFeedbackRating={setFeedbackRating}
        feedbackText={feedbackText}
        setFeedbackText={setFeedbackText}
        feedbackContact={feedbackContact}
        setFeedbackContact={setFeedbackContact}
        isSendingFeedback={isSendingFeedback}
        handleSendFeedback={handleSendFeedback}
        showSlot3Modal={showSlot3Modal}
        setShowSlot3Modal={setShowSlot3Modal}
        spotlightStep={spotlightStep}
        setSpotlightStep={setSpotlightStep}
        finishTutorial={finishTutorial}
        slot1InputRef={slot1InputRef}
        phoneScreenRef={phoneScreenRef}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        showToast={showToast}
      />
    </AppLayout>
  )
}
