import React from "react"
import { CosmicSpaceLayer } from "./CosmicSpaceLayer"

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
        isDark ? "bg-[#050811] text-[#F8FAFC]" : "bg-[#050811] text-[#F8FAFC]"
      }`}
    >
      {/* Interactive Cosmic Background (PC Landscape / Mobile Portrait + Cursor Glow & Stars) */}
      <CosmicSpaceLayer />

      {/* Screen Container */}
      <div
        ref={phoneScreenRef}
        className={`w-full min-h-screen flex-1 flex flex-col relative z-10 ${themeClass} ${
          isDark ? "dark" : ""
        } ${
          isAlarmFlashing ? "alarm-pulsing-active" : ""
        } transition-colors duration-300`}
      >
        {children}

        {/* Subtle Home Indicator (Mobile) */}
        <div className="pb-1.5 pt-0.5 flex justify-center z-50 bg-transparent shrink-0 pointer-events-none lg:hidden">
          <div className="w-28 h-1 rounded-full bg-white/25" />
        </div>
      </div>
    </div>
  )
}
