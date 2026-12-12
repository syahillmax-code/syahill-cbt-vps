import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { MatchingPair } from '../types';
import { MathText } from './MathText';

interface MatchingColorPalette {
  hex: string;
  badgeBg: string;
  borderClass: string;
  cardBgClass: string;
  cardBgDarkClass: string;
  ringStyle: string;
  dotBg: string;
}

const MATCHING_PALETTE: MatchingColorPalette[] = [
  {
    hex: '#6366f1', // Indigo / Ungu
    badgeBg: '#4f46e5',
    borderClass: 'border-indigo-400',
    cardBgClass: 'bg-indigo-50/45',
    cardBgDarkClass: 'bg-indigo-950/45',
    ringStyle: '0 0 0 3px rgba(99, 102, 241, 0.28), 0 6px 16px -4px rgba(99, 102, 241, 0.25)',
    dotBg: '#6366f1',
  },
  {
    hex: '#ec4899', // Pink / Magenta
    badgeBg: '#db2777',
    borderClass: 'border-pink-400',
    cardBgClass: 'bg-pink-50/45',
    cardBgDarkClass: 'bg-pink-950/45',
    ringStyle: '0 0 0 3px rgba(236, 72, 153, 0.28), 0 6px 16px -4px rgba(236, 72, 153, 0.25)',
    dotBg: '#ec4899',
  },
  {
    hex: '#10b981', // Hijau Teal / Emerald
    badgeBg: '#059669',
    borderClass: 'border-emerald-400',
    cardBgClass: 'bg-emerald-50/45',
    cardBgDarkClass: 'bg-emerald-950/45',
    ringStyle: '0 0 0 3px rgba(16, 185, 129, 0.28), 0 6px 16px -4px rgba(16, 185, 129, 0.25)',
    dotBg: '#10b981',
  },
  {
    hex: '#f59e0b', // Oranye / Amber
    badgeBg: '#d97706',
    borderClass: 'border-amber-400',
    cardBgClass: 'bg-amber-50/45',
    cardBgDarkClass: 'bg-amber-950/45',
    ringStyle: '0 0 0 3px rgba(245, 158, 11, 0.28), 0 6px 16px -4px rgba(245, 158, 11, 0.25)',
    dotBg: '#f59e0b',
  },
  {
    hex: '#06b6d4', // Biru Cyan
    badgeBg: '#0891b2',
    borderClass: 'border-cyan-400',
    cardBgClass: 'bg-cyan-50/45',
    cardBgDarkClass: 'bg-cyan-950/45',
    ringStyle: '0 0 0 3px rgba(6, 182, 212, 0.28), 0 6px 16px -4px rgba(6, 182, 212, 0.25)',
    dotBg: '#06b6d4',
  },
  {
    hex: '#8b5cf6', // Violet
    badgeBg: '#7c3aed',
    borderClass: 'border-violet-400',
    cardBgClass: 'bg-violet-50/45',
    cardBgDarkClass: 'bg-violet-950/45',
    ringStyle: '0 0 0 3px rgba(139, 92, 246, 0.28), 0 6px 16px -4px rgba(139, 92, 246, 0.25)',
    dotBg: '#8b5cf6',
  },
  {
    hex: '#f43f5e', // Rose
    badgeBg: '#e11d48',
    borderClass: 'border-rose-400',
    cardBgClass: 'bg-rose-50/45',
    cardBgDarkClass: 'bg-rose-950/45',
    ringStyle: '0 0 0 3px rgba(244, 63, 94, 0.28), 0 6px 16px -4px rgba(244, 63, 94, 0.25)',
    dotBg: '#f43f5e',
  },
  {
    hex: '#0ea5e9', // Sky Blue
    badgeBg: '#0284c7',
    borderClass: 'border-sky-400',
    cardBgClass: 'bg-sky-50/45',
    cardBgDarkClass: 'bg-sky-950/45',
    ringStyle: '0 0 0 3px rgba(14, 165, 233, 0.28), 0 6px 16px -4px rgba(14, 165, 233, 0.25)',
    dotBg: '#0ea5e9',
  },
];

