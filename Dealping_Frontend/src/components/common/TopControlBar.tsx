import React from "react"
import { Menu } from "lucide-react"
import { View } from "../../types"
import { DEALPING_LOGO_URI } from "../../constants"

interface TopControlBarProps {
  isDark: boolean
  onToggleTheme: () => void
  view: View
  slot3Unlocked: boolean
  slot2BubbleUnlocked?: boolean
  onRestartTutorial: () => void
  onNavigate?: (view: View) => void
  onToggleMenu?: () => void
  onOpenAIChat?: () => void
}

export function TopControlBar({
  isDark,
  onToggleTheme,
  view,
  slot3Unlocked,
  slot2BubbleUnlocked,
  onRestartTutorial,
  onNavigate,
  onToggleMenu,
  onOpenAIChat,
}: TopControlBarProps) {
  const slotText = slot3Unlocked
    ? "3 / 3 Món"
    : slot2BubbleUnlocked
      ? "2 / 2 Món"
      : "1 / 1 Món"

  const navTabs: { id: View; label: string; icon: string }[] = [
    { id: "main", label: "Spatial 3D", icon: "✨" },
    { id: "price_chart", label: "Biểu Đồ Giá", icon: "📈" },
    { id: "wishlist", label: "Lịch Sử", icon: "🕒" },
    { id: "account", label: "Tài Khoản", icon: "👤" },
    { id: "feedback", label: "Đánh Giá", icon: "⭐" },
  ]

  return (
    <header
      className={`relative z-40 w-full px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between shrink-0 transition-colors duration-300 ${
        isDark
          ? "lg:border-b lg:border-white/10 lg:bg-[#060911]/80 lg:backdrop-blur-xl"
          : "lg:border-b lg:border-slate-200/90 lg:bg-white/90 lg:backdrop-blur-xl shadow-sm shadow-slate-200/50"
      }`}
    >
      {/* Left: New Squircle Rounded Logo + DEALPING */}
      <div className="flex items-center space-x-3 lg:space-x-6 min-w-0">
        <div
          onClick={() => onNavigate && onNavigate("main")}
          className="flex items-center gap-2.5 cursor-pointer select-none group active:scale-95 transition-transform duration-150 shrink-0"
          title="DealPing - Về trang chủ"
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

        {/* Desktop Nav Pills */}
        {onNavigate && (
          <nav className="hidden lg:flex items-center space-x-1 shrink-0">
            {navTabs.map((tab) => {
              const isActive = view === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onNavigate(tab.id)}
                  className={`px-3 xl:px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 flex items-center space-x-1.5 cursor-pointer active:scale-95 ${
                    isActive
                      ? "bg-white text-slate-950 shadow-md"
                      : isDark
                        ? "text-slate-400 hover:text-white hover:bg-white/10"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/70"
                  }`}
                >
                  <span className="text-xs">{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </nav>
        )}
      </div>

      {/* Right Controls */}
      <div className="flex items-center space-x-2 shrink-0">
        {view === "main" && (
          <div
            className={`hidden xl:flex px-3 py-1.5 rounded-full text-[11px] font-bold border items-center space-x-1.5 whitespace-nowrap shrink-0 ${
              isDark
                ? "bg-white/5 border-white/15 text-slate-300"
                : "bg-slate-100 border-slate-200 text-slate-700"
            }`}
          >
            <span className="opacity-75">Slot hoạt động:</span>
            <span className="text-cyan-400 font-extrabold">{slotText}</span>
          </div>
        )}

        {onOpenAIChat && (
          <button
            type="button"
            onClick={onOpenAIChat}
            className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer active:scale-95 ${
              isDark
                ? "bg-cyan-500/15 border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/25"
                : "bg-cyan-50 border-cyan-300 text-cyan-700 hover:bg-cyan-100"
            }`}
            title="Mở Khung Chat AI Bé Ping"
          >
            <span>💬</span>
            <span>Chat AI</span>
          </button>
        )}

        {/* Desktop Theme & Tutorial buttons */}
        <button
          id="theme-toggle-btn"
          type="button"
          onClick={onToggleTheme}
          className={`hidden lg:flex px-3 py-1.5 rounded-full items-center space-x-1 border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
            isDark
              ? "bg-white/5 border-white/15 text-slate-200 hover:bg-white/10"
              : "bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200/80"
          }`}
          title="Đổi giao diện Sáng / Tối"
        >
          <span>{isDark ? "☀️" : "🌙"}</span>
          <span>{isDark ? "Sáng" : "Tối"}</span>
        </button>

        {view === "main" && (
          <button
            type="button"
            onClick={onRestartTutorial}
            className={`hidden lg:flex px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer active:scale-95 transition items-center space-x-1 shrink-0 ${
              isDark
                ? "bg-white/5 border-white/15 text-slate-200 hover:bg-white/10"
                : "bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200"
            }`}
            title="Xem hướng dẫn sử dụng"
          >
            <span>❓</span>
          </button>
        )}

        {/* Mobile Menu Hamburger — Keeps Mobile UI ultra clean without crowding header */}
        {onToggleMenu && (
          <button
            type="button"
            onClick={onToggleMenu}
            className={`lg:hidden p-2 rounded-full border transition active:scale-95 cursor-pointer ${
              isDark
                ? "bg-white/5 border-white/15 text-slate-200 hover:bg-white/15"
                : "bg-white border-slate-300 text-slate-800 hover:bg-slate-100"
            }`}
            aria-label="Mở Menu điều hướng"
            title="Menu điều hướng"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  )
}
