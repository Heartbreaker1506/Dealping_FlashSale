import { fetchWithLocalhostTimeout, getCandidateApiBases } from "./ttsAudioService"

export interface DealpingAuthUser {
  id: string
  email: string
  displayName?: string
  photoUrl?: string
  unlockedSlot2?: boolean
}

export interface DealpingAuthSession {
  token: string
  user: DealpingAuthUser
}

export interface FirebaseWebConfig {
  apiKey: string
  authDomain: string
  projectId: string
  appId?: string
}

export interface CashbackOrderRecord {
  id: string
  userId: string
  orderId?: string | null
  trackingId?: string | null
  itemId?: string | null
  productName?: string | null
  productUrl?: string | null
  affiliateUrl?: string | null
  cashbackAmount: number
  commissionRaw?: number | null
  isXtra?: boolean
  status: string
  createdAt?: string
}

export interface CashbackOrdersResponse {
  orders: CashbackOrderRecord[]
  summary: {
    count: number
    totalPending: number
    totalApproved: number
  }
}

const AUTH_TOKEN_KEY = "dealping_auth_token"
const AUTH_USER_KEY = "dealping_auth_user"
const USER_ID_KEY = "dealping_user_id"
const GUEST_USER_ID_KEY = "dealping_guest_user_id"
const FIREBASE_RUNTIME_CONFIG_KEY = "dealping_firebase_web_config"

export function getFirebaseWebConfig(): FirebaseWebConfig | null {
  const env = (import.meta as any).env || {}
  const apiKey = String(env.VITE_FIREBASE_API_KEY || "").trim()
  const authDomain = String(env.VITE_FIREBASE_AUTH_DOMAIN || "").trim()
  const projectId = String(env.VITE_FIREBASE_PROJECT_ID || "").trim()
  const appId = String(env.VITE_FIREBASE_APP_ID || "").trim()

  if (apiKey && authDomain && projectId) {
    return { apiKey, authDomain, projectId, appId: appId || undefined }
  }

  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(FIREBASE_RUNTIME_CONFIG_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed?.apiKey && parsed?.authDomain && parsed?.projectId) {
          return parsed as FirebaseWebConfig
        }
      }
    } catch {
      // Ignore malformed runtime cache
    }
  }

  return null
}

export function saveRuntimeFirebaseWebConfig(cfg: FirebaseWebConfig): void {
  if (typeof window === "undefined") return
  window.localStorage.setItem(FIREBASE_RUNTIME_CONFIG_KEY, JSON.stringify(cfg))
}

export function getStoredAuthSession(): DealpingAuthSession | null {
  if (typeof window === "undefined") return null
  try {
    const token = window.localStorage.getItem(AUTH_TOKEN_KEY)
    const userRaw = window.localStorage.getItem(AUTH_USER_KEY)
    if (!token || !userRaw) return null
    const user = JSON.parse(userRaw) as DealpingAuthUser
    if (!user?.id || !user?.email) return null
    return { token, user }
  } catch {
    return null
  }
}

function persistAuthSession(session: DealpingAuthSession): void {
  if (typeof window === "undefined") return
  const currentId = window.localStorage.getItem(USER_ID_KEY)
  if (currentId && currentId !== session.user.id && !window.localStorage.getItem(GUEST_USER_ID_KEY)) {
    window.localStorage.setItem(GUEST_USER_ID_KEY, currentId)
  }
  window.localStorage.setItem(AUTH_TOKEN_KEY, session.token)
  window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(session.user))
  window.localStorage.setItem(USER_ID_KEY, session.user.id)
}

export async function verifyFirebaseIdTokenWithBackend(
  idToken: string,
  profileHint?: { displayName?: string; photoUrl?: string }
): Promise<DealpingAuthSession> {
  const cleanToken = (idToken || "").trim()
  if (!cleanToken) {
    throw new Error("Thiếu Firebase idToken để xác thực.")
  }

  let lastErr: unknown = null
  for (const base of getCandidateApiBases()) {
    try {
      const res = await fetchWithLocalhostTimeout(
        `${base}/api/auth/verify-token`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: cleanToken }),
        },
        base.includes("localhost")
      )

      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !json?.token || !json?.user?.id) {
        lastErr = new Error(json?.message || `HTTP ${res.status}`)
        continue
      }

      const session: DealpingAuthSession = {
        token: json.token,
        user: {
          id: json.user.userId || json.user.id || json.userId,
          email: json.user.email || json.email,
          unlockedSlot2: Boolean(json.user.unlockedSlot2),
          displayName: profileHint?.displayName || json.user.name || json.name,
          photoUrl: profileHint?.photoUrl || json.user.avatar || json.avatar,
        },
      }
      persistAuthSession(session)
      return session
    } catch (err) {
      lastErr = err
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error("Không kết nối được tới API xác thực Backend.")
}

