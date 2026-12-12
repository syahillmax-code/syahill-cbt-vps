import { FilesetResolver, FaceLandmarker } from '@mediapipe/tasks-vision';

export const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export const MEDIAPIPE_WASM_CDN_FALLBACK =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';

let mediaPipeConsoleFilterInstalled = false;

function serializeConsoleArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === 'string') return arg;
      if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
      try {
        return String(arg);
      } catch {
        return '';
      }
    })
    .join(' ')
    .trim();
}

/**
 * Emscripten/MediaPipe WASM routes C++ stderr (including TFLite INFO logs and
 * benign glog W0000 notices) to console.error. Classify those informational
 * messages so they are logged as console.info / console.warn instead of false
 * runtime errors, while preserving all real errors untouched.
 */
function classifyBenignMediaPipeStderr(args: unknown[]): 'info' | 'warn' | null {
  if (!args || args.length === 0) return null;
  // Never downgrade actual Error objects
  if (args.some((arg) => arg instanceof Error)) return null;

  const text = serializeConsoleArgs(args);
  if (!text) return null;

  // Explicit INFO logs from TensorFlow Lite / MediaPipe C++ runtime
  if (
    /^\s*INFO:/i.test(text) ||
    /^\s*I\d{4}\s+\d{2}:\d{2}:\d{2}/.test(text) ||
    /Created TensorFlow Lite XNNPACK delegate/i.test(text) ||
    /TensorFlow Lite XNNPACK delegate/i.test(text) ||
    /gl_context_webgl\.cc.*Successfully created/i.test(text)
  ) {
    return 'info';
  }

  // Known benign MediaPipe Face Landmarker glog W0000 diagnostic notices
  if (
    /Using NORM_RECT without IMAGE_DIMENSIONS/i.test(text) ||
    /Feedback manager requires a model with a single signature inference/i.test(text) ||
    /^\s*W\d{4}\s+\d{2}:\d{2}:\d{2}.*(?:landmark_projection_calculator|inference_feedback_manager|face_landmarker|gl_context|graph_runner)/i.test(
      text
    )
  ) {
    return 'warn';
  }

  return null;
}

export function installMediaPipeConsoleFilter(): void {
  if (mediaPipeConsoleFilterInstalled || typeof console === 'undefined') return;
  const originalConsoleError = console.error.bind(console);
  const originalConsoleInfo = (console.info ?? console.log).bind(console);
  const originalConsoleWarn = (console.warn ?? console.log).bind(console);

  console.error = (...args: unknown[]) => {
    const level = classifyBenignMediaPipeStderr(args);
    if (level === 'info') {
      originalConsoleInfo(...args);
      return;
    }
    if (level === 'warn') {
      originalConsoleWarn(...args);
      return;
    }
    originalConsoleError(...args);
  };

  mediaPipeConsoleFilterInstalled = true;
}

if (typeof window !== 'undefined') {
  installMediaPipeConsoleFilter();
}

