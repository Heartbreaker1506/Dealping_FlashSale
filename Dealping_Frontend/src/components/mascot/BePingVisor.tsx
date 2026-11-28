import React, { useEffect, useRef } from "react"
import { DEALPING_HEAD_URI } from "../../constants"

interface BePingVisorProps {
  isSpeaking: boolean
  wordPulseBoostRef: React.MutableRefObject<number>
  onTap?: () => void
  size?: "mobile" | "desktop"
  className?: string
  dimmed?: boolean
}

let cachedCleanSprite: HTMLCanvasElement | null = null
let spritePromise: Promise<HTMLCanvasElement> | null = null

/**
 * Loads DEALPING_HEAD_URI once into an offscreen 320x320 canvas with transparent outer dark backdrop
 * and softly cleared visor mouth pixels ready for 60FPS LED lip-sync rendering.
 */
function loadCleanHeadSprite(): Promise<HTMLCanvasElement> {
  if (cachedCleanSprite) return Promise.resolve(cachedCleanSprite)
  if (spritePromise) return spritePromise

  spritePromise = new Promise((resolve, reject) => {
    const offscreen = document.createElement("canvas")
    offscreen.width = 320
    offscreen.height = 320
    const ctx = offscreen.getContext("2d")
    if (!ctx) {
      reject(new Error("Canvas 2D context unavailable"))
      return
    }

    const img = new Image()
    img.onload = () => {
      const w = 320
      const h = 320
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)

      const imgData = ctx.getImageData(0, 0, w, h)
      const data = imgData.data

      // Strip pure black outer backdrop
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 12 && data[i + 1] < 12 && data[i + 2] < 12) {
          data[i + 3] = 0
        }
      }

      // Smoothly erase static mouth pixels around (160, 204)
      for (let y = 194; y <= 216; y++) {
        for (let x = 142; x <= 178; x++) {
          const dx = (x - 160) / 18
          const dy = (y - 204) / 10
          const distSq = dx * dx + dy * dy
          if (distSq < 1.0) {
            const p = (y * w + x) * 4
            const blend = Math.pow(1 - distSq, 0.7)
            data[p] = Math.round(data[p] * (1 - blend) + 2 * blend)
            data[p + 1] = Math.round(data[p + 1] * (1 - blend) + 12 * blend)
            data[p + 2] = Math.round(data[p + 2] * (1 - blend) + 24 * blend)
          }
        }
      }

      ctx.putImageData(imgData, 0, 0)
      cachedCleanSprite = offscreen
      resolve(offscreen)
    }
    img.onerror = () => reject(new Error("Failed to decode Bé Ping head sprite"))
    img.src = DEALPING_HEAD_URI
  })

  return spritePromise
}

/**
 * 60FPS HTML5 Canvas Mascot Head ("Bé Ping") featuring close-up tech nón lá helmet,
 * periodic Cyan LED eye blink, cursor head tilt, and real-time voice-synced LED lip-sync.
 */
