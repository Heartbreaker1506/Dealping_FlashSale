import React, { useRef, useState } from "react"
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion"

export interface SpatialBentoCardProps {
  children: React.ReactNode
  className?: string
  beamColor?: "emerald" | "violet" | "dual" | "amber"
  tiltMax?: number
  enableTilt?: boolean
  enableBeam?: boolean
  spotlight?: boolean
  onClick?: () => void
}

const BEAM_GRADIENTS: Record<NonNullable<SpatialBentoCardProps["beamColor"]>, string> = {
  dual: "conic-gradient(from var(--beam-angle), transparent 62%, #8B5CF6 78%, #10B981 92%, transparent 100%)",
  emerald: "conic-gradient(from var(--beam-angle), transparent 65%, #10B981 84%, #34D399 95%, transparent 100%)",
  violet: "conic-gradient(from var(--beam-angle), transparent 65%, #8B5CF6 84%, #C084FC 95%, transparent 100%)",
  amber: "conic-gradient(from var(--beam-angle), transparent 65%, #F59E0B 84%, #10B981 95%, transparent 100%)",
}

/**
 * 3D Spatial Bento Card with mouse-driven 3D Tilt, dynamic spotlight glare, and continuous Border Beam.
 */
export function SpatialBentoCard({
  children,
  className = "",
  beamColor = "dual",
  tiltMax = 5,
  enableTilt = true,
  enableBeam = true,
  spotlight = true,
  onClick,
}: SpatialBentoCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [mousePos, setMousePos] = useState({ x: 50, y: 50 })
  const [isHovered, setIsHovered] = useState(false)

  const mouseX = useMotionValue(0)
  const mouseY = useMotionValue(0)

  const springConfig = { stiffness: 260, damping: 24, mass: 0.6 }
  const rotateX = useSpring(useTransform(mouseY, [-0.5, 0.5], [tiltMax, -tiltMax]), springConfig)
  const rotateY = useSpring(useTransform(mouseX, [-0.5, 0.5], [-tiltMax, tiltMax]), springConfig)

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!enableTilt && !spotlight) return
    const rect = cardRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return

    const px = (e.clientX - rect.left) / rect.width
    const py = (e.clientY - rect.top) / rect.height

    setMousePos({ x: px * 100, y: py * 100 })
    if (enableTilt && typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches) {
      mouseX.set(px - 0.5)
      mouseY.set(py - 0.5)
    }
  }

  const handleMouseEnter = () => setIsHovered(true)

  const handleMouseLeave = () => {
    setIsHovered(false)
    mouseX.set(0)
    mouseY.set(0)
  }

  return (
    <motion.div
      ref={cardRef}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={
        enableTilt
          ? {
              transformPerspective: 1100,
              rotateX,
              rotateY,
              transformStyle: "preserve-3d",
            }
          : undefined
      }
      className={`relative flex flex-col rounded-[26px] transition-shadow duration-300 ${className}`}
    >
      {/* Continuous Neon Border Beam */}
      {enableBeam && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[1px] rounded-[inherit] border-beam-mask z-0 transition-opacity duration-300"
          style={{
            background: BEAM_GRADIENTS[beamColor],
            opacity: isHovered ? 1 : 0.72,
          }}
        />
      )}

      {/* Dynamic Spatial Mouse Spotlight */}
      {spotlight && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300 z-0"
          style={{
            opacity: isHovered ? 1 : 0,
            background: `radial-gradient(380px circle at ${mousePos.x}% ${mousePos.y}%, rgba(139, 92, 246, 0.16), rgba(16, 185, 129, 0.08) 45%, transparent 72%)`,
          }}
        />
      )}

      <div className="relative z-10 flex-1 min-h-0 flex flex-col">{children}</div>
    </motion.div>
  )
}

interface GlowingOrb3DProps {
  size?: "sm" | "md" | "lg"
  isThinking?: boolean
  className?: string
}

/**
 * 3D Volumetric Pulsing Orb (Neon Emerald + Electric Violet) for DealPing AI Assistant
 */
export function GlowingOrb3D({
  size = "md",
  isThinking = false,
  className = "",
}: GlowingOrb3DProps) {
  const dims =
    size === "sm"
      ? "w-8 h-8"
      : size === "lg"
        ? "w-14 h-14"
        : "w-11 h-11"

  return (
    <div className={`relative flex items-center justify-center shrink-0 ${dims} ${className}`}>
      {/* Outer Pulsing Halo */}
      <motion.span
        animate={{
          scale: isThinking ? [1, 1.38, 1] : [1, 1.2, 1],
          opacity: isThinking ? [0.55, 0.9, 0.55] : [0.35, 0.65, 0.35],
        }}
        transition={{
          duration: isThinking ? 1.1 : 2.6,
          repeat: Infinity,
          ease: "easeInOut",
        }}
        className="absolute inset-0 rounded-full blur-md pointer-events-none"
        style={{
          background:
            "radial-gradient(circle, rgba(16,185,129,0.75) 0%, rgba(139,92,246,0.65) 60%, transparent 100%)",
        }}
      />

      {/* Orbital Energy Ring */}
      <motion.span
        animate={{ rotate: 360 }}
        transition={{ duration: isThinking ? 2.4 : 7, repeat: Infinity, ease: "linear" }}
        className="absolute -inset-1 rounded-full border border-dashed border-[#10B981]/50 pointer-events-none"
      />

      {/* Core 3D Sphere */}
      <motion.div
        animate={{
          scale: isThinking ? [0.95, 1.07, 0.95] : [0.98, 1.03, 0.98],
        }}
        transition={{
          duration: isThinking ? 0.9 : 2.4,
          repeat: Infinity,
          ease: "easeInOut",
        }}
        className="relative w-full h-full rounded-full overflow-hidden shadow-lg"
        style={{
          background:
            "radial-gradient(circle at 32% 28%, #A7F3D0 0%, #10B981 26%, #8B5CF6 68%, #0B0F17 100%)",
          boxShadow:
            "0 0 22px rgba(16, 185, 129, 0.55), 0 0 36px rgba(139, 92, 246, 0.45), inset -4px -5px 10px rgba(11, 15, 23, 0.82), inset 2px 2px 6px rgba(255, 255, 255, 0.65)",
        }}
      >
        {/* Specular Highlight */}
        <span
          className="absolute top-[14%] left-[18%] w-[34%] h-[22%] rounded-full bg-white/75 blur-[1px] -rotate-25 pointer-events-none"
        />
        {/* Internal Swirl Glow */}
        <motion.span
          animate={{ opacity: [0.45, 0.95, 0.45] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background:
              "radial-gradient(circle at 70% 72%, rgba(16, 185, 129, 0.55), transparent 55%)",
          }}
        />
      </motion.div>
    </div>
  )
}
