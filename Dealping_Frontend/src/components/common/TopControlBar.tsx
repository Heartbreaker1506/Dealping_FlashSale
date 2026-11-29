import React from "react"
import { View } from "../../types"
import { DEALPING_LOGO_URI } from "../../constants"

interface TopControlBarProps {
  isDark?: boolean
  onNavigate?: (view: View) => void
}

/**
 * Minimal V7 header showing ONLY the Squircle logo + DEALPING title in the top-left corner
 * across both Desktop Web and Mobile views.
 */
export function TopControlBar({
  isDark = true,
  onNavigate,
}: TopControlBarProps) {
  return (
    <header className="relative z-40 w-full px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-start shrink-0">
      <div
        onClick={() => onNavigate?.("main")}
        className="flex items-center gap-2.5 cursor-pointer select-none active:scale-95 transition-transform duration-150 shrink-0"
        title="DealPing"
      >
        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl overflow-hidden shadow-md shadow-cyan-500/25 border border-white/15 bg-[#070A12] shrink-0">
          <img
            src={DEALPING_LOGO_URI}
            alt="DealPing Logo"
            className="w-full h-full object-cover"
          />
        </div>
        <span
          className={`font-bold tracking-tight text-sm sm:text-base ${
            isDark ? "text-white" : "text-slate-900"
          }`}
        >
          DEALPING
        </span>
      </div>
    </header>
  )
}
