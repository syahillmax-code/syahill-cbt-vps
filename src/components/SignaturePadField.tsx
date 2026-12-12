import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eraser, PenTool } from 'lucide-react';

interface SignaturePadFieldProps {
  label: string;
  helperText?: string;
  value: string;
  onChange: (dataUrl: string) => void;
  disabled?: boolean;
}

const LOGICAL_WIDTH = 520;
const LOGICAL_HEIGHT = 170;
const DPR = 2;

export const SignaturePadField: React.FC<SignaturePadFieldProps> = ({
  label,
  helperText,
  value,
  onChange,
  disabled = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastEmittedValueRef = useRef<string>(value);
  const [hasStroke, setHasStroke] = useState<boolean>(Boolean(value));

  const setupContext = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.strokeStyle = '#0f172a';
    ctx.fillStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  const clearCanvasSurface = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    setupContext(ctx);
  }, [setupContext]);

  // Sync external value changes (e.g. when loading an archived record into Edit mode or resetting)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== LOGICAL_WIDTH * DPR || canvas.height !== LOGICAL_HEIGHT * DPR) {
      canvas.width = LOGICAL_WIDTH * DPR;
      canvas.height = LOGICAL_HEIGHT * DPR;
    }

    if (value === lastEmittedValueRef.current && hasStroke === Boolean(value)) {
      const ctx = canvas.getContext('2d');
      if (ctx) setupContext(ctx);
      return;
    }

    lastEmittedValueRef.current = value;
    clearCanvasSurface();

    if (!value || !value.startsWith('data:image/')) {
      setHasStroke(false);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const currentCanvas = canvasRef.current;
      if (!currentCanvas) return;
      const ctx = currentCanvas.getContext('2d');
      if (!ctx) return;
      clearCanvasSurface();
      ctx.drawImage(img, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      setHasStroke(true);
    };
    img.onerror = () => {
      if (!cancelled) setHasStroke(false);
    };
    img.src = value;

    return () => {
      cancelled = true;
    };
  }, [value, clearCanvasSurface, setupContext, hasStroke]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = LOGICAL_WIDTH / Math.max(1, rect.width);
    const scaleY = LOGICAL_HEIGHT / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }

    setupContext(ctx);
    const pt = getCanvasPoint(e);
    isDrawingRef.current = true;
    lastPointRef.current = pt;

    // Draw initial dot for taps/short strokes
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.2, 0, Math.PI * 2);
    ctx.fill();
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    const pt = getCanvasPoint(e);
    const prev = lastPointRef.current ?? pt;

    const midX = (prev.x + pt.x) / 2;
    const midY = (prev.y + pt.y) / 2;

    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
  };

  const finalizeStroke = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;

    const canvas = canvasRef.current;
    if (canvas && e) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }

    if (canvas) {
      const nextDataUrl = canvas.toDataURL('image/png');
      lastEmittedValueRef.current = nextDataUrl;
      setHasStroke(true);
      onChange(nextDataUrl);
    }
  };

  const handleClear = () => {
    if (disabled) return;
    clearCanvasSurface();
    lastEmittedValueRef.current = '';
    setHasStroke(false);
    onChange('');
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <PenTool className="w-3.5 h-3.5 text-[#DB2777]" />
          <span className="text-[11px] font-bold text-slate-700">{label}</span>
          {hasStroke ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
              <CheckCircle2 className="w-3 h-3" />
              <span>Sudah TTD</span>
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-semibold">
              Belum TTD
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={disabled || !hasStroke}
          onClick={handleClear}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50/80 hover:bg-rose-100 text-rose-700 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Eraser className="w-3 h-3" />
          <span>Hapus / Ulangi TTD</span>
        </button>
      </div>

      <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white overflow-hidden focus-within:border-pink-400 transition-colors">
        <canvas
          ref={canvasRef}
          width={LOGICAL_WIDTH * DPR}
          height={LOGICAL_HEIGHT * DPR}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finalizeStroke}
          onPointerCancel={finalizeStroke}
          className="w-full h-[136px] sm:h-[148px] block touch-none select-none cursor-crosshair"
          aria-label={label}
        />

        {/* Subtle signature baseline */}
        <div className="pointer-events-none absolute left-5 right-5 bottom-6 border-b border-dotted border-slate-300" />

        {!hasStroke && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400 px-3 text-center">
            <span className="text-xs font-semibold">
              Goreskan tanda tangan di sini (jari, stylus, atau mouse)
            </span>
            {helperText && (
              <span className="text-[10.5px] text-slate-400 mt-0.5">{helperText}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
