import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Move,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export interface ProfilePhotoCropModalProps {
  file: File | null;
  title?: string;
  subtitle?: string;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
}

const VIEWPORT_SIZE = 280;
const PREVIEW_DPR = 2;
const OUTPUT_SIZE = 400;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.05;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function computeImageMetrics(
  naturalWidth: number,
  naturalHeight: number,
  zoom: number
) {
  const baseScale = Math.max(
    VIEWPORT_SIZE / Math.max(1, naturalWidth),
    VIEWPORT_SIZE / Math.max(1, naturalHeight)
  );
  const dispW = naturalWidth * baseScale * zoom;
  const dispH = naturalHeight * baseScale * zoom;
  const maxX = Math.max(0, (dispW - VIEWPORT_SIZE) / 2);
  const maxY = Math.max(0, (dispH - VIEWPORT_SIZE) / 2);
  return { dispW, dispH, maxX, maxY };
}

function drawCroppedToCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  targetSize: number,
  zoom: number,
  offsetX: number,
  offsetY: number
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { dispW, dispH } = computeImageMetrics(
    img.naturalWidth,
    img.naturalHeight,
    zoom
  );
  const ratio = targetSize / VIEWPORT_SIZE;
  const imgLeft = (VIEWPORT_SIZE - dispW) / 2 + offsetX;
  const imgTop = (VIEWPORT_SIZE - dispH) / 2 + offsetY;

  ctx.clearRect(0, 0, targetSize, targetSize);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetSize, targetSize);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    imgLeft * ratio,
    imgTop * ratio,
    dispW * ratio,
    dispH * ratio
  );
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export const ProfilePhotoCropModal: React.FC<ProfilePhotoCropModalProps> = ({
  file,
  title = 'Atur Posisi & Zoom Foto Profil',
  subtitle = 'Geser foto agar wajah berada tepat di tengah bingkai, lalu atur zoom bila perlu.',
  onCancel,
  onConfirm,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originOffsetX: number;
    originOffsetY: number;
  } | null>(null);

  const [imageReady, setImageReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [applying, setApplying] = useState(false);

  // Load selected image file into an HTMLImageElement
  useEffect(() => {
    if (!file) {
      loadedImageRef.current = null;
      setImageReady(false);
      setLoadError('');
      return;
    }

    let cancelled = false;
    setImageReady(false);
    setLoadError('');
    setApplying(false);

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      loadedImageRef.current = img;
      // Smart default framing: align top of portrait images so face is naturally in frame
      const { maxY } = computeImageMetrics(
        img.naturalWidth,
        img.naturalHeight,
        MIN_ZOOM
      );
      setZoom(MIN_ZOOM);
      setOffset({ x: 0, y: maxY });
      setImageReady(true);
    };
    img.onerror = () => {
      if (cancelled) return;
      loadedImageRef.current = null;
      setLoadError(
        'File gambar tidak dapat dibaca. Pilih file JPG, PNG, atau WebP yang valid.'
      );
    };
    img.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  // Repaint HiDPI preview canvas whenever zoom, offset, or loaded image changes
  useEffect(() => {
    if (!imageReady) return;
    const canvas = previewCanvasRef.current;
    const img = loadedImageRef.current;
    if (!canvas || !img) return;
    drawCroppedToCanvas(
      canvas,
      img,
      VIEWPORT_SIZE * PREVIEW_DPR,
      zoom,
      offset.x,
      offset.y
    );
  }, [imageReady, zoom, offset]);

  const applyZoom = useCallback((nextZoomRaw: number) => {
    const img = loadedImageRef.current;
    const nextZoom = Number(
      clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM).toFixed(2)
    );
    setZoom((prevZoom) => {
      if (!img) return nextZoom;
      const scaleRatio = prevZoom > 0 ? nextZoom / prevZoom : 1;
      const { maxX, maxY } = computeImageMetrics(
        img.naturalWidth,
        img.naturalHeight,
        nextZoom
      );
      setOffset((prevOffset) => ({
        x: clamp(prevOffset.x * scaleRatio, -maxX, maxX),
        y: clamp(prevOffset.y * scaleRatio, -maxY, maxY),
      }));
      return nextZoom;
    });
  }, []);

  const handleResetPosition = () => {
    const img = loadedImageRef.current;
    if (!img) return;
    const { maxY } = computeImageMetrics(
      img.naturalWidth,
      img.naturalHeight,
      MIN_ZOOM
    );
    setZoom(MIN_ZOOM);
    setOffset({ x: 0, y: maxY });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imageReady || applying) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originOffsetX: offset.x,
      originOffsetY: offset.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const img = loadedImageRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !img) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const { maxX, maxY } = computeImageMetrics(
      img.naturalWidth,
      img.naturalHeight,
      zoom
    );

    setOffset({
      x: clamp(drag.originOffsetX + dx, -maxX, maxX),
      y: clamp(drag.originOffsetY + dy, -maxY, maxY),
    });
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!imageReady || applying) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    applyZoom(zoom + delta);
  };

  const handleApplyCrop = async () => {
    const img = loadedImageRef.current;
    if (!file || !img || applying) return;

    setApplying(true);
    try {
      const outCanvas = document.createElement('canvas');
      outCanvas.width = OUTPUT_SIZE;
      outCanvas.height = OUTPUT_SIZE;
      drawCroppedToCanvas(outCanvas, img, OUTPUT_SIZE, zoom, offset.x, offset.y);

      const blob = await new Promise<Blob>((resolve) => {
        outCanvas.toBlob(
          (result) => {
            if (result) {
              resolve(result);
            } else {
              resolve(dataUrlToBlob(outCanvas.toDataURL('image/jpeg', 0.9)));
            }
          },
          'image/jpeg',
          0.9
        );
      });

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'profile-photo';
      const croppedFile = new File([blob], `${baseName}-cropped.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });

      await onConfirm(croppedFile);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memproses potongan foto. Silakan coba lagi.'
      );
      setApplying(false);
    }
  };

  if (!file) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-gradient-to-r from-pink-50/70 via-white to-sky-50/70">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 font-display">
              {title}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            disabled={applying}
            onClick={onCancel}
            aria-label="Tutup jendela potong foto"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {loadError ? (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs font-medium text-rose-700 text-center">
              {loadError}
            </div>
          ) : (
            <>
              {/* Interactive Pan & Zoom Viewport */}
              <div className="flex flex-col items-center gap-2.5">
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  onWheel={handleWheel}
                  className={`relative w-[280px] h-[280px] rounded-2xl overflow-hidden bg-slate-900 border-2 border-slate-200 shadow-inner select-none touch-none ${
                    isDragging ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                  {imageReady ? (
                    <canvas
                      ref={previewCanvasRef}
                      width={VIEWPORT_SIZE * PREVIEW_DPR}
                      height={VIEWPORT_SIZE * PREVIEW_DPR}
                      className="w-[280px] h-[280px] block pointer-events-none"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span>Memuat pratinjau foto...</span>
                    </div>
                  )}

                  {/* Circular avatar crop frame guide + soft outer shade */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-[244px] h-[244px] rounded-full ring-2 ring-white/95 shadow-[0_0_0_999px_rgba(15,23,42,0.48)]" />
                  </div>

                  {/* Subtle crosshair/grid guide while dragging */}
                  <div
                    className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
                      isDragging ? 'opacity-100' : 'opacity-40'
                    }`}
                  >
                    <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/30" />
                    <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/30" />
                    <div className="absolute top-1/3 left-0 right-0 h-px bg-white/30" />
                    <div className="absolute top-2/3 left-0 right-0 h-px bg-white/30" />
                  </div>

                  {/* Corner drag hint */}
                  <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-slate-900/70 text-white text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap">
                    <Move className="w-3 h-3" />
                    <span>Seret untuk geser posisi wajah</span>
                  </div>
                </div>
              </div>

              {/* Zoom Slider Controls */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Perbesar / Perkecil (Zoom)
                  </span>
                  <span className="font-mono font-bold text-sky-700 tabular-nums">
                    {zoom.toFixed(2)}x
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!imageReady || applying || zoom <= MIN_ZOOM}
                    onClick={() => applyZoom(zoom - 0.15)}
                    aria-label="Perkecil foto"
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>

                  <input
                    type="range"
                    min={MIN_ZOOM}
                    max={MAX_ZOOM}
                    step={ZOOM_STEP}
                    value={zoom}
                    disabled={!imageReady || applying}
                    onChange={(e) => applyZoom(parseFloat(e.target.value))}
                    aria-label="Slider zoom foto profil"
                    className="flex-1 accent-pink-500 cursor-pointer"
                  />

                  <button
                    type="button"
                    disabled={!imageReady || applying || zoom >= MAX_ZOOM}
                    onClick={() => applyZoom(zoom + 0.15)}
                    aria-label="Perbesar foto"
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px] text-slate-500">
                    Hasil: persegi 400×400 px (tajam &amp; ringan)
                  </span>
                  <button
                    type="button"
                    disabled={!imageReady || applying}
                    onClick={handleResetPosition}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-pink-600 cursor-pointer disabled:opacity-40"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Posisi</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={applying}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!imageReady || Boolean(loadError) || applying}
            onClick={handleApplyCrop}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            {applying ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Memproses Foto...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Terapkan Foto</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
