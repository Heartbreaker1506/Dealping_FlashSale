import React, { useCallback, useEffect, useState } from "react"
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react"
import {
  CashbackOrdersResponse,
  DealpingAuthUser,
  fetchCashbackOrders,
  getFirebaseWebConfig,
  openBuyLinkAndTrackCashback,
  pricingService,
  saveRuntimeFirebaseWebConfig,
  trackingApiService,
} from "../../services"

export interface WalletActiveBuyProduct {
  productName: string
  buyUrl: string
  cashbackAmount: number
  cashbackRatePct: number
}

interface CashbackWalletModalProps {
  isOpen: boolean
  onClose: () => void
  authUser: DealpingAuthUser | null
  authLoading: boolean
  onGoogleLogin: () => Promise<void>
  onLogout: () => Promise<void>
  initialShowConfig?: boolean
  activeBuyProduct?: WalletActiveBuyProduct | null
}

function getStatusBadge(status: string) {
  const upper = (status || "PENDING").toUpperCase()
  if (upper === "APPROVED" || upper === "COMPLETED" || upper === "PAID") {
    return {
      label: upper === "PAID" ? "Đã trả ví" : "Đã duyệt",
      className:
        "bg-emerald-500/20 border-emerald-400/40 text-emerald-300",
    }
  }
  if (upper === "REJECTED" || upper === "CANCELLED") {
    return {
      label: "Đã hủy",
      className: "bg-rose-500/20 border-rose-400/40 text-rose-300",
    }
  }
  return {
    label: "Chờ đối soát",
    className: "bg-amber-400/20 border-amber-400/40 text-amber-200",
  }
}

