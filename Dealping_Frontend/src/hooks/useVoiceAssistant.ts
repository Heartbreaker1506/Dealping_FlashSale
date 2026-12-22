import { useCallback, useEffect, useRef, useState } from "react"
import type { AIRecommendedProduct } from "../components/modals/AIChatDrawer"
import {
  MediaPermissionGuide,
  buildMediaPermissionGuide,
  detectDevicePlatform,
  fetchWithLocalhostTimeout,
  getCandidateApiBases,
  requestMicrophoneAccess,
  trackingApiService,
  unlockSharedAudioContext,
} from "../services"

interface SpeechRecognitionAlternativeLike {
  transcript: string
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike
}

interface SpeechRecognitionEventLike {
  resultIndex: number
  results: {
    length: number
    [index: number]: SpeechRecognitionResultLike
  }
}

interface SpeechRecognitionErrorEventLike {
  error: string
  message?: string
}

interface SpeechRecognitionInstanceLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike

function getBrowserSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return win.SpeechRecognition || win.webkitSpeechRecognition || null
}

function getNativeSpeechBridge(): {
  isSpeechRecognitionAvailable?: () => boolean
  startSpeechRecognition?: (lang: string) => boolean
} | null {
  if (typeof window === "undefined") return null
  const bridge = (
    window as unknown as {
      DealPingNativeBridge?: {
        isSpeechRecognitionAvailable?: () => boolean
        startSpeechRecognition?: (lang: string) => boolean
      }
    }
  ).DealPingNativeBridge
  return bridge || null
}

const WAKE_PHRASE_PREFIX =
  /^(?:này\s+|ơi\s+|hey\s+|ok\s+|alo\s+)?(?:deal\s*ping|dealping|diu\s*ping|điu\s*ping|đeo\s*ping|đêu\s*ping|be\s*ping|bé\s*ping)\s*(?:ơi)?[\s,.:;!?-]*/i

export function extractVoiceCommand(rawText: string): {
  hadWakePhrase: boolean
  query: string
} {
  const trimmed = rawText.trim()
  const hadWakePhrase = WAKE_PHRASE_PREFIX.test(trimmed)
  const query = trimmed.replace(WAKE_PHRASE_PREFIX, "").trim()
  return { hadWakePhrase, query }
}

