import React, { useEffect, useRef } from "react"

interface StarParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  baseAlpha: number
  hue: "cyan" | "violet" | "white"
  twinkleOffset: number
}

/**
 * Cosmic Space Canvas Backdrop:
 * - Landscape nebula cover on Desktop (md+) & Portrait nebula cover on Mobile (<md)
 * - Cyan-Violet cursor aura smoothly trailing mouse/touch pointer
 * - 60FPS floating star particles with gentle attraction/drift toward pointer
 */
export function CosmicSpaceLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const glowRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()

    const isMobile = width < 768
    const count = isMobile ? 34 : 68
    const hues: Array<"cyan" | "violet" | "white"> = [
      "cyan",
      "cyan",
      "violet",
      "violet",
      "white",
    ]
    const particles: StarParticle[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.24,
      vy: (Math.random() - 0.5) * 0.24 - 0.08,
      size: 0.9 + Math.random() * 2.1,
      baseAlpha: 0.28 + Math.random() * 0.55,
      hue: hues[Math.floor(Math.random() * hues.length)],
      twinkleOffset: Math.random() * Math.PI * 2,
    }))

    let targetX = width * 0.5
    let targetY = height * 0.4
    let curX = targetX
    let curY = targetY
    let pointerActive = false

    const updatePointer = (x: number, y: number) => {
      targetX = x
      targetY = y
      pointerActive = true
    }

    const onMouseMove = (e: MouseEvent) => updatePointer(e.clientX, e.clientY)
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        updatePointer(e.touches[0].clientX, e.touches[0].clientY)
      }
    }

    window.addEventListener("resize", resize)
    window.addEventListener("mousemove", onMouseMove, { passive: true })
    window.addEventListener("touchmove", onTouchMove, { passive: true })

    let rafId = 0
    const render = (now: number) => {
      const t = now * 0.001
      curX += (targetX - curX) * 0.09
      curY += (targetY - curY) * 0.09

      if (glowRef.current) {
        glowRef.current.style.background = `
          radial-gradient(540px circle at ${curX}px ${curY}px, rgba(34, 211, 238, 0.20), rgba(139, 92, 246, 0.14) 38%, transparent 72%),
          radial-gradient(240px circle at ${curX}px ${curY}px, rgba(56, 189, 248, 0.16), transparent 68%)
        `
      }

      ctx.clearRect(0, 0, width, height)

      for (const p of particles) {
        p.x += p.vx
        p.y += p.vy

        // Subtle wake attraction & shimmer around cursor
        const dx = curX - p.x
        const dy = curY - p.y
        const dist = Math.hypot(dx, dy)
        let boost = 0
        if (pointerActive && dist < 210 && dist > 1) {
          const factor = (1 - dist / 210) * 0.014
          p.x += dx * factor
          p.y += dy * factor
          boost = (1 - dist / 210) * 0.45
        }

        if (p.x < -10) p.x = width + 10
        if (p.x > width + 10) p.x = -10
        if (p.y < -10) p.y = height + 10
        if (p.y > height + 10) p.y = -10

        const twinkle = 0.65 + 0.35 * Math.sin(t * 2.1 + p.twinkleOffset)
        const alpha = Math.min(1, p.baseAlpha * twinkle + boost)

        ctx.save()
        if (p.hue === "cyan") {
          ctx.fillStyle = `rgba(34, 211, 238, ${alpha})`
          ctx.shadowColor = "rgba(34, 211, 238, 0.85)"
        } else if (p.hue === "violet") {
          ctx.fillStyle = `rgba(167, 139, 250, ${alpha})`
          ctx.shadowColor = "rgba(139, 92, 246, 0.85)"
        } else {
          ctx.fillStyle = `rgba(241, 245, 249, ${alpha})`
          ctx.shadowColor = "rgba(224, 242, 254, 0.75)"
        }
        ctx.shadowBlur = boost > 0.1 ? 12 : 6
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size + boost * 1.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }

      rafId = window.requestAnimationFrame(render)
    }

    rafId = window.requestAnimationFrame(render)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener("resize", resize)
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("touchmove", onTouchMove)
    }
  }, [])

  return (
    <div
      className="fixed inset-0 pointer-events-none overflow-hidden select-none"
      style={{ zIndex: 0 }}
      aria-hidden="true"
    >
      {/* Desktop Landscape Nebula Cover — Full Vibrancy Cyan/Violet/Pink */}
      <img
        src="/backgrounds/space-bg-desktop.jpg"
        alt=""
        className="hidden md:block absolute inset-0 w-full h-full object-cover opacity-100 brightness-110 saturate-125"
      />

      {/* Mobile Portrait Nebula Cover — Full Vibrancy Cyan/Violet/Pink */}
      <img
        src="/backgrounds/space-bg-mobile.jpg"
        alt=""
        className="block md:hidden absolute inset-0 w-full h-full object-cover opacity-100 brightness-110 saturate-125"
      />

      {/* Interactive Cyan-Violet-Pink Cursor Glow (no dark curtain blocking nebula) */}
      <div
        ref={glowRef}
        className="absolute inset-0 transition-opacity duration-300"
      />

      {/* 60FPS Starfield Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  )
}

