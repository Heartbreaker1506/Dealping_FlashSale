import { API_URL } from "../constants"
import {
  fetchWithLocalhostTimeout,
  getCandidateApiBases,
} from "./ttsAudioService"
import { getStoredAuthSession } from "./authService"

const RENDER_API_URL = "https://api-dealping-be-flashsale.onrender.com"
const DB_NAME = "dealping_ar_wardrobe"
const DB_VERSION = 1
const STORE_NAME = "cutouts"
const MAX_CACHE_ITEMS = 24

export type ArCutoutStage =
  | "cache-hit"
  | "fetching"
  | "removing-bg"
  | "trimming-halo"
  | "saving"
  | "ready"

export interface CutoutRecord {
  cacheKey: string
  imageUrl: string
  productName: string
  width: number
  height: number
  blob: Blob
  haloTrimmed?: boolean
  updatedAt: number
}

export interface CutoutResult {
  objectUrl: string
  blob: Blob
  fromCache: boolean
  width: number
  height: number
}

function getCandidateBaseUrls(): string[] {
  const primary = API_URL.replace(/\/$/, "")
  const list = [primary]
  if (primary.includes("localhost") && !list.includes(RENDER_API_URL)) {
    list.push(RENDER_API_URL)
  } else if (!primary.includes("localhost") && !list.includes(RENDER_API_URL)) {
    list.push(RENDER_API_URL)
  }
  return list
}

export function getProxiedImageUrl(rawUrl: string): string {
  const trimmed = (rawUrl || "").trim()
  if (!trimmed) return ""
  if (
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("/")
  ) {
    return trimmed
  }
  const primary = API_URL.replace(/\/$/, "")
  return `${primary}/api/proxy-image?url=${encodeURIComponent(trimmed)}`
}

export function getRenderProxiedImageUrl(rawUrl: string): string {
  const trimmed = (rawUrl || "").trim()
  if (!trimmed) return ""
  if (
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("/")
  ) {
    return trimmed
  }
  return `${RENDER_API_URL}/api/proxy-image?url=${encodeURIComponent(trimmed)}`
}

export function handleImageErrorWithProxy(
  img: HTMLImageElement,
  rawUrl?: string | null
): void {
  if (rawUrl && !img.dataset.proxyFallbackTried) {
    img.dataset.proxyFallbackTried = "1"
    img.src = getRenderProxiedImageUrl(rawUrl)
    return
  }
  img.style.display = "none"
}

async function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null
  return new Promise((resolve) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "cacheKey" })
        store.createIndex("updatedAt", "updatedAt", { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
}

export async function getCachedCutout(
  imageUrl: string
): Promise<CutoutRecord | null> {
  const cacheKey = (imageUrl || "").trim()
  if (!cacheKey) return null
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, "readonly")
    const req = tx.objectStore(STORE_NAME).get(cacheKey)
    req.onsuccess = () => {
      resolve((req.result as CutoutRecord) || null)
    }
    req.onerror = () => resolve(null)
  })
}

export async function saveCachedCutout(record: CutoutRecord): Promise<void> {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, "readwrite")
    const store = tx.objectStore(STORE_NAME)
    store.put(record)

    // Keep IndexedDB bounded to MAX_CACHE_ITEMS oldest entries evicted
    const idxReq = store.index("updatedAt").openCursor()
    const keysToCheck: Array<{ key: string; updatedAt: number }> = []
    idxReq.onsuccess = () => {
      const cursor = idxReq.result
      if (cursor) {
        keysToCheck.push({
          key: String(cursor.primaryKey),
          updatedAt: Number((cursor.value as CutoutRecord).updatedAt || 0),
        })
        cursor.continue()
        return
      }
      if (keysToCheck.length > MAX_CACHE_ITEMS) {
        keysToCheck.sort((a, b) => a.updatedAt - b.updatedAt)
        const overflow = keysToCheck.length - MAX_CACHE_ITEMS
        for (let i = 0; i < overflow; i += 1) {
          store.delete(keysToCheck[i].key)
        }
      }
    }

    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

