import { useCallback, useEffect, useRef, useState } from "react"

/**
 * Plays a subtle iOS-style mechanical wheel tick sound using Web Audio API.
 */
let sharedAudioCtx: AudioContext | null = null

export function playWheelTick(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx()
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume()
    }
    const now = sharedAudioCtx.currentTime
    const osc = sharedAudioCtx.createOscillator()
    const gain = sharedAudioCtx.createGain()
    osc.frequency.setValueAtTime(800, now)
    gain.gain.setValueAtTime(0.06, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02)
    osc.connect(gain)
    gain.connect(sharedAudioCtx.destination)
    osc.start(now)
    osc.stop(now + 0.02)
  } catch {
    // Ignore audio context restriction errors
  }
}

export interface BePingVoiceState {
  isSpeaking: boolean
  promptText: string
  subHint: string
  wordPulseBoostRef: React.MutableRefObject<number>
  speakWithLipSync: (
    speechText: string,
    displayPrompt?: string,
    subHintText?: string
  ) => void
  setPromptDisplay: (displayPrompt: string, subHintText?: string) => void
  triggerWelcomeSpeech: () => void
  pulseAura: (durationMs?: number) => void
}

const DEFAULT_PROMPT = '"Hôm nay bạn cần mua món gì?"'
const DEFAULT_HINT = "Chạm vào Bé Ping để nghe giọng nói & xem nhép miệng LED"

/**
 * Controls Bé Ping speech synthesis (vi-VN) synchronized with 60FPS visor LED lip-sync.
 */
export function useBePingVoice(): BePingVoiceState {
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [promptText, setPromptText] = useState(DEFAULT_PROMPT)
  const [subHint, setSubHint] = useState(DEFAULT_HINT)
  const wordPulseBoostRef = useRef(0)
  const endTimerRef = useRef<number | null>(null)

  const clearEndTimer = useCallback(() => {
    if (endTimerRef.current !== null) {
      window.clearTimeout(endTimerRef.current)
      endTimerRef.current = null
    }
  }, [])

  const pulseAura = useCallback(
    (durationMs = 2800) => {
      clearEndTimer()
      wordPulseBoostRef.current = 0.35
      setIsSpeaking(true)
      endTimerRef.current = window.setTimeout(() => {
        setIsSpeaking(false)
        endTimerRef.current = null
      }, durationMs)
    },
    [clearEndTimer]
  )

  const speakWithLipSync = useCallback(
    (speechText: string, displayPrompt?: string, subHintText?: string) => {
      if (displayPrompt) {
        setPromptText(
          displayPrompt.startsWith('"') ? displayPrompt : `"${displayPrompt}"`
        )
      }
      if (subHintText !== undefined) {
        setSubHint(subHintText)
      }

      const wordCount = speechText.trim().split(/\s+/).length
      const estimatedDuration = Math.max(2400, wordCount * 280)
      pulseAura(estimatedDuration)

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel()
          const utter = new SpeechSynthesisUtterance(speechText)
          utter.lang = "vi-VN"
          utter.rate = 1.05
          utter.onboundary = () => {
            wordPulseBoostRef.current = 0.45
          }
          utter.onend = () => {
            clearEndTimer()
            setIsSpeaking(false)
          }
          utter.onerror = () => {
            clearEndTimer()
            setIsSpeaking(false)
          }
          window.speechSynthesis.speak(utter)
        } catch {
          // Visual lip-sync continues via estimatedDuration fallback
        }
      }
    },
    [clearEndTimer, pulseAura]
  )

  const setPromptDisplay = useCallback(
    (displayPrompt: string, subHintText?: string) => {
      setPromptText(
        displayPrompt.startsWith('"') ? displayPrompt : `"${displayPrompt}"`
      )
      if (subHintText !== undefined) {
        setSubHint(subHintText)
      }
    },
    []
  )

  const triggerWelcomeSpeech = useCallback(() => {
    speakWithLipSync(
      "Hôm nay bạn cần mua món gì? Bạn có muốn DealPing lọc ra các shop năm sao giá tốt nhất cho bạn không?",
      "Hôm nay bạn cần mua món gì?",
      "Đang kích hoạt giọng nói AI & nhép miệng LED 60FPS"
    )
  }, [speakWithLipSync])

  useEffect(() => {
    const introTimer = window.setTimeout(() => {
      pulseAura(2600)
    }, 500)
    return () => {
      window.clearTimeout(introTimer)
      clearEndTimer()
    }
  }, [clearEndTimer, pulseAura])

  return {
    isSpeaking,
    promptText,
    subHint,
    wordPulseBoostRef,
    speakWithLipSync,
    setPromptDisplay,
    triggerWelcomeSpeech,
    pulseAura,
  }
}
