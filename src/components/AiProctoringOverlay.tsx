import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import {
  AlertTriangle,
  Camera,
  CornerUpRight,
  GripHorizontal,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  Volume2,
} from 'lucide-react';
import type { AiProctoringSensitivityMode } from '../types';
import {
  createFaceLandmarkerSafe,
  evaluateFaceAndEyeStateFromLandmarks,
  formatMediaPipeError,
  getProctoringThresholdsForMode,
  type FormattedCameraError,
} from '../utils/aiCameraHelpers';

export interface AiProctoringOverlayProps {
  stream: MediaStream;
  violations: number;
  active: boolean;
  paused?: boolean;
  sensitivityMode?: AiProctoringSensitivityMode;
  liveWatchRequested?: boolean;
  onViolation: (reason: 'away' | 'drowsy') => void;
  onTelemetry?: (data: {
    faceStatus: 'facing' | 'away' | 'drowsy' | 'waiting';
    snapshotDataUrl?: string;
  }) => void;
}

const VIOLATION_COOLDOWN_MS = 5000;
const DETECTION_STEP_SECONDS = 0.25;
const DETECTION_INTERVAL_MS = 250;
const IDLE_FADE_DELAY_MS = 3500;

type AlertReason = 'away' | 'drowsy' | null;

export const AiProctoringOverlay: React.FC<AiProctoringOverlayProps> = ({
  stream,
  violations,
  active,
  paused = false,
  sensitivityMode = 'normal',
  liveWatchRequested = false,
  onViolation,
  onTelemetry,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const lastVideoTimestampRef = useRef<number>(0);

  const awaySecondsRef = useRef<number>(0);
  const sleepSecondsRef = useRef<number>(0);
  const sleepOpenGraceFramesRef = useRef<number>(0);
  const alertActiveRef = useRef<boolean>(false);
  const alertReasonRef = useRef<AlertReason>(null);
  const lastViolationByTypeAtRef = useRef<{ away: number; drowsy: number }>({
    away: 0,
    drowsy: 0,
  });

  const audioCtxRef = useRef<AudioContext | null>(null);
  const beepIntervalRef = useRef<number | null>(null);

  const onViolationRef = useRef(onViolation);
  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  const onTelemetryRef = useRef(onTelemetry);
  useEffect(() => {
    onTelemetryRef.current = onTelemetry;
  }, [onTelemetry]);

  const liveWatchRequestedRef = useRef(liveWatchRequested);
  useEffect(() => {
    liveWatchRequestedRef.current = liveWatchRequested;
  }, [liveWatchRequested]);

  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      awaySecondsRef.current = 0;
      sleepSecondsRef.current = 0;
      sleepOpenGraceFramesRef.current = 0;
      if (alertActiveRef.current) {
        alertActiveRef.current = false;
        alertReasonRef.current = null;
        setAlertReason(null);
      }
      if (beepIntervalRef.current !== null) {
        window.clearInterval(beepIntervalRef.current);
        beepIntervalRef.current = null;
      }
    }
  }, [paused]);

  const sensitivityModeRef = useRef<AiProctoringSensitivityMode>(sensitivityMode);
  useEffect(() => {
    sensitivityModeRef.current = sensitivityMode;
  }, [sensitivityMode]);

  const currentFaceStatusRef = useRef<'facing' | 'away' | 'drowsy' | 'waiting'>('waiting');
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const captureVideoSnapshot = useCallback((): string | undefined => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return undefined;
    }
    try {
      if (!snapshotCanvasRef.current) {
        snapshotCanvasRef.current = document.createElement('canvas');
      }
      const canvas = snapshotCanvasRef.current;
      canvas.width = 240;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      return canvas.toDataURL('image/jpeg', 0.45);
    } catch {
      return undefined;
    }
  }, []);

  const [detectorReady, setDetectorReady] = useState(false);
  const [detectorError, setDetectorError] = useState<FormattedCameraError | null>(null);
  const [detectorRetryKey, setDetectorRetryKey] = useState(0);
  const [alertReason, setAlertReason] = useState<AlertReason>(null);
  // Selalu berjalan terlipat/ringan di latar belakang tanpa menampilkan preview video besar
  const [minimized, setMinimized] = useState(true);
  // Auto-fade opacity: default transparan (opacity-30) agar tidak menghalangi soal, solid (opacity-100) saat disentuh/hover/drag/alert
  const [isWidgetEngaged, setIsWidgetEngaged] = useState(false);
  const idleFadeTimerRef = useRef<number | null>(null);
  const isMouseHoveredRef = useRef(false);
  const lastTouchAtRef = useRef(0);

  const clearIdleFadeTimer = useCallback(() => {
    if (idleFadeTimerRef.current !== null) {
      window.clearTimeout(idleFadeTimerRef.current);
      idleFadeTimerRef.current = null;
    }
  }, []);

  const scheduleIdleFade = useCallback(() => {
    clearIdleFadeTimer();
    idleFadeTimerRef.current = window.setTimeout(() => {
      idleFadeTimerRef.current = null;
      if (!dragStateRef.current.dragging && !isMouseHoveredRef.current) {
        setIsWidgetEngaged(false);
      }
    }, IDLE_FADE_DELAY_MS);
  }, [clearIdleFadeTimer]);

  const engageWidget = useCallback(
    (holdUntilEnd = false) => {
      clearIdleFadeTimer();
      setIsWidgetEngaged(true);
      if (!holdUntilEnd) {
        scheduleIdleFade();
      }
    },
    [clearIdleFadeTimer, scheduleIdleFade]
  );

  useEffect(() => {
    if (minimized && isWidgetEngaged && !dragStateRef.current.dragging && !isMouseHoveredRef.current) {
      scheduleIdleFade();
    }
  }, [minimized, isWidgetEngaged, scheduleIdleFade]);

  useEffect(() => {
    return () => {
      clearIdleFadeTimer();
    };
  }, [clearIdleFadeTimer]);

  // Zero re-render GPU translate3d drag & 4-corner snap refs
  // Corner index: 0 = bottom-right, 1 = bottom-left, 2 = top-left, 3 = top-right
  const containerRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<{ x: number; y: number }>({ x: 12, y: 80 });
  const cornerIndexRef = useRef<0 | 1 | 2 | 3>(0);
  const hasManualPositionRef = useRef<boolean>(false);
  const hasInitializedPosRef = useRef<boolean>(false);
  const dragStateRef = useRef<{
    dragging: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    dragging: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  const ensureAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const playGentleBeep = useCallback(() => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } catch {
      // Ignore audio playback errors
    }
  }, [ensureAudioContext]);

  const stopBeepLoop = useCallback(() => {
    if (beepIntervalRef.current !== null) {
      window.clearInterval(beepIntervalRef.current);
      beepIntervalRef.current = null;
    }
  }, []);

  const startBeepLoop = useCallback(() => {
    stopBeepLoop();
    playGentleBeep();
    beepIntervalRef.current = window.setInterval(() => {
      playGentleBeep();
    }, 1500);
  }, [playGentleBeep, stopBeepLoop]);

  // Unlock AudioContext on first user interaction during exam
  useEffect(() => {
    const unlock = () => {
      ensureAudioContext();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [ensureAudioContext]);

  // Attach MediaStream to <video> element for local AI face detection (NO automatic snapshot upload)
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!active) {
      try {
        stream?.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
      } catch {
        // Ignore stop errors
      }
      if (videoEl) {
        videoEl.pause();
        videoEl.srcObject = null;
      }
      return;
    }
    if (!videoEl) return;
    videoEl.srcObject = stream;
    videoEl.play().catch(() => {});

    if (onTelemetryRef.current) {
      onTelemetryRef.current({
        faceStatus: currentFaceStatusRef.current,
      });
    }

    return () => {
      try {
        stream?.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
      } catch {
        // Ignore stop errors
      }
      if (videoEl) {
        videoEl.pause();
        videoEl.srcObject = null;
      }
    };
  }, [stream, active]);

  // On-Demand Live Camera Frame Streamer: ONLY captures 240x180 JPEG (0.45) every 2s when Admin requests live video for this student
  useEffect(() => {
    if (!active || !liveWatchRequested) return;

    const sendOnDemandFrame = () => {
      if (!active || !liveWatchRequestedRef.current || !onTelemetryRef.current) return;
      const snapshotDataUrl = captureVideoSnapshot();
      if (snapshotDataUrl) {
        onTelemetryRef.current({
          faceStatus: currentFaceStatusRef.current,
          snapshotDataUrl,
        });
      }
    };

    const initialTimer = window.setTimeout(sendOnDemandFrame, 200);
    const snapshotTimer = window.setInterval(sendOnDemandFrame, 2000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(snapshotTimer);
    };
  }, [active, liveWatchRequested, captureVideoSnapshot]);

  // Initialize MediaPipe FaceLandmarker 100% client-side
  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const initLandmarker = async () => {
      setDetectorError(null);
      setDetectorReady(false);
      try {
        const { landmarker } = await createFaceLandmarkerSafe();
        if (cancelled) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker;
        setDetectorReady(true);
      } catch (err) {
        console.warn('[AiProctoringOverlay] MediaPipe FaceLandmarker init error:', err);
        if (!cancelled) {
          setDetectorError(formatMediaPipeError(err));
          setDetectorReady(false);
        }
      }
    };

    initLandmarker();

    return () => {
      cancelled = true;
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close();
        } catch {
          // Ignore close errors
        }
        landmarkerRef.current = null;
      }
      setDetectorReady(false);
    };
  }, [active, detectorRetryKey]);

  // 250ms detection loop (ringan di CPU, akurat untuk deteksi mata terpejam 4–5 detik tanpa false alarm kedipan normal)
  useEffect(() => {
    if (!active || !detectorReady) return;

    const intervalId = window.setInterval(() => {
      if (pausedRef.current) {
        awaySecondsRef.current = 0;
        sleepSecondsRef.current = 0;
        sleepOpenGraceFramesRef.current = 0;
        if (alertActiveRef.current) {
          alertActiveRef.current = false;
          alertReasonRef.current = null;
          setAlertReason(null);
          stopBeepLoop();
        }
        return;
      }

      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      if (!video || !landmarker) return;
      if (video.paused && stream?.active) {
        video.play().catch(() => {});
      }
      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;

      const nowMs = Math.max(performance.now(), lastVideoTimestampRef.current + 1);
      lastVideoTimestampRef.current = nowMs;

      let result;
      try {
        result = landmarker.detectForVideo(video, nowMs);
      } catch {
        return;
      }

      const activeMode = sensitivityModeRef.current;
      const thresholds = getProctoringThresholdsForMode(activeMode);
      const evaluation = evaluateFaceAndEyeStateFromLandmarks(result, activeMode, {
        width: video.videoWidth,
        height: video.videoHeight,
      });
      const { isLookingAway, isEyesClosed } = evaluation;

      // Hitung durasi beruntun dalam langkah 0.25 detik.
      // Kedipan normal (~0.15–0.35 detik) langsung ter-reset ke 0, sedangkan gangguan cahaya 1 frame (250ms)
      // saat mata sudah terpejam >= 1 detik tidak membatalkan hitungan kantuk secara keliru.
      if (isEyesClosed && !isLookingAway) {
        sleepOpenGraceFramesRef.current = 0;
        sleepSecondsRef.current = Number(
          (sleepSecondsRef.current + DETECTION_STEP_SECONDS).toFixed(2)
        );
        awaySecondsRef.current = 0;
      } else if (isLookingAway) {
        awaySecondsRef.current = Number(
          (awaySecondsRef.current + DETECTION_STEP_SECONDS).toFixed(2)
        );
        sleepSecondsRef.current = 0;
        sleepOpenGraceFramesRef.current = 0;
      } else {
        awaySecondsRef.current = 0;
        if (sleepSecondsRef.current >= 1.0 && sleepOpenGraceFramesRef.current < 1) {
          sleepOpenGraceFramesRef.current += 1;
        } else {
          sleepSecondsRef.current = 0;
          sleepOpenGraceFramesRef.current = 0;
        }
      }

      const awayTriggered = awaySecondsRef.current >= thresholds.awayThresholdSeconds;
      const sleepTriggered = sleepSecondsRef.current >= thresholds.sleepThresholdSeconds;

      const nextStatus: 'facing' | 'away' | 'drowsy' = sleepTriggered
        ? 'drowsy'
        : isEyesClosed &&
            sleepSecondsRef.current >= Math.min(2, thresholds.sleepThresholdSeconds * 0.5)
          ? 'drowsy'
          : isLookingAway
            ? 'away'
            : 'facing';
      const prevStatus = currentFaceStatusRef.current;
      currentFaceStatusRef.current = nextStatus;
      if (prevStatus !== nextStatus && onTelemetryRef.current) {
        onTelemetryRef.current({
          faceStatus: nextStatus,
          ...(liveWatchRequestedRef.current ? { snapshotDataUrl: captureVideoSnapshot() } : {}),
        });
      }

      if (awayTriggered || sleepTriggered) {
        const nextReason: 'away' | 'drowsy' = sleepTriggered ? 'drowsy' : 'away';
        const nowWallMs = Date.now();
        if (nowWallMs - lastViolationByTypeAtRef.current[nextReason] >= VIOLATION_COOLDOWN_MS) {
          lastViolationByTypeAtRef.current[nextReason] = nowWallMs;
          // Reset counter after emitting violation so continued violation respects 5s anti-spam cooldown
          if (nextReason === 'away') {
            awaySecondsRef.current = 0;
          } else {
            sleepSecondsRef.current = 0;
            sleepOpenGraceFramesRef.current = 0;
          }
          onViolationRef.current(nextReason);
        }
        if (!alertActiveRef.current || alertReasonRef.current !== nextReason) {
          alertActiveRef.current = true;
          alertReasonRef.current = nextReason;
          setAlertReason(nextReason);
          startBeepLoop();
        }
      } else if (!isLookingAway && !isEyesClosed && sleepSecondsRef.current === 0) {
        // Wajah sudah kembali menghadap layar dengan kedua mata terbuka -> hentikan peringatan & suara otomatis
        if (alertActiveRef.current) {
          alertActiveRef.current = false;
          alertReasonRef.current = null;
          setAlertReason(null);
          stopBeepLoop();
        }
      }
    }, DETECTION_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      stopBeepLoop();
    };
  }, [active, detectorReady, stream, captureVideoSnapshot, startBeepLoop, stopBeepLoop]);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    return () => {
      stopBeepLoop();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopBeepLoop]);

  // Safe viewport bounds & corner coordinate calculators
  const getSafeBounds = useCallback((elWidth: number, elHeight: number) => {
    const marginX = 12;
    const marginTop = 68;
    const marginBottom = 16;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    return {
      minX: marginX,
      maxX: Math.max(marginX, vw - elWidth - marginX),
      minY: marginTop,
      maxY: Math.max(marginTop, vh - elHeight - marginBottom),
    };
  }, []);

  const clampToViewport = useCallback(
    (x: number, y: number, elWidth: number, elHeight: number) => {
      const { minX, maxX, minY, maxY } = getSafeBounds(elWidth, elHeight);
      return {
        x: Math.max(minX, Math.min(maxX, x)),
        y: Math.max(minY, Math.min(maxY, y)),
      };
    },
    [getSafeBounds]
  );

  const computeCornerCoords = useCallback(
    (cornerIdx: 0 | 1 | 2 | 3, elWidth: number, elHeight: number) => {
      const { minX, maxX, minY, maxY } = getSafeBounds(elWidth, elHeight);
      switch (cornerIdx) {
        case 0: // Kanan Bawah
          return { x: maxX, y: maxY };
        case 1: // Kiri Bawah
          return { x: minX, y: maxY };
        case 2: // Kiri Atas
          return { x: minX, y: minY };
        case 3: // Kanan Atas
        default:
          return { x: maxX, y: minY };
      }
    },
    [getSafeBounds]
  );

  const applyTransformPosition = useCallback((x: number, y: number, animate = false) => {
    posRef.current = { x, y };
    const el = containerRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    if (el.style.opacity === '0') {
      el.style.opacity = '1';
    }
  }, []);

  const syncWidgetPosition = useCallback(
    (animate = false) => {
      const el = containerRef.current;
      if (!el) return;
      const width = el.offsetWidth || (minimized ? 236 : 224);
      const height = el.offsetHeight || (minimized ? 40 : 210);
      if (!hasInitializedPosRef.current || !hasManualPositionRef.current) {
        const corner = computeCornerCoords(cornerIndexRef.current, width, height);
        hasInitializedPosRef.current = true;
        applyTransformPosition(corner.x, corner.y, animate);
      } else {
        const clamped = clampToViewport(posRef.current.x, posRef.current.y, width, height);
        applyTransformPosition(clamped.x, clamped.y, animate);
      }
    },
    [applyTransformPosition, clampToViewport, computeCornerCoords, minimized]
  );

  // Position immediately on mount & re-clamp/re-snap when minimized/expanded or violation badge changes
  useLayoutEffect(() => {
    if (!active) return;
    syncWidgetPosition(false);
    const rafId = window.requestAnimationFrame(() => {
      syncWidgetPosition(false);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [active, minimized, violations, detectorError, syncWidgetPosition]);

  // Keep inside viewport on tablet orientation change or browser resize
  useEffect(() => {
    if (!active) return;
    const handleResize = () => {
      syncWidgetPosition(false);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [active, syncWidgetPosition]);

  // 1-Click Corner Snap (Kanan Bawah -> Kiri Bawah -> Kiri Atas -> Kanan Atas)
  const handleCycleCorner = useCallback(() => {
    isMouseHoveredRef.current = false;
    engageWidget(false);
    const nextCorner = ((cornerIndexRef.current + 1) % 4) as 0 | 1 | 2 | 3;
    cornerIndexRef.current = nextCorner;
    hasManualPositionRef.current = false;
    const el = containerRef.current;
    const width = el?.offsetWidth || (minimized ? 236 : 224);
    const height = el?.offsetHeight || (minimized ? 40 : 210);
    const target = computeCornerCoords(nextCorner, width, height);
    applyTransformPosition(target.x, target.y, true);
  }, [applyTransformPosition, computeCornerCoords, engageWidget, minimized]);

  // Ultra-smooth Pointer Events dragging with pointer capture & zero React re-renders
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const el = containerRef.current;
      if (!el) return;
      engageWidget(true);
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
      el.style.transition = 'none';
      dragStateRef.current = {
        dragging: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: posRef.current.x,
        originY: posRef.current.y,
        moved: false,
      };
    },
    [engageWidget]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const state = dragStateRef.current;
      if (!state.dragging || state.pointerId !== e.pointerId) return;
      const el = containerRef.current;
      if (!el) return;
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      if (!state.moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        state.moved = true;
      }
      const width = el.offsetWidth || 224;
      const height = el.offsetHeight || 40;
      const clamped = clampToViewport(state.originX + dx, state.originY + dy, width, height);
      posRef.current = clamped;
      el.style.transform = `translate3d(${Math.round(clamped.x)}px, ${Math.round(clamped.y)}px, 0)`;
    },
    [clampToViewport]
  );

  const handlePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const state = dragStateRef.current;
      if (!state.dragging || state.pointerId !== e.pointerId) return;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      if (state.moved) {
        hasManualPositionRef.current = true;
      }
      dragStateRef.current.dragging = false;
      dragStateRef.current.pointerId = null;
      scheduleIdleFade();
    },
    [scheduleIdleFade]
  );

  const handleWidgetTouchStart = useCallback(() => {
    lastTouchAtRef.current = Date.now();
    engageWidget(false);
  }, [engageWidget]);

  const handleWidgetClick = useCallback(() => {
    engageWidget(false);
  }, [engageWidget]);

  const handleWidgetMouseEnter = useCallback(() => {
    // Abaikan synthetic mouseenter sesaat setelah sentuhan di perangkat layar sentuh agar auto-fade tetap bekerja
    if (Date.now() - lastTouchAtRef.current < 1000) {
      engageWidget(false);
      return;
    }
    isMouseHoveredRef.current = true;
    engageWidget(true);
  }, [engageWidget]);

  const handleWidgetMouseLeave = useCallback(() => {
    isMouseHoveredRef.current = false;
    if (!dragStateRef.current.dragging) {
      scheduleIdleFade();
    }
  }, [scheduleIdleFade]);

  if (!active) return null;

  const isAlert = alertReason !== null;
  const isWidgetSolid = isAlert || isWidgetEngaged || !minimized;

  return (
    <>
      {/* Prominent Red Warning Popup when looking away or drowsy/eyes closed */}
      {isAlert && (
        <div
          role="alert"
          className="fixed inset-x-4 top-20 z-50 max-w-xl mx-auto rounded-2xl bg-rose-600 text-white border-2 border-rose-300 shadow-2xl shadow-rose-900/40 p-4 sm:p-5 animate-pulse"
        >
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6 text-white" />
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-rose-100">
                <Volume2 className="w-4 h-4 shrink-0" />
                <span>
                  {alertReason === 'drowsy'
                    ? 'Terdeteksi Mengantuk / Mata Terpejam'
                    : 'Peringatan Pengawas AI'}
                </span>
              </div>
              <p className="text-sm sm:text-base font-bold leading-snug">
                {alertReason === 'drowsy'
                  ? 'Terdeteksi Mengantuk / Mata Terpejam! Kedua mata Anda tertutup terlalu lama. Segera buka mata dan fokus kembali ke layar ujian.'
                  : 'PERINGATAN PENGAWAS AI: Wajah tidak menghadap layar! Segera fokus kembali ke ujian.'}
              </p>
              <p className="text-xs text-rose-100/90">
                Suara peringatan dan pesan ini akan berhenti otomatis setelah wajah Anda kembali
                menghadap layar dengan kedua mata terbuka.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Draggable & Minimizable Floating Camera Widget (GPU translate3d, touch-action: none, Auto-Fade Idle Opacity) */}
      <div
        ref={containerRef}
        onTouchStart={handleWidgetTouchStart}
        onClick={handleWidgetClick}
        onMouseEnter={handleWidgetMouseEnter}
        onMouseLeave={handleWidgetMouseLeave}
        className={`fixed left-0 top-0 z-40 select-none will-change-transform ${
          minimized ? 'max-w-[calc(100vw-24px)]' : 'w-52 sm:w-56'
        }`}
      >
        <div
          className={`shadow-xl backdrop-blur-md border transition-opacity duration-300 ${
            isWidgetSolid ? 'opacity-100' : 'opacity-30'
          } ${
            minimized ? 'rounded-full' : 'w-full rounded-2xl overflow-hidden'
          } ${
            isAlert
              ? 'bg-rose-950/95 border-rose-400 ring-2 ring-rose-500/60'
              : 'bg-slate-900/92 border-slate-700/90'
          }`}
        >
        {/* Draggable Pill / Header Bar */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          style={{ touchAction: 'none' }}
          title="Geser dengan jari atau klik tombol pindah sudut"
          className={`flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing touch-none ${
            minimized
              ? 'px-3 py-1.5'
              : 'px-3 py-2 bg-slate-950/70 border-b border-slate-800/80'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {/* Indikator titik berkedip */}
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-80 ${
                  paused ? 'bg-amber-400' : 'bg-rose-400'
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                  paused ? 'bg-amber-500' : 'bg-rose-500'
                }`}
              />
            </span>
            <span className="text-[11px] font-semibold text-white whitespace-nowrap truncate">
              {paused
                ? 'Izin Kamar Mandi (AI Dijeda)'
                : alertReason === 'drowsy'
                  ? 'Mengantuk / Mata Terpejam!'
                  : isAlert
                    ? 'Fokus ke Layar!'
                    : 'Kamera Pengawas Aktif'}
            </span>
            {minimized && violations > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600/90 text-[10px] font-bold text-white tabular-nums shrink-0">
                {violations}x
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0 text-slate-300">
            {!minimized && <GripHorizontal className="w-3.5 h-3.5 text-slate-400 mr-0.5" />}
            <button
              type="button"
              onClick={handleCycleCorner}
              title="Pindah sudut layar (1-klik)"
              aria-label="Pindah sudut layar"
              className="p-1 rounded-full hover:bg-slate-800 active:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <CornerUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMinimized((m) => !m)}
              title={minimized ? 'Buka pratinjau kamera' : 'Lipat ke mode ringkas'}
              aria-label={minimized ? 'Buka pratinjau kamera' : 'Lipat ke mode ringkas'}
              className="p-1 rounded-full hover:bg-slate-800 active:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              {minimized ? (
                <Maximize2 className="w-3.5 h-3.5" />
              ) : (
                <Minimize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Pertahankan elemen <video> berukuran nyata (off-screen & hampir transparan saat minimized) agar dekoder frame browser/WebView tidak pernah terhenti */}
        <div
          className={
            minimized
              ? 'fixed -left-[9999px] top-0 w-40 h-30 overflow-hidden opacity-[0.01] pointer-events-none'
              : 'relative bg-slate-950 aspect-[4/3] w-full overflow-hidden'
          }
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={
              minimized
                ? 'w-40 h-30 object-cover'
                : 'w-full h-full object-cover scale-x-[-1]'
            }
          />

          {!minimized && (
            <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
              <span className="px-2 py-0.5 rounded-md bg-slate-950/75 text-[10px] font-semibold text-emerald-300 inline-flex items-center gap-1">
                <Camera className="w-3 h-3" />
                <span>AI Lokal</span>
              </span>
              {violations > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-rose-600/90 text-[10px] font-bold text-white inline-flex items-center gap-1 tabular-nums">
                  <ShieldAlert className="w-3 h-3" />
                  <span>{violations}x</span>
                </span>
              )}
            </div>
          )}
        </div>

        {detectorError && !minimized && (
          <div className="px-2.5 py-2 bg-amber-950/90 border-t border-amber-500/40 space-y-1.5 text-[10px] text-amber-100">
            <div className="font-bold text-amber-300 leading-tight">{detectorError.title}</div>
            <div className="font-mono text-[9px] text-amber-200/90 break-words line-clamp-2">
              {detectorError.technicalDetail}
            </div>
            <button
              type="button"
              onClick={() => setDetectorRetryKey((k) => k + 1)}
              className="w-full py-1 px-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Muat Ulang AI</span>
            </button>
          </div>
        )}
        </div>
      </div>
    </>
  );
};
