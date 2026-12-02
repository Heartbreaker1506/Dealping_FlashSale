import React from "react"
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts"
import { SlotItemState } from "../../hooks/useTrackingSlots"
import { handleImageErrorWithProxy, pricingService } from "../../services"
import { SlotAnalytics } from "../views/v7SpatialHelpers"

interface SlotControlModalProps {
  isOpen: boolean
  onClose: () => void
  slotNum: number
  slot: SlotItemState
  analytics: SlotAnalytics
  onTargetPriceChange: (value: string) => void
  onVariantSelect: (variant: string, price?: number) => void
  onActivateTracking: () => void
  onOpenStore: () => void
  onChangeProduct: () => void
  onOpenAR?: () => void
}

/**
 * Unified Slot Control Panel & 90-Day Price Proof Modal.
 * Opens right after [Soi Giá] completes or when inspecting [Lịch Sử Giá 90 Ngày]
 * so users can review the 90d chart, pick Nấc 1 / Nấc 2 or custom target price,
 * enable 24/7 monitoring, jump directly to checkout, or swap to another product.
 */
export function SlotControlModal({
  isOpen,
  onClose,
  slotNum,
  slot,
  analytics,
  onTargetPriceChange,
  onVariantSelect,
  onActivateTracking,
  onOpenStore,
  onChangeProduct,
  onOpenAR,
}: SlotControlModalProps) {
  if (!isOpen) return null

  const {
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
    cashbackRatePct,
    buyUrl,
  } = analytics

  const selectedTargetNum = pricingService.parseVND(slot.targetPrice)
  const tolerance = currentPrice > 1000000 ? 50000 : 500
  const isTier1Active = Boolean(
    tiers?.nac1_price &&
      selectedTargetNum > 0 &&
      (selectedTargetNum === tiers.nac1_price ||
        Math.abs(selectedTargetNum - tiers.nac1_price) <= tolerance)
  )
  const isTier2Active = Boolean(
    tiers?.nac2_price &&
      selectedTargetNum > 0 &&
      (selectedTargetNum === tiers.nac2_price ||
        Math.abs(selectedTargetNum - tiers.nac2_price) <= tolerance)
  )

  const chartData =
    slot.priceHistory?.labels?.length && slot.priceHistory?.price?.length
      ? slot.priceHistory.labels.map((label, idx) => ({
          label,
          price: Number(slot.priceHistory!.price[idx] || 0),
        }))
      : []

  return (
    <div
      data-dark-surface="true"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-[28px] bg-[#0B0F17]/95 border border-cyan-400/35 shadow-[0_24px_70px_rgba(0,0,0,0.85),0_0_36px_rgba(6,182,212,0.18)] text-white p-4 sm:p-5 my-auto max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-cyan-400/15 border border-cyan-400/40 text-cyan-300 shrink-0">
              Slot 0{slotNum}
            </span>
            <h3 className="text-sm font-bold text-white truncate">
              Bảng Soi Giá 90 Ngày & Canh Deal
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer text-xs font-bold shrink-0"
            aria-label="Đóng bảng"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto pr-0.5 space-y-3.5 mt-3 flex-1">
          {/* Product Header Card */}
          <div className="flex items-center gap-3 bg-white/5 p-3 rounded-2xl border border-white/10">
            <div className="w-16 h-16 rounded-xl bg-slate-900 border border-white/15 overflow-hidden flex items-center justify-center shrink-0">
              {slot.imageUrl ? (
                <img
                  src={slot.imageUrl}
                  alt={analytics.name}
                  className="w-full h-full object-cover"
                  onError={(e) =>
                    handleImageErrorWithProxy(e.currentTarget, slot.imageUrl)
                  }
                />
              ) : (
                <span className="text-2xl">🛍️</span>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                {slot.active && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
                    🟢 Đang Canh Giá 24/7
                  </span>
                )}
                {cashbackAmount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/15 text-amber-300 border border-amber-400/30">
                    🎁 Hoàn +{pricingService.formatVND(cashbackAmount)} ({cashbackRatePct}%)
                  </span>
                )}
              </div>
              <h4 className="text-xs font-bold text-white line-clamp-2 leading-snug">
                {analytics.name}
              </h4>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-sm font-extrabold text-emerald-400">
                  {slot.previewLoading
                    ? "Đang lấy giá sàn..."
                    : currentPrice > 0
                      ? pricingService.formatVND(currentPrice)
                      : "Chưa lấy được giá"}
                </span>
                {originalPrice > currentPrice && (
                  <span className="text-[11px] text-slate-400 line-through">
                    {pricingService.formatVND(originalPrice)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 90-Day Price Proof & Chart */}
          {currentPrice > 0 && (
            <div className="rounded-2xl p-3 bg-slate-900/90 border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-slate-200">
                  📊 Bằng chứng lịch sử giá 90 ngày
                </span>
                {isFakeHike ? (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/45 text-[9.5px] font-bold">
                    🔴 Giá neo cao / Nghi nâng giá ảo
                  </span>
                ) : isNearBottom ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/45 text-[9.5px] font-bold">
                    🟢 Đáy lịch sử 90 ngày
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9.5px] font-bold">
                    🟠 Cao hơn đáy 90 ngày — Chưa nên mua vội
                  </span>
                )}
              </div>

              {/* 3-Point Progress Bar */}
              <div className="pt-1">
                <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-emerald-500 via-violet-500 to-rose-500">
                  <span
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-cyan-400 shadow"
                    style={{ left: `${progressPct}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-1 mt-2 text-[10px]">
                  <div className="text-left">
                    <span className="text-emerald-400 font-semibold block">
                      Đáy 90d
                    </span>
                    <b className="text-white">{pricingService.formatVND(min90)}</b>
                  </div>
                  <div className="text-center">
                    <span className="text-cyan-300 font-semibold block">
                      Hiện tại
                    </span>
                    <b className="text-white">
                      {pricingService.formatVND(currentPrice)}
                    </b>
                  </div>
                  <div className="text-right">
                    <span className="text-rose-400 font-semibold block">
                      Đỉnh 90d
                    </span>
                    <b className="text-white">{pricingService.formatVND(max90)}</b>
                  </div>
                </div>
              </div>

              {/* Recharts 90-Day Chart if real history returned */}
              {hasLiveHistory && chartData.length > 0 ? (
                <div className="h-32 w-full bg-black/40 rounded-xl p-2 border border-white/10">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <XAxis
                        dataKey="label"
                        fontSize={9}
                        tick={{ fill: "#94a3b8" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis domain={["auto", "auto"]} hide />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "rgba(11,15,23,0.95)",
                          border: "1px solid rgba(34,211,238,0.4)",
                          borderRadius: "10px",
                          fontSize: "11px",
                        }}
                        itemStyle={{ color: "#22d3ee" }}
                        formatter={(val: unknown) =>
                          pricingService.formatVND(Number(val))
                        }
                      />
                      <Line
                        type="monotone"
                        dataKey="price"
                        stroke={isNearBottom ? "#10B981" : "#22D3EE"}
                        strokeWidth={2.2}
                        dot={{
                          r: 2.5,
                          fill: isNearBottom ? "#10B981" : "#22D3EE",
                        }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-[10px] text-slate-400 text-center py-1.5 bg-white/5 rounded-xl border border-white/5">
                  Biểu đồ chi tiết 90 ngày đang được đối chiếu theo giá sàn hiện tại.
                </p>
              )}
            </div>
          )}

          {/* Select Tier Nấc 1 / Nấc 2 + Custom Target Price */}
          <div className="rounded-2xl p-3 bg-white/5 border border-white/10 space-y-2.5">
            <span className="text-[11px] font-bold text-cyan-300 block">
              🎯 Chọn Nấc Canh Giá hoặc Tự Sửa Giá Mong Muốn
            </span>

            {tiers && currentPrice > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onTargetPriceChange(
                      pricingService.formatInputNumber(tiers.nac1_price)
                    )
                  }
                  className={`p-2.5 rounded-xl border text-left transition active:scale-95 cursor-pointer ${
                    isTier1Active
                      ? "bg-violet-500/25 border-violet-400 shadow-[0_0_16px_rgba(139,92,246,0.3)]"
                      : "bg-slate-900/80 border-white/10 hover:border-violet-400/50"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-bold text-violet-300">
                    <span>⚡ Nấc 1 (-{tiers.nac1_discount_pct}%)</span>
                    {isTier1Active && (
                      <span className="text-[9px] text-white bg-violet-500/50 px-1.5 rounded">
                        Đang chọn
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-300 mt-1">
                    {tiers.isDeepDiscount ? "Áp thêm mã/xu" : "Săn sale ngắn"}
                  </p>
                  <p className="text-xs font-extrabold text-white mt-1">
                    {pricingService.formatVND(tiers.nac1_price)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onTargetPriceChange(
                      pricingService.formatInputNumber(tiers.nac2_price)
                    )
                  }
                  className={`p-2.5 rounded-xl border text-left transition active:scale-95 cursor-pointer ${
                    isTier2Active
                      ? "bg-emerald-500/25 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.3)]"
                      : "bg-slate-900/80 border-white/10 hover:border-emerald-400/50"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-bold text-emerald-300">
                    <span>🔥 Nấc 2 (-{tiers.nac2_discount_pct}%)</span>
                    {isTier2Active ? (
                      <span className="text-[9px] text-white bg-emerald-500/50 px-1.5 rounded">
                        Đang chọn
                      </span>
                    ) : (
                      <span className="text-[9px] text-emerald-300">Gợi ý</span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-300 mt-1">
                    {tiers.isDeepDiscount ? "Đỉnh Flash Sale" : "Đại sale ngày đôi"}
                  </p>
                  <p className="text-xs font-extrabold text-white mt-1">
                    {pricingService.formatVND(tiers.nac2_price)}
                  </p>
                </button>
              </div>
            )}

            <div>
              <label className="text-[10px] font-semibold text-slate-300 block mb-1">
                Giá mong muốn bạn đặt:
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={slot.targetPrice ?? ""}
                  onChange={(e) =>
                    onTargetPriceChange(
                      pricingService.formatInputNumber(e.target.value)
                    )
                  }
                  placeholder="Nhập giá mong muốn..."
                  className="w-full bg-slate-950/90 border border-white/15 rounded-xl pl-3 pr-8 py-2 text-xs font-bold text-white focus:outline-none focus:border-cyan-400"
                />
                <span className="absolute right-3 text-xs font-bold text-slate-400 pointer-events-none">
                  đ
                </span>
              </div>
            </div>
          </div>

          {/* Variants if available */}
          {slot.variantOptions && slot.variantOptions.length > 0 && (
            <div className="rounded-2xl p-3 bg-white/5 border border-white/10 space-y-1.5">
              <span className="text-[10px] font-bold text-slate-300 block">
                Phân loại cần săn ({slot.variant}):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {slot.variantOptions.slice(0, 8).map((opt: any, idx: number) => {
                  const optVal =
                    typeof opt === "string"
                      ? opt
                      : opt.name || opt.value || (Array.isArray(opt) ? opt[0] : "")
                  const optPrice = typeof opt === "string" ? null : opt.price
                  const isSelected = slot.variant === optVal
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onVariantSelect(optVal, optPrice)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition cursor-pointer ${
                        isSelected
                          ? "bg-cyan-400/20 border-cyan-400 text-cyan-200"
                          : "bg-slate-900 border-white/10 text-slate-300 hover:border-white/30"
                      }`}
                    >
                      {optVal}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Action Buttons */}
        <div className="space-y-2 pt-3 mt-3 border-t border-white/10 shrink-0">
          <button
            type="button"
            disabled={slot.sending}
            onClick={onActivateTracking}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 font-extrabold text-xs shadow-lg active:scale-95 transition cursor-pointer disabled:opacity-60"
          >
            {slot.sending
              ? "⏳ Đang lưu lên Radar Backend..."
              : slot.active
                ? "🔔 Cập Nhật & Bật Canh Giá 24/7"
                : "🔔 Bật Canh Giá 24/7"}
          </button>

          <div className={`grid gap-2 ${onOpenAR ? "grid-cols-3" : "grid-cols-2"}`}>
            <button
              type="button"
              disabled={!buyUrl}
              onClick={onOpenStore}
              className="py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-bold text-xs active:scale-95 transition cursor-pointer disabled:opacity-40"
            >
              🛒 Mua Ngay
            </button>
            {onOpenAR && (
              <button
                type="button"
                onClick={onOpenAR}
                className="py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-bold text-xs active:scale-95 transition cursor-pointer"
              >
                🧥 Thử AR
              </button>
            )}
            <button
              type="button"
              onClick={onChangeProduct}
              className="py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-300 font-bold text-xs active:scale-95 transition cursor-pointer"
            >
              🔄 Đổi Món
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

