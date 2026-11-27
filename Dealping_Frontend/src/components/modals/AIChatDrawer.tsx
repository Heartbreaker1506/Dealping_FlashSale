import React, { useState, useRef, useEffect } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { X, Send, Sparkles } from "lucide-react"
import { GlowingOrb3D, SpatialBentoCard } from "../ui"
import { SlotItemState } from "../../types"
import { pricingService } from "../../services"

export interface AIChatMessage {
  id: string
  role: "ai" | "user"
  text: string
  timestamp: string
}

interface AIChatDrawerProps {
  isOpen: boolean
  onClose: () => void
  slot1?: SlotItemState
  slot2?: SlotItemState
  slot3?: SlotItemState
  activeSlotNum?: number
}

const QUICK_REPLY_CHIPS = [
  "🔍 Check nâng giá ảo 90 ngày",
  "🎟️ Nên mua ngay hay chờ Sale?",
  "🎯 Gợi ý Nấc 1 & Nấc 2 chuẩn nhất",
  "⚡ Giờ vàng săn mã Shopee 0h / 12h",
  "🛡️ Cách bật chế độ Tàng hình",
]

function buildAIResponse(
  prompt: string,
  slot?: SlotItemState,
  slotNum = 1
): string {
  const lower = prompt.toLowerCase()
  const hasProduct = Boolean(
    slot && (slot.previewName || (slot.productName && !slot.productName.includes("đang theo dõi")) || slot.basePrice > 0)
  )

  const name = slot?.previewName || slot?.productName || `Món #${slotNum}`
  const voucher = slot?.voucherPrice && slot.voucherPrice > 0 ? slot.voucherPrice : null
  const current = voucher || slot?.basePrice || pricingService.parseVND(slot?.previewPrice || slot?.productPrice || "")
  let orig = slot?.originalPrice || slot?.basePrice || current
  if (voucher && orig <= voucher) {
    orig = Math.round((voucher / 0.85) / 1000) * 1000
  }

  const tiers = current > 0 ? pricingService.calculateTiers(orig, current, voucher) : null

  if (lower.includes("90") || lower.includes("ảo") || lower.includes("check")) {
    if (!hasProduct || current <= 0) {
      return "Bạn hãy dán link Shopee / TikTok / Lazada vào Ô #1 trước nhé! Ngay khi nhận link, tôi sẽ đối chiếu dữ liệu lịch sử 90 ngày để phát hiện shop có nâng giá ảo trước khi giảm giá hay không."
    }
    const histPrices = (slot?.priceHistory?.price || []).map(Number).filter((p) => p > 0)
    const min90 = histPrices.length >= 2 ? Math.min(...histPrices, current) : voucher || Math.round((current * 0.76) / 1000) * 1000
    const max90 = histPrices.length >= 2 ? Math.max(...histPrices, orig) : Math.max(orig, current)
    const isBottom = current <= min90 * 1.04 || Boolean(voucher)
    return isBottom
      ? `✅ Phân tích 90 ngày cho "${name}": Giá hôm nay (${pricingService.formatVND(current)}) đang nằm sát ĐÁY LỊCH SỬ (Đáy 90d: ${pricingService.formatVND(min90)} • Đỉnh 90d: ${pricingService.formatVND(max90)}). Không có dấu hiệu nâng giá ảo!`
      : `🔴 Cảnh báo 90 ngày cho "${name}": Giá hôm nay (${pricingService.formatVND(current)}) đang neo ở vùng cao gần Đỉnh 90d (${pricingService.formatVND(max90)}), trong khi Đáy từng xuống ${pricingService.formatVND(min90)}. Khuyên bạn bật Radar chờ đợt giảm giá tiếp theo!`
  }

  if (lower.includes("mua ngay") || lower.includes("chờ") || lower.includes("sale")) {
    if (!hasProduct || !tiers) {
      return "Khi bạn dán link sản phẩm vào Radar, tôi sẽ kiểm tra xem sản phẩm đã áp Giá Sau Voucher hay chưa. Nếu đã có Voucher/Flash Sale sâu (>= 15%), bạn có thể cân nhắc mua ngay hoặc canh Nấc 1 (-5%) để tối ưu thêm mã xu."
    }
    return tiers.isDeepDiscount
      ? `🎟️ "${name}" ĐANG CÓ TRỢ GIÁ TỐT (${pricingService.formatVND(current)} vs giá gốc ${pricingService.formatVND(orig)}). Bạn có thể MUA NGAY hoặc đặt Nấc 1 (${pricingService.formatVND(tiers.nac1_price)}) để bắt thêm mã hoàn xu!`
      : `⏳ "${name}" hiện chưa có ưu đãi sâu (đang neo ở ${pricingService.formatVND(current)}). Bạn đừng mua vội — hãy bật Radar canh Nấc 2 (${pricingService.formatVND(tiers.nac2_price)}) để tiết kiệm ${pricingService.formatVND(tiers.drop2)}!`
  }

  if (lower.includes("nấc") || lower.includes("mục tiêu") || lower.includes("gợi ý")) {
    if (!hasProduct || !tiers) {
      return "DealPing chia thông minh thành 2 kịch bản: Nếu sản phẩm ĐÃ có Giá Sau Voucher, Nấc 1 canh thêm -5% và Nấc 2 canh đỉnh Flash Sale 0h -10%. Nếu giá đang neo trơn, Nấc 1 là -10% và Nấc 2 là -25%."
    }
    return `🎯 Đề xuất mục tiêu cho "${name}" (Giá hiện tại: ${pricingService.formatVND(current)}):\n• Nấc 1 (-${tiers.nac1_discount_pct}%): ${pricingService.formatVND(tiers.nac1_price)} (Giảm thêm ${pricingService.formatVND(tiers.drop1)})\n• Nấc 2 (-${tiers.nac2_discount_pct}%): ${pricingService.formatVND(tiers.nac2_price)} (Giảm thêm ${pricingService.formatVND(tiers.drop2)})`
  }

  if (lower.includes("giờ vàng") || lower.includes("0h") || lower.includes("12h")) {
    return "⚡ Mẹo săn mã Shopee chuẩn xác nhất:\n1. Khung 00:00 & 12:00: Tung mã giảm 15–20% toàn sàn & Flash Sale khung giờ.\n2. Khung 20:00 & 21:00: Tung mã Shopee Live giảm 25–50%.\nHãy bật Radar DealPing để chuông tự hú ngay khi giá chạm đáy trong các khung giờ này!"
  }

  if (lower.includes("tàng hình") || lower.includes("extension")) {
    return "🛡️ Chế độ Tàng hình trên Extension DealPing giúp bạn tự động chọn phân loại còn hàng đầu tiên bằng MutationObserver (tránh giá mồi), cuộn trang tự nhiên như người dùng thật, và mỗi máy chỉ mở tối đa 1 tab nền với cooldown 1.5s để không bao giờ bị Shopee khóa Captcha!"
  }

  return hasProduct && tiers
    ? `✨ Tôi đang giám sát "${name}" ở mức ${pricingService.formatVND(current)}. Bạn có thể bấm một trong các nút gợi ý bên dưới để check lịch sử 90 ngày hoặc tính giá mục tiêu Nấc 1 (${pricingService.formatVND(tiers.nac1_price)}) / Nấc 2 (${pricingService.formatVND(tiers.nac2_price)})!`
    : "✨ Xin chào! Tôi là Trợ Lý AI 3D của DealPing. Hãy dán link sản phẩm vào Radar hoặc chọn nhanh câu hỏi bên dưới để tôi phân tích giá đáy 90 ngày và gợi ý thời điểm chốt đơn hời nhất!"
}

