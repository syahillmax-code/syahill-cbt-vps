import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Crown,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AiQuestionAuditItem,
  AiQuestionAuditResult,
  AuthSession,
  Question,
} from '../types';
import { isAdminAccountSession } from '../utils/accessControl';
import { auditQuestionsClientSide } from '../utils/clientQuestionAuditor';
import { formatQuestionTypeLabel, stripHtmlToText } from '../utils/mathAndText';

interface AiQuestionAuditModalProps {
  open: boolean;
  onClose: () => void;
  examTitle?: string;
  subject?: string;
  questions: Question[];
  session?: AuthSession | null;
  /** Aktifkan tombol "Terapkan Saran Kunci" (khusus halaman Buat Soal saat pengguna punya hak edit) */
  canApplyFixes?: boolean;
  onApplyFix?: (questionId: string, patch: Partial<Question>) => Promise<void>;
  /** Opsional untuk Simulasi Admin: lompat langsung ke nomor soal tertentu */
  onJumpToQuestion?: (questionIndex: number) => void;
}

type AuditFilter = 'all' | 'issues' | 'ok';

function buildQuestionPatchFromAudit(
  item: AiQuestionAuditItem,
  question: Question | undefined
): Partial<Question> | null {
  if (!question) return null;
  const patch: Partial<Question> = {};

  if (item.suggestedClozeBlanks && question.type === 'cloze_select') {
    patch.clozeBlanks = item.suggestedClozeBlanks;
  } else if (item.suggestedNumericalAnswer !== undefined && question.type === 'numerical') {
    patch.correctAnswer = String(item.suggestedNumericalAnswer);
    patch.numericalConfig = {
      answer: item.suggestedNumericalAnswer,
      tolerance: question.numericalConfig?.tolerance ?? 0,
      ...(question.numericalConfig?.unit ? { unit: question.numericalConfig.unit } : {}),
    };
  } else if (item.suggestedCorrectAnswer !== undefined) {
    patch.correctAnswer = item.suggestedCorrectAnswer;
  } else {
    return null;
  }

  if (item.suggestedExplanation?.trim() && !question.explanation?.trim()) {
    patch.explanation = item.suggestedExplanation.trim();
  }

  return patch;
}

function formatCurrentKeySummary(q: Question | undefined): string {
  if (!q) return '-';
  if (q.type === 'description') return 'Wacana / Informasi';
  if (q.type === 'multiple_choice') {
    const idx = Number(q.correctAnswer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= q.options.length) return 'Belum disetel';
    const letter = String.fromCharCode(65 + idx);
    const txt = stripHtmlToText(q.options[idx] ?? '').slice(0, 75);
    return `Opsi ${letter}${txt ? ` — "${txt}"` : ''}`;
  }
  if (q.type === 'multiple_select') {
    const arr = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(Number) : [];
    if (arr.length === 0) return 'Belum disetel';
    return arr.map((idx) => `Opsi ${String.fromCharCode(65 + idx)}`).join(', ');
  }
  if (q.type === 'true_false') {
    const arr = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(Number)
      : [Number(q.correctAnswer) || 0];
    return q.options
      .map((_, idx) => `P${idx + 1}: ${arr[idx] === 1 ? 'Salah' : 'Benar'}`)
      .join(' · ');
  }
  if (q.type === 'matching') {
    return `${(q.matchingPairs ?? []).length} pasangan`;
  }
  if (q.type === 'ordering') {
    return `${q.options.length} langkah terurut`;
  }
  if (q.type === 'cloze_select') {
    return (q.clozeBlanks ?? [])
      .map((b) => `[[${b.index}]] → ${b.choices[b.correctIndex] ?? '-'}`)
      .join(' · ');
  }
  if (q.type === 'drag_drop_text') {
    return (q.dragDropItems?.answers ?? [])
      .map((a) => `[[${a.index}]] → ${a.text}`)
      .join(' · ');
  }
  if (q.type === 'numerical') {
    const val = q.numericalConfig?.answer ?? q.correctAnswer;
    return `${String(val ?? '-')} ${q.numericalConfig?.unit ?? ''}`.trim();
  }
  return stripHtmlToText(String(q.correctAnswer ?? '')).slice(0, 100) || 'Belum disetel';
}

