import React, { useEffect, useMemo, useState } from 'react';
import type { MatchingPair } from '../types';
import { stripHtmlToText } from '../utils/mathAndText';
import { MathText } from './MathText';
import { MatchingQuestionBoard } from './MatchingQuestionBoard';

/**
 * Produces a deterministic non-identity order of unique right choices
 * so previews resemble Tryout's shuffled right column without jumping on re-render.
 */
function buildDeterministicShuffledChoices(uniqueChoices: string[]): string[] {
  const n = uniqueChoices.length;
  if (n <= 1) return [...uniqueChoices];
  if (n === 2) return [uniqueChoices[1], uniqueChoices[0]];

  // Deterministic index permutation using a simple seed from content length & char codes
  const indices = uniqueChoices.map((_, i) => i);
  let seed = n * 31;
  for (const item of uniqueChoices) {
    for (let i = 0; i < Math.min(item.length, 16); i += 1) {
      seed = (seed * 33 + item.charCodeAt(i)) % 1000003;
    }
  }

  for (let i = n - 1; i > 0; i -= 1) {
    seed = (seed * 1103515245 + 12345) % 2147483647;
    const j = seed % (i + 1);
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  // Guarantee non-identity order when n >= 2 (matching ExamRunner behavior)
  if (indices.every((v, i) => v === i)) {
    [indices[0], indices[1]] = [indices[1], indices[0]];
  }

  return indices.map((idx) => uniqueChoices[idx]);
}

interface MatchingPreviewBoardProps {
  questionId: string;
  pairs: MatchingPair[];
  showKey?: boolean;
  optionSizeClass?: string;
}

export const MatchingPreviewBoard: React.FC<MatchingPreviewBoardProps> = ({
  questionId,
  pairs,
  showKey = false,
  optionSizeClass = 'text-sm',
}) => {
  const [answerMap, setAnswerMap] = useState<Record<string, string>>({});

  const normalizedPairs = useMemo<MatchingPair[]>(
    () =>
      pairs.map((pair, idx) => ({
        left: pair.left.trim() || `(Sisi kiri ${idx + 1} belum diisi)`,
        right: pair.right.trim() || `(Pasangan kanan ${idx + 1} belum diisi)`,
      })),
    [pairs]
  );

  const rightChoices = useMemo(() => {
    const uniqueRights = Array.from(new Set(normalizedPairs.map((p) => p.right).filter(Boolean)));
    return buildDeterministicShuffledChoices(uniqueRights);
  }, [normalizedPairs]);

  // Reset connections when switching previewed question
  useEffect(() => {
    setAnswerMap({});
  }, [questionId]);

  // Prune stale connections if teacher edits a pair's text while previewing
  const sanitizedAnswerMap = useMemo(() => {
    const validChoiceSet = new Set(rightChoices);
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(answerMap)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && idx < normalizedPairs.length && validChoiceSet.has(v)) {
        next[k] = v;
      }
    }
    return next;
  }, [answerMap, normalizedPairs.length, rightChoices]);

  if (normalizedPairs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs italic text-slate-400">
        Tambahkan minimal satu pasangan kiri &amp; kanan untuk menampilkan papan mencocokkan.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <MatchingQuestionBoard
        questionId={questionId}
        pairs={normalizedPairs}
        rightChoices={rightChoices}
        answerMap={sanitizedAnswerMap}
        optionSizeClass={optionSizeClass}
        highContrast={false}
        onChangeAnswer={setAnswerMap}
      />

      {showKey && pairs.some((p) => p.left.trim() || p.right.trim()) && (
        <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 px-3.5 py-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-emerald-800 mr-1">Kunci Pasangan:</span>
          {normalizedPairs.map((pair, idx) => (
            <span
              key={idx}
              className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-emerald-900 text-[11px] font-semibold"
            >
              {idx + 1} → <MathText text={pair.right} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

interface MatchingInteractivePreviewCardProps {
  questionId: string;
  stimulus?: string;
  prompt: string;
  matchingPairs?: MatchingPair[];
  forceRtl?: boolean;
  showKey?: boolean;
}

export const MatchingInteractivePreviewCard: React.FC<MatchingInteractivePreviewCardProps> = ({
  questionId,
  stimulus,
  prompt,
  matchingPairs,
  forceRtl,
  showKey = false,
}) => {
  const hasStimulus = Boolean(
    stimulus &&
      (stripHtmlToText(stimulus).trim().length > 0 ||
        /<(img|video|audio|table|iframe)\b/i.test(stimulus))
  );
  const hasPrompt = Boolean(
    prompt &&
      (stripHtmlToText(prompt).trim().length > 0 ||
        /<(img|video|audio|table|iframe)\b/i.test(prompt))
  );

  return (
    <div className="space-y-3">
      {hasStimulus && stimulus && (
        <div className="rounded-xl bg-white border border-blue-200/70 p-3.5 sm:p-4 w-full max-w-full overflow-hidden text-left text-sm text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
            Teks Bacaan / Wacana
          </div>
          <MathText
            text={stimulus}
            className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
          />
        </div>
      )}

      {hasPrompt && (
        <div
          className={`w-full max-w-full overflow-hidden text-sm font-medium text-slate-900 break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${
            forceRtl ? 'text-right' : 'text-left'
          }`}
        >
          <MathText
            text={prompt}
            forceRtl={forceRtl}
            className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
          />
        </div>
      )}

      <MatchingPreviewBoard
        questionId={questionId}
        pairs={matchingPairs ?? []}
        showKey={showKey}
        optionSizeClass="text-xs sm:text-sm"
      />
    </div>
  );
};
