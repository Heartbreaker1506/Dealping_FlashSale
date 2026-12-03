import { useCallback, useEffect, useRef, useState } from "react"
import { API_URL } from "../../constants"

/**
 * Plays a subtle iOS-style mechanical wheel tick sound using Web Audio API.
 */
let sharedAudioCtx: AudioContext | null = null

function getOrCreateAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return null
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx()
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume()
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

export function playWheelTick(): void {
  try {
    const ctx = getOrCreateAudioContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.setValueAtTime(800, now)
    gain.gain.setValueAtTime(0.06, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.02)
  } catch {
    // Ignore audio context restriction errors
  }
}

export const WAVEFORM_BAR_COUNT = 17

export interface BePingVoiceState {
  isSpeaking: boolean
  promptText: string
  subHint: string
  audioBarsRef: React.MutableRefObject<number[]>
  speakWithLipSync: (
    speechText: string,
    displayPrompt?: string,
    subHintText?: string
  ) => void
  setPromptDisplay: (displayPrompt: string, subHintText?: string) => void
  triggerWelcomeSpeech: () => void
  stopSpeaking: () => void
  pulseAura: (durationMs?: number) => void
}

const DEFAULT_PROMPT = '"Hôm nay bạn cần mua món gì?"'
const DEFAULT_HINT = "Chạm vào Bé Ping để nghe giọng AI & trò chuyện"
const RENDER_API_URL = "https://api-dealping-be-flashsale.onrender.com"

// Memory cache so repeating common prompts speaks immediately with zero re-fetch latency
const ttsCache = new Map<string, string>()

/**
 * Controls Bé Ping speech synthesis strictly via Backend Edge-TTS (POST /api/ai/tts, vi-VN-HoaiMyNeural).
 * Window.speechSynthesis is intentionally removed so Vietnamese text never falls back to English-accent speech.
 * Provides real-time Web Audio AnalyserNode frequency levels in `audioBarsRef` for the Cyan-Violet waveform.
 */
