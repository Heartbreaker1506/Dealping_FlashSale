import React, { useEffect, useRef } from "react"
import { playWheelTick } from "../mascot"

export interface DrumSlotOption {
  slotNum: number
  label: string
  desc: string
  link: string
  active?: boolean
  isLocked?: boolean
}

interface FramelessSlotWheelProps {
  slots: DrumSlotOption[]
  selectedIndex: number
  onSelectIndex: (nextIndex: number, settled?: boolean) => void
  inputValue: string
  onInputChange: (value: string) => void
  onInspectPrice: () => void
  isWheelOpen: boolean
  onOpenWheel: () => void
  onCloseWheel: () => void
  inputRef?: React.RefObject<HTMLInputElement | null>
  isSending?: boolean
  isPreviewLoading?: boolean
}

interface DrumRowSpec {
  offset: number
  transform: string
  opacity: number
  className: string
}

const TOP_ROWS: DrumRowSpec[] = [
  {
    offset: -3,
    transform: "rotateX(60deg) scale(0.78)",
    opacity: 0.2,
    className: "py-0.5 text-[11px] font-medium text-slate-300 tracking-wider",
  },
  {
    offset: -2,
    transform: "rotateX(42deg) scale(0.86)",
    opacity: 0.45,
    className: "py-1 text-xs font-medium text-slate-200 tracking-wide",
  },
  {
    offset: -1,
    transform: "rotateX(22deg) scale(0.94)",
    opacity: 0.75,
    className: "py-1.5 text-sm font-semibold text-white tracking-wide",
  },
]

const BOTTOM_ROWS: DrumRowSpec[] = [
  {
    offset: 1,
    transform: "rotateX(-22deg) scale(0.94)",
    opacity: 0.75,
    className: "py-1.5 text-sm font-semibold text-white tracking-wide",
  },
  {
    offset: 2,
    transform: "rotateX(-42deg) scale(0.86)",
    opacity: 0.45,
    className: "py-1 text-xs font-medium text-slate-200 tracking-wide",
  },
  {
    offset: 3,
    transform: "rotateX(-60deg) scale(0.78)",
    opacity: 0.2,
    className: "py-0.5 text-[11px] font-medium text-slate-300 tracking-wider",
  },
]

/**
 * Frameless iOS Alarm Clock Drum Wheel selector & single #23262F center link bar.
 * Left: [Slot XX] drum toggle, Center: URL input, Right: unified [🎙️ Soi Giá] button.
 */
