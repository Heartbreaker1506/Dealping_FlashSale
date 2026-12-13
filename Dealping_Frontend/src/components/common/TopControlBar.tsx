import React from "react"
import { LogOut, Wallet } from "lucide-react"
import { View } from "../../types"
import { DEALPING_LOGO_URI } from "../../constants"
import { DealpingAuthUser } from "../../services"

interface TopControlBarProps {
  isDark?: boolean
  onNavigate?: (view: View) => void
  authUser?: DealpingAuthUser | null
  authLoading?: boolean
  onGoogleLogin?: () => void
  onLogout?: () => void
  onOpenWallet?: () => void
}

/**
 * Top bar: Squircle Logo + DEALPING on left; Cashback Wallet + Google Sign-In on right.
 */
export function TopControlBar({
  isDark = true,
  onNavigate,
  authUser,
  authLoading = false,
  onGoogleLogin,
  onLogout,
  onOpenWallet,
}: TopControlBarProps) {
  const shortName =
    authUser?.displayName ||
    (authUser?.email ? authUser.email.split("@")[0] : "")

  return (
    <header className="relative z-40 w-full px-3.5 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 shrink-0">
      <div
        onClick={() => onNavigate?.("main")}
        className="flex items-center gap-2 cursor-pointer select-none active:scale-95 transition-transform duration-150 shrink-0"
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

      {/* Right Actions: Ví Hoàn Tiền + Đăng nhập Google */}
      <div className="flex items-center gap-2 shrink-0">
        {onOpenWallet && (
          <button
            type="button"
            onClick={onOpenWallet}
            className="glass-pill-3d px-2.5 sm:px-3 py-1.5 rounded-full flex items-center gap-1.5 text-[11px] font-bold text-emerald-200 border-emerald-400/35 hover:brightness-110 active:scale-95 transition cursor-pointer"
            title="Mở Ví Hoàn Tiền"
          >
            <Wallet className="w-3.5 h-3.5 text-emerald-300" />
            <span className="hidden xs:inline sm:inline">Ví Hoàn Tiền</span>
            <span className="inline sm:hidden xs:hidden">Ví</span>
          </button>
        )}

        {authUser ? (
          <div className="glass-pill-3d pl-1.5 pr-2 py-1 rounded-full flex items-center gap-1.5 border-cyan-400/40">
            {authUser.photoUrl ? (
              <img
                src={authUser.photoUrl}
                alt={shortName}
                className="w-5 h-5 rounded-full object-cover border border-white/30"
              />
            ) : (
              <div className="w-5 h-5 rounded-full bg-gradient-to-tr from-cyan-400 to-violet-500 text-slate-950 font-black text-[10px] flex items-center justify-center uppercase">
                {shortName.slice(0, 1) || "U"}
              </div>
            )}
            <span className="text-[11px] font-bold text-white max-w-[90px] sm:max-w-[140px] truncate">
              {shortName}
            </span>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title="Đăng xuất"
                aria-label="Đăng xuất"
                className="p-1 rounded-full hover:bg-rose-500/25 text-slate-300 hover:text-rose-200 transition cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
              </button>
            )}
          </div>
        ) : (
          onGoogleLogin && (
            <button
              type="button"
              disabled={authLoading}
              onClick={onGoogleLogin}
              className="glass-pill-3d px-2.5 sm:px-3.5 py-1.5 rounded-full flex items-center gap-1.5 text-[11px] font-bold text-white hover:brightness-110 active:scale-95 transition cursor-pointer disabled:opacity-60"
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#EA4335"
                  d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"
                />
                <path
                  fill="#4285F4"
                  d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.3 14.8c-.2-.8-.4-1.8-.4-2.8s.2-2 .4-2.8L1.6 6.4C.6 8.3 0 10.1 0 12s.6 3.7 1.6 5.6l3.7-2.8z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5L1.6 16.1C3.5 20.1 7.4 23 12 23z"
                />
              </svg>
              <span className="hidden sm:inline">
                {authLoading ? "Đang đăng nhập..." : "Đăng nhập Google"}
              </span>
              <span className="inline sm:hidden">
                {authLoading ? "..." : "Google"}
              </span>
            </button>
          )
        )}
      </div>
    </header>
  )
}