export function useBePingVoice(): BePingVoiceState {
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [promptText, setPromptText] = useState(DEFAULT_PROMPT)
  const [subHint, setSubHint] = useState(DEFAULT_HINT)

  const audioBarsRef = useRef<number[]>(
    Array.from({ length: WAVEFORM_BAR_COUNT }, () => 0.12)
  )
  const endTimerRef = useRef<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const analyserRafRef = useRef<number | null>(null)
  const speechSeqRef = useRef(0)
  const isSpeakingRef = useRef(false)

  useEffect(() => {
    isSpeakingRef.current = isSpeaking
  }, [isSpeaking])

  const clearEndTimer = useCallback(() => {
    if (endTimerRef.current !== null) {
      window.clearTimeout(endTimerRef.current)
      endTimerRef.current = null
    }
  }, [])

  const stopWaveformLoop = useCallback(() => {
    if (analyserRafRef.current !== null) {
      window.cancelAnimationFrame(analyserRafRef.current)
      analyserRafRef.current = null
    }
    audioBarsRef.current = Array.from(
      { length: WAVEFORM_BAR_COUNT },
      () => 0.12
    )
  }, [])

  const stopCurrentAudio = useCallback(() => {
    stopWaveformLoop()
    if (audioRef.current) {
      try {
        audioRef.current.onplay = null
        audioRef.current.onended = null
        audioRef.current.onerror = null
        audioRef.current.pause()
        audioRef.current.currentTime = 0
        audioRef.current.src = ""
      } catch {}
      audioRef.current = null
    }
  }, [stopWaveformLoop])

  const stopSpeaking = useCallback(() => {
    speechSeqRef.current += 1
    clearEndTimer()
    stopCurrentAudio()
    setIsSpeaking(false)
    setSubHint("Đã tắt tiếng • Chạm Bé Ping để nghe lại")
  }, [clearEndTimer, stopCurrentAudio])

  const pulseAura = useCallback(
    (durationMs = 2400) => {
      clearEndTimer()
      setIsSpeaking(true)
      endTimerRef.current = window.setTimeout(() => {
        setIsSpeaking(false)
        endTimerRef.current = null
      }, durationMs)
    },
    [clearEndTimer]
  )

  const startAnalyserLoop = useCallback(
    (audio: HTMLAudioElement) => {
      stopWaveformLoop()
      let analyser: AnalyserNode | null = null
      let freqData: Uint8Array<ArrayBuffer> | null = null

      try {
        const ctx = getOrCreateAudioContext()
        if (ctx) {
          const source = ctx.createMediaElementSource(audio)
          analyser = ctx.createAnalyser()
          analyser.fftSize = 64
          analyser.smoothingTimeConstant = 0.72
          source.connect(analyser)
          analyser.connect(ctx.destination)
          freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
        }
      } catch {
        // Fallback smoothly to harmonic energy modulation if AudioContext cannot bind
        analyser = null
      }

      const tick = (now: number) => {
        if (audio.paused || audio.ended) return
        const t = now * 0.001

        if (analyser && freqData) {
          analyser.getByteFrequencyData(freqData)
          const nextBars: number[] = []
          const mid = Math.floor(WAVEFORM_BAR_COUNT / 2)
          for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
            // Symmetric spectrum energy peaking at center
            const distFromCenter = Math.abs(i - mid)
            const binIdx = Math.min(freqData.length - 1, distFromCenter + 1)
            const amp = freqData[binIdx] / 255
            nextBars.push(Math.max(0.14, Math.min(1, amp * 1.28)))
          }
          audioBarsRef.current = nextBars
        } else {
          const nextBars: number[] = []
          const mid = Math.floor(WAVEFORM_BAR_COUNT / 2)
          for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
            const distFromCenter = Math.abs(i - mid) / mid
            const envelope = 1 - distFromCenter * 0.55
            const wave =
              0.38 +
              0.32 * Math.sin(t * 14 + i * 0.7) +
              0.22 * Math.cos(t * 21 - i * 0.4)
            nextBars.push(Math.max(0.14, Math.min(1, wave * envelope)))
          }
          audioBarsRef.current = nextBars
        }

        analyserRafRef.current = window.requestAnimationFrame(tick)
      }

      analyserRafRef.current = window.requestAnimationFrame(tick)
    },
    [stopWaveformLoop]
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
      clearEndTimer()

      // Unlock shared AudioContext synchronously inside user gesture call stack
      getOrCreateAudioContext()

      const wordCount = trimmed.split(/\s+/).length
      const estimatedDuration = Math.max(2400, wordCount * 290)
      pulseAura(estimatedDuration)

      const baseUrl = API_URL.replace(/\/$/, "")
      const candidateUrls = baseUrl.includes("localhost")
        ? [baseUrl, RENDER_API_URL]
        : [baseUrl]

      const fetchTtsDataUrl = async (): Promise<string> => {
        const cached = ttsCache.get(trimmed)
        if (cached) return cached

        for (const candidate of candidateUrls) {
          const controller = new AbortController()
          const timer = window.setTimeout(
            () => controller.abort(),
            candidate.includes("localhost") ? 2500 : 15000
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
            if (url) {
              ttsCache.set(trimmed, url)
              return url
            }
          } catch {
            // Try next candidate backend
          } finally {
            window.clearTimeout(timer)
          }
        }
        throw new Error("Edge-TTS unavailable")
      }

      fetchTtsDataUrl()
        .then((dataUrl) => {
          if (speechSeqRef.current !== currentSeq) return

          const audio = new Audio(dataUrl)
          audio.crossOrigin = "anonymous"
          audioRef.current = audio

          audio.onplay = () => {
            clearEndTimer()
            setIsSpeaking(true)
            startAnalyserLoop(audio)
          }

          audio.onended = () => {
            clearEndTimer()
            stopWaveformLoop()
            setIsSpeaking(false)
            audioRef.current = null
          }

          audio.onerror = () => {
            clearEndTimer()
            stopWaveformLoop()
            setIsSpeaking(false)
            audioRef.current = null
          }

          return audio.play().catch(() => {
            // If autoplay blocked on first gestureless event, settle cleanly without robotic English fallback
            stopWaveformLoop()
            setIsSpeaking(false)
          })
        })
        .catch(() => {
          if (speechSeqRef.current !== currentSeq) return
          clearEndTimer()
          stopWaveformLoop()
          setIsSpeaking(false)
        })
    },
    [
      clearEndTimer,
      pulseAura,
      startAnalyserLoop,
      stopCurrentAudio,
      stopWaveformLoop,
    ]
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
    if (isSpeakingRef.current || audioRef.current) {
      stopSpeaking()
      return
    }
    speakWithLipSync(
      "Chào bạn! Hôm nay bạn cần tìm mua món gì? Bạn có muốn Bé Ping lọc các shop năm sao và soi giá 90 ngày giúp bạn không?",
      "Hôm nay bạn cần mua món gì?",
      "Đang phát giọng nói AI • Chạm lại Bé Ping để dừng"
    )
  }, [speakWithLipSync, stopSpeaking])

  useEffect(() => {
    return () => {
      clearEndTimer()
      stopCurrentAudio()
    }
  }, [clearEndTimer, stopCurrentAudio])

  return {
    isSpeaking,
    promptText,
    subHint,
    audioBarsRef,
    speakWithLipSync,
    setPromptDisplay,
    triggerWelcomeSpeech,
    stopSpeaking,
    pulseAura,
  }
}
