import { API_URL } from "../constants"
import { fetchWithLocalhostTimeout } from "./ttsAudioService"

const RENDER_API_URL = "https://api-dealping-be-flashsale.onrender.com"
const DB_NAME = "dealping_ar_wardrobe"
const DB_VERSION = 1
const STORE_NAME = "cutouts"
const MAX_CACHE_ITEMS = 24

export type ArCutoutStage =
  | "cache-hit"
  | "fetching"
  | "removing-bg"
  | "saving"
  | "ready"

export interface CutoutRecord {
  cacheKey: string
  imageUrl: string
  productName: string
  width: number
  height: number
  blob: Blob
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
  if (cached && cached.blob && cached.blob.size > 0) {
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
  const cutoutBlob = await removeBackground(sourceBlob, {
    model: "isnet_quint8",
    output: { format: "image/png", quality: 0.92 },
    progress: (_key: string, current: number, total: number) => {
      if (total > 0) {
        const ratio = Math.min(1, Math.max(0, current / total))
        onProgress?.("removing-bg", 35 + Math.round(ratio * 55))
      }
    },
  })

  onProgress?.("saving", 92)
  const dims = await measureImageDimensions(cutoutBlob)
  await saveCachedCutout({
    cacheKey: cleanUrl,
    imageUrl: cleanUrl,
    productName,
    width: dims.width,
    height: dims.height,
    blob: cutoutBlob,
    updatedAt: Date.now(),
  })

  onProgress?.("ready", 100)
  return {
    objectUrl: URL.createObjectURL(cutoutBlob),
    blob: cutoutBlob,
    fromCache: false,
    width: dims.width,
    height: dims.height,
  }
}