export async function signInWithGooglePopup(): Promise<DealpingAuthSession> {
  const cfg = getFirebaseWebConfig()
  if (!cfg) {
    throw new Error("FIREBASE_CONFIG_MISSING")
  }

  const { initializeApp, getApps, getApp } = await import("firebase/app")
  const { getAuth, GoogleAuthProvider, signInWithPopup } = await import(
    "firebase/auth"
  )

  const app = getApps().length > 0 ? getApp() : initializeApp(cfg)
  const auth = getAuth(app)
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: "select_account" })

  const cred = await signInWithPopup(auth, provider)
  const idToken = await cred.user.getIdToken()

  return await verifyFirebaseIdTokenWithBackend(idToken, {
    displayName: cred.user.displayName || undefined,
    photoUrl: cred.user.photoURL || undefined,
  })
}

export async function signOutDealping(): Promise<void> {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(AUTH_TOKEN_KEY)
    window.localStorage.removeItem(AUTH_USER_KEY)
    const guestId = window.localStorage.getItem(GUEST_USER_ID_KEY)
    if (guestId) {
      window.localStorage.setItem(USER_ID_KEY, guestId)
    } else {
      window.localStorage.removeItem(USER_ID_KEY)
    }
  }

  try {
    if (getFirebaseWebConfig()) {
      const { getApps, getApp } = await import("firebase/app")
      if (getApps().length > 0) {
        const { getAuth, signOut } = await import("firebase/auth")
        await signOut(getAuth(getApp()))
      }
    }
  } catch {
    // Local session already cleared
  }
}

export async function fetchCashbackOrders(
  userId: string
): Promise<CashbackOrdersResponse> {
  const cleanId = (userId || "").trim()
  if (!cleanId) {
    return {
      orders: [],
      summary: { count: 0, totalPending: 0, totalApproved: 0 },
    }
  }

  const session = getStoredAuthSession()
  const headers: Record<string, string> = {}
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`
  }

  let lastErr: unknown = null
  for (const base of getCandidateApiBases()) {
    try {
      const res = await fetchWithLocalhostTimeout(
        `${base}/api/cashback/orders?userId=${encodeURIComponent(cleanId)}`,
        { method: "GET", headers },
        base.includes("localhost")
      )
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`)
        continue
      }
      const json = await res.json()
      const orders: CashbackOrderRecord[] = Array.isArray(json?.orders)
        ? json.orders
        : Array.isArray(json?.data)
          ? json.data
          : []
      const summary = json?.summary || {
        count: orders.length,
        totalPending: 0,
        totalApproved: 0,
      }
      return { orders, summary }
    } catch (err) {
      lastErr = err
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error("Không tải được lịch sử đơn Hoàn Tiền.")
}

/**
 * Attaches user Sub-ID link / records a PENDING cashback order in PostgreSQL
 * (`POST /api/cashback/orders`) whenever a signed-in user (or guest) clicks Buy Now,
 * then opens the real marketplace/affiliate URL in a new tab.
 */
export async function openBuyLinkAndTrackCashback(params: {
  buyUrl: string
  productName?: string
  cashbackAmount?: number
  userId?: string
}): Promise<void> {
  const cleanUrl = (params.buyUrl || "").trim()
  if (!cleanUrl || !cleanUrl.startsWith("http")) return

  if (typeof window !== "undefined") {
    window.open(cleanUrl, "_blank", "noopener,noreferrer")
  }

  const session = getStoredAuthSession()
  const resolvedUserId =
    (params.userId || "").trim() || session?.user?.id || ""
  if (!resolvedUserId) return

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`
  }

  for (const base of getCandidateApiBases()) {
    try {
      const res = await fetchWithLocalhostTimeout(
        `${base}/api/cashback/orders`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            userId: resolvedUserId,
            productName: params.productName || "Đơn hàng Hoàn Tiền DealPing",
            productUrl: cleanUrl,
            affiliateUrl: cleanUrl,
            cashbackAmount: Math.max(0, Math.round(params.cashbackAmount || 0)),
            status: "PENDING",
          }),
        },
        base.includes("localhost")
      )
      if (res.ok) return
    } catch {
      // Try next backend candidate cleanly
    }
  }
}