function hasWebGL2Support(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export interface FormattedCameraError {
  code: string;
  title: string;
  message: string;
  technicalDetail: string;
}

export class AiCameraDiagnosticError extends Error {
  readonly formatted: FormattedCameraError;

  constructor(formatted: FormattedCameraError) {
    super(`${formatted.message} (${formatted.technicalDetail})`);
    this.name = 'AiCameraDiagnosticError';
    this.formatted = formatted;
  }
}

function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function extractRawErrorInfo(err: unknown): {
  name: string;
  message: string;
  constraint?: string;
} {
  if (err && typeof err === 'object') {
    const obj = err as { name?: unknown; message?: unknown; constraint?: unknown };
    return {
      name: typeof obj.name === 'string' && obj.name ? obj.name : 'UnknownError',
      message: typeof obj.message === 'string' ? obj.message : String(err),
      constraint: typeof obj.constraint === 'string' && obj.constraint ? obj.constraint : undefined,
    };
  }
  return {
    name: 'UnknownError',
    message: typeof err === 'string' ? err : String(err ?? 'Unknown error'),
  };
}

export interface MediaPermissionCheckResult {
  status: 'granted' | 'partial' | 'denied' | 'unsupported';
  cameraGranted: boolean;
  micGranted: boolean;
  error?: FormattedCameraError;
}

export function isCameraDeviceUnavailableError(
  error?: FormattedCameraError | null
): boolean {
  const code = String(error?.code ?? '').trim();
  return (
    code === 'NotFoundError' ||
    code === 'DevicesNotFoundError' ||
    code === 'NotReadableError' ||
    code === 'TrackStartError'
  );
}

export function formatGetUserMediaError(
  err: unknown,
  scope: 'camera' | 'camera_mic' = 'camera'
): FormattedCameraError {
  if (err instanceof AiCameraDiagnosticError) {
    return err.formatted;
  }

  const { name, message, constraint } = extractRawErrorInfo(err);
  const rawDetail = constraint
    ? `[${name}] ${message || 'Constraint tidak terpenuhi'} (constraint: ${constraint})`
    : `[${name}] ${message || 'Tidak ada detail tambahan dari browser.'}`;

  const inIframe = isRunningInIframe();
  const msgLower = message.toLowerCase();
  const targetLabel = scope === 'camera_mic' ? 'Kamera & Mikrofon' : 'Kamera';

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    const policyBlocked =
      inIframe &&
      (msgLower.includes('policy') ||
        msgLower.includes('disallowed') ||
        msgLower.includes('permission') ||
        msgLower.includes('denied'));

    return {
      code: name,
      title: policyBlocked
        ? `Izin ${targetLabel} Diblokir Browser / Kebijakan Iframe`
        : `Izin Akses ${targetLabel} Ditolak`,
      message: policyBlocked
        ? `Akses ${targetLabel.toLowerCase()} ditolak atau diblokir oleh kebijakan iframe/browser. Klik ikon kamera/gembok di bilah alamat browser untuk mengizinkan Kamera & Mikrofon, atau pada APK Android buka Pengaturan Perangkat > Aplikasi > Syahill CBT > Izin dan aktifkan Kamera serta Mikrofon.`
        : `Akses ${targetLabel.toLowerCase()} belum diizinkan atau ditolak di pengaturan browser/perangkat. Klik ikon gembok/kamera di bilah alamat browser untuk memilih "Izinkan", atau buka Pengaturan Android > Aplikasi > Izin > aktifkan Kamera & Mikrofon lalu coba lagi.`,
      technicalDetail: rawDetail,
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: name,
      title: `Perangkat ${targetLabel} Tidak Ditemukan`,
      message:
        'Tidak ada webcam/kamera depan atau mikrofon yang terdeteksi pada perangkat ini. Pastikan perangkat kamera & audio terpasang dan aktif di pengaturan sistem.',
      technicalDetail: rawDetail,
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: name,
      title: `${targetLabel} Sedang Digunakan Aplikasi Lain`,
      message:
        'Kamera atau mikrofon terdeteksi tetapi tidak dapat dibuka karena sedang dipakai aplikasi lain (Zoom, Meet, OBS, atau tab lain) atau mengalami kendala driver.',
      technicalDetail: rawDetail,
    };
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      code: name,
      title: `Konfigurasi ${targetLabel} Tidak Didukung Perangkat`,
      message:
        'Perangkat tidak memenuhi permintaan resolusi kamera atau format audio meskipun sudah dicoba mode standar. Periksa pengaturan kamera/audio perangkat Anda.',
      technicalDetail: rawDetail,
    };
  }

  if (name === 'AbortError') {
    return {
      code: name,
      title: `Permintaan ${targetLabel} Dibatalkan Sistem`,
      message:
        'Proses pembukaan kamera/mikrofon terhenti sebelum aliran media siap. Silakan coba aktifkan kembali.',
      technicalDetail: rawDetail,
    };
  }

  if (name === 'TypeError') {
    return {
      code: name,
      title: `Konfigurasi ${targetLabel} Tidak Valid`,
      message:
        'Browser menolak konfigurasi permintaan media atau konteks halaman tidak mendukung WebRTC MediaDevices.',
      technicalDetail: rawDetail,
    };
  }

  return {
    code: name,
    title: `Gagal Membuka ${targetLabel}`,
    message:
      'Terjadi kendala saat membuka kamera/mikrofon perangkat. Periksa izin aplikasi di pengaturan browser atau perangkat Android Anda.',
    technicalDetail: rawDetail,
  };
}

