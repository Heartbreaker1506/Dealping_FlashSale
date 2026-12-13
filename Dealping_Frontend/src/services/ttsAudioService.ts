import { API_URL } from "../constants"

const RENDER_API_URL = "https://api-dealping-be-flashsale.onrender.com"
const ttsCache = new Map<string, string>()

let sharedAudioCtx: AudioContext | null = null
let hasWarmedSilenceBuffer = false

export function getCandidateApiBases(): string[] {
  const primary = API_URL.replace(/\/$/, "")
  const bases = [primary]
  if (!bases.includes(RENDER_API_URL)) {
    bases.push(RENDER_API_URL)
  }
  return bases
}

/**
 * Unlocks/resumes a shared AudioContext synchronously inside a user tap/click handler.
 * Essential on iOS Safari and mobile browsers where `new Audio().play()` after async fetch is blocked.
 */
export function unlockSharedAudioContext(): AudioContext | null {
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
    if (!hasWarmedSilenceBuffer && sharedAudioCtx.state === "running") {
      hasWarmedSilenceBuffer = true
      const buf = sharedAudioCtx.createBuffer(1, 1, 22050)
      const src = sharedAudioCtx.createBufferSource()
      src.buffer = buf
      src.connect(sharedAudioCtx.destination)
      src.start(0)
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

export async function fetchWithLocalhostTimeout(
  url: string,
  init: RequestInit,
  isLocalhostTarget: boolean
): Promise<Response> {
  const controller = new AbortController()
  const timeoutMs = isLocalhostTarget ? 1800 : 18000
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

export async function fetchTtsDataUrl(rawText: string): Promise<string> {
  const clean = rawText.trim()
  if (!clean) throw new Error("Empty TTS text")

  const cached = ttsCache.get(clean)
  if (cached) return cached

  for (const base of getCandidateApiBases()) {
    try {
      const res = await fetchWithLocalhostTimeout(
        `${base}/api/ai/tts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: clean,
            voice: "vi-VN-HoaiMyNeural",
            format: "json",
          }),
        },
        base.includes("localhost")
      )
      if (!res.ok) continue
      const json = await res.json()
      const dataUrl: string =
        json?.dataUrl ||
        json?.data?.dataUrl ||
        (json?.audioBase64
          ? `data:${json.mimeType || "audio/mpeg"};base64,${json.audioBase64}`
          : "")
      if (dataUrl) {
        ttsCache.set(clean, dataUrl)
        return dataUrl
      }
    } catch {
      // Try next candidate backend
    }
  }

  throw new Error("TTS service unavailable")
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const commaIdx = dataUrl.indexOf(",")
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
  const binary = window.atob(base64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

export interface PlaybackHandle {
  stop: () => void
}

/**
 * Plays a TTS data URL preferring pre-unlocked Web Audio AudioBufferSourceNode
 * (works after async fetch on mobile/iOS and feeds accurate FFT frequency bars),
 * with transparent HTMLAudioElement fallback.
 */
export async function playTtsAudioDataUrl(
  dataUrl: string,
  options: {
    barCount?: number
    onStart?: () => void
    onEnd?: () => void
    onFrequencyFrame?: (bars: number[]) => void
  } = {}
): Promise<PlaybackHandle> {
  const barCount = options.barCount ?? 17
  let stopped = false
  let rafId = 0
  let bufferSource: AudioBufferSourceNode | null = null
  let htmlAudio: HTMLAudioElement | null = null

  const cleanupRaf = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
  }

  const stop = () => {
    if (stopped) return
    stopped = true
    cleanupRaf()
    if (bufferSource) {
      try {
        bufferSource.onended = null
        bufferSource.stop()
        bufferSource.disconnect()
      } catch {}
      bufferSource = null
    }
    if (htmlAudio) {
      try {
        htmlAudio.onplay = null
        htmlAudio.onended = null
        htmlAudio.onerror = null
        htmlAudio.pause()
        htmlAudio.currentTime = 0
        htmlAudio.src = ""
      } catch {}
      htmlAudio = null
    }
  }

  const ctx = unlockSharedAudioContext()
  if (ctx) {
    try {
      if (ctx.state === "suspended") {
        await ctx.resume()
      }
      const rawBuf = dataUrlToArrayBuffer(dataUrl)
      const audioBuffer = await ctx.decodeAudioData(rawBuf)
      if (stopped) return { stop }

      const source = ctx.createBufferSource()
      source.buffer = audioBuffer
      bufferSource = source

      const analyser = ctx.createAnalyser()
      analyser.fftSize = 64
      analyser.smoothingTimeConstant = 0.72
      source.connect(analyser)
      analyser.connect(ctx.destination)

      const freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
      const mid = Math.floor(barCount / 2)

      source.onended = () => {
        if (stopped) return
        cleanupRaf()
        options.onEnd?.()
      }

      const tick = () => {
        if (stopped) return
        analyser.getByteFrequencyData(freqData)
        if (options.onFrequencyFrame) {
          const nextBars: number[] = []
          for (let i = 0; i < barCount; i += 1) {
            const dist = Math.abs(i - mid)
            const bin = Math.min(freqData.length - 1, dist + 1)
            const amp = freqData[bin] / 255
            nextBars.push(Math.max(0.14, Math.min(1, amp * 1.28)))
          }
          options.onFrequencyFrame(nextBars)
        }
        rafId = window.requestAnimationFrame(tick)
      }

      options.onStart?.()
      source.start(0)
      rafId = window.requestAnimationFrame(tick)
      return { stop }
    } catch {
      // Fall back to HTMLAudioElement cleanly below
    }
  }

  const audio = new Audio(dataUrl)
  audio.crossOrigin = "anonymous"
  audio.preload = "auto"
  audio.setAttribute("playsinline", "true")
  htmlAudio = audio

  const tickFallback = (now: number) => {
    if (stopped || audio.paused || audio.ended) return
    if (options.onFrequencyFrame) {
      const t = now * 0.001
      const mid = Math.floor(barCount / 2)
      const bars: number[] = []
      for (let i = 0; i < barCount; i += 1) {
        const env = 1 - (Math.abs(i - mid) / Math.max(1, mid)) * 0.55
        const wave = 0.38 + 0.32 * Math.sin(t * 14 + i * 0.7)
        bars.push(Math.max(0.14, Math.min(1, wave * env)))
      }
      options.onFrequencyFrame(bars)
    }
    rafId = window.requestAnimationFrame(tickFallback)
  }

  audio.onplay = () => {
    if (stopped) return
    options.onStart?.()
    rafId = window.requestAnimationFrame(tickFallback)
  }
  audio.onended = () => {
    if (stopped) return
    cleanupRaf()
    options.onEnd?.()
  }
  audio.onerror = () => {
    if (stopped) return
    cleanupRaf()
    options.onEnd?.()
  }

  await audio.play()
  return { stop }
}

