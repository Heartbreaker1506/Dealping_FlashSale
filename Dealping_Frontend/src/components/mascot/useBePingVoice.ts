import { useCallback, useEffect, useRef, useState } from "react"
import {
  PlaybackHandle,
  fetchTtsDataUrl,
  playTtsAudioDataUrl,
  unlockSharedAudioContext,
} from "../../services"

/**
 * Plays a subtle iOS-style mechanical wheel tick sound using shared Web Audio API.
 */
export function playWheelTick(): void {
  try {
    const ctx = unlockSharedAudioContext()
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

/**
 * Controls Bé Ping speech synthesis strictly via Backend TTS (POST /api/ai/tts).
 * Synchronously unlocks shared AudioContext on user gesture so mobile/iOS browsers never block playback
 * after async network fetches.
 */
export function useBePingVoice(): BePingVoiceState {
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [promptText, setPromptText] = useState(DEFAULT_PROMPT)
  const [subHint, setSubHint] = useState(DEFAULT_HINT)

  const audioBarsRef = useRef<number[]>(
    Array.from({ length: WAVEFORM_BAR_COUNT }, () => 0.12)
  )
  const endTimerRef = useRef<number | null>(null)
  const playbackRef = useRef<PlaybackHandle | null>(null)
  const speechSeqRef = useRef(0)
  const isSpeakingRef = useRef(false)

  useEffect(() => {
    isSpeakingRef.current = isSpeaking
  }, [isSpeaking])

  const resetBars = useCallback(() => {
    audioBarsRef.current = Array.from(
      { length: WAVEFORM_BAR_COUNT },
      () => 0.12
    )
  }, [])

  const clearEndTimer = useCallback(() => {
    if (endTimerRef.current !== null) {
      window.clearTimeout(endTimerRef.current)
      endTimerRef.current = null
    }
  }, [])

  const stopCurrentPlayback = useCallback(() => {
    resetBars()
    if (playbackRef.current) {
      playbackRef.current.stop()
      playbackRef.current = null
    }
  }, [resetBars])

  const stopSpeaking = useCallback(() => {
    speechSeqRef.current += 1
    clearEndTimer()
    stopCurrentPlayback()
    setIsSpeaking(false)
    setSubHint("Đã tắt tiếng • Chạm Bé Ping để nghe lại")
  }, [clearEndTimer, stopCurrentPlayback])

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
      stopCurrentPlayback()
      clearEndTimer()

      // Unlock shared AudioContext synchronously inside user click call stack
      unlockSharedAudioContext()

      const wordCount = trimmed.split(/\s+/).length
      const estimatedDuration = Math.max(2400, wordCount * 290)
      pulseAura(estimatedDuration)

      fetchTtsDataUrl(trimmed)
        .then(async (dataUrl) => {
          if (speechSeqRef.current !== currentSeq) return
          const handle = await playTtsAudioDataUrl(dataUrl, {
            barCount: WAVEFORM_BAR_COUNT,
            onStart: () => {
              if (speechSeqRef.current !== currentSeq) return
              clearEndTimer()
              setIsSpeaking(true)
            },
            onFrequencyFrame: (bars) => {
              if (speechSeqRef.current !== currentSeq) return
              audioBarsRef.current = bars
            },
            onEnd: () => {
              if (speechSeqRef.current !== currentSeq) return
              clearEndTimer()
              resetBars()
              playbackRef.current = null
              setIsSpeaking(false)
            },
          })
          if (speechSeqRef.current !== currentSeq) {
            handle.stop()
            return
          }
          playbackRef.current = handle
        })
        .catch(() => {
          if (speechSeqRef.current !== currentSeq) return
          clearEndTimer()
          resetBars()
          setIsSpeaking(false)
        })
    },
    [clearEndTimer, pulseAura, resetBars, stopCurrentPlayback]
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
    if (isSpeakingRef.current || playbackRef.current) {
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
      stopCurrentPlayback()
    }
  }, [clearEndTimer, stopCurrentPlayback])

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