export function formatMediaPipeError(err: unknown): FormattedCameraError {
  if (err instanceof AiCameraDiagnosticError) {
    return err.formatted;
  }
  const { name, message } = extractRawErrorInfo(err);
  return {
    code: name || 'MediaPipeInitError',
    title: 'Gagal Memuat Model AI MediaPipe Face Landmarker',
    message:
      'Kamera berhasil terbuka, namun inisialisasi model deteksi wajah (WASM / Face Landmarker) gagal. Periksa koneksi internet untuk mengunduh file model atau dukungan WebGL/WASM pada browser.',
    technicalDetail: `[${name}] ${message || 'Gagal memuat modul WASM/model MediaPipe.'}`,
  };
}

function stopMediaStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Ignore track stop errors
    }
  });
}

export async function requestCameraAndMicPermissionWarmup(): Promise<MediaPermissionCheckResult> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      status: 'unsupported',
      cameraGranted: false,
      micGranted: false,
      error: {
        code: 'InsecureContextError',
        title: 'Koneksi Tidak Aman (Bukan HTTPS)',
        message:
          'Browser mewajibkan koneksi HTTPS (atau localhost) agar izin Kamera & Mikrofon dapat diminta.',
        technicalDetail: `[InsecureContextError] window.isSecureContext === false (${window.location.origin})`,
      },
    };
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return {
      status: 'unsupported',
      cameraGranted: false,
      micGranted: false,
      error: {
        code: 'MediaDevicesUnsupported',
        title: 'API Kamera & Mikrofon Tidak Tersedia',
        message:
          'Browser atau WebView saat ini tidak mendukung navigator.mediaDevices.getUserMedia. Pastikan menggunakan browser/Android WebView terbaru melalui HTTPS.',
        technicalDetail: '[MediaDevicesUnsupported] navigator.mediaDevices.getUserMedia tidak ditemukan.',
      },
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'user' } },
      audio: true,
    });
    const hasVideo = stream.getVideoTracks().length > 0;
    const hasAudio = stream.getAudioTracks().length > 0;
    stopMediaStreamTracks(stream);
    return {
      status: hasVideo && hasAudio ? 'granted' : hasVideo || hasAudio ? 'partial' : 'denied',
      cameraGranted: hasVideo,
      micGranted: hasAudio,
    };
  } catch (primaryErr) {
    const primaryInfo = extractRawErrorInfo(primaryErr);

    if (
      primaryInfo.name === 'NotAllowedError' ||
      primaryInfo.name === 'PermissionDeniedError' ||
      primaryInfo.name === 'SecurityError'
    ) {
      return {
        status: 'denied',
        cameraGranted: false,
        micGranted: false,
        error: formatGetUserMediaError(primaryErr, 'camera_mic'),
      };
    }

    // Try camera and microphone individually in case device only has one hardware sensor
    let cameraGranted = false;
    let micGranted = false;
    let cameraErr: unknown = null;
    let lastErr: unknown = primaryErr;

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      cameraGranted = camStream.getVideoTracks().length > 0;
      stopMediaStreamTracks(camStream);
    } catch (camErr) {
      cameraErr = camErr;
      lastErr = camErr;
    }

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      micGranted = micStream.getAudioTracks().length > 0;
      stopMediaStreamTracks(micStream);
    } catch (micErr) {
      if (!cameraGranted && !cameraErr) lastErr = micErr;
    }

    const effectiveErr = !cameraGranted && cameraErr ? cameraErr : lastErr;

    if (cameraGranted && micGranted) {
      return { status: 'granted', cameraGranted: true, micGranted: true };
    }
    if (cameraGranted || micGranted) {
      return {
        status: 'partial',
        cameraGranted,
        micGranted,
        error: formatGetUserMediaError(effectiveErr, 'camera_mic'),
      };
    }

    return {
      status: 'denied',
      cameraGranted: false,
      micGranted: false,
      error: formatGetUserMediaError(effectiveErr, 'camera_mic'),
    };
  }
}

