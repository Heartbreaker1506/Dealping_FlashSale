import React from "react"
import { BubbleData, SpotlightStep, View } from "../../types"
import { RadarHeader } from "../radar"
import { SlotCard } from "../slots"
import { UnlockModal, BumpSheet } from "../modals"
import { SlotItemState } from "../../hooks/useTrackingSlots"
import { SpatialBentoCard, GlowingOrb3D } from "../ui"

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

export function MainView({
  bubbles,
  onPopBubble,
  onExpireBubble,
  bubblesPopped,
  spotlightStep,
  slot1InputRef,
  slot1,
  slot2,
  slot3,
  slot2BubbleUnlocked,
  slot3Unlocked,
  activeCount,
  maxSlots,
  onInputChange,
  onTargetPriceChange,
  onVariantSelect,
  onPaste,
  onActivate,
  onRemove,
  onViewDetails,
  onTestAlarm,
  alarmLoading,
  isMenuOpen,
  onToggleMenu,
  onNavigate,
  canLeaveFeedback,
  onOpenFeedback,
  onBlockedFeedbackClick,
  showUnlockModal,
  onCloseUnlockModal,
  showBumpSheet,
  onCloseBumpSheet,
  isDark,
  onToggleTheme,
  onRestartTutorial,
  onOpenAIChat,
}: MainViewProps) {
  const allowedSlots = Math.max(
    slot3Unlocked ? 3 : slot2BubbleUnlocked ? 2 : 1,
    maxSlots
  )

  return (
    <div className="flex-1 min-h-0 max-w-7xl w-full mx-auto px-4 lg:px-8 py-3 lg:py-6 flex flex-col lg:grid lg:grid-cols-12 items-stretch gap-5 lg:gap-6 relative z-10">
      {/* BENTO TILE 1 (Left 5 Cols): Spatial Radar Command Tile with 3D Tilt + Border Beam */}
      <div className="w-full lg:col-span-5 flex flex-col lg:self-stretch relative z-30">
        <SpatialBentoCard
          beamColor="dual"
          tiltMax={4}
          className="flex-1 flex flex-col lg:bg-white/95 dark:lg:bg-[#0B0F17]/90 lg:border lg:border-slate-200/90 dark:lg:border-[#8B5CF6]/25 lg:backdrop-blur-2xl lg:shadow-xl dark:lg:shadow-[0_20px_50px_rgba(0,0,0,0.75)] lg:overflow-hidden"
        >
          <RadarHeader
            bubbles={bubbles}
            onPopBubble={onPopBubble}
            onExpireBubble={onExpireBubble}
            spotlightStep={spotlightStep}
            onTestAlarm={onTestAlarm}
            alarmLoading={alarmLoading}
            isMenuOpen={isMenuOpen}
            onToggleMenu={onToggleMenu}
            currentView="main"
            onNavigate={onNavigate}
            canLeaveFeedback={canLeaveFeedback}
            slot3Unlocked={slot3Unlocked}
            onOpenFeedback={onOpenFeedback}
            onBlockedFeedbackClick={onBlockedFeedbackClick}
            isDark={isDark}
            onToggleTheme={onToggleTheme}
            onRestartTutorial={onRestartTutorial}
          />
        </SpatialBentoCard>
      </div>

      {/* BENTO WORKSPACE (Right 7 Cols): Hero Bento Telemetry + 3D AI Launcher + Slot Stack */}
      <div className="flex-1 min-h-0 lg:col-span-7 flex flex-col gap-4 z-10 lg:self-stretch">
        {/* Top Spatial Bento Row (Telemetry + AI Assistant 3D Bento Tile) */}
        <div className="hidden sm:grid grid-cols-12 gap-3 shrink-0">
          {/* Bento Tile 2: DealPing Spatial Header */}
          <SpatialBentoCard
            beamColor="emerald"
            tiltMax={4}
            className="col-span-8 bg-white/95 dark:bg-[#0B0F17]/90 border border-slate-200/90 dark:border-[#10B981]/25 backdrop-blur-xl px-4 py-3 shadow-lg dark:shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-center justify-between gap-2 h-full">
              <div className="min-w-0">
                <div className="flex items-center space-x-2">
                  <h3 className="text-base lg:text-lg font-black text-transparent bg-clip-text bg-gradient-to-r from-[#8B5CF6] via-teal-400 to-[#10B981]">
                    Săn Deal Spatial 3D
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-[#10B981]/15 text-emerald-700 dark:text-[#10B981] text-[9px] font-extrabold border border-emerald-300 dark:border-[#10B981]/40">
                    Bằng chứng 90 ngày
                  </span>
                </div>
                <p className="text-[10px] font-semibold text-slate-600 dark:text-slate-300/80 mt-0.5 truncate">
                  Tối đa {allowedSlots} ô{" "}
                  {slot3Unlocked
                    ? "• Đã mở VIP Ô #3"
                    : slot2BubbleUnlocked
                      ? "• Đã mở Ô #2"
                      : "• Chạm 10 bóng Radar để mở Ô #2"}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-violet-100 dark:bg-[#8B5CF6]/20 text-violet-700 dark:text-violet-200 text-[10px] font-black border border-violet-300 dark:border-[#8B5CF6]/45 shrink-0">
                {activeCount}/{allowedSlots} đang chạy
              </span>
            </div>
          </SpatialBentoCard>

          {/* Bento Tile 3: AI 3D Glowing Orb Trigger Tile */}
          <SpatialBentoCard
            beamColor="violet"
            tiltMax={6}
            onClick={onOpenAIChat}
            className="col-span-4 bg-white/95 dark:bg-[#0B0F17]/90 border border-slate-200/90 dark:border-[#8B5CF6]/35 backdrop-blur-xl px-3.5 py-2.5 shadow-lg dark:shadow-[0_12px_32px_rgba(139,92,246,0.2)] cursor-pointer active:scale-95 transition-transform duration-150"
          >
            <div className="flex items-center space-x-2.5 h-full">
              <GlowingOrb3D size="sm" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-black text-slate-900 dark:text-white flex items-center space-x-1">
                  <span>Trợ Lý AI 3D</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                </div>
                <p className="text-[9px] font-semibold text-[#8B5CF6] dark:text-[#10B981] truncate">
                  Soi giá đáy ngay →
                </p>
              </div>
            </div>
          </SpatialBentoCard>
        </div>

        {/* Main Bento Container holding Slot Cards */}
        <SpatialBentoCard
          beamColor="dual"
          tiltMax={2}
          enableTilt={false}
          className="flex-1 min-h-0 apple-sheet lg:bg-white/95 dark:lg:bg-[#0B0F17]/90 rounded-t-[34px] lg:rounded-[28px] lg:border lg:border-slate-200/90 dark:lg:border-[#8B5CF6]/25 lg:backdrop-blur-2xl px-4 sm:px-5 lg:px-6 pt-3 lg:pt-5 pb-14 lg:pb-5 shadow-[0_-10px_35px_rgba(0,0,0,0.08)] dark:lg:shadow-[0_24px_60px_rgba(0,0,0,0.8)] flex flex-col"
        >
          <div className="w-10 h-1.5 bg-slate-400/40 rounded-full mx-auto mb-2 lg:hidden" />

          {/* Mobile compact header */}
          <div className="flex sm:hidden items-center justify-between mb-2.5 pb-2 border-b border-slate-200/80 dark:border-[#8B5CF6]/20 shrink-0">
            <div>
              <h3 className="text-base font-black text-transparent bg-clip-text bg-gradient-to-r from-[#8B5CF6] to-[#10B981]">
                Săn Deal Spatial 3D
              </h3>
              <p className="text-[9.5px] font-semibold text-slate-600 dark:text-slate-300/80">
                {activeCount}/{allowedSlots} ô • Bằng chứng 90 ngày
              </p>
            </div>
            {onOpenAIChat && (
              <button
                type="button"
                onClick={onOpenAIChat}
                className="px-2.5 py-1 rounded-full bg-[#8B5CF6]/20 border border-[#8B5CF6]/45 text-[10px] font-black text-violet-700 dark:text-violet-200 flex items-center space-x-1.5 active:scale-95 transition-transform duration-150 cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
                <span>AI 3D</span>
              </button>
            )}
          </div>

          {/* Bubble game banner */}
          {!slot2BubbleUnlocked && maxSlots >= 2 && (
            <div className="bg-gradient-to-r from-[#8B5CF6]/15 via-[#10B981]/10 to-[#8B5CF6]/15 border border-[#8B5CF6]/40 rounded-[20px] p-2.5 mb-3 flex items-center justify-between backdrop-blur-sm">
              <div>
                <div className="flex items-center space-x-1.5">
                  <span className="text-sm">🫧</span>
                  <span className="text-[10px] font-bold text-slate-800 dark:text-white">
                    Chạm 10 bóng quanh Radar để mở Ô #2
                  </span>
                </div>
                <div className="flex items-center space-x-2 mt-1">
                  <div className="w-24 h-1.5 bg-slate-200 dark:bg-black/40 rounded-full overflow-hidden border border-[#8B5CF6]/40">
                    <div
                      className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#10B981] transition-all duration-300"
                      style={{
                        width: `${Math.min((bubblesPopped / 10) * 100, 100)}%`,
                      }}
                    />
                  </div>
                  <span className="text-[9px] font-bold text-[#8B5CF6] dark:text-[#10B981]">
                    {bubblesPopped} / 10 🫧
                  </span>
                </div>
              </div>
              <span className="text-[8.5px] bg-[#10B981]/15 text-emerald-700 dark:text-[#10B981] px-2.5 py-1 rounded-xl font-bold animate-pulse border border-[#10B981]/35">
                Bấm bóng Radar!
              </span>
            </div>
          )}

          <div className="space-y-3.5 flex-1 overflow-y-auto pr-1">
            {/* Slot 3 */}
            {slot3Unlocked && (
              <SlotCard
                slotNum={3}
                label="👑 Ô TÌM SỐ 3 (VIP GÓP Ý)"
                labelClass="bg-gradient-to-r from-amber-500 to-rose-500 text-white"
                active={slot3.active}
                input={slot3.input}
                expanded={slot3.expanded}
                targetPrice={slot3.targetPrice}
                onTargetPriceChange={(v) => onTargetPriceChange(3, v)}
                variant={slot3.variant}
                variantOptions={slot3.variantOptions}
                accentActive="text-amber-500 dark:text-amber-400"
                accentBtn="bg-amber-500"
                productEmoji="✨"
                productName={slot3.productName}
                productPrice={slot3.productPrice}
                basePrice={slot3.basePrice}
                originalPrice={slot3.originalPrice}
                voucherPrice={slot3.voucherPrice}
                previewImage={slot3.imageUrl}
                productImage={slot3.imageUrl}
                affiliateUrl={slot3.affiliateUrl}
                priceHistory={slot3.priceHistory || undefined}
                statusLabel={slot3.status}
                lastCheckedText={slot3.lastChecked}
                advice={slot3.advice}
                onViewDetails={() => onViewDetails(3)}
                onInputChange={(v) => onInputChange(3, v)}
                previewName={slot3.previewName}
                previewPrice={slot3.previewPrice}
                previewLoading={slot3.previewLoading}
                loading={slot3.sending}
                onPaste={() => onPaste(3)}
                onVariantSelect={(v, p) => onVariantSelect(3, v, p)}
                onActivate={() => onActivate(3)}
                onRemove={() => onRemove(3)}
              />
            )}

            {/* Slot 2 */}
            {slot2BubbleUnlocked && (
              <SlotCard
                slotNum={2}
                label="✨ Ô TÌM SỐ 2"
                labelClass="bg-gradient-to-r from-[#8B5CF6] to-[#10B981] text-white"
                active={slot2.active}
                input={slot2.input}
                expanded={slot2.expanded}
                targetPrice={slot2.targetPrice}
                onTargetPriceChange={(v) => onTargetPriceChange(2, v)}
                variant={slot2.variant}
                variantOptions={slot2.variantOptions}
                accentActive="text-[#8B5CF6] dark:text-[#10B981]"
                accentBtn="bg-[#8B5CF6]"
                productEmoji="🛍️"
                productName={slot2.productName}
                productPrice={slot2.productPrice}
                basePrice={slot2.basePrice}
                originalPrice={slot2.originalPrice}
                voucherPrice={slot2.voucherPrice}
                previewImage={slot2.imageUrl}
                productImage={slot2.imageUrl}
                affiliateUrl={slot2.affiliateUrl}
                priceHistory={slot2.priceHistory || undefined}
                statusLabel={slot2.status}
                lastCheckedText={slot2.lastChecked}
                advice={slot2.advice}
                slot3Unlocked={slot3Unlocked}
                onOpenFeedback={onOpenFeedback}
                onViewDetails={() => onViewDetails(2)}
                onInputChange={(v) => onInputChange(2, v)}
                previewName={slot2.previewName}
                previewPrice={slot2.previewPrice}
                previewLoading={slot2.previewLoading}
                loading={slot2.sending}
                onPaste={() => onPaste(2)}
                onVariantSelect={(v, p) => onVariantSelect(2, v, p)}
                onActivate={() => onActivate(2)}
                onRemove={() => onRemove(2)}
              />
            )}

            {/* Slot 1 */}
            <div>
              <SlotCard
                slotNum={1}
                label="📍 Ô TÌM SỐ 1"
                labelClass="bg-violet-100 dark:bg-[#8B5CF6]/25 text-violet-700 dark:text-violet-200 border border-violet-300 dark:border-[#8B5CF6]/45"
                active={slot1.active}
                input={slot1.input}
                inputRef={slot1InputRef}
                expanded={slot1.expanded}
                targetPrice={slot1.targetPrice}
                onTargetPriceChange={(v) => onTargetPriceChange(1, v)}
                variant={slot1.variant}
                variantOptions={slot1.variantOptions}
                accentActive="text-[#8B5CF6] dark:text-[#10B981]"
                accentBtn="bg-[#8B5CF6]"
                basePrice={slot1.basePrice}
                originalPrice={slot1.originalPrice}
                voucherPrice={slot1.voucherPrice}
                previewImage={slot1.imageUrl}
                productImage={slot1.imageUrl}
                affiliateUrl={slot1.affiliateUrl}
                priceHistory={slot1.priceHistory || undefined}
                statusLabel={slot1.status}
                lastCheckedText={slot1.lastChecked}
                advice={slot1.advice}
                slot3Unlocked={slot3Unlocked}
                onOpenFeedback={onOpenFeedback}
                onViewDetails={() => onViewDetails(1)}
                onInputChange={(v) => onInputChange(1, v)}
                onPaste={() => onPaste(1)}
                onActivate={() => onActivate(1)}
                onRemove={() => onRemove(1)}
                productEmoji="🛍️"
                productName={slot1.productName}
                productPrice={slot1.productPrice}
                onVariantSelect={(v, p) => onVariantSelect(1, v, p)}
                previewName={slot1.previewName}
                previewPrice={slot1.previewPrice}
                previewLoading={slot1.previewLoading}
                loading={slot1.sending}
              />
            </div>

            {/* Bento Empty State Guide Cards when Slot 1 has no link expanded */}
            {!slot1.expanded && !slot1.active && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-[20px] bg-slate-100/80 dark:bg-[#111827]/80 border border-slate-200 dark:border-[#10B981]/25 flex items-start space-x-2.5">
                  <span className="text-lg shrink-0">📊</span>
                  <div>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white">
                      Bằng Chứng Giá 90 Ngày
                    </h4>
                    <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                      Tự vẽ thanh trượt 3 mốc <b>Đáy 90d ↔ Giá hôm nay ↔ Đỉnh 90d</b> và gắn huy hiệu Đỏ nếu shop nâng giá ảo.
                    </p>
                  </div>
                </div>
                <div className="p-3.5 rounded-[20px] bg-slate-100/80 dark:bg-[#111827]/80 border border-slate-200 dark:border-[#8B5CF6]/25 flex items-start space-x-2.5">
                  <span className="text-lg shrink-0">🤖</span>
                  <div>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white">
                      Trợ Lý AI 3D & Extension
                    </h4>
                    <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                      Tự chọn đúng phân loại hàng chống giá mồi Shopee và tư vấn Nấc săn Flash Sale chuẩn sàn.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Desktop Helper Footer */}
          <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-[#8B5CF6]/20 hidden lg:flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 shrink-0 font-medium">
            <div className="flex items-center space-x-2">
              <span className="text-sm">🛡️</span>
              <span className="text-[11px]">
                DealPing Spatial — Giám sát giá 90 ngày & hú còi 24/7
              </span>
            </div>
            <div className="flex items-center space-x-1.5 text-[10px] text-[#8B5CF6] dark:text-[#10B981] font-bold">
              <span>Shopee • TikTok Shop • Lazada</span>
            </div>
          </div>
        </SpatialBentoCard>
      </div>

      {/* Unlock Modal (10 bubbles) */}
      <UnlockModal
        isOpen={showUnlockModal}
        onClose={onCloseUnlockModal}
      />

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
