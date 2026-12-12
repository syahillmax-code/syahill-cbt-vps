import React, { useEffect, useId, useState } from 'react';
import {
  Check,
  Columns2,
  Eye,
  LayoutList,
  Maximize2,
  Minimize2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ClozeBlank,
  DifficultyLevel,
  DragDropTextConfig,
  ExamLayoutMode,
  MatchingPair,
  NumericalConfig,
  QuestionType,
} from '../types';
import {
  formatQuestionTypeLabel,
  isAudioMedia,
  isPurelyArabic,
  isVideoMedia,
  optimizeCloudinaryMediaUrl,
  stripHtmlToText,
} from '../utils/mathAndText';
import {
  ClozeInlineText,
  DragDropInlineText,
  DragDropWordBank,
  buildDragDropWordPool,
  extractInlineBlankNumbers,
  hasInlineBlankMarkers,
  isValidClozeChoice,
  isValidDragDropWord,
  resolveClozeAllowedParenIndices,
  resolveDragDropAllowedParenIndices,
} from './DragDropTextInteractive';
import { MathText } from './MathText';
import { MatchingPreviewBoard } from './MatchingPreviewBoard';

export interface PreviewQuestionData {
  numberLabel: string;
  type: QuestionType;
  stimulus?: string;
  prompt: string;
  imageUrl?: string;
  options: string[];
  optionImages?: string[];
  correctAnswer: number | number[] | string;
  matchingPairs?: MatchingPair[];
  clozeBlanks?: ClozeBlank[];
  dragDropItems?: DragDropTextConfig;
  numericalConfig?: NumericalConfig;
  difficulty?: DifficultyLevel;
  weight?: number;
  isRtl?: boolean;
  explanation?: string;
}

interface QuestionLivePreviewModalProps {
  question: PreviewQuestionData;
  examTitle: string;
  subject: string;
  defaultLayoutMode: ExamLayoutMode;
  onClose: () => void;
}

