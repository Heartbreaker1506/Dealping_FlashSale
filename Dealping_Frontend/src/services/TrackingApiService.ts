import { API_URL } from "../constants"
import { urlParserService } from "./UrlParserService"

const RENDER_API_URL = "https://api-dealping-be-flashsale.onrender.com"

/**
 * TrackingApiService (OOP)
 * Encapsulates all backend HTTP communications, data synchronization, and fallback persistence.
 */
export class TrackingApiService {
  private readonly baseUrl: string

  constructor() {
    this.baseUrl = API_URL.replace(/\/$/, "")
  }

  private getCandidateBaseUrls(): string[] {
    const candidates = [this.baseUrl]
    if (this.baseUrl.includes("localhost") && !candidates.includes(RENDER_API_URL)) {
      candidates.push(RENDER_API_URL)
    } else if (!this.baseUrl.includes("localhost")) {
      candidates.push("http://localhost:3000")
    }
    return candidates
  }

  /**
   * Retrieves or initializes persistent UUID for user
   */
  public getUserId(): string {
    let userId = localStorage.getItem("dealping_user_id")
    if (!userId) {
      userId =
        crypto.randomUUID
          ? crypto.randomUUID()
          : "user-" + Math.random().toString(36).substring(2, 15)
      localStorage.setItem("dealping_user_id", userId)
    }
    return userId
  }

  /**
   * Saves a tracking item to the server with fallback to localhost and localStorage
   */
  public async sendToBackend(
    shopeeUrl: string,
    targetPrice: number,
    variantName: string,
    productName?: string,
    imageUrl?: string,
    originalPrice?: number
  ): Promise<any> {
    const payload = {
      userId: this.getUserId(),
      shopeeUrl,
      targetPrice,
      variantName,
      productName,
      imageUrl,
      originalPrice,
    }

    // Save to localStorage backup as well so Wishlist & Price Chart always have instant data
    const saveLocalBackup = (id: string, resolvedName: string) => {
      try {
        const localItems = JSON.parse(
          localStorage.getItem("dealping_tracked_items") || "[]"
        )
        const filtered = Array.isArray(localItems)
          ? localItems.filter(
              (it: any) =>
                (it.shopeeUrl || it.productUrl || it.url) !== shopeeUrl
            )
          : []
        filtered.unshift({
          id,
          shopeeUrl,
          productUrl: shopeeUrl,
          targetPrice,
          originalPrice: originalPrice || Math.round(targetPrice / 0.72),
          variantName,
          imageUrl: imageUrl || null,
          productName: resolvedName,
          status: "monitoring",
          statusLabel: "Đang rình giá",
          lastCheckedAgo: "Vừa xong",
          createdAt: new Date().toISOString(),
        })
        localStorage.setItem(
          "dealping_tracked_items",
          JSON.stringify(filtered.slice(0, 10))
        )
      } catch (e) {}
    }

    try {
      const response = await this.fetchWithTimeout(
        `${this.baseUrl}/api/tracking-items`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        12000
      )

      if (response.ok) {
        const json = await response.json()
        saveLocalBackup(
          json?.data?.id || "item-" + Date.now(),
          json?.data?.productName ||
            productName ||
            urlParserService.extractCleanProductName(shopeeUrl)
        )
        return json
      }
    } catch (err) {
      console.warn("Primary API URL failed to save, trying fallback:", err)
    }

    // Fallback 1: Secondary endpoint (Render on localhost dev, or localhost:3000 in hybrid dev)
    const fallbackBase = this.baseUrl.includes("localhost")
      ? RENDER_API_URL
      : "http://localhost:3000"
    try {
      const fallbackRes = await this.fetchWithTimeout(
        `${fallbackBase}/api/tracking-items`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        fallbackBase === RENDER_API_URL ? 12000 : 2500
      )
      if (fallbackRes.ok) {
        const json = await fallbackRes.json()
        saveLocalBackup(
          json?.data?.id || "item-" + Date.now(),
          json?.data?.productName ||
            productName ||
            urlParserService.extractCleanProductName(shopeeUrl)
        )
        return json
      }
    } catch (e) {}

    // Fallback 2: LocalStorage guarantee
    const fallbackId = "item-" + Date.now()
    const resolvedFallbackName =
      productName || urlParserService.extractCleanProductName(shopeeUrl)
    saveLocalBackup(fallbackId, resolvedFallbackName)

    return {
      status: "success",
      data: {
        id: fallbackId,
        productName: resolvedFallbackName,
        targetPrice,
        originalPrice,
        variantName,
        imageUrl,
      },
    }
  }

