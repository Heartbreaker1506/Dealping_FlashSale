export type MediaPermissionType = "microphone" | "camera"

export type MediaPermissionErrorType =
  | "denied"
  | "not-found"
  | "insecure"
  | "busy"
  | "unsupported"

export interface MediaPermissionGuide {
  granted: boolean
  type: MediaPermissionType
  errorType?: MediaPermissionErrorType
  title: string
  message: string
  steps: string[]
}

export type DevicePlatformKind =
  | "ios-safari"
  | "android-apk"
  | "android-chrome"
  | "desktop"

export function detectDevicePlatform(): DevicePlatformKind {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "desktop"
  }
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean }
    DealPingNativeBridge?: unknown
  }
  if (win.DealPingNativeBridge || win.Capacitor?.isNativePlatform?.()) {
    return "android-apk"
  }
  const ua = navigator.userAgent || ""
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return "ios-safari"
  }
  if (/Android/i.test(ua)) {
    return "android-chrome"
  }
  return "desktop"
}

function getRecoverySteps(
  type: MediaPermissionType,
  platform: DevicePlatformKind
): string[] {
  const permLabel = type === "camera" ? "Máy ảnh (Camera)" : "Micrô (Microphone)"

  if (platform === "ios-safari") {
    return [
      `Trên iPhone / Safari: bấm biểu tượng "aA" (hoặc ổ khóa) trên thanh địa chỉ → Cài đặt trang web → bật "Cho phép" mục ${permLabel}.`,
      `Hoặc vào Cài đặt iPhone → Ứng dụng → Safari → ${permLabel} → chọn "Hỏi" hoặc "Cho phép", rồi tải lại trang.`,
    ]
  }

  if (platform === "android-apk") {
    return [
      `Mở Cài đặt điện thoại → Ứng dụng → Dealping → Quyền (Permissions) → chọn ${permLabel} → Bật "Cho phép khi dùng ứng dụng".`,
      "Quay lại ứng dụng và bấm thử lại ngay.",
    ]
  }

  if (platform === "android-chrome") {
    return [
      `Trên Chrome Android: bấm biểu tượng Cài đặt / Ổ khóa bên trái thanh địa chỉ web → Quyền (Permissions) → bật ${permLabel}.`,
      "Nếu vẫn bị chặn, vào Cài đặt Chrome → Cài đặt trang web → Xóa chặn cho dealpingapp.com rồi tải lại trang.",
    ]
  }

  return [
    `Bấm biểu tượng Ổ khóa / Camera bên cạnh thanh địa chỉ trình duyệt → chọn "Cho phép" quyền ${permLabel}.`,
    "Tải lại trang nếu trình duyệt vừa đổi cài đặt quyền.",
  ]
}

export function buildMediaPermissionGuide(
  type: MediaPermissionType,
  error: unknown
): MediaPermissionGuide {
  const platform = detectDevicePlatform()
  const errName = (error as { name?: string })?.name || ""
  const errMsg = (error as { message?: string })?.message || ""
  const label = type === "camera" ? "Camera" : "Micro"

  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return {
      granted: false,
      type,
      errorType: "insecure",
      title: `Cần HTTPS để mở ${label}`,
      message: `Trình duyệt chặn ${label} trên kết nối HTTP thường. Hãy mở DealPing bằng HTTPS (https://dealpingapp.com) hoặc localhost.`,
      steps: [
        "Mở đúng đường dẫn https://dealpingapp.com để trình duyệt cho phép bật Camera & Micro.",
      ],
    }
  }

  if (
    errName === "NotAllowedError" ||
    errName === "PermissionDeniedError" ||
    errName === "SecurityError" ||
    /denied|not allowed|permission/i.test(errMsg)
  ) {
    return {
      granted: false,
      type,
      errorType: "denied",
      title: `${label} đang bị chặn quyền`,
      message: `Bạn vừa từ chối hoặc trình duyệt đang khóa quyền ${label}. Làm theo 2 bước dưới để bật lại:`,
      steps: getRecoverySteps(type, platform),
    }
  }

  if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
    return {
      granted: false,
      type,
      errorType: "not-found",
      title: `Không tìm thấy ${label}`,
      message: `Thiết bị hiện không phát hiện ${label} khả dụng.`,
      steps:
        type === "camera"
          ? [
              "Bạn vẫn có thể bấm nút 'Tải Ảnh' để chọn ảnh chân dung từ thư viện và mặc thử AR.",
            ]
          : [
              "Kiểm tra lại micro / tai nghe trên thiết bị hoặc dùng khung Hỏi Bé Ping AI bằng chữ.",
            ],
    }
  }

  if (errName === "NotReadableError" || errName === "TrackStartError") {
    return {
      granted: false,
      type,
      errorType: "busy",
      title: `${label} đang bận ở ứng dụng khác`,
      message: `Một ứng dụng hoặc tab khác đang chiếm ${label}. Hãy tắt ứng dụng đó rồi bấm thử lại.`,
      steps: [
        `Đóng app đang dùng ${label} (Zalo, Zoom, Camera gốc...) rồi bấm thử lại.`,
      ],
    }
  }

  return {
    granted: false,
    type,
    errorType: "unsupported",
    title: `Không truy cập được ${label}`,
    message:
      type === "camera"
        ? "Trình duyệt chưa hỗ trợ hoặc chưa cấp quyền Camera trực tiếp."
        : "Trình duyệt chưa hỗ trợ hoặc chưa cấp quyền Micro trực tiếp.",
    steps: getRecoverySteps(type, platform),
  }
}