interface SvgLine {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

interface MatchingQuestionBoardProps {
  questionId: string;
  pairs: MatchingPair[];
  rightChoices: string[];
  answerMap: Record<string, string>;
  optionSizeClass: string;
  highContrast: boolean;
  onChangeAnswer: (nextMap: Record<string, string>) => void;
}

export const MatchingQuestionBoard: React.FC<MatchingQuestionBoardProps> = ({
  questionId,
  pairs,
  rightChoices,
  answerMap,
  optionSizeClass,
  highContrast,
  onChangeAnswer,
}) => {
  const [selectedLeftIdx, setSelectedLeftIdx] = useState<number | null>(null);
  const [lines, setLines] = useState<SvgLine[]>([]);
  const [svgBounds, setSvgBounds] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const boardRef = useRef<HTMLDivElement | null>(null);
  const leftDotRefs = useRef<Record<number, HTMLSpanElement | null>>({});
  const rightDotRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  // Reset active left selection whenever question changes
  useEffect(() => {
    setSelectedLeftIdx(null);
  }, [questionId]);

  const recalculateLines = useCallback(() => {
    const boardEl = boardRef.current;
    if (!boardEl) return;

    const boardRect = boardEl.getBoundingClientRect();
    const nextLines: SvgLine[] = [];

    pairs.forEach((_, leftIdx) => {
      const chosenRight = answerMap[String(leftIdx)];
      if (!chosenRight) return;

      const leftDot = leftDotRefs.current[leftIdx];
      const rightDot = rightDotRefs.current[chosenRight];
      if (!leftDot || !rightDot) return;

      const leftRect = leftDot.getBoundingClientRect();
      const rightRect = rightDot.getBoundingClientRect();

      const x1 = leftRect.left + leftRect.width / 2 - boardRect.left;
      const y1 = leftRect.top + leftRect.height / 2 - boardRect.top;
      const x2 = rightRect.left + rightRect.width / 2 - boardRect.left;
      const y2 = rightRect.top + rightRect.height / 2 - boardRect.top;

      const palette = MATCHING_PALETTE[leftIdx % MATCHING_PALETTE.length];
      nextLines.push({
        key: `${leftIdx}->${chosenRight}`,
        x1,
        y1,
        x2,
        y2,
        color: palette.hex,
      });
    });

    setSvgBounds({ width: boardRect.width, height: boardRect.height });
    setLines(nextLines);
  }, [answerMap, pairs]);

  // Recalculate whenever layout-affecting props or answers change
  useLayoutEffect(() => {
    recalculateLines();
    const rafId = requestAnimationFrame(() => recalculateLines());
    const timerId = window.setTimeout(() => recalculateLines(), 180);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [recalculateLines, optionSizeClass, highContrast, questionId, rightChoices]);

  // Listen to resize, scroll, and ResizeObserver on board & children
  useEffect(() => {
    const boardEl = boardRef.current;
    const handleUpdate = () => {
      requestAnimationFrame(recalculateLines);
    };

    window.addEventListener('resize', handleUpdate);
    window.addEventListener('scroll', handleUpdate, true);

    let observer: ResizeObserver | null = null;
    if (boardEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleUpdate);
      observer.observe(boardEl);
    }

    return () => {
      window.removeEventListener('resize', handleUpdate);
      window.removeEventListener('scroll', handleUpdate, true);
      observer?.disconnect();
    };
  }, [recalculateLines]);

  const hasAnyLines = Object.values(answerMap).some((v) => Boolean(String(v ?? '').trim()));

  const handleLeftClick = (leftIdx: number) => {
    setSelectedLeftIdx((prev) => (prev === leftIdx ? null : leftIdx));
  };

  const handleRightClick = (choiceText: string) => {
    // Check if any left items currently connect to this right choice
    const connectedLeftIndices = Object.entries(answerMap)
      .filter(([, val]) => val === choiceText)
      .map(([k]) => Number(k));

    // If no left item is currently selected, clicking an already-connected right card disconnects it
    if (selectedLeftIdx === null) {
      if (connectedLeftIndices.length > 0) {
        const next = { ...answerMap };
        connectedLeftIndices.forEach((idx) => {
          delete next[String(idx)];
        });
        onChangeAnswer(next);
      }
      return;
    }

    const currentForSelected = answerMap[String(selectedLeftIdx)];
    const next = { ...answerMap };

    // Clicking the already-connected partner of the selected left item removes the line
    if (currentForSelected === choiceText) {
      delete next[String(selectedLeftIdx)];
      onChangeAnswer(next);
      setSelectedLeftIdx(null);
      return;
    }

    // If right choices are >= left pairs (standard 1-to-1 matching), keep each right card uniquely paired
    if (rightChoices.length >= pairs.length) {
      Object.keys(next).forEach((k) => {
        if (next[k] === choiceText) {
          delete next[k];
        }
      });
    }

    next[String(selectedLeftIdx)] = choiceText;
    onChangeAnswer(next);
    setSelectedLeftIdx(null);
  };

  const handleResetAllLines = () => {
    setSelectedLeftIdx(null);
    onChangeAnswer({});
  };

  return (
    <div translate="no" className="space-y-3 notranslate">
      {/* Top Instruction + Reset Garis Button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          className={`text-xs font-medium ${
            highContrast ? 'text-slate-300' : 'text-slate-600'
          }`}
        >
          Ketuk item di kolom kiri lalu ketuk pasangannya di kolom kanan untuk menarik garis.
        </p>

        <button
          type="button"
          onClick={handleResetAllLines}
          disabled={!hasAnyLines && selectedLeftIdx === null}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            highContrast
              ? 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Garis
        </button>
      </div>

      {/* Two-column board with generous center channel & responsive SVG overlay */}
      <div ref={boardRef} className="relative select-none">
        {/* SVG Overlay for Bezier Connection Lines */}
        <svg
          width={svgBounds.width || '100%'}
          height={svgBounds.height || '100%'}
          className="pointer-events-none absolute inset-0 z-10 overflow-visible"
          aria-hidden="true"
        >
          {lines.map((line) => {
            const dx = Math.abs(line.x2 - line.x1);
            const curveOffset = Math.max(20, dx * 0.5);
            const cx1 = line.x1 + curveOffset;
            const cy1 = line.y1;
            const cx2 = line.x2 - curveOffset;
            const cy2 = line.y2;
            const d = `M ${line.x1} ${line.y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${line.x2} ${line.y2}`;

            return (
              <g key={line.key}>
                {/* Subtle soft outer stroke for crisp contrast over background */}
                <path
                  d={d}
                  fill="none"
                  stroke={highContrast ? 'rgba(15, 23, 42, 0.7)' : 'rgba(255, 255, 255, 0.9)'}
                  strokeWidth={6}
                  strokeLinecap="round"
                />
                {/* Colored cubic bezier connection line */}
                <path
                  d={d}
                  fill="none"
                  stroke={line.color}
                  strokeWidth={3.25}
                  strokeLinecap="round"
                />
                {/* Endpoint accent circles */}
                <circle cx={line.x1} cy={line.y1} r={4} fill={line.color} />
                <circle cx={line.x2} cy={line.y2} r={4} fill={line.color} />
              </g>
            );
          })}
        </svg>

        {/* Two Columns + Spacious Middle Track */}
        <div className="grid grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_84px_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_124px_minmax(0,1fr)] items-stretch">
          {/* KOLOM KIRI: Pernyataan Bernomor (1, 2, 3...) */}
          <div className="space-y-3 relative z-20">
            <div
              className={`text-[11px] font-bold uppercase tracking-wider px-1 ${
                highContrast ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Kolom Kiri (Pernyataan)
            </div>
            {pairs.map((pair, leftIdx) => {
              const palette = MATCHING_PALETTE[leftIdx % MATCHING_PALETTE.length];
              const isSelected = selectedLeftIdx === leftIdx;
              const isConnected = Boolean(answerMap[String(leftIdx)]);

              return (
                <button
                  key={leftIdx}
                  type="button"
                  onClick={() => handleLeftClick(leftIdx)}
                  style={{
                    borderColor: palette.hex,
                    boxShadow: isSelected ? palette.ringStyle : undefined,
                  }}
                  className={`relative w-full text-left px-3.5 py-3 pr-5 rounded-xl border-2 transition-all cursor-pointer flex items-center gap-3 ${
                    highContrast ? palette.cardBgDarkClass : palette.cardBgClass
                  } ${isSelected ? 'scale-[1.01]' : 'hover:brightness-98'}`}
                >
                  <span
                    style={{ backgroundColor: palette.badgeBg }}
                    className="w-7 h-7 rounded-full text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums shadow-2xs"
                  >
                    {leftIdx + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <span
                      className={`font-medium leading-snug block break-words ${optionSizeClass} ${
                        highContrast ? 'text-white' : 'text-slate-800'
                      }`}
                    >
                      <MathText text={pair.left} />
                    </span>
                    {isSelected && (
                      <span
                        style={{ color: palette.hex }}
                        className="block text-[10px] font-bold mt-0.5 uppercase tracking-wide"
                      >
                        Pilih pasangan di kanan →
                      </span>
                    )}
                    {!isSelected && isConnected && (
                      <span
                        style={{ color: palette.hex }}
                        className="block text-[10px] font-semibold mt-0.5"
                      >
                        ● Terhubung
                      </span>
                    )}
                  </div>

                  {/* Right-edge connection node/dot */}
                  <span
                    ref={(el) => {
                      leftDotRefs.current[leftIdx] = el;
                    }}
                    style={{
                      backgroundColor: isConnected || isSelected ? palette.dotBg : '#ffffff',
                      borderColor: palette.hex,
                    }}
                    className="w-4 h-4 rounded-full border-[2.5px] absolute -right-2 top-1/2 -translate-y-1/2 shadow-xs transition-transform"
                  />
                </button>
              );
            })}
          </div>

          {/* RUANG TENGAH: Lintasan Garis Penghubung */}
          <div aria-hidden="true" />

          {/* KOLOM KANAN: Pilihan Jawaban Berhuruf (a, b, c...) */}
          <div className="space-y-3 relative z-20">
            <div
              className={`text-[11px] font-bold uppercase tracking-wider px-1 text-right ${
                highContrast ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Kolom Kanan (Pasangan)
            </div>
            {rightChoices.map((choiceText, rightIdx) => {
              const letter = String.fromCharCode(97 + rightIdx); // a, b, c...
              const connectedLeftEntry = Object.entries(answerMap).find(
                ([, val]) => val === choiceText
              );
              const connectedLeftIdx = connectedLeftEntry ? Number(connectedLeftEntry[0]) : null;
              const matchedPalette =
                connectedLeftIdx !== null
                  ? MATCHING_PALETTE[connectedLeftIdx % MATCHING_PALETTE.length]
                  : null;

              const activeLeftPalette =
                selectedLeftIdx !== null
                  ? MATCHING_PALETTE[selectedLeftIdx % MATCHING_PALETTE.length]
                  : null;

              return (
                <button
                  key={`${rightIdx}-${choiceText}`}
                  type="button"
                  onClick={() => handleRightClick(choiceText)}
                  style={
                    matchedPalette
                      ? {
                          borderColor: matchedPalette.hex,
                        }
                      : undefined
                  }
                  className={`relative w-full text-left px-3.5 py-3 pl-5 rounded-xl border-2 transition-all cursor-pointer flex items-center gap-3 ${
                    matchedPalette
                      ? highContrast
                        ? matchedPalette.cardBgDarkClass
                        : matchedPalette.cardBgClass
                      : highContrast
                        ? 'border-slate-600 bg-slate-800/80 hover:border-slate-400'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                  } ${
                    selectedLeftIdx !== null
                      ? 'hover:shadow-sm'
                      : ''
                  }`}
                >
                  {/* Left-edge connection node/dot */}
                  <span
                    ref={(el) => {
                      rightDotRefs.current[choiceText] = el;
                    }}
                    style={{
                      backgroundColor: matchedPalette
                        ? matchedPalette.dotBg
                        : highContrast
                          ? '#1e293b'
                          : '#ffffff',
                      borderColor: matchedPalette
                        ? matchedPalette.hex
                        : activeLeftPalette
                          ? activeLeftPalette.hex
                          : highContrast
                            ? '#64748b'
                            : '#94a3b8',
                    }}
                    className="w-4 h-4 rounded-full border-[2.5px] absolute -left-2 top-1/2 -translate-y-1/2 shadow-xs transition-colors"
                  />

                  <span
                    style={
                      matchedPalette
                        ? { backgroundColor: matchedPalette.badgeBg, color: '#ffffff' }
                        : undefined
                    }
                    className={`w-7 h-7 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 shadow-2xs ${
                      matchedPalette
                        ? ''
                        : highContrast
                          ? 'bg-slate-700 text-slate-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {letter}
                  </span>

                  <div className="min-w-0 flex-1">
                    <span
                      className={`font-medium leading-snug block break-words ${optionSizeClass} ${
                        highContrast ? 'text-white' : 'text-slate-800'
                      }`}
                    >
                      <MathText text={choiceText} />
                    </span>
                    {matchedPalette && connectedLeftIdx !== null && (
                      <span
                        style={{ color: matchedPalette.hex }}
                        className="block text-[10px] font-semibold mt-0.5"
                      >
                        Dipasangkan dengan No. {connectedLeftIdx + 1} (ketuk untuk lepas)
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
