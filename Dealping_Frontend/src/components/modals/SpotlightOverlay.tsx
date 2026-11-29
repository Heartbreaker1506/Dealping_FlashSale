import React, { useState, useLayoutEffect } from "react"
import { SpotlightStep, Rect } from "../../types"

interface SpotlightOverlayProps {
  step: SpotlightStep
  targetRef: React.RefObject<HTMLInputElement | null>
  containerRef: React.RefObject<HTMLDivElement | null>
  onNext: () => void
  onDone: () => void
  isDark?: boolean
  onToggleTheme?: () => void
}

export function SpotlightOverlay({
  step,
  targetRef,
  containerRef,
  onNext,
  onDone,
  isDark,
  onToggleTheme,
}: SpotlightOverlayProps) {
  const [rect, setRect] = useState<Rect | null>(null)
  const [bubbleRect, setBubbleRect] = useState<Rect | null>(null)
  const [radarRect, setRadarRect] = useState<Rect | null>(null)
  const [themeRect, setThemeRect] = useState<Rect | null>(null)

  useLayoutEffect(() => {
    const updateRects = () => {
      if (!containerRef.current) return
      const containerBox = containerRef.current.getBoundingClientRect()

      if (step === "slot1" && targetRef.current) {
        const slotBox = targetRef.current.getBoundingClientRect()
        setRect({
          top: slotBox.top - containerBox.top,
          left: slotBox.left - containerBox.left,
          width: slotBox.width,
          height: slotBox.height,
        })
      } else if (step === "radar") {
        const radarEl = document.getElementById("radar-header-area")
        if (radarEl) {
          const rBox = radarEl.getBoundingClientRect()
          setRadarRect({
            top: rBox.top - containerBox.top,
            left: rBox.left - containerBox.left,
            width: rBox.width,
            height: rBox.height,
          })

          const bubbles = Array.from(
            document.querySelectorAll(".bubble-item:not(.bubble-popped)")
          ) as HTMLElement[]
          let foundVisible = false
          for (const b of bubbles) {
            const bBox = b.getBoundingClientRect()
            const bCenterY = bBox.top + bBox.height / 2
            if (bCenterY > rBox.top + 20 && bCenterY < rBox.bottom - 20) {
              const style = window.getComputedStyle(b)
              if (parseFloat(style.opacity) > 0.1) {
                setBubbleRect({
                  top: bBox.top - containerBox.top,
                  left: bBox.left - containerBox.left,
                  width: bBox.width,
                  height: bBox.height,
                })
                foundVisible = true
                break
              }
            }
          }
          if (!foundVisible) setBubbleRect(null)
        }
      } else if (step === "theme") {
        const themeBtn = document.getElementById("theme-toggle-btn")
        if (themeBtn) {
          const tBox = themeBtn.getBoundingClientRect()
          setThemeRect({
            top: tBox.top - containerBox.top,
            left: tBox.left - containerBox.left,
            width: tBox.width,
            height: tBox.height,
          })
        }
      }
    }

    updateRects()
    window.addEventListener("resize", updateRects)
    return () => window.removeEventListener("resize", updateRects)
  }, [step, targetRef, containerRef, isDark])

  if (step === "none") return null

  const backdropShadow = "rgba(15, 23, 42, 0.58)"

  // ── STEP 1: spotlight the slot1 card ──────────────────────────────────────
  if (step === "slot1") {
    const pad = 4
    const r = rect ?? { top: 310, left: 16, width: 340, height: 48 }
    const holeTop = r.top - pad
    const holeLeft = r.left - pad
    const holeW = r.width + pad * 2
    const holeH = r.height + pad * 2
    const holeBottom = holeTop + holeH
    const showAbove =
      typeof window !== "undefined" && holeBottom + 185 > window.innerHeight
    const tooltipTop = showAbove ? Math.max(16, holeTop - 175) : holeBottom + 16

    return (
      <div className="fixed inset-0 z-50 pointer-events-none overflow-hidden">
        {/* Invisible blocker to prevent interacting with background during tutorial */}
        <div className="absolute inset-0 pointer-events-auto" />

        {/* Cutout using box-shadow to make it fully rounded */}
        <div
          className="absolute pointer-events-none rounded-[24px] transition-all duration-300"
          style={{
            top: holeTop,
            left: holeLeft,
            width: holeW,
            height: holeH,
            boxShadow: `0 0 0 9999px ${backdropShadow}, 0 0 0 2.5px rgba(34,211,238,0.9), 0 0 28px 6px rgba(34,211,238,0.4)`,
          }}
        />

        {/* Tooltip positioned safely above bottom bar or below upper bar */}
        <div
          className="absolute pointer-events-auto max-w-md"
          style={{
            top: tooltipTop,
            left: Math.max(16, Math.min(holeLeft, (typeof window !== "undefined" ? window.innerWidth : 400) - 340)),
            right: 16,
          }}
        >
          <div className="spotlight-card rounded-[20px] p-4 shadow-2xl relative">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">
                Bước 1 / 2 • Chọn Slot & Soi Giá
              </span>
              <button
                onClick={onDone}
                className="text-[10px] font-bold opacity-60 hover:opacity-100 cursor-pointer"
              >
                Bỏ qua ✕
              </button>
            </div>
            <p className="text-[12px] font-bold leading-snug mb-3">
              <b>Bước 1:</b> Chọn <b>Slot 01–03</b> bên trái, dán link Shopee vào
              giữa rồi bấm <b>Soi Giá</b> để kiểm tra đáy 90 ngày!
            </p>
            <button
              onClick={onNext}
              className="w-full py-2.5 rounded-xl apple-glow-btn text-white font-bold text-xs active:scale-95 transition cursor-pointer"
            >
              Tiếp theo (2/2) ➔
            </button>
            {!showAbove && (
              <div
                className="spotlight-arrow absolute w-0 h-0"
                style={{
                  top: -10,
                  left: 36,
                }}
              />
            )}
          </div>
        </div>
      </div>
    )
  }

  // ── STEP 2: spotlight Bé Ping Visor ──────────────────────────────────────
  if (step === "radar" || step === "theme") {
    const fallbackTop = radarRect ? radarRect.top : 140
    const fallbackLeft = radarRect ? radarRect.left : 80
    const rW = radarRect ? radarRect.width : 220
    const rH = radarRect ? radarRect.height : 220

    return (
      <div className="fixed inset-0 z-50 pointer-events-none overflow-hidden">
        <div className="absolute inset-0 pointer-events-auto" />

        <div
          className="absolute pointer-events-none rounded-[28px] transition-all duration-300"
          style={{
            top: fallbackTop - 8,
            left: fallbackLeft - 8,
            width: rW + 16,
            height: rH + 16,
            boxShadow: `0 0 0 9999px ${backdropShadow}, 0 0 18px 4px rgba(34,211,238,0.65)`,
          }}
        />

        <div
          className="absolute pointer-events-auto max-w-md"
          style={{
            top: Math.min(
              fallbackTop + rH + 20,
              (typeof window !== "undefined" ? window.innerHeight : 700) - 180
            ),
            left: Math.max(16, Math.min(fallbackLeft, (typeof window !== "undefined" ? window.innerWidth : 400) - 340)),
            right: 16,
          }}
        >
          <div className="spotlight-card rounded-[20px] p-4 shadow-2xl relative">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                Bước 2 / 2 • Bé Ping & Bảng Canh Giá
              </span>
              <button
                onClick={onDone}
                className="text-[10px] font-bold opacity-60 hover:opacity-100 cursor-pointer"
              >
                Đóng ✕
              </button>
            </div>
            <p className="text-[12px] font-bold leading-snug mb-3">
              <b>Bước 2:</b> Bé Ping sẽ tự đọc cảnh báo giá cao/thấp và mở bảng{" "}
              <b>Lịch Sử Giá 90 Ngày</b> để bạn chọn Nấc 1, Nấc 2 hoặc Bật Canh Giá 24/7!
            </p>
            <button
              onClick={onDone}
              className="w-full py-2.5 rounded-xl apple-glow-btn text-white font-bold text-xs active:scale-95 transition cursor-pointer"
            >
              Đã hiểu, bắt đầu Soi Giá! 🎉
            </button>
          </div>
        </div>
      </div>
    )
  }

  return null
}
