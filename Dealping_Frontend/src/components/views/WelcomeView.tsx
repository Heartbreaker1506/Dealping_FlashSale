import React from "react"
import { DEALPING_LOGO_URI } from "../../constants"
import { SpatialBentoCard } from "../ui"

interface WelcomeViewProps {
  onStart: () => void
}

export function WelcomeView({ onStart }: WelcomeViewProps) {
  return (
    <div className="flex-1 flex flex-col relative z-10 overflow-hidden">
      <div className="flex-1 flex flex-col items-center justify-center px-5 text-center">
        <SpatialBentoCard
          beamColor="dual"
          tiltMax={4}
          className="w-full max-w-md p-7 bg-white/95 dark:bg-[#0B0F17]/90 border border-slate-200 dark:border-[#8B5CF6]/30 backdrop-blur-2xl shadow-2xl dark:shadow-[0_24px_60px_rgba(0,0,0,0.8)] flex flex-col items-center"
        >
          <div className="w-24 h-24 rounded-[28px] overflow-hidden mb-5 shadow-[0_0_40px_rgba(139,92,246,0.45)] ring-2 ring-[#8B5CF6]/55 bg-[#0B0F17] flex items-center justify-center mx-auto">
            <img
              src={DEALPING_LOGO_URI}
              alt="DealPing Logo"
              className="w-full h-full object-cover"
            />
          </div>

          <h1 className="text-2xl font-black mb-2 text-transparent bg-clip-text bg-gradient-to-r from-[#8B5CF6] via-teal-400 to-[#10B981]">
            DealPing - Trợ Lý Săn Deal
          </h1>

          <p className="text-xs sm:text-sm opacity-85 leading-relaxed mb-7 text-slate-600 dark:text-slate-300">
            Dán link món đồ bạn muốn mua.
            <br />
            Hệ thống sẽ soi bằng chứng 90 ngày và báo bạn
            <br />
            khi món đồ xuống đúng mức giá đáy.
          </p>

          <button
            onClick={onStart}
            className="w-full py-3.5 rounded-[24px] apple-glow-btn text-white font-bold text-sm shadow-xl active:scale-95 transition-all duration-150 cursor-pointer"
          >
            🚀 Bắt đầu trải nghiệm 3D
          </button>

          <p className="text-[10px] text-[#8B5CF6] dark:text-[#10B981] mt-4 font-bold">
            Shopee • TikTok Shop • Lazada
          </p>
        </SpatialBentoCard>
      </div>
    </div>
  )
}