export function prepareReplyForTts(rawText: string, maxChars = 360): string {
  const clean = rawText
    .replace(/[*#_`~•→]/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (clean.length <= maxChars) return clean
  const slice = clean.slice(0, maxChars)
  const lastSentenceEnd = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? ")
  )
  return lastSentenceEnd > 120
    ? slice.slice(0, lastSentenceEnd + 1)
    : `${slice}...`
}

interface UseVoiceAssistantOptions {
  isSpeaking: boolean
  speakWithLipSync: (
    speechText: string,
    displayPrompt?: string,
    subHintText?: string
  ) => void
  setPromptDisplay: (displayPrompt: string, subHintText?: string) => void
  stopSpeaking: () => void
  initialWakeReply?: (replyText: string) => void
}

export function useVoiceAssistant({
  isSpeaking,
  speakWithLipSync,
  setPromptDisplay,
  stopSpeaking,
  initialWakeReply,
}: UseVoiceAssistantOptions) {
  const [isListening, setIsListening] = useState(false)
  const [wakeModeEnabled, setWakeModeEnabled] = useState(false)
  const [isProcessingVoice, setIsProcessingVoice] = useState(false)
  const [liveTranscript, setLiveTranscript] = useState("")
  const [lastQuery, setLastQuery] = useState("")
  const [lastReplyText, setLastReplyText] = useState("")
  const [lastProducts, setLastProducts] = useState<AIRecommendedProduct[]>([])
  const [lastChips, setLastChips] = useState<string[]>([])
  const [micPermissionGuide, setMicPermissionGuide] =
    useState<MediaPermissionGuide | null>(null)
  const [asrNotice, setAsrNotice] = useState<string | null>(null)

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null)
  const handlingQueryRef = useRef(false)
  const finalTranscriptRef = useRef("")
  const wakeModeRef = useRef(false)
  const wasSpeakingRef = useRef(false)
  const startListeningFnRef = useRef<
    ((opts?: { keepWakeMode?: boolean }) => Promise<void>) | null
  >(null)

  useEffect(() => {
    wakeModeRef.current = wakeModeEnabled
  }, [wakeModeEnabled])

  const stopListening = useCallback((disableWakeMode = true) => {
    if (disableWakeMode) {
      setWakeModeEnabled(false)
      wakeModeRef.current = false
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null
        recognitionRef.current.onerror = null
        recognitionRef.current.onend = null
        recognitionRef.current.stop()
      } catch {
        // Ignore stop noise
      }
      recognitionRef.current = null
    }
    setIsListening(false)
  }, [])

  const submitSpokenQuery = useCallback(
    async (rawSpoken: string) => {
      const cleanedRaw = rawSpoken.trim()
      if (!cleanedRaw || handlingQueryRef.current) return

      handlingQueryRef.current = true
      const { hadWakePhrase, query } = extractVoiceCommand(cleanedRaw)

      if (hadWakePhrase && !query) {
        const wakeAck =
          "Dạ, Bé Ping nghe đây! Bạn muốn tìm món đồ gì hay soi giá món nào nè?"
        setLastQuery(cleanedRaw)
        setLastReplyText(wakeAck)
        setLastProducts([])
        initialWakeReply?.(wakeAck)
        speakWithLipSync(
          wakeAck,
          "Dạ, Bé Ping nghe đây!",
          "Nói tên món đồ bạn muốn tìm hoặc bấm Mic để nói tiếp"
        )
        handlingQueryRef.current = false
        return
      }

      const finalQuestion = query || cleanedRaw
      setLastQuery(finalQuestion)
      setIsProcessingVoice(true)
      setAsrNotice(null)
      setPromptDisplay(
        `Đang tìm: "${finalQuestion}"`,
        "🧠 Bé Ping AI đang lọc deal 4.9–5.0⭐ & trả lời bằng giọng nói..."
      )

      let data: {
        reply?: string
        text?: string
        recommendedProducts?: AIRecommendedProduct[]
        suggestedChips?: string[]
      } | null = null
      let lastErr: unknown = null

      for (const base of getCandidateApiBases()) {
        try {
          const res = await fetchWithLocalhostTimeout(
            `${base}/api/ai/chat`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                message: finalQuestion,
                history: [],
                userId: trackingApiService.getUserId(),
              }),
            },
            base.includes("localhost")
          )
          if (!res.ok) {
            lastErr = new Error(`HTTP ${res.status}`)
            continue
          }
          const json = await res.json()
          if (json?.success) {
            data = json
            break
          }
        } catch (err) {
          lastErr = err
        }
      }

      setIsProcessingVoice(false)
      handlingQueryRef.current = false

      if (!data) {
        const errMsg = `Không kết nối được tới Bé Ping AI (${
          lastErr instanceof Error ? lastErr.message : "Mạng gián đoạn"
        }). Bạn thử bấm Mic nói lại nhé!`
        setAsrNotice(errMsg)
        speakWithLipSync(
          "Mạng hơi chập chờn một chút, bạn bấm Mic nói lại giúp Bé Ping nhé!",
          "Mạng gián đoạn — Thử nói lại nhé!"
        )
        return
      }

      const replyText =
        data.reply ||
        data.text ||
        "Bé Ping đã lọc các deal 4.9 đến 5.0 sao phù hợp cho bạn bên dưới rồi nhé!"
      const products = Array.isArray(data.recommendedProducts)
        ? data.recommendedProducts
        : []
      const chips = Array.isArray(data.suggestedChips)
        ? data.suggestedChips
        : []

      setLastReplyText(replyText)
      setLastProducts(products)
      setLastChips(chips)

      const ttsSpeech = prepareReplyForTts(replyText)
      const shortPrompt =
        finalQuestion.length > 42
          ? `${finalQuestion.slice(0, 42)}...`
          : finalQuestion

      speakWithLipSync(
        ttsSpeech,
        `Bé Ping trả lời: "${shortPrompt}"`,
        products.length > 0
          ? `Tìm thấy ${products.length} deal 4.9–5.0⭐ • Chạm Bé Ping để dừng`
          : "Đang phát giọng nói AI • Chạm Bé Ping để dừng"
      )
    },
    [initialWakeReply, setPromptDisplay, speakWithLipSync]
  )

  const startVoiceListening = useCallback(
    async (options: { keepWakeMode?: boolean } = {}) => {
      // Must unlock Web Audio synchronously on tap so mobile iOS/Android allows AI TTS reply after ASR finishes
      unlockSharedAudioContext()
      stopSpeaking()
      setMicPermissionGuide(null)
      setAsrNotice(null)

      if (options.keepWakeMode !== undefined) {
        setWakeModeEnabled(options.keepWakeMode)
        wakeModeRef.current = options.keepWakeMode
      }

      // Stop any prior recognition session before requesting microphone probe
      stopListening(false)

      const permGuide = await requestMicrophoneAccess()
      if (!permGuide.granted) {
        setMicPermissionGuide(permGuide)
        setWakeModeEnabled(false)
        wakeModeRef.current = false
        return
      }

      const SpeechRecognitionCtor = getBrowserSpeechRecognition()
      const nativeBridge = getNativeSpeechBridge()

      if (!SpeechRecognitionCtor) {
        if (nativeBridge?.isSpeechRecognitionAvailable?.() && nativeBridge.startSpeechRecognition) {
          setIsListening(true)
          setLiveTranscript("")
          setPromptDisplay(
            "🎙️ Đang nghe giọng nói tiếng Việt...",
            "Ví dụ: \"DealPing ơi, tìm áo thun nam dưới 200k\""
          )
          const win = window as unknown as {
            __onDealPingNativeSpeechResult?: (text: string) => void
          }
          win.__onDealPingNativeSpeechResult = (nativeText: string) => {
            setIsListening(false)
            if (nativeText && nativeText.trim()) {
              setLiveTranscript(nativeText.trim())
              void submitSpokenQuery(nativeText.trim())
            } else {
              setAsrNotice(
                "Chưa nhận được giọng nói tiếng Việt. Bấm nút Mic để nói lại nhé!"
              )
            }
          }
          nativeBridge.startSpeechRecognition("vi-VN")
          return
        }

        setAsrNotice(
          "Đã cấp quyền Micro, nhưng trình duyệt này chưa hỗ trợ SpeechRecognition vi-VN trực tiếp. Hãy dùng Chrome / Safari mới nhất hoặc bấm 'Hỏi Bé Ping AI' để nhập chữ."
        )
        setWakeModeEnabled(false)
        wakeModeRef.current = false
        return
      }

      try {
        const rec = new SpeechRecognitionCtor()
        rec.lang = "vi-VN"
        rec.interimResults = true
        rec.continuous = false
        rec.maxAlternatives = 1

        finalTranscriptRef.current = ""
        let gotFinalResult = false
        let hadFatalError = false

        rec.onresult = (event: SpeechRecognitionEventLike) => {
          let interim = ""
          let finalPart = ""
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i]
            const chunk = res[0]?.transcript || ""
            if (res.isFinal) {
              finalPart += chunk
            } else {
              interim += chunk
            }
          }
          if (finalPart) {
            finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalPart}`.trim()
            setLiveTranscript(finalTranscriptRef.current)
            if (!gotFinalResult) {
              gotFinalResult = true
              const textToSend = finalTranscriptRef.current
              stopListening(false)
              void submitSpokenQuery(textToSend)
            }
          } else if (interim) {
            const combined = `${finalTranscriptRef.current} ${interim}`.trim()
            setLiveTranscript(combined)
            setPromptDisplay(`🎙️ "${combined}"`, "Đang nghe tiếng Việt...")
          }
        }

        rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
          hadFatalError = true
          recognitionRef.current = null
          setIsListening(false)

          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            setMicPermissionGuide(
              buildMediaPermissionGuide("microphone", new Error("NotAllowedError"))
            )
            setWakeModeEnabled(false)
            wakeModeRef.current = false
            return
          }
          if (ev.error === "audio-capture") {
            setMicPermissionGuide(
              buildMediaPermissionGuide("microphone", new Error("NotFoundError"))
            )
            setWakeModeEnabled(false)
            wakeModeRef.current = false
            return
          }
          if (ev.error === "aborted") {
            return
          }
          if (ev.error === "no-speech") {
            setAsrNotice(
              "Chưa nghe rõ giọng nói. Bấm Mic và nói ví dụ: \"DealPing ơi, tìm áo thun nam dưới 200k\"."
            )
            return
          }
          setAsrNotice(`Nhận giọng nói tạm gián đoạn (${ev.error}). Bấm Mic để thử lại!`)
        }

        rec.onend = () => {
          recognitionRef.current = null
          setIsListening(false)
          if (
            !hadFatalError &&
            !gotFinalResult &&
            finalTranscriptRef.current.trim().length > 0
          ) {
            gotFinalResult = true
            void submitSpokenQuery(finalTranscriptRef.current.trim())
          }
        }

        recognitionRef.current = rec
        setIsListening(true)
        setLiveTranscript("")
        setPromptDisplay(
          "🎙️ Bé Ping đang nghe bạn nói...",
          "Nói thử: \"DealPing ơi, tìm áo thun nam dưới 200k\""
        )
        rec.start()
      } catch (err) {
        setIsListening(false)
        setWakeModeEnabled(false)
        wakeModeRef.current = false
        setMicPermissionGuide(buildMediaPermissionGuide("microphone", err))
      }
    },
    [setPromptDisplay, stopListening, stopSpeaking, submitSpokenQuery]
  )

  const clearVoiceResult = useCallback(() => {
    setLastReplyText("")
    setLastProducts([])
    setLastChips([])
    setLastQuery("")
    setLiveTranscript("")
  }, [])

  useEffect(() => {
    startListeningFnRef.current = startVoiceListening
  }, [startVoiceListening])

  // In continuous hands-free mode (Chrome/Android), resume listening smoothly after Bé Ping finishes speaking
  useEffect(() => {
    const wasSpeaking = wasSpeakingRef.current
    wasSpeakingRef.current = isSpeaking
    if (
      wasSpeaking &&
      !isSpeaking &&
      wakeModeRef.current &&
      !isListening &&
      !isProcessingVoice &&
      !micPermissionGuide &&
      detectDevicePlatform() !== "ios-safari"
    ) {
      const timer = window.setTimeout(() => {
        if (wakeModeRef.current && !isListening && !handlingQueryRef.current) {
          void startListeningFnRef.current?.({ keepWakeMode: true })
        }
      }, 450)
      return () => window.clearTimeout(timer)
    }
  }, [isSpeaking, isListening, isProcessingVoice, micPermissionGuide])

  useEffect(() => {
    return () => {
      stopListening(true)
    }
  }, [stopListening])

  return {
    isListening,
    wakeModeEnabled,
    isProcessingVoice,
    liveTranscript,
    lastQuery,
    lastReplyText,
    lastProducts,
    lastChips,
    micPermissionGuide,
    asrNotice,
    setMicPermissionGuide,
    setAsrNotice,
    startVoiceListening,
    stopListening,
    submitSpokenQuery,
    clearVoiceResult,
  }
}
