import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  Mic,
  MicOff,
  Search,
  Send,
  Shirt,
  ShoppingBag,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react"
import { SlotItemState } from "../../types"
import {
  MediaPermissionGuide,
  PlaybackHandle,
  buildMediaPermissionGuide,
  fetchTtsDataUrl,
  fetchWithLocalhostTimeout,
  getCandidateApiBases,
  getProxiedImageUrl,
  handleImageErrorWithProxy,
  openBuyLinkAndTrackCashback,
  playTtsAudioDataUrl,
  pricingService,
  requestMicrophoneAccess,
  trackingApiService,
  unlockSharedAudioContext,
} from "../../services"
import { extractVoiceCommand } from "../../hooks"
import { GlowingOrb3D } from "../ui"

export interface AIRecommendedProduct {
  itemId?: string
  shopId?: string
  platform?: string
  category?: string
  productName: string
  shopName?: string
  shopBadge?: string
  rating?: number
  price: number
  originalPrice?: number
  min90dPrice?: number
  median90dPrice?: number
  max90dPrice?: number
  sales?: number
  commissionRate?: number
  cashbackAmount?: number
  imageUrl?: string
  images?: string[]
  galleryUrls?: string[]
  productUrl?: string
  affiliateUrl?: string
}

interface AIChatDrawerProps {
  isOpen: boolean
  onClose: () => void
  slot1: SlotItemState
  slot2: SlotItemState
  slot3: SlotItemState
  activeSlotNum: number
  onInspectProduct?: (product: AIRecommendedProduct) => void
  onTryARProduct?: (product: AIRecommendedProduct) => void
}

interface ChatMessage {
  id: string
  role: "ai" | "user"
  text: string
  products?: AIRecommendedProduct[]
  chips?: string[]
  isError?: boolean
}

const STARTER_CHIPS = [
  "Tìm áo thun nam dưới 200k",
  "Tìm áo polo nam 4.9–5.0⭐",
  "Tìm áo khoác hoodie từ 200k - 500k",
  "Tìm quần jean nam form rộng dưới 500k",
]

/**
 * Parses inline markdown bold markers (`**...**`) into highlighted <strong> spans
 * and strips stray raw `*`, `#`, or backtick syntax so replies read cleanly.
 */
