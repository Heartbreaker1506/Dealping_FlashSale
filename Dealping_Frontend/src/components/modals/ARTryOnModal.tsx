import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  Camera,
  Download,
  ImagePlus,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Timer,
  Upload,
  X,
} from "lucide-react"
import {
  ArCutoutStage,
  CutoutRecord,
  MediaPermissionGuide,
  PlaybackHandle,
  cutProductImageWithCache,
  fetchTtsDataUrl,
  getProxiedImageUrl,
  handleImageErrorWithProxy,
  listCachedCutouts,
  openBuyLinkAndTrackCashback,
  playTtsAudioDataUrl,
  preloadBackgroundRemoval,
  pricingService,
  requestCameraStream,
  submitAiTryOnRequest,
  trackingApiService,
  unlockSharedAudioContext,
} from "../../services"

export interface ARTryOnProduct {
  productName: string
  imageUrl?: string | null
  images?: string[]
  galleryUrls?: string[]
  price?: number
  buyUrl?: string | null
}

interface ARTryOnModalProps {
  isOpen: boolean
  onClose: () => void
  product: ARTryOnProduct | null
  slotNum?: number
}

interface PoseSmoothingState {
  hasPose: boolean
  hasHips: boolean
  framedForHandsFree: boolean
  cx: number
  cy: number
  widthPx: number
  heightPx: number
  angle: number
  ls?: [number, number]
  rs?: [number, number]
  lh?: [number, number]
  rh?: [number, number]
}

interface QuickGarmentOption {
  cacheKey: string
  imageUrl: string
  productName: string
  isCustomSingle?: boolean
}