export async function listCachedCutouts(): Promise<CutoutRecord[]> {
  const db = await openDb()
  if (!db) return []
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, "readonly")
    const req = tx.objectStore(STORE_NAME).getAll()
    req.onsuccess = () => {
      const rows = (req.result as CutoutRecord[]) || []
      rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      resolve(rows)
    }
    req.onerror = () => resolve([])
  })
}

export async function fetchImageBlobThroughProxy(imageUrl: string): Promise<Blob> {
  const trimmed = (imageUrl || "").trim()
  if (!trimmed) {
    throw new Error("Không có đường dẫn ảnh sản phẩm để tách nền.")
  }

  if (
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("/")
  ) {
    const localRes = await fetch(trimmed)
    if (!localRes.ok) {
      throw new Error(`Không tải được ảnh nội bộ (${localRes.status})`)
    }
    return await localRes.blob()
  }

  let lastError: unknown = null
  for (const base of getCandidateBaseUrls()) {
    try {
      const target = `${base}/api/proxy-image?url=${encodeURIComponent(trimmed)}`
      const res = await fetchWithLocalhostTimeout(
        target,
        { mode: "cors" },
        base.includes("localhost")
      )
      if (res.ok) {
        const blob = await res.blob()
        if (blob.size > 0) return blob
      }
      lastError = new Error(`Proxy HTTP ${res.status}`)
    } catch (err) {
      lastError = err
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Không thể tải ảnh qua Proxy CORS của Backend.")
}

let preloadPromise: Promise<void> | null = null

export function preloadBackgroundRemoval(): Promise<void> {
  if (preloadPromise) return preloadPromise
  preloadPromise = (async () => {
    try {
      const imgly = await import("@imgly/background-removal")
      await imgly.preload({ model: "isnet_quint8" })
    } catch {
      // Allow future retries if offline temporarily
      preloadPromise = null
    }
  })()
  return preloadPromise
}

function measureImageDimensions(
  blob: Blob
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      const width = img.naturalWidth || 512
      const height = img.naturalHeight || 512
      URL.revokeObjectURL(url)
      resolve({ width, height })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve({ width: 512, height: 512 })
    }
    img.src = url
  })
}

async function blobToDrawableImage(
  blob: Blob
): Promise<{ src: CanvasImageSource; width: number; height: number; cleanup?: () => void }> {
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(blob)
    return {
      src: bmp,
      width: bmp.width,
      height: bmp.height,
      cleanup: () => bmp.close(),
    }
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () =>
      resolve({
        src: img,
        width: img.naturalWidth || 512,
        height: img.naturalHeight || 512,
        cleanup: () => URL.revokeObjectURL(url),
      })
    img.onerror = (err) => {
      URL.revokeObjectURL(url)
      reject(err)
    }
    img.src = url
  })
}

/**
 * Removes 1-2px outer pale/white background-removal halo ring ("gọt viền nhiễu trắng")
 * and tightly crops empty top/side transparent padding so y=0 sits strictly at the shirt collar.
 */