export const QuestionLivePreviewModal: React.FC<QuestionLivePreviewModalProps> = ({
  question,
  examTitle,
  subject,
  defaultLayoutMode,
  onClose,
}) => {
  const dragDropScopeId = useId();
  const [layoutMode, setLayoutMode] = useState<ExamLayoutMode>(defaultLayoutMode);
  const [showKey, setShowKey] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedMc, setSelectedMc] = useState<number | null>(null);
  const [selectedMs, setSelectedMs] = useState<number[]>([]);
  const [selectedTf, setSelectedTf] = useState<Record<number, 0 | 1>>({});
  const [dragDropPlacements, setDragDropPlacements] = useState<Record<string, string>>({});
  const [activeDropBlank, setActiveDropBlank] = useState<number | null>(null);
  const [clozeSelections, setClozeSelections] = useState<Record<string, number>>({});

  useEffect(() => {
    setLayoutMode(defaultLayoutMode);
  }, [defaultLayoutMode]);

  useEffect(() => {
    setDragDropPlacements({});
    setActiveDropBlank(null);
    setClozeSelections({});
  }, [question]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const hasStimulusText = Boolean(
    question.stimulus &&
      (stripHtmlToText(question.stimulus).trim().length > 0 ||
        /<(img|video|audio|table|iframe)\b/i.test(question.stimulus))
  );
  const hasQuestionMedia = Boolean(
    question.imageUrl &&
      question.imageUrl.trim().length > 0 &&
      question.type !== 'cloze_select' &&
      question.type !== 'drag_drop_text'
  );
  const hasTkaLeftPane = hasStimulusText || hasQuestionMedia;
  const promptIsRtl = Boolean(question.isRtl || isPurelyArabic(question.prompt));

  const isDragDropQuestion = question.type === 'drag_drop_text';
  const isClozeQuestion = question.type === 'cloze_select';
  const dragDropAllowedParenIndices = isDragDropQuestion
    ? resolveDragDropAllowedParenIndices(question.dragDropItems, false)
    : null;
  const clozeAllowedParenIndices = isClozeQuestion
    ? resolveClozeAllowedParenIndices(question.clozeBlanks, false)
    : null;

  const dragDropWordPool = isDragDropQuestion
    ? buildDragDropWordPool(question.dragDropItems)
    : [];
  const dragDropBlankNums = isDragDropQuestion
    ? Array.from(
        new Set([
          ...extractInlineBlankNumbers(
            dragDropAllowedParenIndices,
            question.stimulus,
            question.prompt
          ),
          ...(question.dragDropItems?.answers ?? [])
            .filter((a) => dragDropAllowedParenIndices === null || isValidDragDropWord(a.text))
            .map((a) => a.index),
        ])
      ).sort((a, b) => a - b)
    : [];
  const dragDropExpectedMap: Record<string, string> = {};
  if (isDragDropQuestion) {
    for (const a of question.dragDropItems?.answers ?? []) {
      if (isValidDragDropWord(a.text)) {
        dragDropExpectedMap[String(a.index)] = a.text.trim();
      }
    }
  }

  const handleDragDropPlace = (blankNum: number, word: string, fromBlank?: number) => {
    setDragDropPlacements((prev) => {
      const next = { ...prev };
      if (fromBlank !== undefined && fromBlank !== blankNum) {
        const targetExisting = next[String(blankNum)];
        if (targetExisting) next[String(fromBlank)] = targetExisting;
        else delete next[String(fromBlank)];
      }
      next[String(blankNum)] = word;
      return next;
    });
    setActiveDropBlank(null);
  };

  const handleDragDropClear = (blankNum: number) => {
    setDragDropPlacements((prev) => {
      const next = { ...prev };
      delete next[String(blankNum)];
      return next;
    });
  };

  const handleClozeSelect = (blankNum: number, choiceIndex: number | null) => {
    setClozeSelections((prev) => {
      const next = { ...prev };
      if (choiceIndex === null) delete next[String(blankNum)];
      else next[String(blankNum)] = choiceIndex;
      return next;
    });
  };

  const renderMediaAttachment = (url: string, alt: string, maxHeightClass = 'max-h-72') => {
    if (isVideoMedia(url)) {
      return (
        <video
          controls
          src={optimizeCloudinaryMediaUrl(url)}
          className={`${maxHeightClass} max-w-full rounded-xl border border-slate-200 bg-black/5 shadow-xs`}
        />
      );
    }
    if (isAudioMedia(url)) {
      return (
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 max-w-md">
          <Volume2 className="w-4 h-4 text-amber-600 shrink-0" />
          <audio controls src={optimizeCloudinaryMediaUrl(url)} className="w-full" />
        </div>
      );
    }
    return (
      <img
        src={url}
        alt={alt}
        className={`${maxHeightClass} max-w-full rounded-xl border border-slate-200 object-contain bg-white shadow-2xs`}
      />
    );
  };

  const renderAnswerArea = () => {
    if (question.type === 'multiple_choice') {
      const keyIdx =
        typeof question.correctAnswer === 'number'
          ? question.correctAnswer
          : Number(question.correctAnswer);

      return (
        <div className="space-y-2.5 pt-1">
          {question.options.map((optText, idx) => {
            const letter = String.fromCharCode(65 + idx);
            const optImg = question.optionImages?.[idx] ?? '';
            const isSelected = selectedMc === idx;
            const isCorrectKey = showKey && Number.isFinite(keyIdx) && keyIdx === idx;

            return (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedMc(idx)}
                className={`w-full px-4 py-3 rounded-xl border text-left flex items-start justify-between gap-3 transition-all cursor-pointer ${
                  isCorrectKey
                    ? 'border-emerald-500 bg-emerald-50/80 ring-2 ring-emerald-500/20'
                    : isSelected
                      ? 'border-[#1D4ED8] bg-blue-50/60 ring-1 ring-[#1D4ED8]/25'
                      : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/80'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      isCorrectKey
                        ? 'border-emerald-500 bg-emerald-600'
                        : isSelected
                          ? 'border-[#1D4ED8] bg-white'
                          : 'border-slate-400 bg-white'
                    }`}
                  >
                    {(isSelected || isCorrectKey) && (
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          isCorrectKey ? 'bg-white' : 'bg-[#1D4ED8]'
                        }`}
                      />
                    )}
                  </span>

                  <span className="font-bold text-sm text-slate-800 shrink-0">{letter}.</span>

                  <div className="space-y-2 min-w-0 flex-1 overflow-hidden">
                    {optText ? (
                      <div className="text-sm font-medium text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden">
                        <MathText text={optText} />
                      </div>
                    ) : !optImg ? (
                      <span className="text-xs italic text-slate-400">(Opsi {letter} belum diisi)</span>
                    ) : null}
                    {optImg && (
                      <div className="pt-0.5">
                        {renderMediaAttachment(optImg, `Media Pilihan ${letter}`, 'max-h-44')}
                      </div>
                    )}
                  </div>
                </div>

                {isCorrectKey && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                    Kunci
                  </span>
                )}
              </button>
            );
          })}
        </div>
      );
    }

    if (question.type === 'multiple_select') {
      const keyArr = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map(Number)
        : [];

      return (
        <div className="space-y-2.5 pt-1">
          <div className="text-xs font-semibold text-blue-700">
            Pilih satu atau lebih jawaban yang benar:
          </div>
          {question.options.map((optText, idx) => {
            const optImg = question.optionImages?.[idx] ?? '';
            const isSelected = selectedMs.includes(idx);
            const isCorrectKey = showKey && keyArr.includes(idx);

            return (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  setSelectedMs((prev) =>
                    prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                  )
                }
                className={`w-full px-4 py-3 rounded-xl border text-left flex items-start justify-between gap-3 transition-all cursor-pointer ${
                  isCorrectKey
                    ? 'border-emerald-500 bg-emerald-50/80 ring-2 ring-emerald-500/20'
                    : isSelected
                      ? 'border-[#1D4ED8] bg-blue-50/60 ring-1 ring-[#1D4ED8]/25'
                      : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/80'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span
                    className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      isCorrectKey
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : isSelected
                          ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                          : 'border-slate-400 bg-white text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                  <div className="space-y-2 min-w-0 flex-1 overflow-hidden">
                    {optText ? (
                      <div className="text-sm font-medium text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden">
                        <MathText text={optText} />
                      </div>
                    ) : !optImg ? (
                      <span className="text-xs italic text-slate-400">
                        (Pernyataan {idx + 1} belum diisi)
                      </span>
                    ) : null}
                    {optImg && (
                      <div className="pt-0.5">
                        {renderMediaAttachment(optImg, `Media Pernyataan ${idx + 1}`, 'max-h-44')}
                      </div>
                    )}
                  </div>
                </div>
                {isCorrectKey && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                    Kunci
                  </span>
                )}
              </button>
            );
          })}
        </div>
      );
    }

    if (question.type === 'true_false') {
      const keyArr = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map(Number)
        : [Number(question.correctAnswer) || 0];

      return (
        <div className="rounded-xl border border-slate-300 overflow-hidden bg-white">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-xs font-bold text-slate-700">
                <th className="py-2.5 px-3.5">Pernyataan</th>
                <th className="py-2.5 px-3 text-center w-20 border-l border-slate-300">Benar</th>
                <th className="py-2.5 px-3 text-center w-20 border-l border-slate-300">Salah</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {question.options.map((stmt, idx) => {
                const keyVal = keyArr[idx] ?? 0;
                const chosen = selectedTf[idx];
                return (
                  <tr key={idx} className="align-top">
                    <td className="py-3 px-3.5 text-sm text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full">
                      <MathText text={stmt || `(Pernyataan ${idx + 1} belum diisi)`} />
                    </td>
                    {[0, 1].map((val) => {
                      const isKeyCell = showKey && keyVal === val;
                      const isPicked = chosen === val;
                      return (
                        <td
                          key={val}
                          className={`py-3 px-2 text-center border-l border-slate-200 ${
                            isKeyCell ? 'bg-emerald-50/80' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedTf((prev) => ({ ...prev, [idx]: val as 0 | 1 }))
                            }
                            className={`w-6 h-6 rounded-full border-2 mx-auto flex items-center justify-center cursor-pointer transition-colors ${
                              isKeyCell
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : isPicked
                                  ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                                  : 'border-slate-400 bg-white'
                            }`}
                          >
                            {(isPicked || isKeyCell) && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (question.type === 'matching' && question.matchingPairs) {
      return (
        <MatchingPreviewBoard
          questionId={`preview-matching-${question.numberLabel}`}
          pairs={question.matchingPairs}
          showKey={showKey}
          optionSizeClass="text-sm"
        />
      );
    }

    if (question.type === 'ordering') {
      return (
        <div className="space-y-2">
          {question.options.map((step, idx) => (
            <div
              key={idx}
              className="flex items-start gap-3 p-3 rounded-xl bg-white border border-slate-200"
            >
              <span className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold flex items-center justify-center shrink-0">
                {idx + 1}
              </span>
              <div className="text-sm text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap min-w-0 flex-1 overflow-hidden">
                <MathText text={step || `(Langkah ${idx + 1} kosong)`} />
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (question.type === 'short_answer' || question.type === 'numerical') {
      return (
        <div className="space-y-2">
          <input
            type="text"
            readOnly
            value=""
            placeholder="Kolom jawaban singkat siswa..."
            className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-300 text-sm text-slate-500"
          />
          {showKey && (
            <div className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl break-words [overflow-wrap:anywhere]">
              Kunci Jawaban:{' '}
              {question.type === 'numerical' && question.numericalConfig
                ? `${question.numericalConfig.answer}${
                    question.numericalConfig.unit ? ` ${question.numericalConfig.unit}` : ''
                  } (±${question.numericalConfig.tolerance})`
                : String(question.correctAnswer || '-')}
            </div>
          )}
        </div>
      );
    }

    if (question.type === 'essay') {
      return (
        <div className="space-y-2">
          <textarea
            readOnly
            rows={4}
            value=""
            placeholder="Kolom jawaban uraian / esai siswa..."
            className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-300 text-sm text-slate-500 resize-none"
          />
          {showKey && String(question.correctAnswer || '').trim() && (
            <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
              <strong className="font-bold">Rubrik / Referensi:</strong>{' '}
              {String(question.correctAnswer)}
            </div>
          )}
        </div>
      );
    }

    if (question.type === 'cloze_select') {
      const validKeyBlanks = (question.clozeBlanks ?? []).filter((b) =>
        isValidClozeChoice(b.choices?.[b.correctIndex])
      );
      const hasMedia = Boolean(question.imageUrl && question.imageUrl.trim().length > 0);
      const hasSelections = Object.keys(clozeSelections).length > 0;
      if (!hasMedia && !hasSelections && !(showKey && validKeyBlanks.length > 0)) {
        return null;
      }
      return (
        <div className="space-y-3 pt-1">
          {hasMedia && question.imageUrl && (
            <div className="pt-0.5">
              {renderMediaAttachment(question.imageUrl, 'Lampiran Soal Rumpang', 'max-h-64')}
            </div>
          )}
          {(hasSelections || (showKey && validKeyBlanks.length > 0)) && (
            <div className="rounded-xl bg-slate-50/90 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              {showKey && validKeyBlanks.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-emerald-700 mr-1">Kunci Jawaban:</span>
                  {validKeyBlanks.map((b) => (
                    <span
                      key={b.index}
                      className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold"
                    >
                      #{b.index} = {b.choices[b.correctIndex].trim()}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-slate-500">
                  Pilih jawaban langsung pada kotak dropdown di teks soal.
                </span>
              )}
              {hasSelections && (
                <button
                  type="button"
                  onClick={() => setClozeSelections({})}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-[#1D4ED8] text-[11px] font-bold cursor-pointer"
                >
                  Reset Uji Coba
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    if (question.type === 'drag_drop_text') {
      return (
        <div className="space-y-3 pt-1">
          {question.imageUrl && question.imageUrl.trim().length > 0 && (
            <div className="pt-0.5">
              {renderMediaAttachment(question.imageUrl, 'Lampiran Soal Seret & Lepas', 'max-h-64')}
            </div>
          )}
          <DragDropWordBank
            words={dragDropWordPool}
            placements={dragDropPlacements}
            blankNums={dragDropBlankNums}
            activeBlank={activeDropBlank}
            onPlaceWord={(blankNum, word) => handleDragDropPlace(blankNum, word)}
            onResetAll={() => {
              setDragDropPlacements({});
              setActiveDropBlank(null);
            }}
            expectedAnswers={question.dragDropItems?.answers}
            showKey={showKey}
            dragScopeId={dragDropScopeId}
          />
        </div>
      );
    }

    if (question.type === 'description') {
      return (
        <div className="text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 px-3.5 py-2.5 rounded-xl">
          Soal ini bertipe <strong>Deskripsi / Wacana Pengantar</strong> (tidak memerlukan input
          jawaban dari siswa).
        </div>
      );
    }

    return null;
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center ${
        isFullscreen ? 'p-0 overflow-hidden' : 'p-3 sm:p-5 overflow-y-auto'
      }`}
      onClick={onClose}
    >
      <div
        className={`bg-[#F1F5F9] shadow-2xl overflow-hidden flex flex-col transition-all duration-200 ${
          isFullscreen
            ? 'w-screen h-screen max-w-none max-h-none rounded-none m-0 border-0'
            : 'w-full max-w-5xl rounded-2xl border border-slate-300/80 max-h-[92vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Royal Blue Header matching actual ExamRunner */}
        <div className="bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB] text-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Eye className="w-4 h-4 text-white" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-extrabold tracking-tight">Preview Soal Asli</span>
                <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold">
                  {question.numberLabel}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-100 text-[11px] font-semibold">
                  {formatQuestionTypeLabel(question.type)}
                </span>
              </div>
              <div className="text-[11px] text-blue-100 truncate">
                {subject} · {examTitle}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Mode Switcher: Mode Standar | Mode TKA */}
            <div
              className="inline-flex items-center p-0.5 rounded-full bg-blue-950/45 border border-white/20"
              role="group"
              aria-label="Pilih mode pratinjau soal"
            >
              <button
                type="button"
                onClick={() => setLayoutMode('standard')}
                className={`px-3 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  layoutMode === 'standard'
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-blue-100 hover:text-white'
                }`}
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span>Mode Standar</span>
                {defaultLayoutMode === 'standard' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Mode aktif paket ujian" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('tka')}
                className={`px-3 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  layoutMode === 'tka'
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-blue-100 hover:text-white'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Mode TKA</span>
                {defaultLayoutMode === 'tka' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Mode aktif paket ujian" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                showKey
                  ? 'bg-emerald-500/25 border-emerald-300/50 text-emerald-50'
                  : 'bg-white/10 border-white/25 text-blue-100 hover:bg-white/20'
              }`}
            >
              {showKey ? 'Kunci: Tampil' : 'Kunci: Sembunyi'}
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              aria-pressed={isFullscreen}
              title={
                isFullscreen
                  ? 'Keluar dari mode layar penuh'
                  : 'Perluas pratinjau menjadi layar penuh (100%)'
              }
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                isFullscreen
                  ? 'bg-white text-[#1D4ED8] border-white shadow-xs'
                  : 'bg-white/15 border-white/30 text-white hover:bg-white/25'
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Keluar Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fullscreen</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Preview Soal Asli"
              className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-bar info */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[#1D4ED8] font-bold">
              {question.numberLabel}
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
              {layoutMode === 'tka' ? 'Tampilan Split-Screen TKA' : 'Tampilan Vertikal Standar'}
            </span>
            {typeof question.weight === 'number' && (
              <span className="text-slate-500 font-medium">Bobot: {question.weight}</span>
            )}
          </div>
          <span className="text-[11px] text-slate-500">
            Pengaturan paket ujian saat ini:{' '}
            <strong className="text-[#1D4ED8]">
              {defaultLayoutMode === 'tka' ? 'Mode TKA (Split-Screen)' : 'Mode Standar'}
            </strong>
          </span>
        </div>

        {/* Body Content */}
        <div
          className={`flex-1 min-h-0 ${
            isFullscreen && layoutMode === 'tka'
              ? 'p-4 sm:p-6 overflow-y-auto md:overflow-hidden flex flex-col'
              : 'overflow-y-auto p-4 sm:p-6'
          }`}
        >
          {layoutMode === 'tka' ? (
            <div
              className={`rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden ${
                isFullscreen ? 'md:flex-1 md:min-h-0' : ''
              } ${
                hasTkaLeftPane
                  ? 'grid grid-cols-1 md:grid-cols-2 md:divide-x-2 md:divide-slate-300'
                  : 'flex flex-col'
              }`}
            >
              {hasTkaLeftPane && (
                <div
                  className={`p-5 sm:p-6 space-y-4 min-w-0 border-b-2 md:border-b-0 border-slate-200 overflow-x-hidden md:overflow-y-auto ${
                    isFullscreen ? 'md:h-full' : 'md:max-h-[62vh]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#1D4ED8]">
                      Wacana / Stimulus Bacaan
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      Panel Kiri (TKA)
                    </span>
                  </div>

                  {hasStimulusText && question.stimulus && (
                    <div className="w-full text-left text-sm text-slate-800 leading-relaxed break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden">
                      {isDragDropQuestion &&
                      hasInlineBlankMarkers(question.stimulus, dragDropAllowedParenIndices) ? (
                        <DragDropInlineText
                          text={question.stimulus}
                          placements={dragDropPlacements}
                          activeBlank={activeDropBlank}
                          onSelectBlank={setActiveDropBlank}
                          onDropWord={handleDragDropPlace}
                          onClearBlank={handleDragDropClear}
                          allowedParenthesizedIndices={dragDropAllowedParenIndices}
                          expectedAnswersMap={dragDropExpectedMap}
                          showKeyFeedback={showKey}
                          dragScopeId={dragDropScopeId}
                          className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                        />
                      ) : isClozeQuestion &&
                        hasInlineBlankMarkers(question.stimulus, clozeAllowedParenIndices) ? (
                        <ClozeInlineText
                          text={question.stimulus}
                          clozeBlanks={question.clozeBlanks}
                          selections={clozeSelections}
                          onSelectChoice={handleClozeSelect}
                          allowedParenthesizedIndices={clozeAllowedParenIndices}
                          showKeyFeedback={showKey}
                          className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                        />
                      ) : (
                        <MathText text={question.stimulus} className="block w-full" />
                      )}
                    </div>
                  )}

                  {hasQuestionMedia && question.imageUrl && (
                    <div className="pt-1">
                      {renderMediaAttachment(question.imageUrl, 'Lampiran Wacana Soal', 'max-h-72')}
                    </div>
                  )}
                </div>
              )}

              <div
                className={`p-5 sm:p-6 space-y-5 min-w-0 overflow-x-hidden md:overflow-y-auto ${
                  isFullscreen ? 'md:h-full' : 'md:max-h-[62vh]'
                }`}
              >
                <div
                  className={`w-full text-base font-semibold text-slate-900 leading-relaxed break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden ${
                    promptIsRtl ? 'text-right' : 'text-left'
                  }`}
                >
                  {stripHtmlToText(question.prompt).trim() ||
                  /<(img|video|audio|table)\b/i.test(question.prompt) ? (
                    isDragDropQuestion &&
                    hasInlineBlankMarkers(question.prompt, dragDropAllowedParenIndices) ? (
                      <DragDropInlineText
                        text={question.prompt}
                        placements={dragDropPlacements}
                        activeBlank={activeDropBlank}
                        onSelectBlank={setActiveDropBlank}
                        onDropWord={handleDragDropPlace}
                        onClearBlank={handleDragDropClear}
                        allowedParenthesizedIndices={dragDropAllowedParenIndices}
                        expectedAnswersMap={dragDropExpectedMap}
                        showKeyFeedback={showKey}
                        forceRtl={question.isRtl}
                        dragScopeId={dragDropScopeId}
                        className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    ) : isClozeQuestion &&
                      hasInlineBlankMarkers(question.prompt, clozeAllowedParenIndices) ? (
                      <ClozeInlineText
                        text={question.prompt}
                        clozeBlanks={question.clozeBlanks}
                        selections={clozeSelections}
                        onSelectChoice={handleClozeSelect}
                        allowedParenthesizedIndices={clozeAllowedParenIndices}
                        showKeyFeedback={showKey}
                        forceRtl={question.isRtl}
                        className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    ) : (
                      <MathText
                        text={question.prompt}
                        forceRtl={question.isRtl}
                        className="block w-full"
                      />
                    )
                  ) : (
                    <span className="text-sm italic font-normal text-slate-400">
                      (Teks pertanyaan utama belum diisi)
                    </span>
                  )}
                </div>

                {renderAnswerArea()}
              </div>
            </div>
          ) : (
            <div
              className={`${
                isFullscreen ? 'max-w-4xl' : 'max-w-3xl'
              } mx-auto rounded-2xl bg-white border border-slate-200 shadow-sm p-5 sm:p-7 space-y-5 overflow-hidden`}
            >
              {hasStimulusText && question.stimulus && (
                <div className="rounded-xl bg-slate-50/90 border border-slate-200 p-4 sm:p-5 space-y-2.5 overflow-hidden">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#1D4ED8] pb-1.5 border-b border-slate-200/80">
                    Wacana / Stimulus Bacaan
                  </div>
                  <div className="w-full text-left text-sm text-slate-800 leading-relaxed break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden">
                    {isDragDropQuestion &&
                    hasInlineBlankMarkers(question.stimulus, dragDropAllowedParenIndices) ? (
                      <DragDropInlineText
                        text={question.stimulus}
                        placements={dragDropPlacements}
                        activeBlank={activeDropBlank}
                        onSelectBlank={setActiveDropBlank}
                        onDropWord={handleDragDropPlace}
                        onClearBlank={handleDragDropClear}
                        allowedParenthesizedIndices={dragDropAllowedParenIndices}
                        expectedAnswersMap={dragDropExpectedMap}
                        showKeyFeedback={showKey}
                        dragScopeId={dragDropScopeId}
                        className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    ) : isClozeQuestion &&
                      hasInlineBlankMarkers(question.stimulus, clozeAllowedParenIndices) ? (
                      <ClozeInlineText
                        text={question.stimulus}
                        clozeBlanks={question.clozeBlanks}
                        selections={clozeSelections}
                        onSelectChoice={handleClozeSelect}
                        allowedParenthesizedIndices={clozeAllowedParenIndices}
                        showKeyFeedback={showKey}
                        className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    ) : (
                      <MathText text={question.stimulus} className="block w-full" />
                    )}
                  </div>
                </div>
              )}

              <div className="border-l-4 border-[#1D4ED8] pl-4 py-1 space-y-3 min-w-0 overflow-hidden">
                <div
                  className={`w-full text-base font-semibold text-slate-900 leading-relaxed break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden ${
                    promptIsRtl ? 'text-right' : 'text-left'
                  }`}
                >
                  {stripHtmlToText(question.prompt).trim() ||
                  /<(img|video|audio|table)\b/i.test(question.prompt) ? (
                    isDragDropQuestion &&
                    hasInlineBlankMarkers(question.prompt, dragDropAllowedParenIndices) ? (
                      <DragDropInlineText
                        text={question.prompt}
                        placements={dragDropPlacements}
                        activeBlank={activeDropBlank}
                        onSelectBlank={setActiveDropBlank}
                        onDropWord={handleDragDropPlace}
                        onClearBlank={handleDragDropClear}
                        allowedParenthesizedIndices={dragDropAllowedParenIndices}
                        expectedAnswersMap={dragDropExpectedMap}
                        showKeyFeedback={showKey}
                        forceRtl={question.isRtl}
                        dragScopeId={dragDropScopeId}
                        className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    ) : isClozeQuestion &&
                      hasInlineBlankMarkers(question.prompt, clozeAllowedParenIndices) ? (
                      <ClozeInlineText
                        text={question.prompt}
                        clozeBlanks={question.clozeBlanks}
                        selections={clozeSelections}
                        onSelectChoice={handleClozeSelect}
                        allowedParenthesizedIndices={clozeAllowedParenIndices}
                        showKeyFeedback={showKey}
                        forceRtl={question.isRtl}
                        className="w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    ) : (
                      <MathText
                        text={question.prompt}
                        forceRtl={question.isRtl}
                        className="block w-full"
                      />
                    )
                  ) : (
                    <span className="text-sm italic font-normal text-slate-400">
                      (Teks pertanyaan utama belum diisi)
                    </span>
                  )}
                </div>

                {hasQuestionMedia && question.imageUrl && (
                  <div className="pt-1">
                    {renderMediaAttachment(question.imageUrl, 'Lampiran Soal', 'max-h-72')}
                  </div>
                )}
              </div>

              {renderAnswerArea()}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-white border-t border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500">
            Pratinjau ini menampilkan format <strong>Tebal</strong>, <em>Miring</em>,{' '}
            <strong>Warna Teks</strong>, <strong>Stabilo</strong>, dan rumus <strong>LaTeX</strong>{' '}
            persis seperti layar ujian siswa.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-full bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold cursor-pointer transition-colors"
          >
            Tutup Pratinjau
          </button>
        </div>
      </div>
    </div>
  );
};