const DEFAULT_DEMO_GARMENT =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 360">
      <defs>
        <linearGradient id="t" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#22d3ee"/>
          <stop offset="55%" stop-color="#3b82f6"/>
          <stop offset="100%" stop-color="#a855f7"/>
        </linearGradient>
      </defs>
      <path d="M98 28 C125 56 195 56 222 28 L296 76 L266 154 L228 134 L228 334 L92 334 L92 134 L54 154 L24 76 Z"
        fill="url(#t)" stroke="#ffffff" stroke-width="4" stroke-linejoin="round"/>
      <path d="M126 42 Q160 72 194 42" fill="none" stroke="#0f172a" stroke-width="5" opacity="0.45"/>
      <text x="160" y="190" font-family="system-ui,sans-serif" font-size="22" font-weight="900" fill="#ffffff" text-anchor="middle" opacity="0.92">DEALPING</text>
      <text x="160" y="216" font-family="system-ui,sans-serif" font-size="13" font-weight="700" fill="#e0f2fe" text-anchor="middle" opacity="0.85">DEALPING 3D AR</text>
    </svg>`
  )

const STAGE_LABELS: Record<ArCutoutStage, string> = {
  "cache-hit": "⚡ Đã tải từ IndexedDB Cache",
  fetching: "🌐 Đang tải ảnh qua Proxy CORS...",
  "removing-bg": "✂️ AI đang tách nền trực tiếp...",
  "trimming-halo": "✨ Đang gọt viền trắng & căn cổ áo...",
  saving: "💾 Đang lưu vào Tủ Đồ Cache...",
  ready: "✅ Đã tách nền sạch & neo cổ áo!",
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * Shared torso fit solver from MediaPipe Pose landmarks [11, 12] (shoulders) & [23, 24] (hips).
 * Anchors collar pivot strictly at shoulder midpoint (ls+rs)/2 so neckline never slides to the waist.
 */
function computeTorsoPoseFromLandmarks(
  lm: Array<{ x: number; y: number; visibility?: number }>,
  mapLandmark: (lmX: number, lmY: number) => [number, number],
  w: number,
  h: number,
  prev?: PoseSmoothingState
): PoseSmoothingState | null {
  if (!lm || !lm[11] || !lm[12]) return null

  const ls = mapLandmark(lm[11].x, lm[11].y)
  const rs = mapLandmark(lm[12].x, lm[12].y)
  const hasHips = Boolean(
    lm[23] &&
      lm[24] &&
      (lm[23].visibility ?? 0.5) > 0.28 &&
      (lm[24].visibility ?? 0.5) > 0.28
  )
  const lh = lm[23] ? mapLandmark(lm[23].x, lm[23].y) : undefined
  const rh = lm[24] ? mapLandmark(lm[24].x, lm[24].y) : undefined

  const lsPx: [number, number] = [ls[0] * w, ls[1] * h]
  const rsPx: [number, number] = [rs[0] * w, rs[1] * h]
  const shoulderMidX = (ls[0] + rs[0]) / 2
  const shoulderMidY = (ls[1] + rs[1]) / 2

  const dxPx = lsPx[0] - rsPx[0]
  const dyPx = lsPx[1] - rsPx[1]
  const shoulderSpanPx = Math.hypot(dxPx, dyPx)

  let angle = Math.atan2(dyPx, dxPx)
  if (Math.abs(angle) > Math.PI / 2) {
    angle = angle > 0 ? angle - Math.PI : angle + Math.PI
  }

  let targetWidthPx = Math.min(w * 0.96, Math.max(115, shoulderSpanPx * 1.66))
  let targetHeightPx = targetWidthPx * 1.24
  const targetCx = shoulderMidX
  const targetCy = shoulderMidY

  let hipMidY = shoulderMidY + 0.35
  if (hasHips && lh && rh) {
    const hipMidX = (lh[0] + rh[0]) / 2
    hipMidY = (lh[1] + rh[1]) / 2
    const hipSpanPx = Math.hypot((lh[0] - rh[0]) * w, (lh[1] - rh[1]) * h)
    const torsoLenPx = Math.hypot(
      (hipMidX - shoulderMidX) * w,
      (hipMidY - shoulderMidY) * h
    )
    targetWidthPx = Math.min(
      w * 0.96,
      Math.max(shoulderSpanPx * 1.66, hipSpanPx * 1.82, torsoLenPx * 0.7)
    )
    targetHeightPx = Math.min(
      h * 0.92,
      Math.max(shoulderSpanPx * 1.25, torsoLenPx * 1.18)
    )
  }

  const inBox = (pt?: [number, number]) =>
    Boolean(pt && pt[0] > 0.06 && pt[0] < 0.94 && pt[1] > 0.05 && pt[1] < 0.94)
  const framedForHandsFree = Boolean(
    hasHips &&
      (lm[11].visibility ?? 0) > 0.42 &&
      (lm[12].visibility ?? 0) > 0.42 &&
      (lm[23]?.visibility ?? 0) > 0.4 &&
      (lm[24]?.visibility ?? 0) > 0.4 &&
      inBox(ls) &&
      inBox(rs) &&
      inBox(lh) &&
      inBox(rh) &&
      hipMidY > shoulderMidY + 0.12 &&
      targetWidthPx < w * 0.86
  )

  const smooth = Boolean(prev?.hasPose)
  return {
    hasPose: true,
    hasHips,
    framedForHandsFree,
    cx: smooth && prev ? lerp(prev.cx, targetCx, 0.32) : targetCx,
    cy: smooth && prev ? lerp(prev.cy, targetCy, 0.32) : targetCy,
    widthPx: smooth && prev ? lerp(prev.widthPx, targetWidthPx, 0.28) : targetWidthPx,
    heightPx: smooth && prev ? lerp(prev.heightPx, targetHeightPx, 0.28) : targetHeightPx,
    angle: smooth && prev ? lerp(prev.angle, angle, 0.26) : angle,
    ls,
    rs,
    lh: hasHips ? lh : undefined,
    rh: hasHips ? rh : undefined,
  }
}

export function ARTryOnModal({
  isOpen,
  onClose,
  product,
  slotNum = 1,
}: ARTryOnModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const portraitFileInputRef = useRef<HTMLInputElement | null>(null)
  const garmentFileInputRef = useRef<HTMLInputElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const landmarkerRef = useRef<any>(null)
  const rafRef = useRef<number | null>(null)
  const garmentImgRef = useRef<HTMLImageElement | null>(null)
  const portraitImgRef = useRef<HTMLImageElement | null>(null)
  const poseStateRef = useRef<PoseSmoothingState>({
    hasPose: false,
    hasHips: false,
    framedForHandsFree: false,
    cx: 0.5,
    cy: 0.3,
    widthPx: 270,
    heightPx: 320,
    angle: 0,
  })
  const voiceHandleRef = useRef<PlaybackHandle | null>(null)
  const lastNudgeAtRef = useRef<number>(0)
  const stableFrameSinceRef = useRef<number | null>(null)

  const [cutoutUrl, setCutoutUrl] = useState<string>("")
  const [cutoutStatus, setCutoutStatus] = useState<string>(
    "Sẵn sàng tách nền AR"
  )
  const [cutoutProgress, setCutoutProgress] = useState<number>(0)
  const [isCutting, setIsCutting] = useState<boolean>(false)
  const [cutoutError, setCutoutError] = useState<string | null>(null)
  const [fromCache, setFromCache] = useState<boolean>(false)
  const [wardrobeList, setWardrobeList] = useState<CutoutRecord[]>([])
  const [customSingleGarments, setCustomSingleGarments] = useState<
    QuickGarmentOption[]
  >([])
  const [showUrlPasteInput, setShowUrlPasteInput] = useState<boolean>(false)
  const [pastedGarmentUrl, setPastedGarmentUrl] = useState<string>("")
  const [showSkeletonOverlay, setShowSkeletonOverlay] = useState<boolean>(true)

  const [activeProductTitle, setActiveProductTitle] = useState<string>(
    "Mẫu Áo 3D Chuẩn Form"
  )
  const [activeImageUrl, setActiveImageUrl] = useState<string>("")

  // Camera & AR tracking state
  const [cameraActive, setCameraActive] = useState<boolean>(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [cameraPermissionGuide, setCameraPermissionGuide] =
    useState<MediaPermissionGuide | null>(null)
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user")
  const [poseStatus, setPoseStatus] = useState<
    "idle" | "loading-model" | "ready" | "error"
  >("idle")
  const [poseLocked, setPoseLocked] = useState<boolean>(false)
  const [hipsLocked, setHipsLocked] = useState<boolean>(false)
  const [handsFreeReady, setHandsFreeReady] = useState<boolean>(false)
  const [handsFreeMode, setHandsFreeMode] = useState<boolean>(false)
  const [countdownSec, setCountdownSec] = useState<number | null>(null)
  const [aiTryOnLoading, setAiTryOnLoading] = useState<boolean>(false)
  const [aiTryOnResultUrl, setAiTryOnResultUrl] = useState<string | null>(null)
  const [aiTryOnProvider, setAiTryOnProvider] = useState<string | null>(null)
  const [showAiTryOnResult, setShowAiTryOnResult] = useState<boolean>(false)
  const [aiTryOnNotice, setAiTryOnNotice] = useState<string | null>(null)
  const [portraitUrl, setPortraitUrl] = useState<string>("")

  // Manual fine-tuning controls for exact fitting
  const [userScale, setUserScale] = useState<number>(1)
  const [offsetX, setOffsetX] = useState<number>(0)
  const [offsetY, setOffsetY] = useState<number>(0)
  const [rotationDeg, setRotationDeg] = useState<number>(0)
  const [opacityPct, setOpacityPct] = useState<number>(95)
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null)

  const refreshWardrobeHistory = useCallback(async () => {
    const items = await listCachedCutouts()
    setWardrobeList(items)
  }, [])

  // Preload bg-removal WASM silently and load IndexedDB wardrobe when opened
  useEffect(() => {
    if (!isOpen) return
    void preloadBackgroundRemoval()
    void refreshWardrobeHistory()
  }, [isOpen, refreshWardrobeHistory])

  // Sync incoming product when modal opens or product changes
  useEffect(() => {
    if (!isOpen) return
    setAiTryOnResultUrl(null)
    setAiTryOnProvider(null)
    setShowAiTryOnResult(false)
    setAiTryOnNotice(null)
    if (product?.imageUrl) {
      setActiveImageUrl(product.imageUrl)
      setActiveProductTitle(product.productName || "Sản phẩm DealPing")
      return
    }
    setActiveImageUrl("")
    setActiveProductTitle(
      product?.productName || "Chọn ảnh sản phẩm hoặc tải ảnh áo đơn để thử AR"
    )
  }, [isOpen, product])

  useEffect(() => {
    setShowAiTryOnResult(false)
  }, [activeImageUrl, portraitUrl])

  // Execute unified cutout pipeline: Proxy -> @imgly/background-removal -> IndexedDB
  useEffect(() => {
    if (!isOpen) return

    let cancelled = false
    let generatedObjectUrl: string | null = null

    const runCutout = async () => {
      if (!activeImageUrl) {
        setCutoutUrl(DEFAULT_DEMO_GARMENT)
        setCutoutStatus("Đang dùng áo mẫu 3D (chọn ảnh sản phẩm hoặc tải ảnh áo đơn để mặc thử)")
        setCutoutProgress(100)
        setCutoutError(null)
        setFromCache(false)
        setIsCutting(false)
        return
      }

      // Skip background removal for local SVG data URIs
      if (activeImageUrl.startsWith("data:image/svg")) {
        setCutoutUrl(activeImageUrl)
        setCutoutProgress(100)
        setIsCutting(false)
        return
      }

      setIsCutting(true)
      setCutoutError(null)
      setCutoutProgress(10)
      setCutoutStatus(STAGE_LABELS.fetching)

      try {
        const result = await cutProductImageWithCache(
          activeImageUrl,
          activeProductTitle,
          (stage, pct) => {
            if (cancelled) return
            const baseLabel = STAGE_LABELS[stage] || "Đang xử lý ảnh AR..."
            setCutoutStatus(
              stage === "removing-bg" && typeof pct === "number"
                ? `✂️ AI đang tách nền trực tiếp (${pct}%)...`
                : baseLabel
            )
            if (typeof pct === "number") setCutoutProgress(pct)
          }
        )

        if (cancelled) {
          URL.revokeObjectURL(result.objectUrl)
          return
        }

        generatedObjectUrl = result.objectUrl
        setCutoutUrl(result.objectUrl)
        setFromCache(result.fromCache)
        setCutoutProgress(100)
        void refreshWardrobeHistory()
      } catch (err) {
        if (cancelled) return
        const message =
          err instanceof Error
            ? err.message
            : "Không thể tách nền sản phẩm này."
        setCutoutError(message)
        setCutoutUrl("")
        setCutoutStatus("Lỗi tách nền ảnh")
      } finally {
        if (!cancelled) setIsCutting(false)
      }
    }

    void runCutout()

    return () => {
      cancelled = true
      if (generatedObjectUrl && generatedObjectUrl.startsWith("blob:")) {
        URL.revokeObjectURL(generatedObjectUrl)
      }
    }
  }, [isOpen, activeImageUrl, activeProductTitle, refreshWardrobeHistory])

  // Load cutout URL into offscreen Image for 60FPS canvas drawing
  useEffect(() => {
    if (!cutoutUrl) {
      garmentImgRef.current = null
      return
    }
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.onload = () => {
      garmentImgRef.current = img
    }
    img.src = cutoutUrl
  }, [cutoutUrl])

  // Load uploaded portrait image and auto-detect Shoulders & Hips via pose_landmarker_lite.task
  useEffect(() => {
    if (!portraitUrl) {
      portraitImgRef.current = null
      return
    }
    let cancelled = false
    const img = new Image()
    img.onload = async () => {
      if (cancelled) return
      portraitImgRef.current = img

      const canvas = canvasRef.current
      const w = canvas?.width || 540
      const h = canvas?.height || 720
      const scale = Math.max(w / img.width, h / img.height)
      const camOffsetX = (w - img.width * scale) / 2
      const camOffsetY = (h - img.height * scale) / 2

      setPoseStatus("loading-model")
      try {
        const { FilesetResolver, PoseLandmarker } = await import(
          "@mediapipe/tasks-vision"
        )
        const vision = await FilesetResolver.forVisionTasks("/mediapipe-wasm")
        const imgLandmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "/mediapipe-models/pose_landmarker_lite.task",
            delegate: "CPU",
          },
          runningMode: "IMAGE",
          numPoses: 1,
          minPoseDetectionConfidence: 0.4,
        })
        if (!cancelled) {
          const res = imgLandmarker.detect(img)
          const lm = res?.landmarks?.[0]
          const nextPose = lm
            ? computeTorsoPoseFromLandmarks(
                lm,
                (lmX, lmY) => [
                  (camOffsetX + lmX * img.width * scale) / w,
                  (camOffsetY + lmY * img.height * scale) / h,
                ],
                w,
                h
              )
            : null
          if (nextPose) {
            poseStateRef.current = nextPose
            setPoseLocked(true)
            setHipsLocked(nextPose.hasHips)
          } else {
            poseStateRef.current.hasPose = false
            setPoseLocked(false)
            setHipsLocked(false)
          }
        }
        imgLandmarker.close()
        if (!cancelled) setPoseStatus("ready")
      } catch {
        if (!cancelled) setPoseStatus("error")
      }
    }
    img.src = portraitUrl
    return () => {
      cancelled = true
    }
  }, [portraitUrl])

  const stopVoiceNudge = useCallback(() => {
    if (voiceHandleRef.current) {
      voiceHandleRef.current.stop()
      voiceHandleRef.current = null
    }
  }, [])

  const speakHandsFreeCue = useCallback(
    async (text: string) => {
      try {
        stopVoiceNudge()
        const url = await fetchTtsDataUrl(text)
        const handle = await playTtsAudioDataUrl(url, {
          onEnd: () => {
            voiceHandleRef.current = null
          },
        })
        voiceHandleRef.current = handle
      } catch {
        // Silent fallback if TTS unavailable
      }
    },
    [stopVoiceNudge]
  )

  const stopCameraAndLandmarker = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    if (landmarkerRef.current && typeof landmarkerRef.current.close === "function") {
      try {
        landmarkerRef.current.close()
      } catch {
        // Ignore WASM teardown noise
      }
      landmarkerRef.current = null
    }
    setCameraActive(false)
    setPoseLocked(false)
    setHipsLocked(false)
    setHandsFreeReady(false)
    setHandsFreeMode(false)
    setCountdownSec(null)
    setPoseStatus("idle")
  }, [])

  useEffect(() => {
    if (!isOpen) {
      stopVoiceNudge()
      stopCameraAndLandmarker()
      setAiTryOnResultUrl(null)
      setAiTryOnProvider(null)
      setShowAiTryOnResult(false)
      setAiTryOnNotice(null)
    }
  }, [isOpen, stopCameraAndLandmarker, stopVoiceNudge])

  useEffect(() => {
    return () => {
      stopVoiceNudge()
      stopCameraAndLandmarker()
    }
  }, [stopCameraAndLandmarker, stopVoiceNudge])

  const initPoseLandmarker = useCallback(async () => {
    setPoseStatus("loading-model")
    try {
      const { FilesetResolver, PoseLandmarker } = await import(
        "@mediapipe/tasks-vision"
      )
      const vision = await FilesetResolver.forVisionTasks("/mediapipe-wasm")
      const localModelPath = "/mediapipe-models/pose_landmarker_lite.task"

      try {
        landmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: localModelPath,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        })
      } catch {
        try {
          landmarkerRef.current = await PoseLandmarker.createFromOptions(
            vision,
            {
              baseOptions: {
                modelAssetPath: localModelPath,
                delegate: "CPU",
              },
              runningMode: "VIDEO",
              numPoses: 1,
              minPoseDetectionConfidence: 0.45,
              minPosePresenceConfidence: 0.45,
              minTrackingConfidence: 0.45,
            }
          )
        } catch {
          landmarkerRef.current = await PoseLandmarker.createFromOptions(
            vision,
            {
              baseOptions: {
                modelAssetPath:
                  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
                delegate: "CPU",
              },
              runningMode: "VIDEO",
              numPoses: 1,
            }
          )
        }
      }

      setPoseStatus("ready")
    } catch {
      setPoseStatus("error")
    }
  }, [])

  const startCamera = useCallback(
    async (mode: "user" | "environment" = facingMode) => {
      stopCameraAndLandmarker()
      setCameraError(null)
      setCameraPermissionGuide(null)
      setPortraitUrl("")

      const result = await requestCameraStream(mode)
      if (!result.stream) {
        setCameraPermissionGuide(result.guide)
        setCameraError(result.guide.message)
        setCameraActive(false)
        return
      }

      try {
        streamRef.current = result.stream
        if (videoRef.current) {
          videoRef.current.setAttribute("playsinline", "true")
          videoRef.current.muted = true
          videoRef.current.srcObject = result.stream
          await videoRef.current.play()
        }
        setCameraActive(true)
        void initPoseLandmarker()
      } catch {
        result.stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        setCameraError(
          "Không khởi động được khung hình Camera. Hãy kiểm tra quyền Camera trên trình duyệt rồi bấm thử lại."
        )
        setCameraActive(false)
      }
    },
    [facingMode, initPoseLandmarker, stopCameraAndLandmarker]
  )

  // Auto-start camera when opening Tủ Đồ AR so shoulder+hip tracking engages immediately
  useEffect(() => {
    if (!isOpen || cameraActive || portraitUrl) return
    const timer = window.setTimeout(() => {
      void startCamera("user")
    }, 120)
    return () => window.clearTimeout(timer)
  }, [isOpen])

  // 60FPS render loop combining Camera / Portrait / Cosmic Stage + Shoulder-Hip Auto-Fit Garment
  useEffect(() => {
    if (!isOpen) return

    let active = true
    let lastPoseTs = 0

    const drawFrame = () => {
      if (!active) return
      const canvas = canvasRef.current
      if (!canvas) {
        rafRef.current = requestAnimationFrame(drawFrame)
        return
      }
      const ctx = canvas.getContext("2d")
      if (!ctx) {
        rafRef.current = requestAnimationFrame(drawFrame)
        return
      }

      const w = canvas.width
      const h = canvas.height
      ctx.clearRect(0, 0, w, h)

      const video = videoRef.current
      const isFrontCam = facingMode === "user"

      if (cameraActive && video && video.readyState >= 2) {
        const vw = video.videoWidth || w
        const vh = video.videoHeight || h
        const scale = Math.max(w / vw, h / vh)
        const dw = vw * scale
        const dh = vh * scale
        const camOffsetX = (w - dw) / 2
        const camOffsetY = (h - dh) / 2

        ctx.save()
        if (isFrontCam) {
          ctx.translate(w, 0)
          ctx.scale(-1, 1)
        }
        ctx.drawImage(video, camOffsetX, camOffsetY, dw, dh)
        ctx.restore()

        // Map raw MediaPipe normalized landmark (0..1 of vw/vh) cleanly to exact canvas pixels
        const mapLandmark = (lmX: number, lmY: number): [number, number] => {
          const rx = (isFrontCam ? 1 - lmX : lmX) * vw
          const ry = lmY * vh
          return [(camOffsetX + rx * scale) / w, (camOffsetY + ry * scale) / h]
        }

        const now = performance.now()
        if (landmarkerRef.current && now - lastPoseTs > 28) {
          lastPoseTs = now
          try {
            const res = landmarkerRef.current.detectForVideo(video, now)
            const lm = res?.landmarks?.[0]
            const nextPose = lm
              ? computeTorsoPoseFromLandmarks(
                  lm,
                  mapLandmark,
                  w,
                  h,
                  poseStateRef.current
                )
              : null
            if (nextPose) {
              poseStateRef.current = nextPose
              setPoseLocked(true)
              setHipsLocked(nextPose.hasHips)
              setHandsFreeReady(nextPose.framedForHandsFree)
            } else {
              poseStateRef.current.hasPose = false
              poseStateRef.current.hasHips = false
              poseStateRef.current.framedForHandsFree = false
              setPoseLocked(false)
              setHipsLocked(false)
              setHandsFreeReady(false)
            }
          } catch {
            // Keep smooth previous frame if detector hiccups
          }
        }
      } else if (portraitImgRef.current) {
        const pImg = portraitImgRef.current
        const scale = Math.max(w / pImg.width, h / pImg.height)
        const dw = pImg.width * scale
        const dh = pImg.height * scale
        ctx.drawImage(pImg, (w - dw) / 2, (h - dh) / 2, dw, dh)
      } else {
        // Futuristic cosmic studio mannequin backdrop when neither camera nor portrait is active
        const grad = ctx.createLinearGradient(0, 0, w, h)
        grad.addColorStop(0, "#050914")
        grad.addColorStop(0.5, "#0b132b")
        grad.addColorStop(1, "#120c2c")
        ctx.fillStyle = grad
        ctx.fillRect(0, 0, w, h)

        ctx.strokeStyle = "rgba(34, 211, 238, 0.14)"
        ctx.lineWidth = 1
        for (let gx = 40; gx < w; gx += 40) {
          ctx.beginPath()
          ctx.moveTo(gx, 0)
          ctx.lineTo(gx, h)
          ctx.stroke()
        }
        for (let gy = 40; gy < h; gy += 40) {
          ctx.beginPath()
          ctx.moveTo(0, gy)
          ctx.lineTo(w, gy)
          ctx.stroke()
        }

        ctx.fillStyle = "rgba(148, 163, 184, 0.14)"
        ctx.beginPath()
        ctx.arc(w / 2, h * 0.2, 34, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(w * 0.28, h * 0.31)
        ctx.quadraticCurveTo(w * 0.5, h * 0.26, w * 0.72, h * 0.31)
        ctx.lineTo(w * 0.67, h * 0.85)
        ctx.lineTo(w * 0.33, h * 0.85)
        ctx.closePath()
        ctx.fill()
      }

      // Optional glowing skeletal joint dots on detected Shoulders & Hips (Camera or Portrait Photo)
      const pose = poseStateRef.current
      const isPoseBodyActive = cameraActive || Boolean(portraitImgRef.current)
      if (showSkeletonOverlay && isPoseBodyActive && pose.hasPose) {
        const pts = [pose.ls, pose.rs, pose.lh, pose.rh].filter(
          Boolean
        ) as Array<[number, number]>
        ctx.save()
        if (pose.ls && pose.rs) {
          ctx.strokeStyle = "rgba(34, 211, 238, 0.65)"
          ctx.lineWidth = 2
          ctx.setLineDash([5, 5])
          ctx.beginPath()
          ctx.moveTo(pose.ls[0] * w, pose.ls[1] * h)
          ctx.lineTo(pose.rs[0] * w, pose.rs[1] * h)
          if (pose.lh && pose.rh) {
            ctx.lineTo(pose.rh[0] * w, pose.rh[1] * h)
            ctx.lineTo(pose.lh[0] * w, pose.lh[1] * h)
            ctx.closePath()
          }
          ctx.stroke()
          ctx.setLineDash([])
        }
        for (const [nx, ny] of pts) {
          ctx.fillStyle = "#22D3EE"
          ctx.shadowColor = "rgba(34, 211, 238, 0.9)"
          ctx.shadowBlur = 10
          ctx.beginPath()
          ctx.arc(nx * w, ny * h, 5.5, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }

      // Draw transparent garment PNG anchored directly from collarbone midpoint (ls+rs)/2 down to hips
      const gImg = garmentImgRef.current
      if (gImg && gImg.width > 0 && gImg.height > 0) {
        const useTrackedPose = pose.hasPose && isPoseBodyActive
        const baseCollarX = (useTrackedPose ? pose.cx : 0.5) * w
        const baseCollarY = (useTrackedPose ? pose.cy : 0.3) * h
        const baseW = useTrackedPose ? pose.widthPx : w * 0.54

        const naturalH = baseW * (gImg.height / gImg.width)
        const fittedH =
          useTrackedPose && pose.hasHips
            ? lerp(naturalH, pose.heightPx, 0.58)
            : naturalH

        const drawW = baseW * userScale
        const drawH = fittedH * userScale
        const drawX = baseCollarX + offsetX * (w * 0.38)
        const drawY = baseCollarY + offsetY * (h * 0.35)
        const angleRad =
          (useTrackedPose ? pose.angle : 0) + (rotationDeg * Math.PI) / 180

        ctx.save()
        ctx.globalAlpha = Math.max(0.2, Math.min(1, opacityPct / 100))
        ctx.translate(drawX, drawY)
        ctx.rotate(angleRad)
        ctx.shadowColor = "rgba(0, 0, 0, 0.45)"
        ctx.shadowBlur = 18
        // Anchor top collarbone edge slightly above shoulder line (-4% of height) so collar never slides down
        ctx.drawImage(gImg, -drawW / 2, -drawH * 0.04, drawW, drawH)
        ctx.restore()
      }

      rafRef.current = requestAnimationFrame(drawFrame)
    }

    rafRef.current = requestAnimationFrame(drawFrame)
    return () => {
      active = false
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [
    isOpen,
    cameraActive,
    facingMode,
    showSkeletonOverlay,
    userScale,
    offsetX,
    offsetY,
    rotationDeg,
    opacityPct,
  ])

  const captureCleanVideoPortrait = useCallback((): string | null => {
    const video = videoRef.current
    if (!video || video.readyState < 2) return null
    const off = document.createElement("canvas")
    off.width = 540
    off.height = 720
    const oCtx = off.getContext("2d")
    if (!oCtx) return null
    const vw = video.videoWidth || 540
    const vh = video.videoHeight || 720
    const scale = Math.max(540 / vw, 720 / vh)
    const dw = vw * scale
    const dh = vh * scale
    if (facingMode === "user") {
      oCtx.translate(540, 0)
      oCtx.scale(-1, 1)
    }
    oCtx.drawImage(video, (540 - dw) / 2, (720 - dh) / 2, dw, dh)
    return off.toDataURL("image/jpeg", 0.92)
  }, [facingMode])

  const runAiTryOnPipeline = useCallback(
    async (personImageDataUrl: string) => {
      if (!activeImageUrl || activeImageUrl.startsWith("data:image/svg")) {
        setAiTryOnNotice(
          "Vui lòng chọn 1 ảnh áo Shopee hoặc tải ảnh áo đơn lên trước khi gửi AI Try-On — đang giữ ảnh 3D AR tại máy."
        )
        return
      }

      setAiTryOnLoading(true)
      setAiTryOnResultUrl(null)
      setShowAiTryOnResult(false)
      setAiTryOnNotice(null)

      const res = await submitAiTryOnRequest({
        personImageDataUrl,
        garmentImageUrl: activeImageUrl,
        productName: activeProductTitle,
        category: "tops",
        userId: trackingApiService.getUserId(),
      })

      setAiTryOnLoading(false)
      if (res.ok && res.resultImageUrl) {
        setAiTryOnResultUrl(res.resultImageUrl)
        setAiTryOnProvider(res.provider || "ai-vton")
        setShowAiTryOnResult(true)
        setAiTryOnNotice("✨ Ảnh AI Try-On ôm sát body thật đã sẵn sàng!")
      } else {
        setAiTryOnNotice(res.message)
      }
    },
    [activeImageUrl, activeProductTitle]
  )

  const handleRunManualAiTryOn = useCallback(async () => {
    const rawPhoto = portraitUrl || captureCleanVideoPortrait()
    if (!rawPhoto) {
      setAiTryOnNotice(
        "Vui lòng bấm 'Bật Cam AR' hoặc 'Tải Ảnh' trước khi chạy Mặc Thử AI Siêu Thực."
      )
      return
    }
    await runAiTryOnPipeline(rawPhoto)
  }, [portraitUrl, captureCleanVideoPortrait, runAiTryOnPipeline])

  const executeHandsFreeCaptureAndAiTryOn = useCallback(async () => {
    const rawPhoto = captureCleanVideoPortrait()
    setHandsFreeMode(false)
    setCountdownSec(null)
    stopCameraAndLandmarker()
    if (!rawPhoto) return

    setPortraitUrl(rawPhoto)
    await runAiTryOnPipeline(rawPhoto)
  }, [captureCleanVideoPortrait, runAiTryOnPipeline, stopCameraAndLandmarker])

  // Hands-free frame evaluator: nudges user to step back until shoulders+hips fit cleanly for 1.5s, then starts 3-2-1
  useEffect(() => {
    if (!handsFreeMode || !cameraActive || countdownSec !== null) return

    const checkInterval = window.setInterval(() => {
      if (poseStateRef.current.framedForHandsFree) {
        if (stableFrameSinceRef.current === null) {
          stableFrameSinceRef.current = Date.now()
        } else if (Date.now() - stableFrameSinceRef.current >= 1500) {
          stableFrameSinceRef.current = null
          setCountdownSec(3)
          void speakHandsFreeCue("Vừa khung rồi, chuẩn bị ba, hai, một!")
        }
      } else {
        stableFrameSinceRef.current = null
        if (Date.now() - lastNudgeAtRef.current >= 7000) {
          lastNudgeAtRef.current = Date.now()
          void speakHandsFreeCue(
            "Bạn lùi ra sau một chút cho đủ khung hình nhé"
          )
        }
      }
    }, 180)

    return () => window.clearInterval(checkInterval)
  }, [handsFreeMode, cameraActive, countdownSec, speakHandsFreeCue])

  // 3 -> 2 -> 1 -> Capture timer
  useEffect(() => {
    if (countdownSec === null) return
    if (countdownSec <= 0) {
      void executeHandsFreeCaptureAndAiTryOn()
      return
    }
    const timer = window.setTimeout(() => {
      setCountdownSec((prev) => (prev !== null ? prev - 1 : null))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [countdownSec, executeHandsFreeCaptureAndAiTryOn])

  const handleCaptureSnapshot = () => {
    if (showAiTryOnResult && aiTryOnResultUrl) {
      const link = document.createElement("a")
      link.href = aiTryOnResultUrl
      link.target = "_blank"
      link.download = `dealping-ai-tryon-${Date.now()}.png`
      link.click()
      setSnapshotNotice("Đã tải ảnh AI Try-On siêu thực về máy!")
      window.setTimeout(() => setSnapshotNotice(null), 2600)
      return
    }
    const canvas = canvasRef.current
    if (!canvas) return
    const dataUrl = canvas.toDataURL("image/png")
    const link = document.createElement("a")
    link.href = dataUrl
    link.download = `dealping-ar-tryon-${Date.now()}.png`
    link.click()
    setSnapshotNotice("Đã lưu ảnh mặc thử PNG về máy!")
    window.setTimeout(() => setSnapshotNotice(null), 2600)
  }

  const handleResetAdjustments = () => {
    setUserScale(1)
    setOffsetX(0)
    setOffsetY(0)
    setRotationDeg(0)
    setOpacityPct(95)
  }

  const handlePortraitUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    stopCameraAndLandmarker()
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPortraitUrl(reader.result)
        setCameraError(null)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleGarmentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        const title = file.name.replace(/\.[^.]+$/, "") || "Áo đơn tự tải lên"
        const item: QuickGarmentOption = {
          cacheKey: `custom-${Date.now()}`,
          imageUrl: reader.result,
          productName: title,
          isCustomSingle: true,
        }
        setCustomSingleGarments((prev) => [item, ...prev.slice(0, 7)])
        setActiveImageUrl(reader.result)
        setActiveProductTitle(title)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleAddSingleImageUrl = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = pastedGarmentUrl.trim()
    if (!clean.startsWith("http")) return
    const item: QuickGarmentOption = {
      cacheKey: clean,
      imageUrl: clean,
      productName: "Ảnh áo đơn vừa thêm",
      isCustomSingle: true,
    }
    setCustomSingleGarments((prev) => [
      item,
      ...prev.filter((g) => g.imageUrl !== clean).slice(0, 7),
    ])
    setActiveImageUrl(clean)
    setActiveProductTitle("Ảnh áo đơn vừa thêm")
    setPastedGarmentUrl("")
    setShowUrlPasteInput(false)
  }

  // Merge product main photo + galleryUrls + uploaded single-shirt photos + IndexedDB wardrobe cache
  const quickSelectableGarments: QuickGarmentOption[] = React.useMemo(() => {
    const seen = new Set<string>()
    const merged: QuickGarmentOption[] = []

    const pushUnique = (opt: QuickGarmentOption) => {
      const key = (opt.imageUrl || "").trim()
      if (!key || seen.has(key)) return
      seen.add(key)
      merged.push(opt)
    }

    if (product?.imageUrl) {
      pushUnique({
        cacheKey: product.imageUrl,
        imageUrl: product.imageUrl,
        productName: product.productName || "Ảnh chính sản phẩm",
      })
    }
    const combinedGallery = [
      ...(Array.isArray(product?.images) ? product.images : []),
      ...(Array.isArray(product?.galleryUrls) ? product.galleryUrls : []),
    ]
    combinedGallery.forEach((url, idx) => {
      pushUnique({
        cacheKey: url,
        imageUrl: url,
        productName: `Ảnh SP #${idx + 1}`,
      })
    })
    customSingleGarments.forEach(pushUnique)
    wardrobeList.slice(0, 10).forEach((item) =>
      pushUnique({
        cacheKey: item.cacheKey,
        imageUrl: item.imageUrl,
        productName: item.productName,
      })
    )
    return merged
  }, [product, customSingleGarments, wardrobeList])

  if (!isOpen) return null

  return (
    <div
      data-dark-surface="true"
      className="fixed inset-0 z-[60] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-xl animate-fade-in"
    >
      <div className="relative w-full max-w-4xl max-h-[94dvh] bg-[#070b17]/95 border border-cyan-400/35 rounded-3xl shadow-[0_25px_70px_rgba(6,182,212,0.28)] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-gradient-to-r from-cyan-500/10 via-transparent to-violet-500/10">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-400/20 text-cyan-300 border border-cyan-400/40">
                3D AR TRY-ON • SLOT 0{slotNum}
              </span>
              {fromCache && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  IndexedDB Instant
                </span>
              )}
            </div>
            <h2 className="text-sm sm:text-base font-extrabold text-white truncate mt-1">
              {activeProductTitle}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng Tủ Đồ AR"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-center text-slate-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Split Workspace */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* LEFT: Live AR Camera / Studio Canvas */}
          <div className="lg:col-span-7 flex flex-col items-center">
            <div className="relative w-full aspect-[3/4] max-h-[54dvh] lg:max-h-[60dvh] rounded-2xl overflow-hidden border border-cyan-400/30 bg-[#040711] flex items-center justify-center shadow-inner">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="absolute w-px h-px opacity-0 pointer-events-none"
              />
              <canvas
                ref={canvasRef}
                width={540}
                height={720}
                className={`w-full h-full object-cover ${
                  showAiTryOnResult && aiTryOnResultUrl ? "hidden" : "block"
                }`}
              />

              {showAiTryOnResult && aiTryOnResultUrl && (
                <img
                  src={aiTryOnResultUrl}
                  alt={`Ảnh AI Try-On - ${activeProductTitle}`}
                  className="w-full h-full object-contain bg-[#040711]"
                />
              )}

              {/* Hands-free guidance & 3-2-1 countdown overlay */}
              {handsFreeMode && cameraActive && (
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center z-20 p-4">
                  {countdownSec !== null && countdownSec > 0 ? (
                    <div className="w-24 h-24 rounded-full bg-cyan-400/25 border-2 border-cyan-300 backdrop-blur-md flex items-center justify-center shadow-[0_0_40px_rgba(34,211,238,0.6)] animate-pulse">
                      <span className="text-5xl font-black text-white drop-shadow">
                        {countdownSec}
                      </span>
                    </div>
                  ) : (
                    !handsFreeReady && (
                      <div className="mt-auto mb-4 px-3.5 py-2 rounded-2xl bg-amber-500/85 text-slate-950 text-xs font-extrabold text-center shadow-lg">
                        📏 Lùi ra xa chút để camera thấy đủ 2 vai & eo nhé!
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Cutout or AI Try-On Loading Overlay */}
              {(isCutting || aiTryOnLoading) && (
                <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center z-30">
                  <Sparkles className="w-8 h-8 text-cyan-300 animate-spin mb-2" />
                  <p className="text-xs font-extrabold text-white">
                    {aiTryOnLoading
                      ? "🤖 AI VTON (/api/ar/try-on) đang ghép áo ôm body thật..."
                      : cutoutStatus}
                  </p>
                  {aiTryOnLoading ? (
                    <p className="text-[11px] text-cyan-200/80 mt-1">
                      Fashn.ai / IDM-VTON đang xử lý (15–45 giây)
                    </p>
                  ) : (
                    <div className="w-48 h-1.5 rounded-full bg-white/10 mt-2.5 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all duration-300"
                        style={{ width: `${cutoutProgress}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Live Tracking Status Badge */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border ${
                    cameraActive
                      ? poseLocked
                        ? "bg-emerald-500/25 border-emerald-400/50 text-emerald-200"
                        : "bg-amber-500/25 border-amber-400/40 text-amber-200"
                      : "bg-slate-900/75 border-white/15 text-slate-300"
                  }`}
                >
                  {cameraActive || portraitUrl
                    ? poseStatus === "loading-model"
                      ? "⏳ Đang nạp pose_landmarker_lite..."
                      : poseLocked
                        ? hipsLocked
                          ? "🟢 Đã khóa Vai + Hông 3D"
                          : "🟢 Đã khóa Khung Vai 3D"
                        : portraitUrl
                          ? "🖼️ Đã tải ảnh (chỉnh nhẹ nếu bị che vai)"
                          : "📷 Đưa người vào khung để tự khớp áo"
                    : "✨ Studio 3D (Đang bật Camera hoặc Tải ảnh)"}
                </span>

                {(cameraActive || portraitUrl) && (
                  <div className="pointer-events-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowSkeletonOverlay((v) => !v)}
                      className={`px-2 py-1 rounded-full border text-[10px] font-bold cursor-pointer ${
                        showSkeletonOverlay
                          ? "bg-cyan-500/25 border-cyan-400/50 text-cyan-100"
                          : "bg-slate-950/75 border-white/20 text-slate-300"
                      }`}
                    >
                      {showSkeletonOverlay ? "Khớp xương ON" : "Khớp xương OFF"}
                    </button>
                    {cameraActive && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextMode =
                            facingMode === "user" ? "environment" : "user"
                          setFacingMode(nextMode)
                          void startCamera(nextMode)
                        }}
                        className="px-2.5 py-1 rounded-full bg-slate-950/75 hover:bg-slate-900 border border-white/20 text-[10px] font-bold text-white flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Đổi Cam
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Camera Permission Denied / Recovery Guidance Overlay */}
              {!cameraActive && !portraitUrl && cameraPermissionGuide && (
                <div className="absolute inset-0 z-25 bg-slate-950/88 backdrop-blur-md p-4 flex flex-col items-center justify-center text-left overflow-y-auto">
                  <div className="w-full max-w-sm rounded-2xl bg-[#0B1224] border border-amber-400/45 p-3.5 shadow-2xl space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-amber-300">
                          ⚠️ {cameraPermissionGuide.title}
                        </p>
                        <p className="text-[11px] text-slate-200 mt-0.5 leading-snug">
                          {cameraPermissionGuide.message}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCameraPermissionGuide(null)}
                        aria-label="Đóng hướng dẫn Camera"
                        className="text-slate-400 hover:text-white text-xs font-bold px-1 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    <ol className="space-y-1 text-[10.5px] text-cyan-100/90 list-decimal pl-4 leading-snug">
                      {cameraPermissionGuide.steps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void startCamera(facingMode)}
                        className="py-1.5 px-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-violet-500 text-slate-950 font-extrabold text-[11px] cursor-pointer active:scale-95 transition"
                      >
                        🔄 Bật lại Camera
                      </button>
                      <button
                        type="button"
                        onClick={() => portraitFileInputRef.current?.click()}
                        className="py-1.5 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-[11px] cursor-pointer active:scale-95 transition"
                      >
                        🖼️ Tải Ảnh Thay Thế
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {snapshotNotice && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-emerald-500/90 text-slate-950 text-xs font-extrabold shadow-lg">
                  {snapshotNotice}
                </div>
              )}
            </div>

            {cameraError && (
              <p className="mt-2 text-[11px] text-amber-300 text-center px-2">
                {cameraError}
              </p>
            )}

            {aiTryOnNotice && (
              <div className="mt-2 w-full px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-between gap-2 text-[11px] text-cyan-100">
                <span>{aiTryOnNotice}</span>
                {aiTryOnResultUrl && (
                  <button
                    type="button"
                    onClick={() => setShowAiTryOnResult((v) => !v)}
                    className="px-2 py-0.5 rounded bg-white/15 text-[10px] font-bold shrink-0 cursor-pointer"
                  >
                    {showAiTryOnResult
                      ? "📷 Xem Live 3D AR"
                      : `✨ Xem Kết Quả (${aiTryOnProvider || "AI"})`}
                  </button>
                )}
              </div>
            )}

            {/* Quick Stage Action Bar */}
            <div className="mt-2.5 w-full grid grid-cols-2 sm:grid-cols-4 gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowAiTryOnResult(false)
                    setAiTryOnNotice(null)
                    void startCamera(facingMode)
                  }}
                  className="py-2 px-2 rounded-xl bg-gradient-to-r from-cyan-400 to-violet-500 text-slate-950 font-extrabold text-[11px] flex items-center justify-center gap-1 shadow-md active:scale-95 transition cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Bật Cam AR</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    stopVoiceNudge()
                    stopCameraAndLandmarker()
                  }}
                  className="py-2 px-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Tắt Cam</span>
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  unlockSharedAudioContext()
                  setShowAiTryOnResult(false)
                  setAiTryOnNotice(null)
                  if (handsFreeMode) {
                    stopVoiceNudge()
                    setHandsFreeMode(false)
                    setCountdownSec(null)
                    return
                  }
                  if (!cameraActive) {
                    await startCamera("user")
                  }
                  stableFrameSinceRef.current = null
                  lastNudgeAtRef.current = 0
                  setHandsFreeMode(true)
                }}
                className={`py-2 px-2 rounded-xl border font-extrabold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer ${
                  handsFreeMode
                    ? "bg-amber-400 text-slate-950 border-amber-300 shadow-lg"
                    : "bg-violet-500/25 hover:bg-violet-500/35 border-violet-400/45 text-violet-100"
                }`}
              >
                <Timer className="w-3.5 h-3.5" />
                <span>{handsFreeMode ? "Hủy 3-2-1" : "Đứng xa tự chụp"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAiTryOnResult(false)
                  portraitFileInputRef.current?.click()
                }}
                className="py-2 px-2 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 text-slate-100 font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-cyan-300" />
                <span>Tải Ảnh</span>
              </button>

              <button
                type="button"
                onClick={handleCaptureSnapshot}
                className="py-2 px-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-bold text-[11px] flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Lưu PNG</span>
              </button>
            </div>

            {/* Direct AI Virtual Try-On Portal CTA + Toggle */}
            <div className="mt-2 w-full flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={aiTryOnLoading}
                onClick={() => void handleRunManualAiTryOn()}
                className="flex-1 min-w-[200px] py-2 px-3 rounded-xl bg-gradient-to-r from-fuchsia-500/90 via-violet-500/90 to-cyan-400/90 hover:brightness-110 disabled:opacity-60 text-white font-extrabold text-[11px] flex items-center justify-center gap-1.5 shadow-md active:scale-[0.99] transition cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {aiTryOnLoading
                    ? "Đang render ảnh mặc thật..."
                    : "✨ Mặc Thử AI Siêu Thực (Fashn / IDM-VTON)"}
                </span>
              </button>

              {aiTryOnResultUrl && (
                <button
                  type="button"
                  onClick={() => setShowAiTryOnResult((v) => !v)}
                  className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-cyan-400/40 text-cyan-200 font-bold text-[11px] cursor-pointer"
                >
                  {showAiTryOnResult
                    ? "📷 Xem Live 3D AR"
                    : `✨ Xem Kết Quả (${aiTryOnProvider || "AI"})`}
                </button>
              )}
            </div>

            <input
              ref={portraitFileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePortraitUpload}
              className="hidden"
            />
          </div>

          {/* RIGHT: Quick 1-Tap Switcher (TOP), Cutout Status, Fit Adjustments & Buy CTA */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              {/* Quick 1-Tap Garment Switcher + Upload/Paste Single Shirt */}
              <div className="p-3 rounded-2xl bg-white/5 border border-cyan-400/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-cyan-200">
                    Đổi nhanh ảnh áo đơn (1 chạm)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowUrlPasteInput((v) => !v)}
                      className="px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[10px] font-bold text-cyan-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" /> Dán link ảnh
                    </button>
                    <button
                      type="button"
                      onClick={() => garmentFileInputRef.current?.click()}
                      className="px-2 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-[10px] font-bold text-violet-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Nạp áo đơn
                    </button>
                  </div>
                </div>

                {showUrlPasteInput && (
                  <form
                    onSubmit={handleAddSingleImageUrl}
                    className="flex items-center gap-1.5 pt-0.5"
                  >
                    <input
                      type="url"
                      value={pastedGarmentUrl}
                      onChange={(e) => setPastedGarmentUrl(e.target.value)}
                      placeholder="Dán URL ảnh 1 chiếc áo (tránh ảnh nhiều người)..."
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-[11px] text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-400 text-slate-950 font-extrabold text-[10px] cursor-pointer shrink-0"
                    >
                      Thử ngay
                    </button>
                  </form>
                )}

                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {quickSelectableGarments.map((item) => {
                    const isSelected = item.imageUrl === activeImageUrl
                    const thumbSrc =
                      item.imageUrl.startsWith("data:") ||
                      item.imageUrl.startsWith("blob:")
                        ? item.imageUrl
                        : getProxiedImageUrl(item.imageUrl)
                    return (
                      <button
                        key={item.cacheKey}
                        type="button"
                        onClick={() => {
                          setActiveImageUrl(item.imageUrl)
                          setActiveProductTitle(item.productName)
                        }}
                        title={item.productName}
                        className={`group flex flex-col items-center gap-1 p-1 rounded-xl border shrink-0 w-16 transition cursor-pointer ${
                          isSelected
                            ? "bg-cyan-400/20 border-cyan-400 shadow-[0_0_14px_rgba(34,211,238,0.35)]"
                            : "bg-slate-900/75 border-white/10 hover:border-white/30"
                        }`}
                      >
                        <div className="w-12 h-11 rounded-lg bg-slate-800/90 overflow-hidden flex items-center justify-center">
                          <img
                            src={thumbSrc}
                            alt={item.productName}
                            className="w-full h-full object-cover"
                            onError={(e) =>
                              handleImageErrorWithProxy(
                                e.currentTarget,
                                item.imageUrl
                              )
                            }
                          />
                        </div>
                        <span className="text-[9px] font-semibold text-slate-200 w-full truncate text-center">
                          {item.productName}
                        </span>
                      </button>
                    )
                  })}

                  {/* Quick Upload Tile right inside thumbnail bar */}
                  <button
                    type="button"
                    onClick={() => garmentFileInputRef.current?.click()}
                    className="flex flex-col items-center justify-center gap-1 p-1 rounded-xl border border-dashed border-violet-400/45 bg-violet-500/10 hover:bg-violet-500/20 text-violet-200 shrink-0 w-16 h-[70px] transition cursor-pointer"
                    title="Tải ảnh áo đơn từ máy"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="text-[9px] font-bold">Thêm ảnh</span>
                  </button>
                </div>
              </div>

              {/* Garment Cutout Preview Box */}
              <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-bold text-cyan-300">
                    Món đồ đang tách nền & mặc thử
                  </span>
                  <button
                    type="button"
                    onClick={() => garmentFileInputRef.current?.click()}
                    className="px-2 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-[10px] font-bold text-violet-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" /> Đổi ảnh đồ
                  </button>
                  <input
                    ref={garmentFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleGarmentUpload}
                    className="hidden"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-16 h-16 rounded-xl bg-[radial-gradient(circle,rgba(34,211,238,0.18),rgba(15,23,42,0.95))] border border-white/15 flex items-center justify-center overflow-hidden shrink-0">
                    {cutoutUrl ? (
                      <img
                        src={cutoutUrl}
                        alt={activeProductTitle}
                        className="w-14 h-14 object-contain"
                      />
                    ) : (
                      <Sparkles className="w-5 h-5 text-cyan-300/60" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-semibold text-white truncate">
                      {cutoutStatus}
                    </p>
                    {product?.price && product.price > 0 && (
                      <p className="text-xs font-extrabold text-emerald-400 mt-0.5">
                        {pricingService.formatVND(product.price)}
                      </p>
                    )}
                    {cutoutError && (
                      <p className="text-[10px] text-rose-300 mt-1 leading-snug">
                        {cutoutError}
                      </p>
                    )}
                  </div>
                </div>

                {product?.images && product.images.length > 1 && (
                  <div className="mt-2.5 pt-2 border-t border-white/10">
                    <span className="text-[10px] font-semibold text-slate-300 block mb-1.5">
                      Chọn ảnh sản phẩm ({product.images.length} ảnh Shopee):
                    </span>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {product.images.slice(0, 8).map((imgUrl, idx) => {
                        const isSelected = activeImageUrl === imgUrl
                        return (
                          <button
                            key={`${imgUrl}-${idx}`}
                            type="button"
                            onClick={() => setActiveImageUrl(imgUrl)}
                            title={`Ảnh #${idx + 1}`}
                            className={`w-10 h-10 rounded-lg overflow-hidden border shrink-0 transition cursor-pointer ${
                              isSelected
                                ? "border-cyan-400 ring-2 ring-cyan-400/50"
                                : "border-white/15 opacity-75 hover:opacity-100"
                            }`}
                          >
                            <img
                              src={imgUrl}
                              alt={`Ảnh ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Manual Fit Adjustment Controls */}
              <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-200">
                    Tinh chỉnh form áo 3D (tự khớp vai–hông)
                  </span>
                  <button
                    type="button"
                    onClick={handleResetAdjustments}
                    className="text-[10px] text-cyan-300 hover:text-cyan-200 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Mặc định
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[10px] text-slate-300">
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Kích cỡ</span>
                      <span className="text-cyan-300 font-bold">
                        {Math.round(userScale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.8}
                      step={0.02}
                      value={userScale}
                      onChange={(e) => setUserScale(Number(e.target.value))}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Độ đậm</span>
                      <span className="text-cyan-300 font-bold">
                        {opacityPct}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={45}
                      max={100}
                      step={1}
                      value={opacityPct}
                      onChange={(e) => setOpacityPct(Number(e.target.value))}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Lệch ngang</span>
                      <span className="text-cyan-300 font-bold">
                        {Math.round(offsetX * 100)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-0.6}
                      max={0.6}
                      step={0.02}
                      value={offsetX}
                      onChange={(e) => setOffsetX(Number(e.target.value))}
                      className="w-full accent-violet-400 cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Lên / Xuống</span>
                      <span className="text-cyan-300 font-bold">
                        {Math.round(offsetY * 100)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-0.6}
                      max={0.6}
                      step={0.02}
                      value={offsetY}
                      onChange={(e) => setOffsetY(Number(e.target.value))}
                      className="w-full accent-violet-400 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Footer Buy Now CTA */}
            {product?.buyUrl && (
              <button
                type="button"
                onClick={() => {
                  if (product.buyUrl) {
                    void openBuyLinkAndTrackCashback({
                      buyUrl: product.buyUrl,
                      productName: product.productName,
                      cashbackAmount: product.price ? Math.round(product.price * 0.05) : 0,
                      userId: trackingApiService.getUserId(),
                    })
                  }
                }}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 font-black text-xs shadow-lg flex items-center justify-center gap-2 active:scale-95 transition cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Ưng Form Rồi? Mở Sàn Mua Hoàn Tiền Ngay</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
