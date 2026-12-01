import { useCallback, useEffect, useRef, useState } from "react"
import { API_URL } from "../../constants"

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
const RENDER_API_URL = "https://api-dealping-be-flashsale.onrender.com"

/**
 * Controls Bé Ping speech synthesis synchronized with 60FPS visor LED lip-sync.
 * Uses Backend Edge-TTS (vi-VN-HoaiMyNeural via POST /api/ai/tts) as primary voice engine
 * so mobile & desktop browsers always speak clearly, with Web Speech API as fallback.
 */
export function useBePingVoice(): BePingVoiceState {
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [promptText, setPromptText] = useState(DEFAULT_PROMPT)
  const [subHint, setSubHint] = useState(DEFAULT_HINT)
  const wordPulseBoostRef = useRef(0)
  const endTimerRef = useRef<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const pulseIntervalRef = useRef<number | null>(null)
  const speechSeqRef = useRef(0)

  const clearEndTimer = useCallback(() => {
    if (endTimerRef.current !== null) {
      window.clearTimeout(endTimerRef.current)
      endTimerRef.current = null
    }
  }, [])

  const stopCurrentAudio = useCallback(() => {
    if (pulseIntervalRef.current !== null) {
      window.clearInterval(pulseIntervalRef.current)
      pulseIntervalRef.current = null
    }
    if (audioRef.current) {
      try {
        audioRef.current.pause()
        audioRef.current.src = ""
      } catch {}
      audioRef.current = null
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {}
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

  const fallbackBrowserTTS = useCallback(
    (speechText: string, estimatedDuration: number) => {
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

      const trimmed = speechText.trim()
      if (!trimmed) return

      const currentSeq = ++speechSeqRef.current
      stopCurrentAudio()

      const wordCount = trimmed.split(/\s+/).length
      const estimatedDuration = Math.max(2400, wordCount * 280)
      pulseAura(estimatedDuration)

      const baseUrl = API_URL.replace(/\/$/, "")
      const candidateUrls = baseUrl.includes("localhost")
        ? [baseUrl, RENDER_API_URL]
        : [baseUrl]

      const fetchTtsDataUrl = async (): Promise<string> => {
        for (const candidate of candidateUrls) {
          const controller = new AbortController()
          const timer = window.setTimeout(
            () => controller.abort(),
            candidate.includes("localhost") ? 2500 : 12000
          )
          try {
            const res = await fetch(`${candidate}/api/ai/tts`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                text: trimmed,
                voice: "vi-VN-HoaiMyNeural",
              }),
              signal: controller.signal,
            })
            if (!res.ok) continue
            const json = await res.json()
            const url =
              json?.dataUrl ||
              json?.data?.dataUrl ||
              (json?.audioBase64
                ? `data:audio/mpeg;base64,${json.audioBase64}`
                : null)
            if (url) return url
          } catch {
            // Try next candidate backend
          } finally {
            window.clearTimeout(timer)
          }
        }
        throw new Error("TTS unavailable")
      }

      fetchTtsDataUrl()
        .then((dataUrl) => {
          if (speechSeqRef.current !== currentSeq) return

          const audio = new Audio(dataUrl)
          audioRef.current = audio

          audio.onplay = () => {
            clearEndTimer()
            setIsSpeaking(true)
            wordPulseBoostRef.current = 0.45
            if (pulseIntervalRef.current !== null) {
              window.clearInterval(pulseIntervalRef.current)
            }
            pulseIntervalRef.current = window.setInterval(() => {
              wordPulseBoostRef.current = 0.28 + Math.random() * 0.25
            }, 180)
          }

          audio.onended = () => {
            clearEndTimer()
            if (pulseIntervalRef.current !== null) {
              window.clearInterval(pulseIntervalRef.current)
              pulseIntervalRef.current = null
            }
            setIsSpeaking(false)
            audioRef.current = null
          }

          audio.onerror = () => {
            clearEndTimer()
            if (pulseIntervalRef.current !== null) {
              window.clearInterval(pulseIntervalRef.current)
              pulseIntervalRef.current = null
            }
            setIsSpeaking(false)
            audioRef.current = null
          }

          return audio.play().catch(() => {
            fallbackBrowserTTS(trimmed, estimatedDuration)
          })
        })
        .catch(() => {
          if (speechSeqRef.current !== currentSeq) return
          fallbackBrowserTTS(trimmed, estimatedDuration)
        })
    },
    [clearEndTimer, fallbackBrowserTTS, pulseAura, stopCurrentAudio]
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
      stopCurrentAudio()
    }
  }, [clearEndTimer, pulseAura, stopCurrentAudio])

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
