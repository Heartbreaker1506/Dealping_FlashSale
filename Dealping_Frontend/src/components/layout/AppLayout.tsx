import React from "react"

interface AppLayoutProps {
  phoneScreenRef: React.RefObject<HTMLDivElement | null>
  isDark: boolean
  isAlarmFlashing: boolean
  children: React.ReactNode
}

export function AppLayout({
  phoneScreenRef,
  isDark,
  isAlarmFlashing,
  children,
}: AppLayoutProps) {
  const themeClass = isDark ? "dark-mode" : "light-mode"

  return (
    <div
      className={`min-h-screen w-full flex flex-col select-none font-sans relative overflow-x-hidden transition-colors duration-300 ${
        isDark ? "bg-[#0B0F17]" : "bg-slate-50"
      }`}
    >
      {/* Phone / Web Screen Frame */}
      <div
        ref={phoneScreenRef}
        className={`w-full min-h-screen flex-1 flex flex-col relative ${themeClass} ${
          isDark ? "dark obsidian-grid-bg" : ""
        } ${
          isAlarmFlashing ? "alarm-pulsing-active" : ""
        } transition-colors duration-300`}
      >
        {/* Ambient 3D Spatial Orbs (Obsidian #0B0F17 + Neon Emerald #10B981 + Electric Violet #8B5CF6) */}
        <div
          className="absolute inset-0 overflow-hidden pointer-events-none"
          style={{ zIndex: 0 }}
        >
          <div
            className={`orb-1 absolute -top-24 -left-20 w-72 lg:w-[440px] h-72 lg:h-[440px] rounded-full ${
              isDark
                ? "bg-gradient-to-tr from-[#8B5CF6] via-indigo-600 to-purple-500 opacity-35 mix-blend-screen"
                : "bg-gradient-to-tr from-violet-300 to-purple-200 opacity-45"
            }`}
          />
          <div
            className={`orb-2 absolute top-1/4 -right-24 w-80 lg:w-[480px] h-80 lg:h-[480px] rounded-full ${
              isDark
                ? "bg-gradient-to-bl from-[#10B981] via-teal-500 to-cyan-500 opacity-30 mix-blend-screen"
                : "bg-gradient-to-bl from-emerald-300 via-teal-200 to-cyan-200 opacity-40"
            }`}
          />
          <div
            className={`orb-3 absolute -bottom-24 left-12 w-72 lg:w-[420px] h-72 lg:h-[420px] rounded-full ${
              isDark
                ? "bg-gradient-to-tr from-[#10B981]/80 via-[#8B5CF6]/70 to-indigo-600 opacity-25 mix-blend-screen"
                : "bg-gradient-to-tr from-emerald-200 via-violet-200 to-indigo-200 opacity-35"
            }`}
          />
          <div
            className={`orb-4 absolute top-1/2 left-1/3 w-64 lg:w-96 h-64 lg:h-96 rounded-full ${
              isDark
                ? "bg-gradient-to-r from-[#8B5CF6] to-[#10B981] opacity-20 mix-blend-screen"
                : "bg-gradient-to-r from-violet-200 to-emerald-200 opacity-30"
            }`}
          />
        </div>

        {/* Screen Content */}
        {children}

        {/* iOS Home Indicator: Only visible on mobile screens */}
        <div className="pb-2 pt-1 flex justify-center z-50 bg-transparent shrink-0 absolute bottom-0 w-full pointer-events-none lg:hidden">
          <div
            className={`w-32 h-1 rounded-full ${
              isDark ? "bg-white/40" : "bg-slate-400/50"
            }`}
          />
        </div>
      </div>
    </div>
  )
}