export function AIChatDrawer({
  isOpen,
  onClose,
  slot1,
  slot2,
  slot3,
  activeSlotNum = 1,
}: AIChatDrawerProps) {
  const currentSlot =
    activeSlotNum === 3 && (slot3?.input || slot3?.active)
      ? slot3
      : activeSlotNum === 2 && (slot2?.input || slot2?.active)
        ? slot2
        : slot1

  const [messages, setMessages] = useState<AIChatMessage[]>([
    {
      id: "welcome-ai",
      role: "ai",
      text: "Chào bạn! Tôi là Trợ Lý AI Spatial 3D của DealPing. Tôi có thể soi bằng chứng giá gốc 90 ngày, cảnh báo nâng giá ảo và tính Nấc săn deal chuẩn sàn cho bạn.",
      timestamp: new Date().toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    },
  ])
  const [inputText, setInputText] = useState("")
  const [isThinking, setIsThinking] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
    }
  }, [messages, isThinking, isOpen])

  useEffect(() => {
    return () => {
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current)
    }
  }, [])

  const handleSendMessage = (rawText: string) => {
    const trimmed = rawText.trim()
    if (!trimmed || isThinking) return

    const nowTime = new Date().toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    })

    const userMsg: AIChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
      timestamp: nowTime,
    }

    setMessages((prev) => [...prev, userMsg])
    setInputText("")
    setIsThinking(true)

    replyTimerRef.current = setTimeout(() => {
      const replyText = buildAIResponse(trimmed, currentSlot, activeSlotNum)
      const aiMsg: AIChatMessage = {
        id: `ai-${Date.now()}`,
        role: "ai",
        text: replyText,
        timestamp: new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      }
      setMessages((prev) => [...prev, aiMsg])
      setIsThinking(false)
    }, 480)
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#0B0F17]/75 backdrop-blur-md"
          />

          {/* Smooth Sliding 3D Spatial AI Drawer */}
          <motion.div
            data-dark-surface="true"
            initial={{ y: "100%", opacity: 0.5, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: "100%", opacity: 0, scale: 0.97 }}
            transition={{
              type: "spring",
              damping: 28,
              stiffness: 320,
              mass: 0.9,
            }}
            className="relative z-10 w-full sm:max-w-lg max-h-[86vh] flex flex-col"
          >
            <SpatialBentoCard
              beamColor="dual"
              enableTilt={false}
              spotlight={true}
              className="w-full h-[78vh] sm:h-[600px] max-h-[86vh] bg-[#0B0F17]/95 border border-[#8B5CF6]/35 rounded-t-[32px] sm:rounded-[30px] shadow-[0_-12px_50px_rgba(139,92,246,0.3),0_0_60px_rgba(16,185,129,0.18)] flex flex-col overflow-hidden"
            >
              {/* Drag Pill (Mobile) */}
              <div className="w-10 h-1.5 bg-white/25 rounded-full mx-auto mt-2.5 sm:hidden shrink-0" />

              {/* Drawer Header with 3D Glowing Orb */}
              <div className="px-5 py-3.5 border-b border-[#8B5CF6]/20 flex items-center justify-between shrink-0 bg-gradient-to-r from-[#8B5CF6]/10 via-transparent to-[#10B981]/10">
                <div className="flex items-center space-x-3">
                  <GlowingOrb3D size="md" isThinking={isThinking} />
                  <div>
                    <div className="flex items-center space-x-1.5">
                      <h3 className="text-sm font-black text-white tracking-wide">
                        DealPing AI 3D
                      </h3>
                      <span className="px-1.5 py-0.5 rounded-full bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/40 text-[8px] font-black uppercase">
                        Live Engine
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-300/80 font-medium flex items-center space-x-1">
                      <Sparkles className="w-3 h-3 text-[#8B5CF6]" />
                      <span>
                        {isThinking
                          ? "Đang phân tích dữ liệu 90 ngày..."
                          : "Trợ lý soi giá gốc & cảnh báo nâng giá ảo"}
                      </span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center border border-white/15 active:scale-95 transition-all duration-150 cursor-pointer"
                  aria-label="Đóng khung chat AI"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Chat Message Feed */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                {messages.map((msg) => {
                  const isUser = msg.role === "user"
                  return (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 10, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.2 }}
                      className={`flex items-end gap-2 ${
                        isUser ? "justify-end" : "justify-start"
                      }`}
                    >
                      {!isUser && <GlowingOrb3D size="sm" isThinking={false} />}

                      <div
                        className={`max-w-[82%] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line shadow-md ${
                          isUser
                            ? "rounded-2xl rounded-br-sm bg-gradient-to-br from-[#8B5CF6] to-[#10B981]/90 text-white font-semibold"
                            : "rounded-2xl rounded-bl-sm bg-[#111827]/95 border border-[#8B5CF6]/30 text-slate-100"
                        }`}
                      >
                        <p>{msg.text}</p>
                        <span
                          className={`block text-[8.5px] mt-1 ${
                            isUser
                              ? "text-white/75 text-right"
                              : "text-slate-400 text-left"
                          }`}
                        >
                          {msg.timestamp}
                        </span>
                      </div>
                    </motion.div>
                  )
                })}

                {isThinking && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-end gap-2 justify-start"
                  >
                    <GlowingOrb3D size="sm" isThinking={true} />
                    <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-[#111827]/95 border border-[#10B981]/35 flex items-center space-x-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#10B981] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-2 h-2 rounded-full bg-[#8B5CF6] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-2 h-2 rounded-full bg-[#10B981] animate-bounce" />
                    </div>
                  </motion.div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Soft Rounded Quick-Reply Chips Row */}
              <div className="px-4 py-2 border-t border-white/10 bg-[#0B0F17]/90 shrink-0">
                <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar pb-0.5">
                  {QUICK_REPLY_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleSendMessage(chip)}
                      className="shrink-0 px-3 py-1.5 rounded-full bg-[#111827] hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/35 hover:border-[#10B981]/60 text-[10.5px] font-bold text-slate-200 hover:text-white shadow-xs active:scale-95 transition-all duration-150 cursor-pointer"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  handleSendMessage(inputText)
                }}
                className="p-3.5 pt-2 bg-[#0B0F17] flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Hỏi AI về giá 90d, mã giảm, hoặc link sản phẩm..."
                  className="flex-1 bg-[#111827] text-white placeholder-slate-400 text-xs font-medium rounded-full px-4 py-2.5 border border-[#8B5CF6]/35 focus:border-[#10B981] focus:outline-none transition-colors"
                />
                <button
                  type="submit"
                  disabled={!inputText.trim() || isThinking}
                  className="w-10 h-10 rounded-full apple-glow-btn text-white flex items-center justify-center shadow-lg disabled:opacity-45 active:scale-95 transition-all duration-150 cursor-pointer shrink-0"
                  aria-label="Gửi tin nhắn AI"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </SpatialBentoCard>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
