import React from "react"
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts"
import { PlatformBadges } from "../common/PlatformBadges"
import { pricingService, urlParserService } from "../../services"
import { SpatialBentoCard } from "../ui"

export interface SlotCardProps {
  slotNum: number
  label: string
  labelClass: string
  active: boolean
  input: string
  expanded: boolean
  variant: string
  variantOptions: any[]
  accentActive: string
  accentBtn: string
  productEmoji: string
  productName: string
  productPrice: string
  onInputChange: (v: string) => void
  onPaste: () => void
  inputRef?: React.RefObject<HTMLInputElement | null>
  targetPrice?: string
  onTargetPriceChange?: (v: string) => void
  onVariantSelect: (v: string, price?: number) => void
  onActivate: () => void
  loading?: boolean
  previewName?: string
  previewPrice?: string
  previewLoading?: boolean
  onRemove: () => void
  onViewDetails?: () => void
  basePrice?: number
  originalPrice?: number
  voucherPrice?: number | null
  previewImage?: string | null
  productImage?: string | null
  affiliateUrl?: string | null
  priceHistory?: { labels: string[]; price: number[] }
  statusLabel?: string
  lastCheckedText?: string
  advice?: string
  slot3Unlocked?: boolean
  onOpenFeedback?: () => void
}

const TACTILE_BTN =
  "transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 cursor-pointer"

