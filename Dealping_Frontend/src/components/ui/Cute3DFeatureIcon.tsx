import React, { useId } from "react"

export type CuteFeatureIconKind = "history" | "cashback" | "wardrobe"

interface Cute3DFeatureIconProps {
  kind: CuteFeatureIconKind
  size?: "sm" | "md"
}

/**
 * Adorable 3D Clay/Glass Glossy SVG Icons for the 3 core DealPing modules
 * (Lịch Sử Giá 90d, Hoàn Tiền Đa Sàn, Tủ Đồ 3D AR) with unique gradient IDs & sparkles.
 */
export function Cute3DFeatureIcon({
  kind,
  size = "md",
}: Cute3DFeatureIconProps) {
  const uid = useId().replace(/:/g, "")
  const boxClass = size === "sm" ? "w-9 h-9" : "w-11 h-11"

  if (kind === "history") {
    const bgId = `dpHistBg-${uid}`
    const lineId = `dpHistLine-${uid}`
    return (
      <div
        className={`${boxClass} relative flex items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-300/45 via-sky-400/30 to-blue-600/45 border border-cyan-200/55 shadow-[0_8px_20px_-4px_rgba(34,211,238,0.55),inset_0_2px_2px_rgba(255,255,255,0.65)] shrink-0`}
      >
        <svg
          viewBox="0 0 40 40"
          className="w-7 h-7 drop-shadow-[0_4px_6px_rgba(8,51,68,0.45)]"
        >
          <defs>
            <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#A5F3FC" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
            <linearGradient id={lineId} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#67E8F9" />
              <stop offset="100%" stopColor="#FFFFFF" />
            </linearGradient>
          </defs>
          <rect
            x="4"
            y="7"
            width="32"
            height="26"
            rx="8"
            fill={`url(#${bgId})`}
            opacity="0.92"
          />
          <path
            d="M8 10.5 Q18 8.5 29 10.5"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
            opacity="0.65"
          />
          <path
            d="M10 25 L16.5 18.5 L21.5 22 L29 13.5"
            stroke={`url(#${lineId})`}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <circle
            cx="29"
            cy="13.5"
            r="3"
            fill="#6EE7B7"
            stroke="#FFFFFF"
            strokeWidth="1.4"
          />
          <path
            d="M32 6 L33 8.2 L35.2 9.2 L33 10.2 L32 12.4 L31 10.2 L28.8 9.2 L31 8.2 Z"
            fill="#FDE68A"
          />
        </svg>
      </div>
    )
  }

  if (kind === "cashback") {
    const coinId = `dpCoin-${uid}`
    return (
      <div
        className={`${boxClass} relative flex items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-300/45 via-teal-400/30 to-amber-400/35 border border-emerald-200/55 shadow-[0_8px_20px_-4px_rgba(16,185,129,0.55),inset_0_2px_2px_rgba(255,255,255,0.65)] shrink-0`}
      >
        <svg
          viewBox="0 0 40 40"
          className="w-7 h-7 drop-shadow-[0_4px_6px_rgba(6,78,59,0.45)]"
        >
          <defs>
            <radialGradient id={coinId} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="55%" stopColor="#34D399" />
              <stop offset="100%" stopColor="#059669" />
            </radialGradient>
          </defs>
          <circle
            cx="20"
            cy="21"
            r="13.5"
            fill={`url(#${coinId})`}
            stroke="#A7F3D0"
            strokeWidth="1.8"
          />
          <path
            d="M12 13.5 Q18 9 27 12"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
            opacity="0.7"
          />
          <text
            x="20"
            y="26"
            textAnchor="middle"
            fontFamily="system-ui, sans-serif"
            fontSize="15"
            fontWeight="900"
            fill="#FFFFFF"
          >
            ₫
          </text>
          <path
            d="M9 7 L10 9.2 L12.2 10.2 L10 11.2 L9 13.4 L8 11.2 L5.8 10.2 L8 9.2 Z"
            fill="#FDE047"
          />
        </svg>
      </div>
    )
  }

  const shirtId = `dpShirt-${uid}`
  return (
    <div
      className={`${boxClass} relative flex items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-300/45 via-violet-400/35 to-cyan-400/40 border border-fuchsia-200/55 shadow-[0_8px_20px_-4px_rgba(192,132,252,0.55),inset_0_2px_2px_rgba(255,255,255,0.65)] shrink-0`}
    >
      <svg
        viewBox="0 0 40 40"
        className="w-7 h-7 drop-shadow-[0_4px_6px_rgba(59,7,100,0.45)]"
      >
        <defs>
          <linearGradient id={shirtId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F5D0FE" />
            <stop offset="55%" stopColor="#C084FC" />
            <stop offset="100%" stopColor="#38BDF8" />
          </linearGradient>
        </defs>
        <path
          d="M14 9 Q20 13.5 26 9 L35 14.5 L31.5 22 L27.5 19.5 L27.5 33.5 Q20 35 12.5 33.5 L12.5 19.5 L8.5 22 L5 14.5 Z"
          fill={`url(#${shirtId})`}
          stroke="#FFFFFF"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M15.5 13 Q20 16 24.5 13"
          stroke="#FFFFFF"
          strokeWidth="1.8"
          strokeLinecap="round"
          fill="none"
          opacity="0.85"
        />
        <path
          d="M32 6 L33 8.2 L35.2 9.2 L33 10.2 L32 12.4 L31 10.2 L28.8 9.2 L31 8.2 Z"
          fill="#67E8F9"
        />
      </svg>
    </div>
  )
}