export const AiQuestionAuditModal: React.FC<AiQuestionAuditModalProps> = ({
  open,
  onClose,
  examTitle,
  subject,
  questions,
  session,
  canApplyFixes = false,
  onApplyFix,
  onJumpToQuestion,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AiQuestionAuditResult | null>(null);
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);

  const hasAdminAccess = isAdminAccountSession(session);

  const latestAuditInputRef = useRef({ examTitle, subject, questions });
  latestAuditInputRef.current = { examTitle, subject, questions };
  const wasOpenRef = useRef(false);

  const questionMap = useMemo(() => {
    const map = new Map<string, Question>();
    questions.forEach((q) => map.set(q.id, q));
    return map;
  }, [questions]);

  const runAudit = useCallback(() => {
    const {
      examTitle: curTitle,
      subject: curSubject,
      questions: curQuestions,
    } = latestAuditInputRef.current;
    if (curQuestions.length === 0) return;
    setLoading(true);
    setError('');
    setAppliedIds({});
    setFilter('all');

    // Jalankan audit langsung di sisi klien (browser) tanpa memanggil API eksternal / bebas kuota 429
    window.setTimeout(() => {
      try {
        const res = auditQuestionsClientSide({
          examTitle: curTitle,
          subject: curSubject,
          questions: curQuestions,
        });
        setResult(res);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal menjalankan pemeriksaan soal di sisi klien.'
        );
      } finally {
        setLoading(false);
      }
    }, 180);
  }, []);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      if (hasAdminAccess) {
        runAudit();
      }
    } else if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, hasAdminAccess, runAudit]);

  const filteredItems = useMemo(() => {
    const items = result?.items ?? [];
    if (filter === 'ok') return items.filter((it) => it.status === 'ok');
    if (filter === 'issues') return items.filter((it) => it.status !== 'ok');
    return items;
  }, [filter, result]);

  const fixableItems = useMemo(() => {
    if (!canApplyFixes || !onApplyFix || !result) return [];
    return result.items.filter((it) => {
      if (it.status === 'ok' || appliedIds[it.questionId]) return false;
      const patch = buildQuestionPatchFromAudit(it, questionMap.get(it.questionId));
      return Boolean(patch);
    });
  }, [appliedIds, canApplyFixes, onApplyFix, questionMap, result]);

  const handleApplySingle = async (item: AiQuestionAuditItem) => {
    if (!canApplyFixes || !onApplyFix) return;
    const q = questionMap.get(item.questionId);
    const patch = buildQuestionPatchFromAudit(item, q);
    if (!patch) return;

    setApplyingId(item.questionId);
    try {
      await onApplyFix(item.questionId, patch);
      setAppliedIds((prev) => ({ ...prev, [item.questionId]: true }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal menerapkan saran kunci jawaban.'
      );
    } finally {
      setApplyingId(null);
    }
  };

  const handleApplyAll = async () => {
    if (!canApplyFixes || !onApplyFix || fixableItems.length === 0) return;
    setApplyingAll(true);
    try {
      for (const item of fixableItems) {
        const patch = buildQuestionPatchFromAudit(item, questionMap.get(item.questionId));
        if (!patch) continue;
        await onApplyFix(item.questionId, patch);
        setAppliedIds((prev) => ({ ...prev, [item.questionId]: true }));
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Sebagian saran kunci gagal diterapkan.'
      );
    } finally {
      setApplyingAll(false);
    }
  };

  if (!open) return null;

  if (!hasAdminAccess) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-[120] bg-slate-900/75 flex items-center justify-center p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="bg-white rounded-2xl border border-amber-200 shadow-2xl w-full max-w-md overflow-hidden text-slate-900">
          <div className="px-5 py-4 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Crown className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-100">
                  Akses Terbatas
                </div>
                <h2 className="text-base font-extrabold tracking-tight">Fitur Premium</h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pemberitahuan fitur premium"
              className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-4">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                <Lock className="w-4 h-4" />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-slate-800 leading-relaxed">
                Fitur Premium — Fitur AI Korektor hanya tersedia untuk akun Admin / Super Admin.
              </p>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Hubungi Administrator atau Super Admin sekolah apabila Anda memerlukan pemeriksaan
              audit soal &amp; kunci jawaban otomatis.
            </p>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-900/75 flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-slate-900">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 text-white flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold tracking-tight flex flex-wrap items-center gap-2">
                <span>Korektor Soal &amp; Kunci Jawaban</span>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-[10px] font-bold uppercase tracking-wider">
                  Audit Instan • Client-Side
                </span>
              </h2>
              <p className="text-xs text-white/90 truncate mt-0.5">
                {examTitle || 'Paket Soal'} {subject ? `• ${subject}` : ''} • {questions.length}{' '}
                butir soal
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal korektor soal"
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading && (
            <div className="py-12 px-6 flex flex-col items-center justify-center text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin" />
              </div>
              <div className="space-y-1 max-w-md">
                <p className="text-sm font-bold text-slate-800">
                  Mengaudit {questions.length} butir soal di perangkat Anda...
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Memeriksa kelengkapan soal, opsi kosong/kembar, format kunci per tipe soal, serta
                  keselarasan kata kunci dengan teks bacaan/stimulus.
                </p>
              </div>
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-rose-800">
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-bold text-sm">Pemeriksaan Gagal Dijalankan</p>
                  <p className="leading-relaxed">{error}</p>
                </div>
              </div>
              <div>
                <button
                  type="button"
                  onClick={runAudit}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Coba Audit Ulang</span>
                </button>
              </div>
            </div>
          )}

          {!loading && result && (
            <>
              {/* KPI Summary Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="text-[11px] font-semibold text-slate-500">Total Diaudit</div>
                  <div className="text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {result.auditedCount} Soal
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                  <div className="text-[11px] font-semibold text-emerald-700">✓ Sesuai</div>
                  <div className="text-xl font-extrabold text-emerald-700 tabular-nums mt-0.5">
                    {result.okCount} Soal
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3">
                  <div className="text-[11px] font-semibold text-amber-800">⚠️ Perlu Perbaikan</div>
                  <div className="text-xl font-extrabold text-amber-800 tabular-nums mt-0.5">
                    {result.issueCount} Soal
                  </div>
                </div>
              </div>

              {/* Filter & Bulk Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 gap-1 text-xs">
                  {(
                    [
                      { id: 'all', label: `Semua (${result.auditedCount})` },
                      { id: 'issues', label: `Perlu Perbaikan (${result.issueCount})` },
                      { id: 'ok', label: `Sesuai (${result.okCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                        filter === tab.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canApplyFixes && onApplyFix && fixableItems.length > 0 && (
                    <button
                      type="button"
                      disabled={applyingAll}
                      onClick={() => void handleApplyAll()}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                    >
                      {applyingAll ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wrench className="w-3.5 h-3.5" />
                      )}
                      <span>Terapkan Semua Saran Kunci ({fixableItems.length})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={runAudit}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Audit Ulang</span>
                  </button>
                </div>
              </div>

              {/* Per-Question Audit Cards */}
              {filteredItems.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
                  Tidak ada soal pada kategori filter ini.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredItems.map((item) => {
                    const q = questionMap.get(item.questionId);
                    const isOk = item.status === 'ok';
                    const isError = item.status === 'error';
                    const isApplied = Boolean(appliedIds[item.questionId]);
                    const patch = buildQuestionPatchFromAudit(item, q);
                    const promptPreview = stripHtmlToText(q?.prompt ?? '').slice(0, 180);

                    return (
                      <div
                        key={`${item.questionId}-${item.questionNumber}`}
                        className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                          isApplied
                            ? 'border-emerald-300 bg-emerald-50/40'
                            : isOk
                              ? 'border-emerald-200 bg-emerald-50/45'
                              : isError
                                ? 'border-rose-200 bg-rose-50/50'
                                : 'border-amber-200 bg-amber-50/55'
                        }`}
                      >
                        {/* Top Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-md bg-slate-900 text-white text-xs font-extrabold tabular-nums">
                              Soal No. {item.questionNumber}
                            </span>
                            {q && (
                              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-600">
                                {formatQuestionTypeLabel(q.type)}
                              </span>
                            )}

                            {isApplied ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>✓ Kunci Diperbarui</span>
                              </span>
                            ) : isOk ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>✓ Sesuai</span>
                              </span>
                            ) : isError ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-rose-800 text-[11px] font-bold inline-flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>⚠️ Perlu Perbaikan (Kritis)</span>
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold inline-flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>⚠️ Perlu Perbaikan</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {onJumpToQuestion && (
                              <button
                                type="button"
                                onClick={() => {
                                  onJumpToQuestion(Math.max(0, item.questionNumber - 1));
                                  onClose();
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-blue-400 hover:text-blue-700 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>Buka Soal</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}

                            {canApplyFixes && onApplyFix && patch && !isApplied && (
                              <button
                                type="button"
                                disabled={applyingId === item.questionId || applyingAll}
                                onClick={() => void handleApplySingle(item)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60"
                              >
                                {applyingId === item.questionId ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                                )}
                                <span>Terapkan Saran Kunci</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Prompt Preview */}
                        {promptPreview && (
                          <p className="text-xs font-medium text-slate-700 leading-relaxed">
                            {promptPreview}
                            {stripHtmlToText(q?.prompt ?? '').length > 180 ? '…' : ''}
                          </p>
                        )}

                        {/* Audit Verdict Summary */}
                        <p
                          className={`text-xs font-semibold leading-relaxed ${
                            isOk || isApplied
                              ? 'text-emerald-800'
                              : isError
                                ? 'text-rose-900'
                                : 'text-amber-950'
                          }`}
                        >
                          {item.summary}
                        </p>

                        {/* Issues + Recommendation Details */}
                        {!isOk && (
                          <div className="space-y-2 pt-1">
                            {item.issues.length > 0 && (
                              <ul className="list-disc list-inside space-y-1 text-xs text-slate-700 bg-white/80 rounded-lg border border-slate-200/80 px-3 py-2">
                                {item.issues.map((iss, idx) => (
                                  <li key={idx} className="leading-relaxed">
                                    {iss}
                                  </li>
                                ))}
                              </ul>
                            )}

                            {(item.recommendation || item.suggestedKeyLabel) && (
                              <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2.5 space-y-1.5 text-xs">
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                                  <span>
                                    Kunci saat ini:{' '}
                                    <strong className="text-slate-700">
                                      {formatCurrentKeySummary(q)}
                                    </strong>
                                  </span>
                                  {item.suggestedKeyLabel && (
                                    <span className="text-emerald-700">
                                      Saran kunci tepat:{' '}
                                      <strong className="text-emerald-800">
                                        {item.suggestedKeyLabel}
                                      </strong>
                                    </span>
                                  )}
                                </div>
                                {item.recommendation && (
                                  <p className="text-slate-700 leading-relaxed">
                                    <strong className="text-emerald-800">Rekomendasi:</strong>{' '}
                                    {item.recommendation}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0 text-xs text-slate-500">
          <span>
            {canApplyFixes
              ? 'Audit berjalan langsung di browser tanpa batas kuota. Klik "Terapkan Saran Kunci" untuk menyimpan perubahan.'
              : 'Audit berjalan langsung di browser tanpa batas kuota — klik "Buka Soal" untuk langsung memeriksa nomor terkait.'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