async function refineCutoutTrimWhiteHaloAndCrop(
  rawPngBlob: Blob
): Promise<{ blob: Blob; width: number; height: number }> {
  try {
    const decoded = await blobToDrawableImage(rawPngBlob)
    const maxDim = 960
    const scale =
      Math.max(decoded.width, decoded.height) > maxDim
        ? maxDim / Math.max(decoded.width, decoded.height)
        : 1
    const w = Math.max(1, Math.round(decoded.width * scale))
    const h = Math.max(1, Math.round(decoded.height * scale))

    const work = document.createElement("canvas")
    work.width = w
    work.height = h
    const wCtx = work.getContext("2d", { willReadFrequently: true })
    if (!wCtx) {
      decoded.cleanup?.()
      const dims = await measureImageDimensions(rawPngBlob)
      return { blob: rawPngBlob, width: dims.width, height: dims.height }
    }

    wCtx.drawImage(decoded.src, 0, 0, w, h)
    decoded.cleanup?.()

    const imgData = wCtx.getImageData(0, 0, w, h)
    const data = imgData.data
    const origAlpha = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i += 1) {
      origAlpha[i] = data[i * 4 + 3]
    }

    let minX = w
    let minY = h
    let maxX = -1
    let maxY = -1

    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = y * w + x
        let a = origAlpha[idx]
        if (a < 16) {
          data[idx * 4 + 3] = 0
          continue
        }

        const p = idx * 4
        const r = data[p]
        const g = data[p + 1]
        const b = data[p + 2]
        const maxC = Math.max(r, g, b)
        const minC = Math.min(r, g, b)
        const isNearWhite = maxC > 188 && maxC - minC < 44
        const isPureWhiteRim = minC > 224 && maxC - minC < 26

        if ((isNearWhite && a < 248) || isPureWhiteRim) {
          // Check 2px outer neighborhood alpha to strip bright white background halo ring cleanly
          let minNeighbor1px = 255
          let minNeighbor2px = 255
          for (let dy = -2; dy <= 2; dy += 1) {
            const ny = y + dy
            if (ny < 0 || ny >= h) {
              minNeighbor1px = 0
              minNeighbor2px = 0
              break
            }
            for (let dx = -2; dx <= 2; dx += 1) {
              const nx = x + dx
              if (nx < 0 || nx >= w) {
                minNeighbor1px = 0
                minNeighbor2px = 0
                break
              }
              const na = origAlpha[ny * w + nx]
              if (na < minNeighbor2px) minNeighbor2px = na
              if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && na < minNeighbor1px) {
                minNeighbor1px = na
              }
            }
          }

          if (isPureWhiteRim && minNeighbor1px < 20) {
            a = 0
            data[p + 3] = 0
          } else if (isNearWhite && a < 248 && minNeighbor2px < 36) {
            // Strip outermost semi-transparent white fringe completely; feather slightly deeper pixels
            a = minNeighbor2px < 12 ? 0 : Math.floor(a * 0.25)
            data[p + 3] = a
          }
        }

        if (a >= 24) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }

    wCtx.putImageData(imgData, 0, 0)

    if (maxX <= minX || maxY <= minY) {
      return { blob: rawPngBlob, width: w, height: h }
    }

    const pad = 2
    const cx = Math.max(0, minX - pad)
    const cy = Math.max(0, minY - pad)
    const cw = Math.min(w - cx, maxX - minX + 1 + pad * 2)
    const ch = Math.min(h - cy, maxY - minY + 1 + pad * 2)

    const out = document.createElement("canvas")
    out.width = cw
    out.height = ch
    const oCtx = out.getContext("2d")
    if (!oCtx) {
      return { blob: rawPngBlob, width: w, height: h }
    }
    oCtx.drawImage(work, cx, cy, cw, ch, 0, 0, cw, ch)

    const trimmedBlob = await new Promise<Blob>((resolve) => {
      out.toBlob((b) => resolve(b || rawPngBlob), "image/png", 0.94)
    })
    return { blob: trimmedBlob, width: cw, height: ch }
  } catch {
    const dims = await measureImageDimensions(rawPngBlob)
    return { blob: rawPngBlob, width: dims.width, height: dims.height }
  }
}