async function promptAndroidNativePermissionsIfPresent(): Promise<void> {
  if (typeof window === "undefined") return
  const bridge = (
    window as unknown as {
      DealPingNativeBridge?: {
        requestCameraAndMicPermissions?: () => void
        hasCameraAndMicPermissions?: () => string
      }
    }
  ).DealPingNativeBridge
  if (!bridge?.requestCameraAndMicPermissions) return

  try {
    const raw = bridge.hasCameraAndMicPermissions?.()
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.camera && parsed?.microphone) return
    }
  } catch {
    // Request anyway below
  }

  await new Promise<void>((resolve) => {
    const win = window as unknown as Record<string, unknown>
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      resolve()
    }
    win.__onDealPingNativePermissionResult = () => done()
    bridge.requestCameraAndMicPermissions?.()
    window.setTimeout(done, 1800)
  })
}

/**
 * Explicitly prompts the browser/device for MICROPHONE permission (`getUserMedia({ audio: true })`),
 * releases the temporary stream immediately so SpeechRecognition can capture audio, and returns
 * OS/browser-tailored instructions if the user previously denied permission.
 */
export async function requestMicrophoneAccess(): Promise<MediaPermissionGuide> {
  await promptAndroidNativePermissionsIfPresent()

  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return buildMediaPermissionGuide("microphone", new Error("InsecureContext"))
  }

  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return {
      granted: false,
      type: "microphone",
      errorType: "unsupported",
      title: "Trình duyệt không hỗ trợ Micro",
      message:
        "Trình duyệt hiện tại không hỗ trợ API getUserMedia cho Micro.",
      steps: getRecoverySteps("microphone", detectDevicePlatform()),
    }
  }

  try {
    const probeStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false,
    })
    probeStream.getTracks().forEach((track) => track.stop())
    return {
      granted: true,
      type: "microphone",
      title: "Đã cấp quyền Micro",
      message: "Micro sẵn sàng.",
      steps: [],
    }
  } catch (err) {
    return buildMediaPermissionGuide("microphone", err)
  }
}

/**
 * Explicitly requests CAMERA permission (`getUserMedia({ video: ... })`) for AR Try-On
 * with automatic constraint relaxation and clear recovery instructions if denied.
 */
export async function requestCameraStream(
  facingMode: "user" | "environment" = "user"
): Promise<{ stream?: MediaStream; guide: MediaPermissionGuide }> {
  await promptAndroidNativePermissionsIfPresent()

  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return {
      guide: buildMediaPermissionGuide("camera", new Error("InsecureContext")),
    }
  }

  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return {
      guide: {
        granted: false,
        type: "camera",
        errorType: "unsupported",
        title: "Trình duyệt không hỗ trợ Camera",
        message:
          "Trình duyệt hiện tại không hỗ trợ Camera trực tiếp. Bạn hãy bấm Tải Ảnh chân dung để thử AR.",
        steps: getRecoverySteps("camera", detectDevicePlatform()),
      },
    }
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode,
        width: { ideal: 720 },
        height: { ideal: 960 },
      },
      audio: false,
    })
    return {
      stream,
      guide: {
        granted: true,
        type: "camera",
        title: "Đã cấp quyền Camera",
        message: "Camera AR sẵn sàng.",
        steps: [],
      },
    }
  } catch (firstErr) {
    const errName = (firstErr as { name?: string })?.name || ""
    if (errName === "OverconstrainedError") {
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        })
        return {
          stream: fallbackStream,
          guide: {
            granted: true,
            type: "camera",
            title: "Đã cấp quyền Camera",
            message: "Camera AR sẵn sàng.",
            steps: [],
          },
        }
      } catch (secondErr) {
        return {
          guide: buildMediaPermissionGuide("camera", secondErr),
        }
      }
    }
    return {
      guide: buildMediaPermissionGuide("camera", firstErr),
    }
  }
}

