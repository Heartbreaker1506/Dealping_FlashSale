import React, { useEffect, useRef, useState } from "react"
import { WAVEFORM_BAR_COUNT } from "./useBePingVoice"

interface BePingVisorProps {
  isSpeaking: boolean
  isListening?: boolean
  audioBarsRef: React.MutableRefObject<number[]>
  onTap?: () => void
  onToggleGreetingVoice?: () => void
  onMicTap?: () => void
  size?: "mobile" | "desktop"
  className?: string
  dimmed?: boolean
  greetingText?: string | null
  onDismissGreeting?: () => void
}

/**
 * Transparent 3D Floating Mascot ("Bé Ping") + Cyan-Violet Real-Time Audio Waveform:
 * - Renders clean transparent PNG cutout (/mascot/be-ping-transparent.png) with zero background box
 * - Gently bobs naturally and tilts in 3D space toward the mouse cursor
 * - Renders a smooth Cyan-to-Violet audio frequency spectrum bar strip beneath Bé Ping synced with real TTS audio
 */
export function BePingVisor({
  isSpeaking,
  isListening = false,
  audioBarsRef,
  onTap,
  onToggleGreetingVoice,
  onMicTap,
  size = "desktop",
  className = "",
  dimmed = false,
  greetingText,
  onDismissGreeting,
}: BePingVisorProps) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 })
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const speakingRef = useRef(isSpeaking)

  useEffect(() => {
    speakingRef.current = isSpeaking
  }, [isSpeaking])

  // Track pointer globally so Bé Ping tilts gently in 3D toward cursor
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2
      const ny = (e.clientY / window.innerHeight - 0.5) * 2
      setTilt({
        rx: Number((-ny * 10).toFixed(2)),
        ry: Number((nx * 14).toFixed(2)),
      })
    }
    window.addEventListener("mousemove", handleMouseMove, { passive: true })
    return () => window.removeEventListener("mousemove", handleMouseMove)
  }, [])

  // 60FPS Cyan-Violet Audio Spectrum Waveform Renderer below Bé Ping
  useEffect(() => {
    let cancelled = false
    let rafId = 0
    const smoothed = Array.from({ length: WAVEFORM_BAR_COUNT }, () => 0.14)

    const drawWave = (now: number) => {
      if (cancelled) return
      const canvas = waveCanvasRef.current
      if (canvas) {
        const ctx = canvas.getContext("2d")
        if (ctx) {
          const w = canvas.width
          const h = canvas.height
          ctx.clearRect(0, 0, w, h)

          const t = now * 0.001
          const speaking = speakingRef.current
          const targets = audioBarsRef.current
          const count = WAVEFORM_BAR_COUNT
          const mid = Math.floor(count / 2)
          const gap = 5
          const barW = Math.floor((w - (count - 1) * gap) / count)

          for (let i = 0; i < count; i++) {
            const distFromCenter = Math.abs(i - mid) / Math.max(1, mid)
            const centerEnvelope = 1 - distFromCenter * 0.52

            const targetVal = speaking
              ? Math.max(
                  0.16,
                  targets[i] ??
                    (0.32 + 0.35 * Math.abs(Math.sin(t * 11 + i * 0.6))) *
                      centerEnvelope
                )
              : (0.14 + 0.08 * Math.sin(t * 2.6 + i * 0.55)) * centerEnvelope

            smoothed[i] += (targetVal - smoothed[i]) * (speaking ? 0.34 : 0.14)

            const barH = Math.max(6, Math.round(smoothed[i] * (h - 8)))
            const x = i * (barW + gap)
            const y = Math.round((h - barH) / 2)

            const grad = ctx.createLinearGradient(0, y, 0, y + barH)
            grad.addColorStop(0, "#22D3EE")
            grad.addColorStop(0.5, "#60A5FA")
            grad.addColorStop(1, "#8B5CF6")

            ctx.save()
            ctx.fillStyle = grad
            ctx.shadowColor = speaking
              ? "rgba(34, 211, 238, 0.85)"
              : "rgba(139, 92, 246, 0.45)"
            ctx.shadowBlur = speaking ? 12 : 5
            ctx.beginPath()
            ctx.roundRect(x, y, barW, barH, barW / 2)
            ctx.fill()
            ctx.restore()
          }
        }
      }
      rafId = window.requestAnimationFrame(drawWave)
    }

    rafId = window.requestAnimationFrame(drawWave)
    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [audioBarsRef])

  const isDesktop = size === "desktop"
  const imgSizeClass = isDesktop
    ? "w-56 h-44 sm:w-64 sm:h-48"
    : "w-48 h-36 sm:w-52 sm:h-40"

  return (
    <div
      onClick={onTap}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onTap?.()
        }
      }}
      title="Chạm vào Bé Ping để nghe giọng nói AI tiếng Việt"
      className={`relative cursor-pointer group flex flex-col items-center justify-center select-none transition-all duration-300 ${
        dimmed ? "opacity-20 blur-[4px] scale-95 pointer-events-none" : ""
      } ${className}`}
      style={{ perspective: "900px" }}
    >
      {/* Proactive Greeting Speech Bubble right above Bé Ping's head */}
      {greetingText && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`relative z-40 mb-1.5 max-w-[295px] glass-card-3d glass-card-3d-cyan rounded-2xl px-3.5 py-2 text-left shadow-xl animate-fade-in cursor-default ${
            isDesktop
              ? "lg:absolute lg:-top-7 lg:left-[58%] lg:w-[270px] lg:mb-0"
              : ""
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] sm:text-[11.5px] font-semibold text-white leading-snug">
              {greetingText}
            </p>
            {onDismissGreeting && (
              <button
                type="button"
                onClick={onDismissGreeting}
                aria-label="Đóng lời chào"
                className="text-slate-300 hover:text-white text-xs font-bold leading-none px-1 shrink-0 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
          <div className="mt-1.5 flex items-center flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onToggleGreetingVoice || onTap}
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border transition cursor-pointer ${
                isSpeaking
                  ? "bg-rose-500/25 border-rose-300/50 text-rose-100"
                  : "bg-cyan-400/20 border-cyan-300/45 text-cyan-100 hover:bg-cyan-400/30"
              }`}
            >
              {isSpeaking ? "■ Dừng đọc" : "🔊 Nghe Bé Ping"}
            </button>
            {onMicTap && (
              <button
                type="button"
                onClick={onMicTap}
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border transition cursor-pointer ${
                  isListening
                    ? "bg-rose-500 text-white border-rose-300 animate-pulse"
                    : "bg-violet-500/25 border-violet-300/50 text-violet-100 hover:bg-violet-500/35"
                }`}
              >
                {isListening ? "🛑 Đang nghe..." : "🎙️ Gọi DealPing"}
              </button>
            )}
          </div>
          {/* Bubble Tail pointing cleanly toward Bé Ping's hat */}
          <div className="hidden lg:block absolute -bottom-1.5 left-5 w-3 h-3 rotate-45 bg-[#192848]/90 border-r border-b border-cyan-300/45" />
          <div className="lg:hidden absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-[#192848]/90 border-r border-b border-cyan-300/45" />
        </div>
      )}

      {/* Ambient Radial Halo behind transparent mascot */}
      <div
        className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none blur-2xl transition-all duration-500 ${
          isDesktop ? "w-56 h-56" : "w-44 h-44"
        } ${
          isListening
            ? "bg-gradient-to-tr from-rose-500/40 via-fuchsia-500/25 to-cyan-400/40 scale-115"
            : isSpeaking
              ? "bg-gradient-to-tr from-cyan-400/35 via-sky-500/20 to-violet-500/35 scale-110"
              : "bg-gradient-to-tr from-cyan-500/18 via-transparent to-violet-500/18 group-hover:scale-105"
        }`}
      />

      {/* Transparent PNG Mascot with Natural Bob & 3D Cursor Tilt */}
      <div
        className="relative transition-transform duration-150 ease-out"
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transformStyle: "preserve-3d",
        }}
      >
        <img
          src="/mascot/be-ping-transparent.png"
          alt="Bé Ping DealPing AI"
          draggable={false}
          className={`${imgSizeClass} object-contain pointer-events-none select-none be-ping-float ${
            isSpeaking ? "be-ping-speaking-bounce" : ""
          }`}
          style={{
            filter: isSpeaking
              ? "drop-shadow(0 0 24px rgba(34, 211, 238, 0.55)) drop-shadow(0 14px 28px rgba(139, 92, 246, 0.45))"
              : "drop-shadow(0 10px 24px rgba(6, 182, 212, 0.28)) drop-shadow(0 8px 20px rgba(15, 23, 42, 0.85))",
          }}
        />
      </div>

      {/* Real-Time Cyan-Violet Audio Spectrum Waveform Strip + Speaking Stop Hint */}
      <div className="mt-2 flex flex-col items-center gap-1">
        <div className="glass-pill-3d flex items-center justify-center gap-2 px-3.5 py-1 rounded-full">
          <canvas
            ref={waveCanvasRef}
            width={210}
            height={42}
            className="w-[165px] sm:w-[195px] h-[34px] pointer-events-none"
          />
          {isSpeaking && (
            <span className="px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-300/45 text-[9px] font-extrabold text-rose-100 whitespace-nowrap">
              ■ Chạm để dừng
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