export async function cutProductImageWithCache(
  imageUrl: string,
  productName = "Sản phẩm DealPing",
  onProgress?: (stage: ArCutoutStage, pct?: number) => void
): Promise<CutoutResult> {
  const cleanUrl = (imageUrl || "").trim()
  if (!cleanUrl) {
    throw new Error("Thiếu URL ảnh sản phẩm để tách nền AR.")
  }

  const cached = await getCachedCutout(cleanUrl)
  if (cached && cached.blob && cached.blob.size > 0 && cached.haloTrimmed) {
    onProgress?.("cache-hit", 100)
    return {
      objectUrl: URL.createObjectURL(cached.blob),
      blob: cached.blob,
      fromCache: true,
      width: cached.width || 512,
      height: cached.height || 512,
    }
  }

  onProgress?.("fetching", 15)
  const sourceBlob = await fetchImageBlobThroughProxy(cleanUrl)

  onProgress?.("removing-bg", 35)
  const { removeBackground } = await import("@imgly/background-removal")
  const rawCutoutBlob = await removeBackground(sourceBlob, {
    model: "isnet_quint8",
    output: { format: "image/png", quality: 0.92 },
    progress: (_key: string, current: number, total: number) => {
      if (total > 0) {
        const ratio = Math.min(1, Math.max(0, current / total))
        onProgress?.("removing-bg", 35 + Math.round(ratio * 48))
      }
    },
  })

  onProgress?.("trimming-halo", 86)
  const refined = await refineCutoutTrimWhiteHaloAndCrop(rawCutoutBlob)

  onProgress?.("saving", 94)
  await saveCachedCutout({
    cacheKey: cleanUrl,
    imageUrl: cleanUrl,
    productName,
    width: refined.width,
    height: refined.height,
    blob: refined.blob,
    haloTrimmed: true,
    updatedAt: Date.now(),
  })

  onProgress?.("ready", 100)
  return {
    objectUrl: URL.createObjectURL(refined.blob),
    blob: refined.blob,
    fromCache: false,
    width: refined.width,
    height: refined.height,
  }
}

export interface AiTryOnSubmitResult {
  ok: boolean
  status: number
  resultImageUrl?: string
  provider?: string
  message: string
}

/**
 * Submits hands-free or manual captured photo + garment image to Quân's Backend AI Virtual Try-On Portal (`POST /api/ar/try-on`).
 * Uses a 65s request timeout per candidate backend to accommodate Fashn.ai / Replicate IDM-VTON inference latency.
 */
export async function submitAiTryOnRequest(params: {
  personImageDataUrl: string
  garmentImageUrl: string
  productName?: string
  category?: string
  userId?: string
}): Promise<AiTryOnSubmitResult> {
  const customEndpoint = String(
    ((import.meta as any).env?.VITE_AI_TRYON_ENDPOINT as string) || ""
  ).trim()
  const session = getStoredAuthSession()
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`
  }

  const candidateUrls = customEndpoint
    ? [customEndpoint]
    : getCandidateApiBases().map((base) => `${base}/api/ar/try-on`)

  let lastStatus = 0
  let lastMessage = "Không thể kết nối tới cổng AI Try-On (/api/ar/try-on)."

  for (const url of candidateUrls) {
    const controller = new AbortController()
    const timeoutMs = url.includes("localhost") ? 65000 : 65000
    const timer =
      typeof window !== "undefined"
        ? window.setTimeout(() => controller.abort(), timeoutMs)
        : 0

    try {
      const res = await fetch(url, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          personImage: params.personImageDataUrl,
          garmentImageUrl: params.garmentImageUrl,
          garmentImage: params.garmentImageUrl,
          garmentUrl: params.garmentImageUrl,
          garmentDescription: params.productName || "Fashion garment",
          category: params.category || "tops",
          userId: params.userId || session?.user?.id || "guest",
        }),
      })

      lastStatus = res.status
      const json = await res.json().catch(() => null)
      const img =
        json?.resultImageUrl ||
        json?.data?.resultImageUrl ||
        json?.imageUrl ||
        json?.data?.imageUrl ||
        json?.dataUrl ||
        json?.data?.dataUrl

      if (res.ok && img) {
        return {
          ok: true,
          status: res.status,
          resultImageUrl: img,
          provider: json?.provider || json?.data?.provider || "ai-vton",
          message:
            json?.message || "Đã tạo ảnh AI Try-On ôm sát body thật thành công!",
        }
      }

      lastMessage = json?.message || `HTTP ${res.status}`
      if (res.status !== 404 && res.status >= 400 && res.status < 500) {
        break
      }
    } catch (err) {
      lastMessage =
        err instanceof Error
          ? err.message
          : "Mạng gián đoạn khi gọi AI Try-On."
    } finally {
      if (timer) window.clearTimeout(timer)
    }
  }

  return {
    ok: false,
    status: lastStatus,
    message: lastMessage,
  }
}