export function CashbackWalletModal({
  isOpen,
  onClose,
  authUser,
  authLoading,
  onGoogleLogin,
  onLogout,
  initialShowConfig = false,
  activeBuyProduct = null,
}: CashbackWalletModalProps) {
  const [data, setData] = useState<CashbackOrdersResponse>({
    orders: [],
    summary: { count: 0, totalPending: 0, totalApproved: 0 },
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showConfigForm, setShowConfigForm] = useState(initialShowConfig)
  const [fbApiKey, setFbApiKey] = useState("")
  const [fbAuthDomain, setFbAuthDomain] = useState("")
  const [fbProjectId, setFbProjectId] = useState("")

  useEffect(() => {
    if (initialShowConfig) {
      setShowConfigForm(true)
    }
  }, [initialShowConfig])

  const effectiveUserId = authUser?.id || trackingApiService.getUserId()

  const loadOrders = useCallback(async () => {
    if (!isOpen) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetchCashbackOrders(effectiveUserId)
      setData(res)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không tải được lịch sử đơn Hoàn Tiền."
      )
    } finally {
      setLoading(false)
    }
  }, [isOpen, effectiveUserId])

  useEffect(() => {
    void loadOrders()
  }, [loadOrders])

  if (!isOpen) return null

  const hasFirebaseConfig = Boolean(getFirebaseWebConfig())

  const handleSaveFirebaseConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fbApiKey.trim() || !fbAuthDomain.trim() || !fbProjectId.trim()) return
    saveRuntimeFirebaseWebConfig({
      apiKey: fbApiKey.trim(),
      authDomain: fbAuthDomain.trim(),
      projectId: fbProjectId.trim(),
    })
    setShowConfigForm(false)
    await onGoogleLogin()
  }

  return (
    <div
      data-dark-surface="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] rounded-[28px] bg-[#080d1b]/95 border border-emerald-400/35 shadow-[0_25px_70px_rgba(16,185,129,0.22)] text-white flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-gradient-to-r from-emerald-500/15 via-transparent to-cyan-500/15 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black text-white truncate">
                Ví Hoàn Tiền DealPing
              </h2>
              <p className="text-[11px] text-emerald-200/80 truncate">
                {authUser
                  ? `Tài khoản: ${authUser.email}`
                  : `Tạm dùng ID khách: ${effectiveUserId.slice(0, 12)}...`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadOrders()}
              disabled={loading}
              title="Làm mới danh sách đơn"
              className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-center text-slate-300 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng Ví Hoàn Tiền"
              className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Account Banner */}
        <div className="p-3.5 space-y-3 overflow-y-auto flex-1">
          {!authUser ? (
            <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-400/30 flex flex-col gap-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-cyan-300" />
                    <span>Đăng nhập Google để đồng bộ Ví Hoàn Tiền</span>
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                    Giữ đơn hoàn tiền Shopee / TikTok theo đúng tài khoản cá
                    nhân trên mọi thiết bị.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => {
                    if (!hasFirebaseConfig) {
                      setShowConfigForm((v) => !v)
                    } else {
                      void onGoogleLogin()
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white text-slate-950 font-extrabold text-[11px] flex items-center gap-1.5 shadow-md active:scale-95 transition cursor-pointer shrink-0 disabled:opacity-60"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{authLoading ? "Đang xác thực..." : "Google Sign-In"}</span>
                </button>
              </div>

              {!hasFirebaseConfig && showConfigForm && (
                <form
                  onSubmit={(e) => void handleSaveFirebaseConfig(e)}
                  className="p-2.5 rounded-xl bg-slate-950/85 border border-amber-400/35 space-y-2 text-[11px]"
                >
                  <p className="text-amber-200 font-semibold leading-snug">
                    Chưa có biến môi trường Firebase Web (`VITE_FIREBASE_API_KEY`,
                    `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`).
                    Nhập nhanh cấu hình Firebase Web của dự án để kích hoạt
                    Google Sign-In ngay:
                  </p>
                  <input
                    type="text"
                    required
                    value={fbApiKey}
                    onChange={(e) => setFbApiKey(e.target.value)}
                    placeholder="Firebase apiKey (AIza...)"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      required
                      value={fbAuthDomain}
                      onChange={(e) => setFbAuthDomain(e.target.value)}
                      placeholder="authDomain (*.firebaseapp.com)"
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                    />
                    <input
                      type="text"
                      required
                      value={fbProjectId}
                      onChange={(e) => setFbProjectId(e.target.value)}
                      placeholder="projectId"
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-1.5 rounded-lg bg-cyan-400 text-slate-950 font-extrabold cursor-pointer"
                  >
                    Lưu & Đăng nhập Google
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-200 truncate">
                  ✓ Đã kết nối {authUser.displayName || authUser.email}
                </p>
                <p className="text-[10px] text-slate-400 truncate">
                  Account ID: {authUser.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onLogout()}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-rose-500/20 border border-white/15 text-[10px] font-bold text-slate-200 cursor-pointer shrink-0"
              >
                Đăng xuất
              </button>
            </div>
          )}

          {/* Quick Buy Banner when coming from an inspected product */}
          {activeBuyProduct?.buyUrl && (
            <div className="p-3 rounded-2xl bg-emerald-500/12 border border-emerald-400/35 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-emerald-200 truncate">
                  Đang soi: {activeBuyProduct.productName}
                </p>
                <p className="text-[10px] text-slate-300 mt-0.5">
                  Hoàn +{activeBuyProduct.cashbackRatePct}%
                  {activeBuyProduct.cashbackAmount > 0
                    ? ` (≈ ${pricingService.formatVND(activeBuyProduct.cashbackAmount)})`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await openBuyLinkAndTrackCashback({
                    buyUrl: activeBuyProduct.buyUrl,
                    productName: activeBuyProduct.productName,
                    cashbackAmount: activeBuyProduct.cashbackAmount,
                    userId: effectiveUserId,
                  })
                  void loadOrders()
                }}
                className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 font-extrabold text-[10.5px] shrink-0 active:scale-95 transition cursor-pointer"
              >
                🛒 Mở sàn mua
              </button>
            </div>
          )}

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-2xl bg-white/5 border border-emerald-400/25">
              <span className="text-[10px] text-slate-400 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-400" /> Đã duyệt
              </span>
              <p className="text-sm font-black text-emerald-400 mt-1 truncate">
                {pricingService.formatVND(data.summary.totalApproved)}
              </p>
            </div>

            <div className="p-2.5 rounded-2xl bg-white/5 border border-amber-400/25">
              <span className="text-[10px] text-slate-400 flex items-center gap-1">
                <Clock className="w-3 h-3 text-amber-300" /> Chờ đối soát
              </span>
              <p className="text-sm font-black text-amber-300 mt-1 truncate">
                {pricingService.formatVND(data.summary.totalPending)}
              </p>
            </div>

            <div className="p-2.5 rounded-2xl bg-white/5 border border-cyan-400/25">
              <span className="text-[10px] text-slate-400">Tổng đơn</span>
              <p className="text-sm font-black text-cyan-300 mt-1">
                {data.summary.count} đơn
              </p>
            </div>
          </div>

          {/* Orders List */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-200">
              Lịch sử đơn hoàn tiền
            </h3>

            {loading && (
              <div className="py-8 text-center text-xs text-cyan-200">
                ⏳ Đang tải đơn hoàn tiền từ server...
              </div>
            )}

            {error && !loading && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                {error}
              </div>
            )}

            {!loading && !error && data.orders.length === 0 && (
              <div className="py-7 px-4 rounded-2xl bg-white/[0.03] border border-white/10 text-center space-y-1">
                <p className="text-xs font-bold text-slate-200">
                  Chưa có đơn hoàn tiền nào cho tài khoản này
                </p>
                <p className="text-[11px] text-slate-400">
                  Khi bạn bấm <strong>Mua Ngay / Hoàn Tiền</strong> từ Soi Giá
                  hoặc Chat AI, đơn ghi nhận hoàn tiền sẽ hiện tại đây.
                </p>
              </div>
            )}

            {!loading &&
              data.orders.map((order) => {
                const badge = getStatusBadge(order.status)
                const openUrl = order.affiliateUrl || order.productUrl || ""
                return (
                  <div
                    key={order.id}
                    className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {order.isXtra && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-cyan-400/20 text-cyan-200 border border-cyan-400/35">
                            Shopee Xtra
                          </span>
                        )}
                        {order.orderId && (
                          <span className="text-[10px] text-slate-400 truncate">
                            #{order.orderId}
                          </span>
                        )}
                      </div>

                      <p className="text-xs font-bold text-white truncate">
                        {order.productName || "Đơn hàng Hoàn Tiền DealPing"}
                      </p>

                      {order.createdAt && (
                        <p className="text-[10px] text-slate-400">
                          {new Date(order.createdAt).toLocaleString("vi-VN")}
                        </p>
                      )}
                    </div>

                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      <span className="text-xs font-black text-emerald-400">
                        +{pricingService.formatVND(order.cashbackAmount)}
                      </span>
                      {openUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            window.open(openUrl, "_blank", "noopener,noreferrer")
                          }
                          className="text-[10px] text-cyan-300 hover:text-cyan-200 flex items-center gap-0.5 cursor-pointer"
                        >
                          <span>Xem link</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
          </div>
        </div>
      </div>
    </div>
  )
}