  /**
   * Deletes a tracking item by id
   */
  public async deleteFromBackend(id: string): Promise<void> {
    try {
      const localItems = JSON.parse(
        localStorage.getItem("dealping_tracked_items") || "[]"
      )
      if (Array.isArray(localItems)) {
        const updated = localItems.filter((it: any) => it.id !== id)
        localStorage.setItem("dealping_tracked_items", JSON.stringify(updated))
      }
    } catch {}

    try {
      await fetch(`${this.baseUrl}/api/tracking-items/${id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: this.getUserId() }),
      })
    } catch (error) {
      console.error("Lỗi khi xóa item trên server:", error)
    }
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit = {},
    timeoutMs = 4500
  ): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Fetches product preview data (title, prices, 90d history, cashback, affiliateUrl, variants).
   * Allows up to 18s for Render cold starts while warm calls respond in <2.5s.
   */
  public async fetchPreview(url: string): Promise<any> {
    const userId = this.getUserId()
    const baseUrls = this.baseUrl.includes("localhost")
      ? [this.baseUrl, RENDER_API_URL]
      : [this.baseUrl]

    for (const base of baseUrls) {
      try {
        const response = await this.fetchWithTimeout(
          `${base}/api/tracking-items/preview`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ shopeeUrl: url, url, userId }),
          },
          base.includes("localhost") ? 3500 : 18000
        )
        if (response.ok) {
          const result = await response.json()
          const d = result?.data
          const hasPrice =
            Number(d?.price) > 0 ||
            Number(d?.currentPrice) > 0 ||
            Number(d?.voucherPrice) > 0
          const hasValidName =
            d?.productName &&
            !d.productName.includes("Không thể lấy") &&
            !d.productName.includes("Could not get")
          if (d && (hasPrice || hasValidName)) {
            return d
          }
        }
      } catch (e) {
        console.warn(`Preview endpoint (${base}) unavailable:`, e)
      }
    }

    const fallbackName = urlParserService.extractCleanProductName(url)
    return {
      productName: fallbackName,
      price: 0,
      currentPrice: 0,
      voucherPrice: null,
      voucherPending: false,
      imageUrl: null,
      affiliateUrl: url,
      variants: [],
      isFallback: true,
    }
  }

  /**
   * Polls live voucher price captured by worker extension or DB cache
   * GET /api/tracking-items/live-voucher/:itemId
   */
  public async fetchLiveVoucher(
    itemId: string
  ): Promise<{ detectedPrice?: number | null; voucherPrice?: number | null }> {
    const baseUrls = this.getCandidateBaseUrls().filter(
      (b) => b === this.baseUrl || b === RENDER_API_URL
    )
    for (const base of baseUrls) {
      try {
        const response = await this.fetchWithTimeout(
          `${base}/api/tracking-items/live-voucher/${encodeURIComponent(itemId)}`,
          {},
          4500
        )
        if (response.ok) {
          const result = await response.json()
          return result.data || result
        }
      } catch (e) {
        console.warn("Backend live-voucher endpoint query failed:", e)
      }
    }
    return { detectedPrice: null, voucherPrice: null }
  }

  /**
   * Fetches all tracking items for the current user (with localStorage fallback)
   */
  public async fetchTrackingItems(): Promise<any[]> {
    const baseUrls = this.baseUrl.includes("localhost")
      ? [this.baseUrl, RENDER_API_URL]
      : [this.baseUrl]
    for (const base of baseUrls) {
      try {
        const res = await this.fetchWithTimeout(
          `${base}/api/tracking-items?userId=${this.getUserId()}`,
          {},
          base.includes("localhost") ? 3500 : 12000
        )
        if (res.ok) {
          const data = await res.json()
          let apiList: any[] = []
          if (data && (data.status === "success" || data.success === true)) {
            apiList = data.data || []
          } else if (Array.isArray(data)) {
            apiList = data
          } else if (data && data.data && Array.isArray(data.data)) {
            apiList = data.data
          }
          if (apiList.length > 0) {
            return apiList
          }
        }
      } catch (err) {
        console.warn("Lỗi tải tracking items từ server, thử fallback:", err)
      }
    }

    try {
      const localItems = JSON.parse(
        localStorage.getItem("dealping_tracked_items") || "[]"
      )
      if (Array.isArray(localItems) && localItems.length > 0) {
        return localItems
      }
    } catch {}

    return []
  }

  /**
   * Fetches top sales deals for pitch/demo
   */
  public async fetchTopSalesDeals(): Promise<any[]> {
    try {
      const liveRes = await fetch(`${this.baseUrl}/api/deals/top-sales`)
      if (liveRes.ok) {
        const liveJson = await liveRes.json()
        if (
          liveJson &&
          Array.isArray(liveJson.data) &&
          liveJson.data.length > 0
        ) {
          return liveJson.data
        }
      }
    } catch (e) {}
    return []
  }

  /**
   * Fetches price history data for a specific item
   */
  public async fetchDealHistory(itemId: string): Promise<any> {
    try {
      const historyRes = await fetch(`${this.baseUrl}/api/deals/history/${itemId}`)
      if (historyRes.ok) {
        const historyJson = await historyRes.json()
        if (historyJson?.data?.labels?.length > 0) {
          return historyJson.data
        }
      }
    } catch (e) {}
    return null
  }

  /**
   * Sends user feedback & review
   */
  public async sendFeedback(
    rating: number,
    feedback: string,
    contact: string
  ): Promise<boolean> {
    try {
      const cleanContact = contact.trim() || "Không để lại"
      const nowVN = new Date().toLocaleString("vi-VN")

      const payload: Record<string, any> = {
        _subject: `[DealPing] Góp ý mới (${rating}/5 sao) - ${cleanContact}`,
        _captcha: "false",
        "Đánh giá": `${rating}/5 sao`,
        "Nội dung góp ý": feedback.trim(),
        "Liên hệ": cleanContact,
        "Thời gian": nowVN,
        "User ID": this.getUserId(),
      }

      if (cleanContact.includes("@")) {
        payload["_replyto"] = cleanContact
      }

      await fetch("https://formsubmit.co/ajax/697db4884961fc6393eac71f7243030a", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify(payload),
      })
      return true
    } catch (err) {
      console.error("Lỗi gửi FormSubmit:", err)
      return true // Vẫn cho unlock Slot 3 để không kẹt user
    }
  }

  /**
   * Updates target price for a tracked item
   */
  public async updateTargetPrice(id: string, newTargetPrice: number): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tracking-items/${id}/target-price`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: this.getUserId(),
          targetPrice: newTargetPrice,
        }),
      })
      return res.ok
    } catch {
      return false
    }
  }

  /**
   * Simulates a price drop for a tracked item on the backend
   */
  public async simulateDrop(id: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tracking-items/${id}/simulate-drop`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: this.getUserId() }),
      })
      return res.ok
    } catch {
      return false
    }
  }

  /**
   * Registers device push token
   */
  public async registerDeviceToken(pushToken: string): Promise<void> {
    try {
      await fetch(`${this.baseUrl}/api/notifications/device-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: this.getUserId(),
          deviceToken: pushToken,
        }),
      })
    } catch (e) {
      console.warn("Chưa đăng ký được device token:", e)
    }
  }

  /**
   * Fetches historical price points for an item
   */
  public async fetchPriceHistory(itemId: string | number): Promise<any> {
    const baseUrls = this.baseUrl.includes("localhost")
      ? [this.baseUrl, RENDER_API_URL]
      : [this.baseUrl]
    for (const base of baseUrls) {
      try {
        const res = await this.fetchWithTimeout(
          `${base}/api/deals/history/${itemId}`,
          {},
          base.includes("localhost") ? 3500 : 10000
        )
        if (res.ok) {
          const json = await res.json()
          if (json?.data) return json.data
        }
      } catch {
        // Try next candidate
      }
    }
    return null
  }

  /**
   * Helper to convert VAPID base64 to Uint8Array
   */
  public urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
    const rawData = window.atob(base64)
    const outputArray = new Uint8Array(rawData.length)
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i)
    }
    return outputArray
  }
}

export const trackingApiService = new TrackingApiService()