export function FramelessSlotWheel({
  slots,
  selectedIndex,
  onSelectIndex,
  inputValue,
  onInputChange,
  onInspectPrice,
  isWheelOpen,
  onOpenWheel,
  onCloseWheel,
  inputRef,
  isSending = false,
  isPreviewLoading = false,
}: FramelessSlotWheelProps) {
  const touchStartYRef = useRef(0)
  const wheelCooldownRef = useRef(0)

  const len = slots.length
  const currentSlot = slots[selectedIndex] || slots[0]

  const getSlotAtOffset = (offset: number): DrumSlotOption => {
    const idx = ((selectedIndex + offset) % len + len) % len
    return slots[idx]
  }

  const stepSlot = (delta: number, settled = false) => {
    const nextIdx = ((selectedIndex + delta) % len + len) % len
    onSelectIndex(nextIdx, settled)
    playWheelTick()
  }

  useEffect(() => {
    if (!isWheelOpen) return

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      const now = performance.now()
      if (now - wheelCooldownRef.current < 90) return
      wheelCooldownRef.current = now
      if (e.deltaY > 0) stepSlot(1, false)
      else if (e.deltaY < 0) stepSlot(-1, false)
    }

    window.addEventListener("wheel", handleWheel, { passive: false })
    return () => window.removeEventListener("wheel", handleWheel)
  })

  const handleToggleWheel = () => {
    if (isWheelOpen) {
      onCloseWheel()
    } else {
      onOpenWheel()
      playWheelTick()
    }
  }

  return (
    <div
      className="ios-drum-stage relative flex flex-col items-center justify-center w-full"
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0].clientY
      }}
      onTouchEnd={(e) => {
        if (!isWheelOpen) return
        const diff = touchStartYRef.current - e.changedTouches[0].clientY
        if (Math.abs(diff) > 20) {
          stepSlot(diff > 0 ? 1 : -1, false)
        }
      }}
    >
      {/* UPPER DRUM ROWS — BARELESS DIRECT ON DARK BLURRED BACKDROP */}
      {isWheelOpen && (
        <div className="w-full flex flex-col items-center pointer-events-auto select-none mb-1.5">
          {TOP_ROWS.filter((row) => Math.abs(row.offset) < Math.max(2, len - 1)).map((row) => {
            const item = getSlotAtOffset(row.offset)
            return (
              <button
                key={`top-${row.offset}`}
                type="button"
                onClick={() => {
                  stepSlot(row.offset, true)
                  onCloseWheel()
                }}
                className={`ios-drum-item cursor-pointer bg-transparent border-none text-center max-w-full truncate px-4 hover:text-cyan-300 ${row.className}`}
                style={{ transform: row.transform, opacity: row.opacity }}
              >
                {item.label} &nbsp;•&nbsp; {item.desc}
              </button>
            )
          })}
        </div>
      )}

      {/* SINGLE #23262F ROUNDED HORIZONTAL BAR */}
      <div
        data-dark-surface="true"
        className="relative z-40 w-full flex items-center bg-[#23262F]/95 border border-white/15 rounded-2xl px-3.5 py-2.5 shadow-2xl transition-all duration-200"
      >
        <button
          type="button"
          onClick={handleToggleWheel}
          className="flex items-center gap-1.5 pr-2.5 mr-2.5 border-r border-white/20 text-xs font-bold text-white whitespace-nowrap hover:text-cyan-300 transition cursor-pointer shrink-0"
          title="Nhấp hoặc cuộn để chọn Slot"
        >
          <span className="text-cyan-300">{currentSlot.label}</span>
          <svg
            className="w-3.5 h-3.5 text-slate-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
          >
            <path d="m7 15 5 5 5-5" />
            <path d="m7 9 5-5 5 5" />
          </svg>
        </button>

        <input
          id="mainAndroidInput"
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text")
            if (pasted) {
              e.preventDefault()
              onInputChange(pasted)
            }
          }}
          onClick={() => {
            if (!isWheelOpen && !inputValue.trim()) {
              onOpenWheel()
              playWheelTick()
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              onInspectPrice()
            } else if (e.key === "Escape") {
              onCloseWheel()
            }
          }}
          placeholder="Dán link Shopee vào đây..."
          className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
        />

        <button
          type="button"
          onClick={onInspectPrice}
          disabled={isSending || isPreviewLoading}
          className="ml-1.5 px-3 py-2 rounded-xl bg-cyan-400 text-slate-950 font-extrabold text-[11px] tactile-btn shadow cursor-pointer shrink-0 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
          title="Soi giá 90 ngày & nghe Bé Ping tư vấn"
        >
          {isSending || isPreviewLoading ? (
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

      {/* LOWER DRUM ROWS — BARELESS DIRECT ON DARK BLURRED BACKDROP */}
      {isWheelOpen && (
        <div className="w-full flex flex-col items-center pointer-events-auto select-none mt-1.5">
          {BOTTOM_ROWS.filter((row) => Math.abs(row.offset) < Math.max(2, len - 1)).map((row) => {
            const item = getSlotAtOffset(row.offset)
            return (
              <button
                key={`bot-${row.offset}`}
                type="button"
                onClick={() => {
                  stepSlot(row.offset, true)
                  onCloseWheel()
                }}
                className={`ios-drum-item cursor-pointer bg-transparent border-none text-center max-w-full truncate px-4 hover:text-cyan-300 ${row.className}`}
                style={{ transform: row.transform, opacity: row.opacity }}
              >
                {item.label} &nbsp;•&nbsp; {item.desc}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