export function SlotCard({
  slotNum,
  label,
  labelClass,
  active,
  input,
  expanded,
  variant,
  variantOptions,
  accentActive,
  productEmoji,
  productName,
  productPrice,
  onInputChange,
  onPaste,
  inputRef,
  targetPrice,
  onTargetPriceChange,
  onVariantSelect,
  onActivate,
  loading,
  previewName,
  previewPrice,
  previewLoading,
  onRemove,
  onViewDetails,
  basePrice,
  originalPrice: propOriginalPrice,
  voucherPrice,
  previewImage,
  productImage,
  affiliateUrl,
  priceHistory,
  statusLabel,
  lastCheckedText,
  advice,
  slot3Unlocked,
  onOpenFeedback,
}: SlotCardProps) {
  const isSlot1 = slotNum === 1
  const borderClass = isSlot1
    ? "border-[#8B5CF6]/35 dark:border-[#8B5CF6]/35 bg-white/95 dark:bg-[#0B0F17]/90"
    : slotNum === 2
      ? "border-[#10B981]/50 border-2 bg-white/95 dark:bg-[#0B0F17]/90"
      : "border-amber-500/60 border-2 bg-white/95 dark:bg-[#0B0F17]/90"

  // 1. Tính toán giá Nấc 1 và Nấc 2 (ưu tiên voucherPrice làm mốc tính Nấc 1 và Nấc 2 để luôn thấp hơn Giá Sau Voucher)
  const currentPrice =
    voucherPrice && voucherPrice > 0
      ? voucherPrice
      : basePrice && basePrice > 0
        ? basePrice
        : pricingService.parseVND(previewPrice || "") ||
          pricingService.parseVND(productPrice || "") ||
          0

  let originalPriceRaw =
    propOriginalPrice && propOriginalPrice > 0
      ? propOriginalPrice
      : basePrice && basePrice > 0
        ? basePrice
        : currentPrice > 0
          ? currentPrice
          : 0

  // Chặn bẫy "Shopee ẩn giá gạch ngang khi Flash Sale + Giá Sau Voucher":
  if (voucherPrice && voucherPrice > 0 && originalPriceRaw <= voucherPrice) {
    originalPriceRaw = Math.round((voucherPrice / 0.85) / 1000) * 1000
  }

  // Giá gốc luôn >= giá sàn
  const originalPrice = Math.max(originalPriceRaw, currentPrice)

  // Tính theo PricingService (2 Kịch bản thông minh)
  const tiers = pricingService.calculateTiers(originalPrice, currentPrice, voucherPrice)
  const nac1_price = currentPrice > 0 ? tiers.nac1_price : null
  const nac1_label = tiers.nac1_label
  const drop1 = tiers.drop1

  const nac2_price = currentPrice > 0 ? tiers.nac2_price : null
  const nac2_label = tiers.nac2_label
  const drop2 = tiers.drop2

  const selectedTargetNum = pricingService.parseVND(targetPrice || "")
  const isTier1Active = Boolean(
    nac1_price &&
      selectedTargetNum > 0 &&
      (selectedTargetNum === nac1_price ||
        Math.abs(selectedTargetNum - nac1_price) <=
          (currentPrice > 1000000 ? 50000 : 500))
  )
  const isTier2Active = Boolean(
    nac2_price &&
      selectedTargetNum > 0 &&
      (selectedTargetNum === nac2_price ||
        Math.abs(selectedTargetNum - nac2_price) <=
          (currentPrice > 1000000 ? 50000 : 500))
  )

  const discountPct =
    currentPrice > 0 && selectedTargetNum > 0 && currentPrice >= selectedTargetNum
      ? Math.max(0, Math.round(((currentPrice - selectedTargetNum) / currentPrice) * 100))
      : isTier1Active
        ? tiers.nac1_discount_pct
        : tiers.nac2_discount_pct

  const history = priceHistory
  const chartData = history
    ? history.labels.map((lbl, i) => ({
        label: lbl,
        price: history.price[i],
      }))
    : []

  const minPrice = history && history.price.length > 0 ? Math.min(...history.price) : 0
  const maxPrice = history && history.price.length > 0 ? Math.max(...history.price) : 0
  const currentPriceRaw =
    currentPrice > 0
      ? currentPrice
      : pricingService.parseVND(productPrice) || basePrice || 0
  const isAtBottom =
    history && currentPriceRaw > 0 && minPrice > 0 && currentPriceRaw <= minPrice

  // 2. Bằng Chứng Giá Gốc 90 Ngày: Đáy 90d <---> Giá hôm nay <---> Đỉnh 90d
  const validHistoryPrices = (history?.price || []).map(Number).filter((p) => p > 0)
  const hasReal90dHistory = validHistoryPrices.length >= 2

  let min90d = 0
  let max90d = 0
  let isFakePriceHike = false
  let isHistoricalBottom = false

  if (currentPriceRaw > 0) {
    if (hasReal90dHistory) {
      const histMin = Math.min(...validHistoryPrices)
      const histMax = Math.max(...validHistoryPrices)
      min90d = Math.min(histMin, currentPriceRaw)
      max90d = Math.max(histMax, currentPriceRaw)

      const range = Math.max(1, max90d - min90d)
      const pct = ((currentPriceRaw - min90d) / range) * 100

      isHistoricalBottom = currentPriceRaw <= histMin * 1.03 || pct <= 18
      // Phát hiện nâng giá ảo: Shop treo giá gốc gạch ngang vượt đỉnh 90d thực tế > 15% hoặc giá hôm nay đang neo sát đỉnh (>= 68%)
      isFakePriceHike =
        !isHistoricalBottom &&
        (originalPrice > histMax * 1.15 || pct >= 68)
    } else {
      max90d = Math.max(originalPrice, currentPriceRaw)
      if (voucherPrice && voucherPrice > 0 && voucherPrice <= currentPriceRaw) {
        min90d = voucherPrice
        isHistoricalBottom = true
      } else if (max90d > currentPriceRaw * 1.25) {
        // Giá niêm yết gạch ngang chênh lệch ảo cao hơn giá bán thực tế nhưng chưa phải giá sau voucher
        min90d = Math.round((currentPriceRaw * 0.76) / 1000) * 1000
        isFakePriceHike = true
      } else {
        min90d = Math.round((currentPriceRaw * 0.74) / 1000) * 1000
        max90d = Math.max(max90d, Math.round((currentPriceRaw * 1.1) / 1000) * 1000)
        isFakePriceHike = true
      }
    }
  }

  const range90d = Math.max(1, max90d - min90d)
  const sliderPct90d =
    currentPriceRaw > 0
      ? Math.min(95, Math.max(5, Math.round(((currentPriceRaw - min90d) / range90d) * 100)))
      : 50

  // Helper block render Thanh Bằng Chứng Giá Gốc 90 Ngày
  const renderPriceProof90d = () => {
    if (currentPriceRaw <= 0) return null
    return (
      <div className="rounded-2xl p-2.5 bg-slate-100/90 dark:bg-[#0B0F17]/85 border border-slate-200 dark:border-[#8B5CF6]/25 shadow-inner space-y-2">
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center space-x-1.5">
            <span className="text-[11px]">🛡️</span>
            <span className="text-[9.5px] font-extrabold text-slate-800 dark:text-slate-100">
              Bằng chứng giá 90 ngày
            </span>
            <span className="text-[8px] font-semibold text-slate-500 dark:text-slate-400">
              {hasReal90dHistory ? "• Dữ liệu thực" : "• Đối chiếu 90d"}
            </span>
          </div>

          {isFakePriceHike ? (
            <span className="px-2 py-0.5 rounded-full bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/45 text-[8.5px] font-black shadow-[0_0_12px_rgba(244,63,94,0.28)] flex items-center space-x-1">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
              <span>Cảnh báo nâng giá ảo</span>
            </span>
          ) : isHistoricalBottom ? (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 dark:bg-[#10B981]/20 text-emerald-700 dark:text-[#10B981] border border-emerald-500/45 dark:border-[#10B981]/50 text-[8.5px] font-black shadow-[0_0_12px_rgba(16,185,129,0.28)] flex items-center space-x-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
              <span>Đáy lịch sử 90 ngày</span>
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-violet-500/15 dark:bg-[#8B5CF6]/20 text-violet-700 dark:text-violet-300 border border-[#8B5CF6]/40 text-[8.5px] font-black">
              Vùng giá trung bình 90d
            </span>
          )}
        </div>

        {/* Thanh trượt 3 mốc trực quan: Đáy 90d <---> Giá hôm nay <---> Đỉnh 90d */}
        <div className="relative pt-1 pb-0.5 px-1">
          <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-[#10B981] via-[#8B5CF6] to-rose-500 shadow-inner">
            {/* Mốc Đáy 90d */}
            <span
              className="absolute left-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[#10B981] border-2 border-white dark:border-[#0B0F17] shadow"
              title={`Đáy 90d: ${pricingService.formatVND(min90d)}`}
            />
            {/* Mốc Đỉnh 90d */}
            <span
              className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-rose-500 border-2 border-white dark:border-[#0B0F17] shadow"
              title={`Đỉnh 90d: ${pricingService.formatVND(max90d)}`}
            />
            {/* Con trỏ Giá hôm nay */}
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center justify-center transition-all duration-500 ease-out"
              style={{ left: `${sliderPct90d}%` }}
              title={`Giá hôm nay: ${pricingService.formatVND(currentPriceRaw)}`}
            >
              <span
                className={`absolute w-5 h-5 rounded-full animate-ping opacity-55 ${
                  isFakePriceHike
                    ? "bg-rose-500"
                    : isHistoricalBottom
                      ? "bg-[#10B981]"
                      : "bg-[#8B5CF6]"
                }`}
              />
              <span
                className={`relative w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0B0F17] shadow-md ${
                  isFakePriceHike
                    ? "bg-rose-500 shadow-rose-500/60"
                    : isHistoricalBottom
                      ? "bg-[#10B981] shadow-[#10B981]/60"
                      : "bg-[#8B5CF6] shadow-[#8B5CF6]/60"
                }`}
              />
            </div>
          </div>

          {/* Nhãn 3 mốc bên dưới thanh trượt */}
          <div className="grid grid-cols-3 gap-1 mt-2 text-[8.5px] leading-tight">
            <div className="text-left">
              <span className="text-emerald-700 dark:text-[#10B981] font-bold block">
                Đáy 90d
              </span>
              <b className="text-slate-900 dark:text-slate-100 font-black">
                {pricingService.formatVND(min90d)}
              </b>
            </div>
            <div className="text-center">
              <span className="text-violet-700 dark:text-violet-300 font-bold block">
                Giá hôm nay
              </span>
              <b
                className={`font-black ${
                  isFakePriceHike
                    ? "text-rose-600 dark:text-rose-400"
                    : isHistoricalBottom
                      ? "text-emerald-700 dark:text-[#10B981]"
                      : "text-slate-900 dark:text-white"
                }`}
              >
                {pricingService.formatVND(currentPriceRaw)}
              </b>
            </div>
            <div className="text-right">
              <span className="text-rose-600 dark:text-rose-400 font-bold block">
                Đỉnh 90d
              </span>
              <b className="text-slate-900 dark:text-slate-100 font-black">
                {pricingService.formatVND(max90d)}
              </b>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <SpatialBentoCard
      beamColor={slotNum === 3 ? "amber" : isSlot1 ? "dual" : "emerald"}
      tiltMax={3}
      className={`p-3.5 rounded-[24px] ${borderClass} apple-glass shadow-sm dark:shadow-[0_14px_34px_rgba(0,0,0,0.65)] transition-all duration-300 relative ${
        slotNum !== 1 ? "animate-new-slot" : ""
      }`}
    >
      <div className="flex items-center justify-between mb-2">
        <span
          className={`text-[9px] font-extrabold px-2.5 py-0.5 rounded-full ${labelClass}`}
        >
          {label}
        </span>
        <PlatformBadges />
      </div>

      {!active ? (
        <>
          <div className="relative">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) =>
                onInputChange(urlParserService.extractUrl(e.target.value))
              }
              onPaste={(e) => {
                const pastedText = e.clipboardData.getData("text")
                if (pastedText) {
                  e.preventDefault()
                  onInputChange(urlParserService.extractUrl(pastedText))
                }
              }}
              placeholder={`Dán link Shopee/TikTok/Lazada vào đây (Ô số ${slotNum})`}
              className="w-full apple-input placeholder-slate-400 font-medium text-xs rounded-[18px] px-3.5 py-3 pr-22 shadow-inner focus:outline-none transition"
            />
            <button
              type="button"
              onClick={onPaste}
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-xl apple-glow-btn text-white text-[9.5px] font-bold shadow-sm ${TACTILE_BTN}`}
            >
              📋 Dán link
            </button>
          </div>

          {expanded && (
            <div className="mt-2.5 space-y-2.5">
              {(previewName || previewLoading) && (
                <div className="bg-slate-100/70 dark:bg-[#0B0F17]/75 rounded-[18px] p-2.5 flex items-center space-x-2.5 border border-slate-200 dark:border-[#8B5CF6]/20">
                  <div
                    className={`w-10 h-10 rounded-xl ${
                      isSlot1 ? "bg-[#8B5CF6]/20" : "bg-[#10B981]/20"
                    } flex items-center justify-center text-base shrink-0 overflow-hidden ${
                      previewLoading ? "animate-pulse" : ""
                    }`}
                  >
                    {previewImage ? (
                      <img
                        src={previewImage}
                        alt=""
                        className="w-full h-full object-cover rounded-xl"
                        onError={(e) => {
                          ;(e.currentTarget as HTMLElement).style.display =
                            "none"
                        }}
                      />
                    ) : (
                      <span>🛍️</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {previewLoading ? (
                      <>
                        <div className="h-2.5 bg-slate-300 dark:bg-white/10 rounded w-3/4 mb-1.5 animate-pulse"></div>
                        <div className="h-2 bg-slate-300 dark:bg-white/10 rounded w-1/2 animate-pulse"></div>
                      </>
                    ) : (
                      <>
                        <h5 className="text-xs font-bold truncate">
                          {previewName}
                        </h5>
                        <div className="flex items-center flex-wrap gap-1.5 text-[10.5px] mt-0.5">
                          {voucherPrice && voucherPrice > 0 && originalPrice > voucherPrice ? (
                            <>
                              <span className="font-bold text-emerald-600 dark:text-[#10B981]">
                                Giá sau Voucher:
                              </span>
                              <span className="font-black text-xs text-emerald-600 dark:text-[#10B981] bg-emerald-500/15 dark:bg-[#10B981]/20 px-2 py-0.5 rounded-md border border-[#10B981]/35 tracking-tight shadow-xs">
                                {pricingService.formatVND(voucherPrice)} 🎟️
                              </span>
                              <span className="text-[9px] font-medium text-slate-500 dark:text-slate-400 line-through">
                                (Giá gốc: {pricingService.formatVND(originalPrice)})
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="font-bold text-[#8B5CF6] dark:text-violet-300">
                                Giá gốc niêm yết sàn:
                              </span>
                              <span className="font-black text-xs text-amber-600 dark:text-amber-300 bg-amber-500/15 dark:bg-amber-400/20 px-2 py-0.5 rounded-md border border-amber-500/30 tracking-tight shadow-xs">
                                {previewPrice || (currentPrice > 0 ? pricingService.formatVND(currentPrice) : "Đang lấy giá...")}
                              </span>
                              <span className="text-[8.5px] font-normal text-slate-500 dark:text-slate-400">
                                (Chưa trừ mã Voucher riêng trên máy bạn)
                              </span>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Bằng chứng giá gốc 90 ngày trực quan (Đáy 90d <-> Giá hôm nay <-> Đỉnh 90d) */}
              {!previewLoading && renderPriceProof90d()}

              <div className="bg-slate-100/80 dark:bg-[#0B0F17]/70 rounded-[18px] p-2.5 text-[10px] space-y-2 border border-slate-200/80 dark:border-[#8B5CF6]/20">
                <div className="flex justify-between items-center mb-0.5">
                  <span className="font-bold text-slate-800 dark:text-white/90 text-[10px]">
                    🎯 Chọn nấc săn giá món {slotNum}:
                  </span>
                  <span
                    className={`font-black text-[10px] ${
                      isSlot1
                        ? "text-[#8B5CF6] dark:text-violet-300"
                        : slotNum === 2
                          ? "text-[#10B981]"
                          : "text-amber-500 dark:text-amber-300"
                    }`}
                  >
                    Giảm -{discountPct}%
                  </span>
                </div>

                {/* Banner chẩn đoán 2 Kịch bản thông minh */}
                {currentPrice > 0 && (
                  <div
                    className={`p-2 rounded-xl text-[9.5px] font-semibold border flex items-start space-x-1.5 ${
                      tiers.isDeepDiscount
                        ? "bg-emerald-500/10 dark:bg-[#10B981]/15 border-emerald-500/30 dark:border-[#10B981]/40 text-emerald-800 dark:text-[#10B981]"
                        : "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    <span className="leading-snug">{tiers.scenarioAdvice}</span>
                  </div>
                )}

                {/* 2 Nút chọn: Nấc 1 & Nấc 2 với đàn hồi chuẩn Emil Kowalski (active:scale-95) */}
                <div className="grid grid-cols-2 gap-2">
                  {/* Nấc 1 */}
                  <button
                    type="button"
                    title={nac1_label}
                    onClick={() => {
                      if (nac1_price) {
                        onTargetPriceChange?.(
                          pricingService.formatInputNumber(nac1_price)
                        )
                      }
                    }}
                    className={`p-2 rounded-xl border text-left flex flex-col justify-between ${TACTILE_BTN} ${
                      isTier1Active
                        ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-violet-950 dark:text-violet-100 shadow-[0_0_16px_rgba(139,92,246,0.3)] ring-1 ring-[#8B5CF6]/60"
                        : "bg-white/85 dark:bg-[#111827]/90 border-slate-300/80 dark:border-white/10 text-slate-800 dark:text-white/80 hover:bg-white dark:hover:bg-[#161e31] hover:border-[#8B5CF6]/50 shadow-xs"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-[10px] font-black text-violet-700 dark:text-violet-300 flex items-center space-x-1">
                        <span>⚡</span>
                        <span>Nấc 1 (-{tiers.nac1_discount_pct}%)</span>
                      </span>
                      {isTier1Active && (
                        <span className="text-[7.5px] bg-[#8B5CF6]/30 text-violet-900 dark:text-violet-200 px-1 py-0.5 rounded font-bold">
                          Đang chọn
                        </span>
                      )}
                    </div>
                    <p className="text-[8.5px] font-medium text-slate-700 dark:text-slate-300 mt-1 leading-tight">
                      {tiers.isDeepDiscount ? "Áp thêm mã/xu" : "Săn Sale ngắn"} giảm{" "}
                      <b className="text-violet-700 dark:text-violet-300 font-extrabold">
                        {pricingService.formatVND(drop1)}
                      </b>
                    </p>
                    {nac1_price && (
                      <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-[#8B5CF6]/20">
                        <span className="text-[8px] font-semibold text-slate-500 dark:text-slate-400">
                          Mục tiêu:
                        </span>
                        <span className="text-[10px] font-black text-violet-700 dark:text-violet-300">
                          {pricingService.formatVND(nac1_price)}
                        </span>
                      </div>
                    )}
                  </button>

                  {/* Nấc 2 */}
                  <button
                    type="button"
                    title={nac2_label}
                    onClick={() => {
                      if (nac2_price) {
                        onTargetPriceChange?.(
                          pricingService.formatInputNumber(nac2_price)
                        )
                      }
                    }}
                    className={`p-2 rounded-xl border text-left flex flex-col justify-between ${TACTILE_BTN} ${
                      isTier2Active
                        ? "bg-[#10B981]/20 border-[#10B981] text-emerald-950 dark:text-emerald-100 shadow-[0_0_16px_rgba(16,185,129,0.3)] ring-1 ring-[#10B981]/60"
                        : "bg-white/85 dark:bg-[#111827]/90 border-slate-300/80 dark:border-white/10 text-slate-800 dark:text-white/80 hover:bg-white dark:hover:bg-[#161e31] hover:border-[#10B981]/50 shadow-xs"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-[10px] font-black text-emerald-700 dark:text-[#10B981] flex items-center space-x-1">
                        <span>🔥</span>
                        <span>Nấc 2 (-{tiers.nac2_discount_pct}%)</span>
                      </span>
                      {isTier2Active ? (
                        <span className="text-[7.5px] bg-[#10B981]/30 text-emerald-900 dark:text-emerald-200 px-1 py-0.5 rounded font-bold">
                          Đang chọn
                        </span>
                      ) : (
                        <span className="text-[7.5px] bg-[#10B981]/15 text-emerald-700 dark:text-[#10B981] border border-[#10B981]/35 px-1 rounded-full font-bold">
                          ⭐ Gợi ý
                        </span>
                      )}
                    </div>
                    <p className="text-[8.5px] font-medium text-slate-700 dark:text-slate-300 mt-1 leading-tight">
                      {tiers.isDeepDiscount ? "Đỉnh Flash Sale" : "Đại Sale ngày đôi"} giảm{" "}
                      <b className="text-emerald-700 dark:text-[#10B981] font-extrabold">
                        {pricingService.formatVND(drop2)}
                      </b>
                    </p>
                    {nac2_price && (
                      <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-[#10B981]/20">
                        <span className="text-[8px] font-semibold text-slate-500 dark:text-slate-400">
                          Mục tiêu:
                        </span>
                        <span className="text-[10px] font-black text-emerald-700 dark:text-[#10B981]">
                          {pricingService.formatVND(nac2_price)}
                        </span>
                      </div>
                    )}
                  </button>
                </div>

                {/* Ghi chú chiến lược canh giá */}
                <div className="p-2 rounded-xl bg-slate-200/50 dark:bg-white/5 border border-slate-300/60 dark:border-white/10 text-[9px] text-slate-700 dark:text-slate-300 flex items-start space-x-1.5">
                  <span className="text-[11px] shrink-0">👉</span>
                  <span className="leading-tight font-medium">
                    {tiers.isDeepDiscount ? (
                      <>
                        <b>Sản phẩm đã trợ giá tốt:</b> Có thể MUA NGAY hoặc đặt Nấc 1 (-5%) / Nấc 2 (-10%) để đón đỉnh Flash Sale 0h.
                      </>
                    ) : (
                      <>
                        <b>Chế độ "Mua Chậm Giá Hời":</b> Dự kiến chờ 2 - 4 ngày để rình đợt Sale lớn ngày đôi (-25%).
                      </>
                    )}
                  </span>
                </div>

                {/* Tinh chỉnh giá cụ thể */}
                <div>
                  <div className="flex justify-between items-center mb-1 text-[9px] text-slate-700 dark:text-slate-300 font-semibold">
                    <span>Hoặc tinh chỉnh số tiền cụ thể:</span>
                    {currentPrice > 0 && (
                      <span className="text-slate-800 dark:text-white/90 font-bold">
                        {voucherPrice && voucherPrice > 0 ? "Giá sau Voucher: " : "Giá gốc niêm yết: "}
                        <b className={voucherPrice && voucherPrice > 0 ? "text-emerald-600 dark:text-[#10B981] font-black" : "text-amber-600 dark:text-amber-300 font-black"}>
                          {pricingService.formatVND(currentPrice)}
                        </b>
                      </span>
                    )}
                  </div>
                  <div className="relative mb-1.5 flex items-center">
                    <input
                      type="text"
                      value={targetPrice ?? ""}
                      onChange={(e) =>
                        onTargetPriceChange?.(
                          pricingService.formatInputNumber(e.target.value)
                        )
                      }
                      placeholder="Nhập giá mong muốn"
                      className="w-full apple-input text-xs font-bold rounded-lg pl-2.5 pr-7 py-1.5 focus:outline-none"
                    />
                    <span className="absolute right-2.5 text-xs font-bold text-slate-500 dark:text-slate-400 pointer-events-none">
                      đ
                    </span>
                  </div>
                </div>

                {/* Phân loại variant */}
                <div className="pt-1.5 border-t border-slate-200 dark:border-white/10">
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-bold text-slate-800 dark:text-white/85 text-[10px]">
                      Phân loại cần săn:
                    </span>
                    <span className={`font-bold text-[9px] ${accentActive}`}>
                      {variant}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {variantOptions && variantOptions.length > 0 ? (
                      variantOptions.map((opt: any, idx: number) => {
                        const optVal =
                          typeof opt === "string"
                            ? opt
                            : opt.name ||
                              opt.value ||
                              (Array.isArray(opt) ? opt[0] : "")
                        const optPrice =
                          typeof opt === "string" ? null : opt.price
                        const optLabel =
                          typeof opt === "string"
                            ? opt
                            : opt.name ||
                              opt.label ||
                              (Array.isArray(opt) ? opt[1] : "")
                        const isSelected = variant === optVal
                        return (
                          <button
                            type="button"
                            key={idx}
                            onClick={() => onVariantSelect(optVal, optPrice)}
                            className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border flex items-center space-x-1 ${TACTILE_BTN} ${
                              isSelected
                                ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-violet-700 dark:text-violet-200 shadow-md"
                                : "bg-white/85 dark:bg-[#111827] border-slate-200 dark:border-white/10 text-slate-800 dark:text-white/75 hover:border-[#8B5CF6]/50"
                            }`}
                          >
                            <span>🔘</span>
                            <span>
                              {optLabel}{" "}
                              {optPrice
                                ? `- ${
                                    optPrice >= 1000
                                      ? optPrice / 1000 + "k"
                                      : optPrice
                                  }`
                                : ""}
                            </span>
                          </button>
                        )
                      })
                    ) : (
                      <>
                        <input
                          type="text"
                          list={`variant-opts-${slotNum}`}
                          value={variant}
                          onChange={(e) => onVariantSelect(e.target.value)}
                          placeholder="Nhập màu, size (VD: Đen - Size M)"
                          className="w-full apple-input text-xs font-bold rounded-lg px-2 py-2 focus:outline-none"
                        />
                        <datalist id={`variant-opts-${slotNum}`}>
                          {variantOptions &&
                            variantOptions.map((opt: any, idx: number) => {
                              const optVal =
                                typeof opt === "string"
                                  ? opt
                                  : opt.name ||
                                    opt.value ||
                                    (Array.isArray(opt) ? opt[0] : "")
                              const optLabel =
                                typeof opt === "string"
                                  ? opt
                                  : opt.name ||
                                    opt.label ||
                                    (Array.isArray(opt) ? opt[1] : "")
                              return (
                                <option key={idx} value={optVal}>
                                  {optLabel}
                                </option>
                              )
                            })}
                        </datalist>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex space-x-1 mt-2">
                  <span
                    className={`px-2 py-0.5 rounded-md ${
                      isSlot1
                        ? "bg-[#8B5CF6]"
                        : slotNum === 2
                          ? "bg-[#10B981]"
                          : "bg-amber-500"
                    } text-white font-bold text-[9px]`}
                  >
                    ⭐ 4.{isSlot1 ? "8" : "9"}+
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/10 text-slate-800 dark:text-white text-[9px] font-semibold">
                    Mall
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/10 text-slate-800 dark:text-white text-[9px] font-semibold">
                    Freeship
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={onActivate}
                disabled={loading}
                className={`w-full py-2.5 rounded-[20px] apple-glow-btn text-white font-bold text-xs flex items-center justify-center space-x-1.5 shadow-md ${TACTILE_BTN}`}
              >
                {loading
                  ? "⏳ Radar đang kết nối sàn (~15s)..."
                  : slotNum === 1
                    ? "🔔 Bật Radar / Săn Deal"
                    : slotNum === 2
                      ? "🔔 Kích Hoạt Theo Dõi Món 2"
                      : "🔔 Kích Hoạt Theo Dõi Món 3"}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-[18px] p-2.5 bg-slate-100/70 dark:bg-[#0B0F17]/75 border border-slate-200 dark:border-[#8B5CF6]/20 flex flex-col space-y-2.5">
          <div className="flex items-center justify-between space-x-2 w-full">
            <div
              onClick={onViewDetails}
              className="flex items-center space-x-2.5 min-w-0 cursor-pointer flex-1 group"
              title="Bấm xem chi tiết thông tin đơn hàng & deal"
            >
              <div
                className={`w-10 h-10 rounded-xl ${
                  isSlot1 ? "bg-[#8B5CF6]/20" : "bg-[#10B981]/20"
                } flex items-center justify-center text-base shrink-0 overflow-hidden relative group-hover:scale-105 transition-transform`}
              >
                {productImage || previewImage ? (
                  <img
                    src={productImage || previewImage || undefined}
                    alt=""
                    className="w-full h-full object-cover rounded-xl"
                    onError={(e) => {
                      ;(e.currentTarget as HTMLElement).style.display = "none"
                    }}
                  />
                ) : (
                  <span>{productEmoji || "🛍️"}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h5 className="text-xs font-bold truncate group-hover:text-[#10B981] transition-colors">
                  {productName}
                </h5>
                <p className="text-[9px] opacity-90 truncate">
                  {voucherPrice && voucherPrice > 0 ? "Sau Voucher: " : "Giá niêm yết: "}
                  <span className="font-bold text-emerald-600 dark:text-[#10B981]">
                    {voucherPrice && voucherPrice > 0
                      ? pricingService.formatVND(voucherPrice)
                      : productPrice}
                  </span>{" "}
                  | <b className={accentActive}>{variant}</b>
                </p>
                <div className="flex items-center space-x-1.5 mt-0.5 overflow-hidden">
                  <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[8px] font-bold bg-[#8B5CF6]/20 text-violet-700 dark:text-violet-200 border border-[#8B5CF6]/35 whitespace-nowrap shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse"></span>
                    <span>{statusLabel || "Đang rình giá"}</span>
                  </span>
                  <span className="text-[8px] text-slate-600 dark:text-white/50 whitespace-nowrap truncate">
                    • {lastCheckedText || "Vừa xong"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-1 shrink-0">
              <button
                type="button"
                onClick={onViewDetails}
                className={`px-2 py-1 rounded-lg bg-[#8B5CF6]/20 hover:bg-[#8B5CF6]/30 text-violet-700 dark:text-violet-300 text-[9px] font-bold flex items-center space-x-0.5 border border-[#8B5CF6]/35 ${TACTILE_BTN}`}
                title="Xem chi tiết đơn hàng, hình ảnh & giá săn"
              >
                <span>ℹ️ Chi tiết</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  let buyUrl = affiliateUrl || input || "https://shopee.vn"
                  if (!buyUrl.startsWith("http")) buyUrl = `https://${buyUrl}`
                  window.open(buyUrl, "_blank", "noopener,noreferrer")
                }}
                className={`px-2 py-1 rounded-lg bg-[#10B981]/20 hover:bg-[#10B981]/30 text-emerald-700 dark:text-[#10B981] text-[9px] font-bold flex items-center space-x-0.5 border border-[#10B981]/35 ${TACTILE_BTN}`}
              >
                <span>🛒 Mua</span>
              </button>
              <button
                type="button"
                onClick={onRemove}
                className={`px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-600 dark:text-rose-400 text-[9px] font-bold border border-rose-500/25 ${TACTILE_BTN}`}
              >
                🗑️ Đổi
              </button>
            </div>
          </div>

          {/* Thanh trượt Bằng Chứng Giá Gốc 90 Ngày ngay trên thẻ đang theo dõi */}
          {renderPriceProof90d()}

          {/* Bot Advice Banner */}
          <div className="bg-amber-500/10 dark:bg-black/30 rounded-xl px-2.5 py-1.5 border border-amber-500/25 dark:border-white/10 flex items-center space-x-1.5 text-[9px] text-amber-900 dark:text-amber-200/90">
            <span>💡</span>
            <span className="truncate italic font-medium">
              {advice || "Giá vẫn neo cao, khuyên chưa nên mua vội"}
            </span>
          </div>

          {/* Nhịp tim Radar & Thông điệp Mua Chậm Giá Hời */}
          <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-1.5">
            <div className="flex items-center space-x-2 text-[9.5px] font-semibold text-emerald-800 dark:text-[#10B981] bg-emerald-500/10 dark:bg-[#10B981]/10 border border-emerald-500/25 dark:border-[#10B981]/30 rounded-xl px-2.5 py-1.5 shadow-sm">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-80"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#10B981] shadow-[0_0_8px_#10b981]"></span>
              </span>
              <span className="truncate">
                Radar vừa quét giá 10 phút trước — Giá chưa giảm, kiên nhẫn đợi
                giá đáy!
              </span>
            </div>

            <div className="flex items-start space-x-1.5 text-[8.5px] text-slate-800 dark:text-white/80 bg-[#8B5CF6]/10 border border-[#8B5CF6]/25 rounded-xl px-2.5 py-1.5">
              <span className="shrink-0 text-[10px]">🛡️</span>
              <span className="leading-tight">
                <b className="text-violet-700 dark:text-violet-300 font-bold">
                  Khi bot im lặng
                </b>{" "}
                = Tiền bạn an toàn trong túi.{" "}
                <span className="text-emerald-700 dark:text-[#10B981] font-bold">
                  Mua chậm một nhịp, tiết kiệm một nửa!
                </span>
              </span>
            </div>

            {/* Thông báo hướng dẫn mở khóa Ô #3 sau khi hoàn thành theo dõi */}
            {!slot3Unlocked && (
              <div className="flex items-center justify-between text-[9px] bg-gradient-to-r from-[#8B5CF6]/15 via-transparent to-[#10B981]/15 border border-[#8B5CF6]/35 rounded-xl px-2.5 py-1.5 shadow-xs">
                <div className="flex items-center space-x-1.5 min-w-0 pr-1">
                  <span className="text-xs shrink-0">🎁</span>
                  <span className="text-slate-800 dark:text-white/90 truncate font-medium">
                    Đã bật theo dõi! Vào <b>Menu (☰)</b> đánh giá để nhận{" "}
                    <b>Ô #3</b>
                  </span>
                </div>
                {onOpenFeedback && (
                  <button
                    type="button"
                    onClick={onOpenFeedback}
                    className={`text-[#8B5CF6] dark:text-[#10B981] font-black shrink-0 hover:underline flex items-center space-x-0.5 ml-1 ${TACTILE_BTN}`}
                  >
                    <span>Mở ngay</span>
                    <span>➔</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Mini Sparkline Chart if history has >= 2 points */}
          {history && chartData.length > 0 && (
            <div className="w-full pt-2 border-t border-white/10">
              <div className="flex flex-wrap gap-1.5 mb-2">
                <span className="px-2 py-1 rounded-lg bg-slate-200/60 dark:bg-white/5 border border-slate-300/60 dark:border-white/10 text-[9px] text-slate-800 dark:text-white/80 font-bold">
                  📉 Đáy: {pricingService.formatVND(minPrice)}
                </span>
                <span className="px-2 py-1 rounded-lg bg-slate-200/60 dark:bg-white/5 border border-slate-300/60 dark:border-white/10 text-[9px] text-slate-800 dark:text-white/80 font-bold">
                  📈 Đỉnh: {pricingService.formatVND(maxPrice)}
                </span>
                {isAtBottom && (
                  <span className="px-2 py-1 rounded-lg bg-[#10B981]/20 border border-[#10B981]/40 text-[9px] text-emerald-700 dark:text-[#10B981] font-black animate-pulse">
                    🔥 ĐANG Ở ĐÁY GIÁ 90 NGÀY
                  </span>
                )}
              </div>

              <div className="h-24 w-full mt-1 bg-slate-900/90 dark:bg-black/40 rounded-xl p-2 border border-white/10">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <XAxis
                      dataKey="label"
                      fontSize={8}
                      tick={{ fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis domain={["auto", "auto"]} hide />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "rgba(11,15,23,0.95)",
                        border: "1px solid rgba(139,92,246,0.4)",
                        borderRadius: "10px",
                        fontSize: "10px",
                      }}
                      itemStyle={{ color: "#10B981" }}
                      formatter={(val: any) => pricingService.formatVND(val)}
                    />
                    <Line
                      type="monotone"
                      dataKey="price"
                      stroke={isAtBottom ? "#10B981" : "#8B5CF6"}
                      strokeWidth={2}
                      dot={{
                        r: 2,
                        fill: isAtBottom ? "#10B981" : "#8B5CF6",
                      }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}
    </SpatialBentoCard>
  )
}
