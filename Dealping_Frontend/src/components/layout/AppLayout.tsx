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
        isDark ? "bg-[#060911] space-canvas text-[#F8FAFC]" : "bg-slate-50"
      }`}
    >
      {/* Screen Container */}
      <div
        ref={phoneScreenRef}
        className={`w-full min-h-screen flex-1 flex flex-col relative ${themeClass} ${
          isDark ? "dark" : ""
        } ${
          isAlarmFlashing ? "alarm-pulsing-active" : ""
        } transition-colors duration-300`}
      >
        {children}

        {/* Subtle Home Indicator (Mobile) */}
        <div className="pb-1.5 pt-0.5 flex justify-center z-50 bg-transparent shrink-0 pointer-events-none lg:hidden">
          <div
            className={`w-28 h-1 rounded-full ${
              isDark ? "bg-white/25" : "bg-slate-400/40"
            }`}
          />
        </div>
      </div>
    </div>
  )
}