export async function requestFrontCameraStream(options?: {
  idealWidth?: number;
  idealHeight?: number;
  includeAudio?: boolean;
}): Promise<{ stream: MediaStream; usedFallback: boolean; audioGranted: boolean }> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    throw new AiCameraDiagnosticError({
      code: 'InsecureContextError',
      title: 'Koneksi Tidak Aman (Bukan HTTPS)',
      message:
        'Browser mewajibkan koneksi HTTPS (atau localhost) agar kamera dan mikrofon dapat diakses oleh aplikasi web.',
      technicalDetail: `[InsecureContextError] window.isSecureContext === false (${window.location.origin})`,
    });
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new AiCameraDiagnosticError({
      code: 'MediaDevicesUnsupported',
      title: 'API Kamera & Mikrofon Tidak Tersedia di Browser',
      message:
        'Browser atau lingkungan eksekusi saat ini tidak menyediakan navigator.mediaDevices.getUserMedia. Gunakan Chrome, Edge, Safari, atau Android WebView terbaru melalui HTTPS.',
      technicalDetail: '[MediaDevicesUnsupported] navigator.mediaDevices.getUserMedia tidak ditemukan.',
    });
  }

  const width = options?.idealWidth ?? 480;
  const height = options?.idealHeight ?? 360;
  const wantAudio = options?.includeAudio !== false;

  // Attempt 1: Preferred front camera (+ audio when requested)
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: width },
        height: { ideal: height },
      },
      audio: wantAudio,
    });
    return {
      stream,
      usedFallback: false,
      audioGranted: stream.getAudioTracks().length > 0,
    };
  } catch (primaryErr) {
    const primaryInfo = extractRawErrorInfo(primaryErr);
    console.warn('[AI Camera] Primary getUserMedia failed:', primaryInfo.name, primaryInfo.message);

    // Do not retry if the user/policy explicitly blocked permission
    if (
      primaryInfo.name === 'NotAllowedError' ||
      primaryInfo.name === 'PermissionDeniedError' ||
      primaryInfo.name === 'SecurityError'
    ) {
      throw new AiCameraDiagnosticError(
        formatGetUserMediaError(primaryErr, wantAudio ? 'camera_mic' : 'camera')
      );
    }

    // Attempt 2: Fallback to generic { video: true, audio: wantAudio }
    try {
      const fallbackStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: wantAudio,
      });
      return {
        stream: fallbackStream,
        usedFallback: true,
        audioGranted: fallbackStream.getAudioTracks().length > 0,
      };
    } catch (fallbackErr) {
      const fallbackInfo = extractRawErrorInfo(fallbackErr);
      if (
        wantAudio &&
        fallbackInfo.name !== 'NotAllowedError' &&
        fallbackInfo.name !== 'PermissionDeniedError' &&
        fallbackInfo.name !== 'SecurityError'
      ) {
        // Attempt 3: Device has camera without microphone hardware -> open video-only cleanly
        try {
          const videoOnlyStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
          return {
            stream: videoOnlyStream,
            usedFallback: true,
            audioGranted: false,
          };
        } catch (videoErr) {
          throw new AiCameraDiagnosticError(formatGetUserMediaError(videoErr, 'camera_mic'));
        }
      }
      console.warn(
        '[AI Camera] Fallback getUserMedia failed:',
        fallbackInfo.name,
        fallbackInfo.message
      );
      throw new AiCameraDiagnosticError(
        formatGetUserMediaError(fallbackErr, wantAudio ? 'camera_mic' : 'camera')
      );
    }
  }
}