function renderCleanMessageText(rawText: string): React.ReactNode {
  const cleaned = rawText
    .replace(/```[\w]*\n?/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\*\*\*([^*\n]+)\*\*\*/g, "**$1**")

  const parts = cleaned.split(/(\*\*[^*\n]+\*\*)/g)
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-cyan-200">
          {part.slice(2, -2)}
        </strong>
      )
    }
    // Strip any leftover unmatched emphasis asterisks cleanly
    const plain = part
      .replace(/\*([^*\n]+)\*/g, "$1")
      .replace(/\*\*/g, "")
      .replace(/\*/g, "")
    return <React.Fragment key={idx}>{plain}</React.Fragment>
  })
}

export function AIChatDrawer({
  isOpen,
  onClose,
  slot1,
  slot2,
  slot3,
  activeSlotNum,
  onInspectProduct,
  onTryARProduct,
}: AIChatDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputValue, setInputValue] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null)
  const [isMicListening, setIsMicListening] = useState(false)
  const [micPermissionGuide, setMicPermissionGuide] =
    useState<MediaPermissionGuide | null>(null)
  const [micNotice, setMicNotice] = useState<string | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const playbackRef = useRef<PlaybackHandle | null>(null)
  const chatRecognitionRef = useRef<any>(null)
  const ttsSeqRef = useRef(0)

  const activeSlot =
    activeSlotNum === 2 ? slot2 : activeSlotNum === 3 ? slot3 : slot1

  const stopAudio = useCallback(() => {
    ttsSeqRef.current += 1
    if (playbackRef.current) {
      playbackRef.current.stop()
      playbackRef.current = null
    }
    setSpeakingMsgId(null)
  }, [])

  // Play real neural Vietnamese voice via shared pre-unlocked Web Audio + Backend POST /api/ai/tts
  const speakReplyWithEdgeTts = useCallback(
    async (msgId: string, rawText: string) => {
      const clean = rawText
        .replace(/[*#_`~•→]/g, " ")
        .replace(/[\u{1F300}-\u{1FAFF}]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
      if (!clean) return

      const shortened = clean.length > 260 ? `${clean.slice(0, 260)}...` : clean
      stopAudio()
      const currentSeq = ttsSeqRef.current
      unlockSharedAudioContext()
      setSpeakingMsgId(msgId)

      try {
        const dataUrl = await fetchTtsDataUrl(shortened)
        if (ttsSeqRef.current !== currentSeq) return
        const handle = await playTtsAudioDataUrl(dataUrl, {
          onEnd: () => {
            if (ttsSeqRef.current !== currentSeq) return
            playbackRef.current = null
            setSpeakingMsgId(null)
          },
        })
        if (ttsSeqRef.current !== currentSeq) {
          handle.stop()
          return
        }
        playbackRef.current = handle
      } catch {
        if (ttsSeqRef.current === currentSeq) {
          setSpeakingMsgId(null)
        }
      }
    },
    [stopAudio]
  )

  // Initialize greeting once on open
  useEffect(() => {
    if (!isOpen) {
      stopAudio()
      return
    }
    if (messages.length === 0) {
      const slotHint = activeSlot.productName
        ? ` Hiện tại Slot 0${activeSlotNum} đang theo dõi "${activeSlot.productName}".`
        : ""
      setMessages([
        {
          id: "welcome",
          role: "ai",
          text: `Chào bạn! Mình là Bé Ping AI 🧠. Hãy hỏi mình tìm deal Shopee/TikTok/Lazada uy tín (shop 4.9–5.0⭐, giá đáy 90 ngày, hoàn tiền cao) để soi giá hoặc ướm thử 3D AR nhé!${slotHint}`,
          chips: STARTER_CHIPS,
        },
      ])
    }
  }, [
    isOpen,
    messages.length,
    activeSlot.productName,
    activeSlotNum,
    stopAudio,
  ])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, isLoading])

  useEffect(() => {
    return () => {
      stopAudio()
      try {
        chatRecognitionRef.current?.stop?.()
      } catch {}
    }
  }, [stopAudio])

  const sendMessageToAI = useCallback(async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim()
    if (!trimmed || isLoading) return
    unlockSharedAudioContext()

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      text: trimmed,
    }

    const conversationHistory = messages
      .filter((m) => m.id !== "welcome" && !m.isError)
      .slice(-8)
      .map((m) => ({
        role: m.role === "user" ? "user" : "assistant",
        content: m.text,
      }))

    setMessages((prev) => [...prev, userMsg])
    setInputValue("")
    setIsLoading(true)

    let data: any = null
    let lastErr: unknown = null

    for (const base of getCandidateApiBases()) {
      try {
        const res = await fetchWithLocalhostTimeout(
          `${base}/api/ai/chat`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: trimmed,
              history: conversationHistory,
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

    if (data) {
      const replyText: string =
        data.reply || data.text || "Mình đã lọc giúp bạn các deal phù hợp bên dưới."
      const aiMsgId = `ai-${Date.now()}`
      const products: AIRecommendedProduct[] = Array.isArray(
        data.recommendedProducts
      )
        ? data.recommendedProducts
        : []
      const chips: string[] =
        Array.isArray(data.suggestedChips) && data.suggestedChips.length > 0
          ? data.suggestedChips
          : STARTER_CHIPS

      const aiMsg: ChatMessage = {
        id: aiMsgId,
        role: "ai",
        text: replyText,
        products,
        chips,
      }

      setMessages((prev) => [...prev, aiMsg])
      setIsLoading(false)

      if (voiceEnabled) {
        void speakReplyWithEdgeTts(aiMsgId, replyText)
      }
      return
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `err-${Date.now()}`,
        role: "ai",
        isError: true,
        text: `Không kết nối được tới Bé Ping AI (${
          lastErr instanceof Error ? lastErr.message : "Mạng gián đoạn"
        }). Vui lòng thử gửi lại sau ít giây nhé!`,
        chips: STARTER_CHIPS,
      },
    ])
    setIsLoading(false)
  }, [isLoading, messages, speakReplyWithEdgeTts, voiceEnabled])

  const stopChatMic = useCallback(() => {
    if (chatRecognitionRef.current) {
      try {
        chatRecognitionRef.current.stop()
      } catch {}
      chatRecognitionRef.current = null
    }
    setIsMicListening(false)
  }, [])

  const handleToggleChatMic = async () => {
    unlockSharedAudioContext()
    setMicPermissionGuide(null)
    setMicNotice(null)

    if (isMicListening) {
      stopChatMic()
      return
    }

    stopAudio()
    const perm = await requestMicrophoneAccess()
    if (!perm.granted) {
      setMicPermissionGuide(perm)
      return
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => any
      webkitSpeechRecognition?: new () => any
      DealPingNativeBridge?: {
        isSpeechRecognitionAvailable?: () => boolean
        startSpeechRecognition?: (lang: string) => boolean
      }
      __onDealPingNativeSpeechResult?: (text: string) => void
    }
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition

    if (!SpeechRec) {
      if (
        win.DealPingNativeBridge?.isSpeechRecognitionAvailable?.() &&
        win.DealPingNativeBridge.startSpeechRecognition
      ) {
        setIsMicListening(true)
        win.__onDealPingNativeSpeechResult = (spoken: string) => {
          setIsMicListening(false)
          const { query } = extractVoiceCommand(spoken || "")
          const msgToSend = query || (spoken || "").trim()
          if (msgToSend) {
            void sendMessageToAI(msgToSend)
          }
        }
        win.DealPingNativeBridge.startSpeechRecognition("vi-VN")
        return
      }
      setMicNotice(
        "Trình duyệt này chưa hỗ trợ SpeechRecognition vi-VN. Hãy dùng Chrome/Safari mới nhất hoặc gõ trực tiếp bên dưới."
      )
      return
    }

    try {
      const rec = new SpeechRec()
      rec.lang = "vi-VN"
      rec.interimResults = true
      rec.continuous = false
      rec.maxAlternatives = 1

      let finalSpoken = ""
      let submitted = false

      rec.onresult = (ev: any) => {
        let interim = ""
        let fin = ""
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const t = ev.results[i][0]?.transcript || ""
          if (ev.results[i].isFinal) fin += t
          else interim += t
        }
        if (fin) {
          finalSpoken = `${finalSpoken} ${fin}`.trim()
          setInputValue(finalSpoken)
          if (!submitted) {
            submitted = true
            stopChatMic()
            const { query } = extractVoiceCommand(finalSpoken)
            void sendMessageToAI(query || finalSpoken)
          }
        } else if (interim) {
          setInputValue(`${finalSpoken} ${interim}`.trim())
        }
      }

      rec.onerror = (ev: any) => {
        chatRecognitionRef.current = null
        setIsMicListening(false)
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setMicPermissionGuide(
            buildMediaPermissionGuide("microphone", new Error("NotAllowedError"))
          )
        } else if (ev.error !== "aborted") {
          setMicNotice("Chưa nghe rõ giọng nói. Bấm Mic để thử lại nhé!")
        }
      }

      rec.onend = () => {
        chatRecognitionRef.current = null
        setIsMicListening(false)
        if (!submitted && finalSpoken.trim()) {
          submitted = true
          const { query } = extractVoiceCommand(finalSpoken.trim())
          void sendMessageToAI(query || finalSpoken.trim())
        }
      }

      chatRecognitionRef.current = rec
      setIsMicListening(true)
      rec.start()
    } catch (err) {
      setIsMicListening(false)
      setMicPermissionGuide(buildMediaPermissionGuide("microphone", err))
    }
  }

  if (!isOpen) return null

  const latestChips =
    [...messages].reverse().find((m) => m.chips && m.chips.length > 0)?.chips ||
    STARTER_CHIPS

  return (
    <div
      data-dark-surface="true"
      className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center bg-black/75 backdrop-blur-md animate-fade-in sm:p-4"
    >
      <div className="w-full sm:max-w-lg h-[88dvh] sm:h-[82dvh] bg-[#070B16]/95 border-t sm:border border-cyan-400/35 rounded-t-[28px] sm:rounded-[28px] shadow-[0_-10px_50px_rgba(6,182,212,0.28)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between bg-gradient-to-r from-cyan-500/15 via-[#070B16] to-violet-500/15 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <GlowingOrb3D size="sm" />
            <div className="min-w-0">
              <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                <span>Bé Ping AI</span>
                <span className="text-[9px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full">
                  Gemini Live
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Tư vấn săn sale 90 ngày • Lọc shop 4.9–5.0⭐ • Thử AR
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setVoiceEnabled((prev) => {
                  const next = !prev
                  if (!next) stopAudio()
                  return next
                })
              }}
              title={voiceEnabled ? "Tắt giọng đọc AI" : "Bật giọng đọc AI"}
              className={`w-8 h-8 rounded-full border flex items-center justify-center transition cursor-pointer ${
                voiceEnabled
                  ? "bg-cyan-500/20 border-cyan-400/40 text-cyan-300"
                  : "bg-white/5 border-white/15 text-slate-400"
              }`}
            >
              {voiceEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chat Bé Ping"
              className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-slate-300 flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  msg.role === "user"
                    ? "bg-gradient-to-br from-cyan-500 to-violet-600 text-white rounded-br-sm font-medium shadow-md"
                    : msg.isError
                      ? "bg-rose-500/15 border border-rose-400/35 text-rose-200 rounded-bl-sm"
                      : "bg-white/[0.07] border border-white/10 text-slate-100 rounded-bl-sm"
                }`}
              >
                <p className="whitespace-pre-line">
                  {renderCleanMessageText(msg.text)}
                </p>

                {msg.role === "ai" && !msg.isError && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (speakingMsgId === msg.id) {
                          stopAudio()
                        } else {
                          void speakReplyWithEdgeTts(msg.id, msg.text)
                        }
                      }}
                      className="text-[10px] font-semibold text-cyan-300 hover:text-cyan-200 flex items-center gap-1 cursor-pointer"
                    >
                      {speakingMsgId === msg.id ? (
                        <VolumeX className="w-3 h-3 text-rose-300" />
                      ) : (
                        <Volume2 className="w-3 h-3" />
                      )}
                      <span>
                        {speakingMsgId === msg.id ? "Dừng đọc" : "Nghe giọng Bé Ping"}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Recommended Product Cards from Gemini Backend */}
              {msg.products && msg.products.length > 0 && (
                <div className="mt-2.5 w-full space-y-2.5">
                  {msg.products.map((prod, idx) => {
                    const buyUrl = prod.affiliateUrl || prod.productUrl || ""
                    const min90d = prod.min90dPrice || 0
                    const isGoodDeal = min90d > 0 && prod.price <= min90d * 1.1
                    const proxiedImg = prod.imageUrl
                      ? getProxiedImageUrl(prod.imageUrl)
                      : ""

                    return (
                      <div
                        key={prod.itemId || `${msg.id}-p-${idx}`}
                        className="p-3 rounded-2xl bg-slate-900/90 border border-cyan-400/25 shadow-lg space-y-2.5"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-16 h-16 rounded-xl bg-slate-800 border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                            {proxiedImg ? (
                              <img
                                src={proxiedImg}
                                alt={prod.productName}
                                className="w-full h-full object-cover"
                                onError={(e) =>
                                  handleImageErrorWithProxy(
                                    e.currentTarget,
                                    prod.imageUrl
                                  )
                                }
                              />
                            ) : (
                              <ShoppingBag className="w-6 h-6 text-slate-400" />
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              {prod.shopBadge && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/35 text-[9px] font-bold text-amber-300">
                                  {prod.shopBadge}
                                </span>
                              )}
                              {isGoodDeal && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/35 text-[9px] font-bold text-emerald-300">
                                  Sát đáy 90 ngày
                                </span>
                              )}
                            </div>

                            <h4 className="text-xs font-bold text-white line-clamp-2 leading-snug">
                              {prod.productName}
                            </h4>

                            {(prod.shopName || (prod.sales && prod.sales > 0)) && (
                              <p className="text-[10px] text-slate-400 truncate mt-0.5">
                                {prod.shopName || ""}
                                {prod.shopName && prod.sales && prod.sales > 0 ? " • " : ""}
                                {prod.sales && prod.sales > 0
                                  ? `Đã bán ${prod.sales >= 1000 ? `${(prod.sales / 1000).toFixed(1)}k` : prod.sales}`
                                  : ""}
                              </p>
                            )}

                            <div className="mt-1 flex flex-wrap items-baseline gap-2">
                              <span className="text-sm font-black text-emerald-400">
                                {pricingService.formatVND(prod.price)}
                              </span>
                              {min90d > 0 && (
                                <span className="text-[10px] text-slate-400">
                                  Đáy 90d: {pricingService.formatVND(min90d)}
                                </span>
                              )}
                              {prod.cashbackAmount && prod.cashbackAmount > 0 && (
                                <span className="text-[10px] font-bold text-cyan-300">
                                  +Hoàn {pricingService.formatVND(prod.cashbackAmount)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Action Trio: Soi Giá / Thử AR / Mua Hoàn Tiền */}
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectProduct?.(prod)}
                            className="py-1.5 px-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer"
                          >
                            <Search className="w-3 h-3" />
                            <span>Soi Giá</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onTryARProduct?.(prod)}
                            className="py-1.5 px-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer"
                          >
                            <Shirt className="w-3 h-3" />
                            <span>Thử AR</span>
                          </button>

                          <button
                            type="button"
                            disabled={!buyUrl}
                            onClick={() => {
                              if (buyUrl) {
                                void openBuyLinkAndTrackCashback({
                                  buyUrl,
                                  productName: prod.productName,
                                  cashbackAmount: prod.cashbackAmount,
                                  userId: trackingApiService.getUserId(),
                                })
                              }
                            }}
                            className="py-1.5 px-2 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/45 text-emerald-200 font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer disabled:opacity-40"
                          >
                            <ShoppingBag className="w-3 h-3" />
                            <span>Hoàn Tiền</span>
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ))}

          {isLoading && (
            <div className="flex items-start">
              <div className="bg-white/[0.06] border border-white/10 rounded-2xl rounded-bl-sm px-4 py-2.5 flex items-center gap-2 text-xs text-cyan-200">
                <Sparkles className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                <span>Bé Ping AI đang quét deal 4.9–5.0⭐...</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Dynamic Suggested Chips + Mic Permission Guide + Input Bar */}
        <div className="p-3 bg-[#050812] border-t border-white/10 space-y-2.5 shrink-0">
          {micPermissionGuide && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/40 text-[11px] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-amber-300">
                  ⚠️ {micPermissionGuide.title}
                </span>
                <button
                  type="button"
                  onClick={() => setMicPermissionGuide(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <p className="text-slate-200 leading-snug">
                {micPermissionGuide.message}
              </p>
              <ul className="list-disc pl-4 text-cyan-100/90 space-y-0.5 text-[10px]">
                {micPermissionGuide.steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          {micNotice && !micPermissionGuide && (
            <p className="text-[10.5px] text-amber-300 px-1">{micNotice}</p>
          )}

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {latestChips.map((chip, idx) => (
              <button
                key={`${idx}-${chip}`}
                type="button"
                disabled={isLoading}
                onClick={() => void sendMessageToAI(chip)}
                className="shrink-0 text-[11px] font-semibold px-3 py-1.5 rounded-full bg-white/5 hover:bg-cyan-500/20 border border-white/15 hover:border-cyan-400/45 text-slate-200 hover:text-cyan-200 active:scale-95 transition cursor-pointer disabled:opacity-50"
              >
                {chip.replace(/[*#`]/g, "")}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void sendMessageToAI(inputValue)
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void handleToggleChatMic()}
              title="Nói tiếng Việt với Bé Ping (SpeechRecognition vi-VN)"
              aria-label="Nói bằng Micro"
              className={`p-2.5 rounded-xl border font-bold transition cursor-pointer disabled:opacity-45 shrink-0 ${
                isMicListening
                  ? "bg-rose-500 border-rose-300 text-white animate-pulse shadow-lg shadow-rose-500/40"
                  : "bg-white/10 hover:bg-cyan-500/20 border-white/15 text-cyan-200"
              }`}
            >
              {isMicListening ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={
                isMicListening
                  ? "🎙️ Đang nghe bạn nói tiếng Việt..."
                  : "Hỏi Bé Ping hoặc bấm Mic nói..."
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-xs text-white placeholder:text-slate-500 outline-none focus:border-cyan-400 transition"
            />
            <button
              type="submit"
              disabled={!inputValue.trim() || isLoading}
              aria-label="Gửi tin nhắn cho Bé Ping AI"
              className="p-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-violet-500 text-slate-950 font-black shadow-lg active:scale-95 transition disabled:opacity-45 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
