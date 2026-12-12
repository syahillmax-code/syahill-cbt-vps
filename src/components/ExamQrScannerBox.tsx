import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { AlertCircle, Camera, RefreshCw, SwitchCamera, X } from 'lucide-react';

interface ExamQrScannerBoxProps {
  onDecoded: (rawText: string) => void;
  onClose: () => void;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => NativeBarcodeDetector;

export const ExamQrScannerBox: React.FC<ExamQrScannerBoxProps> = ({ onDecoded, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const stoppedRef = useRef(false);
  const lastScanAtRef = useRef(0);
  const onDecodedRef = useRef(onDecoded);
  onDecodedRef.current = onDecoded;

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  const stopCameraStream = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      } catch {
        // Ignore cleanup errors
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    stoppedRef.current = false;
    setStatus('starting');
    setErrorMsg('');

    const startScanner = async () => {
      stopCameraStream();

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (active) {
          setStatus('error');
          setErrorMsg(
            'Browser atau perangkat ini tidak mendukung akses kamera untuk pemindai QR. Silakan masukkan Token & PIN secara manual.'
          );
        }
        return;
      }

      let stream: MediaStream | null = null;
      const attempts: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        {
          video: { facingMode },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ];

      let lastErr: unknown = null;
      for (const constraints of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (stream) break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!active || stoppedRef.current) {
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
        }
        return;
      }

      if (!stream) {
        const errName = (lastErr as { name?: string } | null)?.name || '';
        setStatus('error');
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setErrorMsg(
            'Izin kamera ditolak. Izinkan akses kamera pada browser/APK atau masukkan Token & PIN secara manual di bawah.'
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setErrorMsg('Kamera tidak ditemukan pada perangkat ini. Gunakan input manual di bawah.');
        } else {
          setErrorMsg(
            'Kamera sedang sibuk atau gagal dibuka. Tutup aplikasi kamera lain atau gunakan input manual di bawah.'
          );
        }
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCameraStream();
        return;
      }

      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      video.muted = true;

      try {
        await video.play();
      } catch {
        // Ignore autoplay rejection; video may still render frames
      }

      if (!active || stoppedRef.current) {
        stopCameraStream();
        return;
      }

      setStatus('scanning');

      // Prefer native BarcodeDetector when supported, with universal jsQR fallback
      let nativeDetector: NativeBarcodeDetector | null = null;
      try {
        const win = window as Window & { BarcodeDetector?: BarcodeDetectorCtor };
        if (typeof win.BarcodeDetector === 'function') {
          nativeDetector = new win.BarcodeDetector({ formats: ['qr_code'] });
        }
      } catch {
        nativeDetector = null;
      }

      const decodeFrame = async () => {
        if (!active || stoppedRef.current) return;

        const now = performance.now();
        if (now - lastScanAtRef.current < 140) {
          rafRef.current = window.requestAnimationFrame(() => void decodeFrame());
          return;
        }
        lastScanAtRef.current = now;

        const v = videoRef.current;
        if (!v || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
          rafRef.current = window.requestAnimationFrame(() => void decodeFrame());
          return;
        }

        let decodedValue: string | null = null;

        // 1. Hardware-accelerated BarcodeDetector
        if (nativeDetector) {
          try {
            const barcodes = await nativeDetector.detect(v);
            if (barcodes && barcodes.length > 0 && barcodes[0]?.rawValue) {
              decodedValue = String(barcodes[0].rawValue).trim();
            }
          } catch {
            // Fall back to jsQR below
          }
        }

        // 2. Universal jsQR fallback on downscaled canvas
        if (!decodedValue && active && !stoppedRef.current) {
          const canvas = canvasRef.current;
          if (canvas) {
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
            const targetW = Math.max(160, Math.round(v.videoWidth * scale));
            const targetH = Math.max(120, Math.round(v.videoHeight * scale));
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, targetW, targetH);
              try {
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const qr = jsQR(imgData.data, targetW, targetH, {
                  inversionAttempts: 'attemptBoth',
                });
                if (qr?.data) {
                  decodedValue = qr.data.trim();
                }
              } catch {
                // Ignore transient frame read errors
              }
            }
          }
        }

        if (decodedValue && active && !stoppedRef.current) {
          stoppedRef.current = true;
          // Release camera immediately so Proctoring AI can acquire camera cleanly
          stopCameraStream();
          onDecodedRef.current(decodedValue);
          return;
        }

        if (active && !stoppedRef.current) {
          rafRef.current = window.requestAnimationFrame(() => void decodeFrame());
        }
      };

      rafRef.current = window.requestAnimationFrame(() => void decodeFrame());
    };

    void startScanner();

    return () => {
      active = false;
      stoppedRef.current = true;
      stopCameraStream();
    };
  }, [facingMode, retryTick, stopCameraStream]);

  const handleCloseClick = () => {
    stoppedRef.current = true;
    stopCameraStream();
    onClose();
  };

  return (
    <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-950 shadow-inner">
      {/* Top Bar */}
      <div className="px-3 py-2 bg-slate-900/95 text-white flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
          <Camera className="w-3.5 h-3.5" />
          <span>
            {status === 'starting'
              ? 'Membuka kamera...'
              : status === 'scanning'
                ? 'Arahkan kamera ke QR Code Ujian'
                : 'Kamera Tidak Tersedia'}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Ganti Kamera Depan/Belakang"
            onClick={() =>
              setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
            }
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <SwitchCamera className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCloseClick}
            className="px-2 py-1 rounded-lg bg-rose-500/85 hover:bg-rose-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Tutup</span>
          </button>
        </div>
      </div>

      {/* Camera Preview Area */}
      {status === 'error' ? (
        <div className="p-5 bg-slate-900 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-rose-500/20 text-rose-400 mx-auto flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{errorMsg}</p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
            <button
              type="button"
              onClick={handleCloseClick}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
            >
              Input Manual
            </button>
          </div>
        </div>
      ) : (
        <div className="relative w-full h-56 sm:h-60 bg-black overflow-hidden">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Focus Frame Overlay */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative w-44 h-44 sm:w-48 sm:h-48">
              {/* 4 Corner Brackets */}
              <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl" />
              <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl" />
              <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl" />
              <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-emerald-400 rounded-br-xl" />
              {/* Subtle Scan Line */}
              <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent animate-pulse" />
            </div>
          </div>

          {status === 'starting' && (
            <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 text-white text-xs">
              <RefreshCw className="w-5 h-5 animate-spin text-emerald-400" />
              <span>Menyiapkan kamera belakang...</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