export async function createFaceLandmarkerSafe(): Promise<{
  landmarker: FaceLandmarker;
  delegate: 'GPU' | 'CPU';
}> {
  // Ensure MediaPipe/TFLite INFO stderr logs are routed to console.info instead of console.error
  installMediaPipeConsoleFilter();

  const localWasmUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/mediapipe-wasm`
      : '/mediapipe-wasm';

  let vision;
  let localErr: unknown = null;
  try {
    vision = await FilesetResolver.forVisionTasks(localWasmUrl);
  } catch (err) {
    localErr = err;
    console.warn('[AI Camera] Local WASM load failed, falling back to CDN:', err);
    try {
      vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_CDN_FALLBACK);
    } catch (cdnErr) {
      const localMsg = extractRawErrorInfo(localErr).message;
      const cdnInfo = extractRawErrorInfo(cdnErr);
      throw new AiCameraDiagnosticError({
        code: cdnInfo.name || 'WasmLoadError',
        title: 'Gagal Memuat Runtime WASM MediaPipe',
        message:
          'File runtime MediaPipe WASM gagal dimuat baik dari server lokal maupun CDN. Periksa koneksi jaringan atau pemblokir skrip di browser.',
        technicalDetail: `[${cdnInfo.name}] Lokal: ${localMsg} | CDN: ${cdnInfo.message}`,
      });
    }
  }

  // Try GPU delegate only if WebGL2 is available, then fall back cleanly to CPU delegate
  let gpuErr: unknown = null;
  if (hasWebGL2Support()) {
    try {
      const landmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.45,
        minFacePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
      return { landmarker, delegate: 'GPU' };
    } catch (err) {
      gpuErr = err;
      console.warn('[AI Camera] FaceLandmarker GPU init failed, falling back to CPU:', err);
    }
  }

  try {
    const landmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.45,
      minFacePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });
    return { landmarker, delegate: 'CPU' };
  } catch (cpuErr) {
    const gpuMsg = gpuErr ? extractRawErrorInfo(gpuErr).message : 'WebGL2 tidak tersedia';
    const cpuInfo = extractRawErrorInfo(cpuErr);
    throw new AiCameraDiagnosticError({
      code: cpuInfo.name || 'FaceLandmarkerInitError',
      title: 'Gagal Memuat Model MediaPipe Face Landmarker',
      message:
        'Kamera aktif, tetapi model deteksi wajah (face_landmarker.task) gagal diinisialisasi pada mode GPU maupun CPU. Pastikan akses internet tidak memblokir storage.googleapis.com.',
      technicalDetail: `[${cpuInfo.name}] GPU: ${gpuMsg} | CPU: ${cpuInfo.message}`,
    });
  }
}

export interface ProctoringModeThresholds {
  mode: 'strict' | 'normal' | 'relaxed';
  label: string;
  awayThresholdSeconds: number;
  sleepThresholdSeconds: number;
  earClosedThreshold: number;
  blinkClosedThreshold: number;
  pitchDownThreshold: number;
  yawThreshold: number;
}

export function getProctoringThresholdsForMode(
  mode: 'strict' | 'normal' | 'relaxed' = 'normal'
): ProctoringModeThresholds {
  if (mode === 'strict') {
    return {
      mode: 'strict',
      label: 'Ketat',
      awayThresholdSeconds: 3,
      sleepThresholdSeconds: 4,
      earClosedThreshold: 0.215,
      blinkClosedThreshold: 0.48,
      pitchDownThreshold: 0.59,
      yawThreshold: 0.29,
    };
  }
  if (mode === 'relaxed') {
    return {
      mode: 'relaxed',
      label: 'Longgar',
      awayThresholdSeconds: 10,
      sleepThresholdSeconds: 5,
      earClosedThreshold: 0.19,
      blinkClosedThreshold: 0.58,
      pitchDownThreshold: 0.64,
      yawThreshold: 0.35,
    };
  }
  return {
    mode: 'normal',
    label: 'Normal',
    awayThresholdSeconds: 5,
    sleepThresholdSeconds: 4.5,
    earClosedThreshold: 0.205,
    blinkClosedThreshold: 0.52,
    pitchDownThreshold: 0.61,
    yawThreshold: 0.32,
  };
}

export interface FaceAndEyeEvaluationResult {
  isLookingAway: boolean;
  isEyesClosed: boolean;
  isHeadNoddingDown: boolean;
  leftEar: number;
  rightEar: number;
  avgEar: number;
  effectiveBlinkLeft: number;
  effectiveBlinkRight: number;
  headPitchRatio: number;
}

export function evaluateFaceAndEyeStateFromLandmarks(
  result: {
    faceLandmarks?: Array<Array<{ x: number; y: number; z?: number }>>;
    faceBlendshapes?: Array<{ categories?: Array<{ categoryName: string; score: number }> }>;
  },
  mode: 'strict' | 'normal' | 'relaxed' = 'normal',
  frameDimensions?: { width: number; height: number }
): FaceAndEyeEvaluationResult {
  const thresholds = getProctoringThresholdsForMode(mode);
  const landmarks = result.faceLandmarks?.[0];

  if (!landmarks || landmarks.length < 460) {
    return {
      isLookingAway: true,
      isEyesClosed: false,
      isHeadNoddingDown: false,
      leftEar: 0,
      rightEar: 0,
      avgEar: 0,
      effectiveBlinkLeft: 0,
      effectiveBlinkRight: 0,
      headPitchRatio: 0,
    };
  }

  // Koreksi rasio aspek video (mis. 16:9 atau 4:3) agar jarak vertikal & horizontal mata
  // terhitung dalam ruang piksel geometris sejati (mencegah inflasi EAR pada kamera widescreen)
  const aspect =
    frameDimensions && frameDimensions.width > 0 && frameDimensions.height > 0
      ? frameDimensions.width / frameDimensions.height
      : 4 / 3;
  const dist2d = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot((a.x - b.x) * aspect, a.y - b.y);

  // 1. Eye Aspect Ratio (EAR) from MediaPipe 478 FaceMesh landmarks
  // Left eye: corners 33 & 133; vertical pairs (160,144), (158,153), (159,145)
  const leftWidth = dist2d(landmarks[33], landmarks[133]);
  const leftV1 = dist2d(landmarks[160], landmarks[144]);
  const leftV2 = dist2d(landmarks[158], landmarks[153]);
  const leftV3 = dist2d(landmarks[159], landmarks[145]);
  const leftEar = leftWidth > 0.001 ? (leftV1 + leftV2 + leftV3) / (3 * leftWidth) : 0.28;

  // Right eye: corners 362 & 263; vertical pairs (385,380), (387,373), (386,374)
  const rightWidth = dist2d(landmarks[362], landmarks[263]);
  const rightV1 = dist2d(landmarks[385], landmarks[380]);
  const rightV2 = dist2d(landmarks[387], landmarks[373]);
  const rightV3 = dist2d(landmarks[386], landmarks[374]);
  const rightEar = rightWidth > 0.001 ? (rightV1 + rightV2 + rightV3) / (3 * rightWidth) : 0.28;

  const avgEar = (leftEar + rightEar) / 2;

  // 2. MediaPipe Blendshapes (eyeBlink, eyeSquint, eyeLookDown)
  let blinkLeft = 0;
  let blinkRight = 0;
  let lookDownLeft = 0;
  let lookDownRight = 0;
  const categories = result.faceBlendshapes?.[0]?.categories;
  if (categories && categories.length > 0) {
    for (const cat of categories) {
      switch (cat.categoryName) {
        case 'eyeBlinkLeft':
          blinkLeft = cat.score;
          break;
        case 'eyeBlinkRight':
          blinkRight = cat.score;
          break;
        case 'eyeLookDownLeft':
          lookDownLeft = cat.score;
          break;
        case 'eyeLookDownRight':
          lookDownRight = cat.score;
          break;
      }
    }
  }

  // Normalisasi EAR sejati ke skor [0..1] bukaan kelopak mata untuk indikator & penggabungan sinyal
  const earClosureLeft = Math.max(0, Math.min(1, (0.28 - leftEar) / 0.12));
  const earClosureRight = Math.max(0, Math.min(1, (0.28 - rightEar) / 0.12));
  const effectiveBlinkLeft = Math.min(1, Math.max(blinkLeft, earClosureLeft));
  const effectiveBlinkRight = Math.min(1, Math.max(blinkRight, earClosureRight));
  const avgLookDown = (lookDownLeft + lookDownRight) / 2;

  // 3. Head Yaw (menoleh kiri/kanan) & Head Pitch (kepala menunduk)
  const nose = landmarks[1];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  const forehead = landmarks[10];
  const chin = landmarks[152];

  const faceWidth = dist2d(rightCheek, leftCheek);
  const faceHeight = dist2d(chin, forehead);

  let isHorizontalYawAway = false;
  let isHeadPitchUpAway = false;
  let isHeadNoddingDown = false;
  let headPitchRatio = 0.5;

  if (faceWidth > 0.01 && faceHeight > 0.01) {
    const midX = (leftCheek.x + rightCheek.x) / 2;
    const cheekMidY = (leftCheek.y + rightCheek.y) / 2;
    const yawOffset = Math.abs((nose.x - midX) * aspect) / faceWidth;
    headPitchRatio = (nose.y - forehead.y) / faceHeight;
    const chinToNoseRatio = (chin.y - nose.y) / faceHeight;
    const noseBelowCheekRatio = (nose.y - cheekMidY) / faceHeight;

    if (yawOffset > thresholds.yawThreshold) {
      isHorizontalYawAway = true;
    }
    if (headPitchRatio < 0.21) {
      isHeadPitchUpAway = true;
    }
    if (
      headPitchRatio > thresholds.pitchDownThreshold ||
      chinToNoseRatio < 0.32 ||
      noseBelowCheekRatio > 0.155
    ) {
      isHeadNoddingDown = true;
    }
  }

  // 4. Evaluasi hibrida EAR + Blendshapes untuk mendeteksi kedua mata terpejam secara akurat
  //    di pencahayaan kelas standar, berkacamata, tanpa memicu alarm palsu saat membaca ke bawah.
  const hasBlendshapes = Boolean(categories && categories.length > 0);

  // Sinyal A: Kedua EAR di bawah ambang batas tertutup + dikonfirmasi blendshape (jika tersedia)
  const combinedEarAndBlink =
    leftEar < thresholds.earClosedThreshold &&
    rightEar < thresholds.earClosedThreshold &&
    avgEar < thresholds.earClosedThreshold &&
    (!hasBlendshapes ||
      (blinkLeft >= thresholds.blinkClosedThreshold * 0.65 &&
        blinkRight >= thresholds.blinkClosedThreshold * 0.65));

  // Sinyal B: Kedua blendshape eyeBlink tinggi kuat + EAR ikut turun (akurat saat siswa berkacamata)
  const strongBlendshapeClosure =
    hasBlendshapes &&
    blinkLeft >= thresholds.blinkClosedThreshold &&
    blinkRight >= thresholds.blinkClosedThreshold &&
    avgEar < thresholds.earClosedThreshold + 0.04;

  // Sinyal C: Kelopak mata secara geometris tertutup rapat penuh (akurat di pencahayaan redup)
  const deepPhysicalClosure =
    leftEar < thresholds.earClosedThreshold - 0.03 &&
    rightEar < thresholds.earClosedThreshold - 0.03;

  // Hanya abaikan jika siswa sekadar melirik ke bawah membaca soal dengan kelopak mata masih terbuka
  const isMerelyReadingDownward =
    hasBlendshapes &&
    avgLookDown >= 0.55 &&
    avgEar >= thresholds.earClosedThreshold + 0.015 &&
    (blinkLeft < thresholds.blinkClosedThreshold ||
      blinkRight < thresholds.blinkClosedThreshold);

  const isEyesClosed =
    (combinedEarAndBlink || strongBlendshapeClosure || deepPhysicalClosure) &&
    !isMerelyReadingDownward;

  const isLookingAway = isHorizontalYawAway || isHeadPitchUpAway;

  return {
    isLookingAway,
    isEyesClosed,
    isHeadNoddingDown,
    leftEar,
    rightEar,
    avgEar,
    effectiveBlinkLeft,
    effectiveBlinkRight,
    headPitchRatio,
  };
}