export function BePingVisor({
  isSpeaking,
  wordPulseBoostRef,
  onTap,
  size = "desktop",
  className = "",
  dimmed = false,
}: BePingVisorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const speakingRef = useRef(isSpeaking)
  const mouseLookXRef = useRef(0)

  useEffect(() => {
    speakingRef.current = isSpeaking
  }, [isSpeaking])

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      mouseLookXRef.current = (e.clientX / window.innerWidth - 0.5) * 2
    }
    window.addEventListener("mousemove", handleMouseMove, { passive: true })
    return () => window.removeEventListener("mousemove", handleMouseMove)
  }, [])

  useEffect(() => {
    let cancelled = false
    let rafId = 0
    let spriteCanvas: HTMLCanvasElement | null = cachedCleanSprite
    let currentMouthOpen = 0
    let currentMouthWidth = 1.0

    void loadCleanHeadSprite()
      .then((loaded) => {
        if (!cancelled) spriteCanvas = loaded
      })
      .catch(() => {})

    const renderFrame = (now: number) => {
      if (cancelled) return
      const canvas = canvasRef.current
      if (canvas && spriteCanvas) {
        const ctx = canvas.getContext("2d")
        if (ctx) {
          const w = canvas.width
          const h = canvas.height
          ctx.clearRect(0, 0, w, h)

          const t = now * 0.001
          const speakingNow = speakingRef.current

          let targetMouthOpen = 0
          let targetMouthWidth = 1.0

          if (speakingNow) {
            const syl1 = Math.sin(t * 26)
            const syl2 = Math.sin(t * 18 + 1.2)
            const syl3 = Math.cos(t * 36)
            const rawOpen =
              Math.max(0, syl1 * 0.5 + syl2 * 0.35 + syl3 * 0.25 + 0.38) +
              wordPulseBoostRef.current
            targetMouthOpen = Math.min(1.0, rawOpen)
            targetMouthWidth = 0.88 + 0.22 * Math.sin(t * 14)
            wordPulseBoostRef.current *= 0.88
          }

          currentMouthOpen += (targetMouthOpen - currentMouthOpen) * 0.34
          currentMouthWidth += (targetMouthWidth - currentMouthWidth) * 0.25

          const floatY = Math.sin(t * 2.2) * 5.5
          const headTilt =
            Math.sin(t * 1.6) * 0.03 +
            mouseLookXRef.current * 0.04 +
            (speakingNow ? Math.sin(t * 9) * 0.035 : 0)
          const headNodY = speakingNow ? currentMouthOpen * 2.8 : 0

          ctx.save()
          ctx.translate(w / 2, h / 2 + floatY + headNodY)
          ctx.rotate(headTilt)
          ctx.translate(-w / 2, -h / 2)

          ctx.drawImage(spriteCanvas, 0, 0, w, h)

          // Eye blinking (every 3.5s)
          const blinkCycle = t % 3.5
          let blinkAmount = 0
          if (blinkCycle < 0.16) {
            blinkAmount = Math.sin((blinkCycle / 0.16) * Math.PI)
          }
          if (blinkAmount > 0.08) {
            ctx.save()
            ctx.fillStyle = "#010B15"
            ctx.beginPath()
            ctx.ellipse(127, 178, 20, 14 * blinkAmount, 0, 0, Math.PI * 2)
            ctx.ellipse(193, 178, 20, 14 * blinkAmount, 0, 0, Math.PI * 2)
            ctx.fill()

            if (blinkAmount > 0.55) {
              ctx.strokeStyle = "#00F0FF"
              ctx.shadowColor = "#00D8FF"
              ctx.shadowBlur = 10
              ctx.lineWidth = 3.6
              ctx.lineCap = "round"
              ctx.beginPath()
              ctx.moveTo(114, 180)
              ctx.quadraticCurveTo(127, 182, 140, 180)
              ctx.stroke()
              ctx.beginPath()
              ctx.moveTo(180, 180)
              ctx.quadraticCurveTo(193, 182, 206, 180)
              ctx.stroke()
            }
            ctx.restore()
          }

          // Real-time Cyan LED Lip-Sync Mouth
          ctx.save()
          ctx.translate(160, 204)
          ctx.shadowColor = "#00E5FF"
          ctx.shadowBlur = 12
          ctx.lineCap = "round"
          ctx.lineJoin = "round"

          const open = currentMouthOpen
          const wScale = currentMouthWidth

          if (open < 0.08) {
            ctx.beginPath()
            ctx.moveTo(-11 * wScale, -2)
            ctx.quadraticCurveTo(0, 8, 11 * wScale, -2)
            ctx.strokeStyle = "#00E5FF"
            ctx.lineWidth = 4.8
            ctx.stroke()
            ctx.strokeStyle = "#D5FFFF"
            ctx.lineWidth = 2.0
            ctx.stroke()
          } else {
            const mw = (11 + open * 4.0) * wScale
            const mhTop = -2 - open * 3.5
            const mhBot = 6 + open * 13.0

            ctx.beginPath()
            ctx.moveTo(-mw, -1)
            ctx.quadraticCurveTo(0, mhTop, mw, -1)
            ctx.quadraticCurveTo(mw * 0.85, mhBot, 0, mhBot)
            ctx.quadraticCurveTo(-mw * 0.85, mhBot, -mw, -1)
            ctx.closePath()

            ctx.fillStyle = "rgba(0, 42, 72, 0.94)"
            ctx.fill()

            if (open > 0.28) {
              ctx.save()
              ctx.clip()
              ctx.beginPath()
              ctx.arc(0, mhBot + 1, mw * 0.65, Math.PI, 0)
              ctx.fillStyle = "rgba(0, 225, 255, 0.48)"
              ctx.fill()
              ctx.restore()
            }

            ctx.strokeStyle = "#00E5FF"
            ctx.lineWidth = 4.2
            ctx.stroke()
            ctx.strokeStyle = "#DFFFFF"
            ctx.lineWidth = 1.8
            ctx.stroke()
          }

          ctx.restore()
          ctx.restore()
        }
      }

      rafId = window.requestAnimationFrame(renderFrame)
    }

    rafId = window.requestAnimationFrame(renderFrame)
    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [wordPulseBoostRef])

  const isDesktop = size === "desktop"
  const outerSizeClass = isDesktop ? "w-56 h-56" : "w-48 h-48 sm:w-52 sm:h-52"
  const ringSizeClass = isDesktop ? "w-64 h-64 -inset-4" : "w-52 h-52 sm:w-56 sm:h-56"
  const canvasSizeClass = isDesktop ? "w-52 h-52" : "w-44 h-44 sm:w-48 sm:h-48"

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
      title="Chạm vào Bé Ping để nghe giọng nói & xem nhép miệng LED 60FPS"
      className={`relative cursor-pointer group flex items-center justify-center select-none transition-all duration-300 ${
        dimmed ? "opacity-20 blur-[4px] scale-95 pointer-events-none" : ""
      } ${className}`}
    >
      {/* Expanding Voice Aura Ring */}
      <div
        className={`absolute ${ringSizeClass} rounded-full border border-cyan-400/25 voice-ring pointer-events-none ${
          isSpeaking ? "voice-ring-speaking" : ""
        }`}
      />

      {/* Circular Head Orb Frame */}
      <div
        data-dark-surface="true"
        className={`${outerSizeClass} rounded-full overflow-hidden flex items-center justify-center transition-all duration-300 ${
          isDesktop
            ? `bg-[#070A12] border-2 ${
                isSpeaking
                  ? "border-cyan-300 shadow-[0_0_80px_30px_rgba(6,9,17,0.98),0_0_80px_rgba(34,211,238,0.65)]"
                  : "border-cyan-400/50 shadow-[0_0_80px_30px_rgba(6,9,17,0.98),0_0_50px_rgba(6,182,212,0.35)]"
              }`
            : `bg-gradient-to-b from-slate-900/95 to-slate-950 border ${
                isSpeaking
                  ? "border-cyan-300 shadow-[0_0_80px_rgba(34,211,238,0.65)]"
                  : "border-cyan-400/40 shadow-[0_0_55px_rgba(6,182,212,0.3)]"
              }`
        }`}
      >
        <canvas
          ref={canvasRef}
          width={320}
          height={320}
          className={`${canvasSizeClass} object-contain pointer-events-none`}
        />
      </div>
    </div>
  )
}
