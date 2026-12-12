import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Crown,
  Database,
  Eye,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { requestAiGeneratedQuestions, type GeneratedQuestionDraft } from '../lib/aiQuestions';
import type {
  AiDifficultySelection,
  AiQuestionTypeSelection,
  AuthSession,
  CbtDatabase,
  DifficultyLevel,
  Question,
} from '../types';
import {
  AI_ACCESS_DENIED_MESSAGE,
  canUseAiQuestionGenerator,
} from '../utils/accessControl';
import {
  DEFAULT_SMP_SUBJECTS,
  collectUniqueSubjects,
  readLocalCustomSubjects,
  splitTeacherSubjects,
} from '../utils/examCategories';
import {
  DEFAULT_QUESTION_CATEGORY,
  cleanQuestionCategoryName,
  getCategoriesForSubject,
  isDefaultQuestionCategory,
  mergeQuestionCategoriesMaps,
  readLocalQuestionCategoriesMap,
} from '../utils/questionCategories';
import { formatQuestionTypeLabel } from '../utils/mathAndText';
import { MathText } from './MathText';
import { SubjectIconBadge } from './SubjectIconBadge';

interface AiQuestionGeneratorViewProps {
  db: CbtDatabase;
  session?: AuthSession | null;
  onExportToBank: (
    questions: Array<Omit<Question, 'id' | 'createdAt'>>,
    optionalExamId?: string
  ) => Promise<void>;
  onRegisterCategory?: (subject: string, categoryName: string) => Promise<void> | void;
  onNavigateToBank: (successMessage?: string) => void;
}

const DEFAULT_GRADE_SUGGESTIONS = [
  'Kelas 7 SMP',
  'Kelas 8 SMP',
  'Kelas 9 SMP',
  'Kelas 10 SMA',
  'Kelas 11 SMA',
  'Kelas 12 SMA',
];

export const AiQuestionGeneratorView: React.FC<AiQuestionGeneratorViewProps> = ({
  db,
  session,
  onExportToBank,
  onRegisterCategory,
  onNavigateToBank,
}) => {
  const hasAccess = canUseAiQuestionGenerator(session, db.settings, db.teachers);

  const subjectSuggestions = useMemo(() => {
    const teacherSubjects = db.teachers.flatMap((t) => splitTeacherSubjects(t.subject));
    const customSubjects = db.settings.customSubjects ?? readLocalCustomSubjects();
    return collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...customSubjects,
      ...db.exams.map((ex) => ex.subject),
      ...db.questions.map((q) => q.subject),
      ...teacherSubjects,
    ]);
  }, [db.exams, db.questions, db.teachers, db.settings.customSubjects]);

  const gradeSuggestions = useMemo(
    () =>
      Array.from(
        new Set([
          ...db.classes.map((c) => c.grade).filter(Boolean),
          ...DEFAULT_GRADE_SUGGESTIONS,
        ])
      ),
    [db.classes]
  );

  const [subject, setSubject] = useState(subjectSuggestions[0] || 'Umum');
  const [questionCategory, setQuestionCategory] = useState(DEFAULT_QUESTION_CATEGORY);
  const [gradeLevel, setGradeLevel] = useState(db.classes[0]?.grade || 'Kelas X');
  const [topicOrStimulus, setTopicOrStimulus] = useState('');
  const [countInput, setCountInput] = useState('5');
  const [questionType, setQuestionType] =
    useState<AiQuestionTypeSelection>('multiple_choice');
  const [difficulty, setDifficulty] = useState<AiDifficultySelection>('sedang');
  const [weightInput, setWeightInput] = useState('10');
  const [includeStimulus, setIncludeStimulus] = useState(false);
  const [includeExplanation, setIncludeExplanation] = useState(true);

  const categoriesMap = useMemo(
    () =>
      mergeQuestionCategoriesMaps(
        readLocalQuestionCategoriesMap(),
        db.settings.questionCategoriesBySubject
      ),
    [db.settings.questionCategoriesBySubject]
  );

  const categorySuggestions = useMemo(
    () => getCategoriesForSubject(subject.trim() || 'Umum', db.questions, categoriesMap),
    [subject, db.questions, categoriesMap]
  );

  const [step, setStep] = useState<'form' | 'preview'>('form');
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportExamId, setExportExamId] = useState<string>('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [drafts, setDrafts] = useState<GeneratedQuestionDraft[]>([]);
  const [showMathPreview, setShowMathPreview] = useState(false);

  const generateLockRef = useRef(false);
  const exportLockRef = useRef(false);

  if (!hasAccess) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <div className="cbt-surface rounded-3xl p-8 text-center space-y-5 bg-white">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold uppercase tracking-wide">
            <Crown className="w-3.5 h-3.5" />
            <span>ADMIN · Fitur Premium</span>
          </div>

          <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <Lock className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 font-display">
              Fitur Premium Khusus Administrator
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-lg mx-auto">
              Fitur Premium Khusus Administrator — Hubungi Super Admin untuk mengakses Generator Soal AI.
            </p>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigateToBank()}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Database className="w-4 h-4" />
              <span>Kembali ke Bank Soal</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (generateLockRef.current || generating) return;

    if (!canUseAiQuestionGenerator(session, db.settings, db.teachers)) {
      setError(AI_ACCESS_DENIED_MESSAGE);
      return;
    }

    if (!subject.trim()) {
      setError('Mata pelajaran wajib diisi.');
      return;
    }
    if (!topicOrStimulus.trim()) {
      setError('Masukkan topik/materi atau tempel teks wacana/stimulus terlebih dahulu.');
      return;
    }

    const parsedCount = parseInt(countInput, 10);
    const validCount = Number.isFinite(parsedCount)
      ? Math.max(1, Math.min(50, parsedCount))
      : 5;
    setCountInput(String(validCount));

    const parsedWeight = parseInt(weightInput, 10);
    const validWeight = Number.isFinite(parsedWeight)
      ? Math.max(1, Math.min(100, parsedWeight))
      : 10;
    setWeightInput(String(validWeight));

    generateLockRef.current = true;
    setGenerating(true);
    setError('');
    setSuccessMsg('');
    try {
      const chosenSubject = subject.trim();
      const generated = await requestAiGeneratedQuestions(
        {
          subject: chosenSubject,
          gradeLevel: gradeLevel.trim() || 'Umum',
          topicOrStimulus: topicOrStimulus.trim(),
          count: validCount,
          questionType,
          difficulty,
          defaultWeight: validWeight,
          includeStimulus,
          includeExplanation,
        },
        session,
        db.settings,
        db.teachers
      );
      setDrafts(
        generated.map((item) => ({
          ...item,
          subject: chosenSubject,
        }))
      );
      setStep('preview');
    } catch (err) {
      console.error('[AiQuestionGeneratorView] Gagal membuat soal AI:', err);
      setError(
        err instanceof Error
          ? err.message
          : `Gagal membuat soal menggunakan AI: ${String(err)}`
      );
    } finally {
      generateLockRef.current = false;
      setGenerating(false);
    }
  };

  const updateDraft = (index: number, patch: Partial<GeneratedQuestionDraft>) => {
    setDrafts((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const removeDraft = (index: number) => {
    setDrafts((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleExportToBank = async () => {
    if (exportLockRef.current || exporting || drafts.length === 0) return;
    if (!canUseAiQuestionGenerator(session, db.settings, db.teachers)) {
      setError(AI_ACCESS_DENIED_MESSAGE);
      return;
    }

    exportLockRef.current = true;
    setExporting(true);
    setError('');
    try {
      const targetExam = exportExamId
        ? db.exams.find((ex) => ex.id === exportExamId)
        : undefined;
      const chosenSubject = subject.trim() || targetExam?.subject?.trim() || 'Umum';
      const cleanedCategory = cleanQuestionCategoryName(questionCategory);
      const normalizedCategory =
        !cleanedCategory || isDefaultQuestionCategory(cleanedCategory)
          ? undefined
          : cleanedCategory;
      if (normalizedCategory && onRegisterCategory) {
        await onRegisterCategory(chosenSubject, normalizedCategory);
      }

      const normalizedDrafts = drafts.map((item) => {
        const itemSubj = String(item.subject ?? '').trim();
        const finalSubj =
          itemSubj &&
          !(itemSubj.toLowerCase() === 'umum' && chosenSubject.toLowerCase() !== 'umum')
            ? itemSubj
            : chosenSubject;
        return {
          ...item,
          subject: finalSubj,
          category: normalizedCategory,
        };
      });
      await onExportToBank(normalizedDrafts, exportExamId || undefined);

      const exportedCount = normalizedDrafts.length;
      const categoryLabel = normalizedCategory || DEFAULT_QUESTION_CATEGORY;
      const msg = targetExam
        ? `${exportedCount} soal hasil AI (${chosenSubject} · ${categoryLabel}) berhasil diekspor ke Bank Soal dan dimasukkan ke ujian "${targetExam.title}".`
        : `${exportedCount} soal hasil AI (${chosenSubject} · ${categoryLabel}) berhasil diekspor ke Bank Soal & disinkronkan ke Server Cloud.`;

      setDrafts([]);
      setStep('form');
      setSuccessMsg(msg);
      onNavigateToBank(msg);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal mengekspor soal hasil AI ke Bank Soal.'
      );
    } finally {
      exportLockRef.current = false;
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header Card */}
      <div className="cbt-surface rounded-2xl p-5 md:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-600 to-blue-600 text-white flex items-center justify-center shadow-md shadow-violet-600/20 shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 font-display">
                Generator Soal AI
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-bold uppercase tracking-wide">
                <Crown className="w-3 h-3" />
                Admin / Premium
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Buat butir soal otomatis beserta kunci jawaban &amp; pembahasan, pratinjau/edit hasilnya, lalu ekspor ke Bank Soal.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateToBank()}
          className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Database className="w-3.5 h-3.5 text-blue-600" />
          <span>Lihat Bank Soal ({db.questions.length})</span>
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-700 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div className="leading-relaxed whitespace-pre-wrap break-words min-w-0">
            {error}
          </div>
        </div>
      )}

      {successMsg && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {step === 'form' ? (
        <form
          onSubmit={handleGenerate}
          className="cbt-surface rounded-2xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Mata Pelajaran
              </label>
              <div className="flex items-center gap-2.5">
                <SubjectIconBadge subject={subject || 'Umum'} paletteIndex={1} size="sm" />
                <input
                  type="text"
                  required
                  list="ai-subject-suggestions"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Contoh: Bahasa Inggris, Matematika, IPA"
                  className="w-full px-4 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
              <datalist id="ai-subject-suggestions">
                {subjectSuggestions.map((sub) => (
                  <option key={sub} value={sub} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kategori / Paket Soal Tujuan
              </label>
              <input
                type="text"
                list="ai-category-suggestions"
                value={questionCategory}
                onChange={(e) => setQuestionCategory(e.target.value)}
                placeholder="Contoh: ASAS Kelas 7, Ulangan Harian"
                className="w-full px-4 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              <datalist id="ai-category-suggestions">
                {categorySuggestions.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kelas / Jenjang
              </label>
              <input
                type="text"
                list="ai-grade-suggestions"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                placeholder="Contoh: Kelas 7 SMP / Kelas X SMA"
                className="w-full px-4 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              <datalist id="ai-grade-suggestions">
                {gradeSuggestions.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Topik / Materi atau Teks Wacana / Stimulus
              </label>
              <span className="text-[11px] text-slate-400">
                Isi topik singkat atau tempel teks bacaan panjang sebagai dasar soal
              </span>
            </div>
            <textarea
              rows={5}
              required
              value={topicOrStimulus}
              onChange={(e) => setTopicOrStimulus(e.target.value)}
              placeholder="Contoh: Teks Prosedur (Recipe) tentang cara membuat makanan tradisional, atau tempel paragraf bacaan/artikel yang ingin dijadikan stimulus soal..."
              className="w-full px-4 py-3 rounded-2xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tipe Soal
              </label>
              <select
                value={questionType}
                onChange={(e) =>
                  setQuestionType(e.target.value as AiQuestionTypeSelection)
                }
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                <option value="multiple_choice">Pilihan Ganda</option>
                <option value="multiple_select">Pilihan Ganda Kompleks</option>
                <option value="true_false">Benar / Salah (Tabel AKM)</option>
                <option value="short_answer">Isian Singkat</option>
                <option value="essay">Esai / Uraian</option>
                <option value="matching">Mencocokkan (Matching)</option>
                <option value="ordering">Mengurutkan (Ordering)</option>
                <option value="cloze_select">Pilih Kata Rumpang (Cloze)</option>
                <option value="drag_drop_text">Seret &amp; Lepas (Drag &amp; Drop)</option>
                <option value="numerical">Numerik / Perhitungan</option>
                <option value="mixed">Campuran (Variatif)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tingkat Kesulitan / Kognitif
              </label>
              <select
                value={difficulty}
                onChange={(e) =>
                  setDifficulty(e.target.value as AiDifficultySelection)
                }
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                <option value="mudah">Mudah (L1 / C1–C2)</option>
                <option value="sedang">Sedang (L2 / C3)</option>
                <option value="sulit">Sulit / HOTS (L3 / C4–C6)</option>
                <option value="campuran">Campuran (Seimbang)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jumlah Soal (1–50)
              </label>
              <input
                type="number"
                min={1}
                max={50}
                inputMode="numeric"
                value={countInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '' || /^\d+$/.test(raw)) {
                    setCountInput(raw);
                  }
                }}
                onBlur={() => {
                  const parsed = parseInt(countInput, 10);
                  const clamped = Number.isFinite(parsed)
                    ? Math.max(1, Math.min(50, parsed))
                    : 5;
                  setCountInput(String(clamped));
                }}
                placeholder="1–50"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-bold text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Bobot Default per Soal
              </label>
              <input
                type="number"
                min={1}
                max={100}
                inputMode="numeric"
                value={weightInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '' || /^\d+$/.test(raw)) {
                    setWeightInput(raw);
                  }
                }}
                onBlur={() => {
                  const parsed = parseInt(weightInput, 10);
                  const clamped = Number.isFinite(parsed)
                    ? Math.max(1, Math.min(100, parsed))
                    : 10;
                  setWeightInput(String(clamped));
                }}
                placeholder="1–100"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-bold text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeStimulus}
                onChange={(e) => setIncludeStimulus(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Sertakan teks wacana / stimulus pendukung bila relevan</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeExplanation}
                onChange={(e) => setIncludeExplanation(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Sertakan pembahasan kunci jawaban</span>
            </label>
          </div>

          {generating && (
            <div className="rounded-2xl bg-violet-50 border border-violet-200 p-4 flex items-center gap-3 text-xs text-violet-800">
              <Loader2 className="w-5 h-5 text-violet-600 animate-spin shrink-0" />
              <div>
                <div className="font-bold">
                  AI sedang menyusun{' '}
                  {Math.max(1, Math.min(50, parseInt(countInput, 10) || 5))} butir soal...
                </div>
                <div className="text-[11px] text-violet-600 mt-0.5">
                  Mohon tunggu beberapa detik hingga pratinjau soal, opsi jawaban, dan kunci selesai dibuat.
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
            <span className="text-xs text-slate-500">
              Hasil soal akan ditampilkan dalam mode pratinjau sebelum diekspor ke Bank Soal.
            </span>
            <button
              type="submit"
              disabled={generating}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700 text-white text-xs font-semibold shadow-md shadow-violet-600/20 inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menghasilkan Soal...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Buat Soal dengan AI</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          {/* Preview Toolbar & Export to Bank Soal Bar */}
          <div className="cbt-surface rounded-2xl p-4 md:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-3 py-1 rounded-xl bg-violet-100 text-violet-700 text-xs font-bold tabular-nums">
                {drafts.length} Soal Pratinjau
              </span>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-sky-50 border border-sky-200 text-xs">
                <span className="font-semibold text-sky-700">Mapel:</span>
                <input
                  type="text"
                  list="ai-subject-suggestions"
                  value={subject}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setSubject(nextVal);
                    if (nextVal.trim()) {
                      setDrafts((prev) =>
                        prev.map((item) => ({ ...item, subject: nextVal.trim() }))
                      );
                    }
                  }}
                  className="bg-white border border-sky-200 rounded-lg px-2 py-0.5 text-xs font-bold text-slate-800 w-32 focus:outline-none focus:ring-2 focus:ring-sky-400/30"
                />
              </div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-xs">
                <span className="font-semibold text-indigo-700">Kategori:</span>
                <input
                  type="text"
                  list="ai-category-suggestions-preview"
                  value={questionCategory}
                  onChange={(e) => setQuestionCategory(e.target.value)}
                  placeholder="Pilih / ketik kategori"
                  className="bg-white border border-indigo-200 rounded-lg px-2 py-0.5 text-xs font-bold text-slate-800 w-40 focus:outline-none focus:ring-2 focus:ring-indigo-400/30"
                />
                <datalist id="ai-category-suggestions-preview">
                  {categorySuggestions.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>
              <button
                type="button"
                onClick={() => setShowMathPreview((v) => !v)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  showMathPreview
                    ? 'bg-blue-50 border-blue-300 text-blue-700'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showMathPreview ? 'Sembunyikan Render Rumus' : 'Render Rumus / Teks'}</span>
              </button>
              <button
                type="button"
                disabled={generating || exporting}
                onClick={() => setStep('form')}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Ubah Pengaturan</span>
              </button>
              <button
                type="button"
                disabled={generating || exporting}
                onClick={() => void handleGenerate()}
                className="px-3 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                <span>Generate Ulang</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {db.exams.length > 0 && (
                <select
                  aria-label="Pilih ujian opsional untuk lampiran langsung"
                  value={exportExamId}
                  onChange={(e) => setExportExamId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 max-w-[240px]"
                >
                  <option value="">Hanya ke Bank Soal</option>
                  {db.exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      Bank Soal + Ujian: {ex.title}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                disabled={drafts.length === 0 || exporting || generating}
                onClick={handleExportToBank}
                className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shadow-md shadow-blue-600/20 inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {exporting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Mengekspor ke Bank Soal...</span>
                  </>
                ) : (
                  <>
                    <Database className="w-4 h-4" />
                    <span>
                      Ekspor {drafts.length} Soal ke Bank Soal
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {drafts.length === 0 ? (
            <div className="cbt-surface rounded-2xl p-10 text-center space-y-3">
              <p className="text-xs text-slate-500">
                Semua butir soal pada pratinjau telah dihapus.
              </p>
              <button
                type="button"
                onClick={() => setStep('form')}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
              >
                Kembali ke Form Generator
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {drafts.map((q, qIdx) => (
                <div
                  key={qIdx}
                  className="cbt-surface rounded-2xl p-5 md:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-xl bg-[#2563EB] text-white text-xs font-bold tabular-nums">
                        Soal #{qIdx + 1}
                      </span>
                      <span className="px-3 py-1 rounded-xl cbt-inset text-xs font-semibold text-slate-700">
                        {formatQuestionTypeLabel(q.type)}
                      </span>
                      <select
                        value={q.difficulty}
                        onChange={(e) =>
                          updateDraft(qIdx, {
                            difficulty: e.target.value as DifficultyLevel,
                          })
                        }
                        className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                      >
                        <option value="mudah">Mudah</option>
                        <option value="sedang">Sedang</option>
                        <option value="sulit">Sulit</option>
                      </select>
                      <div className="flex items-center gap-1.5 text-xs text-slate-600">
                        <span>Bobot:</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={q.weight}
                          onChange={(e) =>
                            updateDraft(qIdx, {
                              weight: Math.max(1, Number(e.target.value) || 10),
                            })
                          }
                          className="w-16 px-2 py-1 rounded-xl cbt-inset text-xs font-bold text-center tabular-nums"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeDraft(qIdx)}
                      title="Hapus butir soal ini dari pratinjau"
                      className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Butir</span>
                    </button>
                  </div>

                  {/* Stimulus */}
                  {q.stimulus !== undefined ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-600">
                          Wacana / Stimulus
                        </label>
                        <button
                          type="button"
                          onClick={() => updateDraft(qIdx, { stimulus: undefined })}
                          className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                        >
                          Hapus Stimulus
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={q.stimulus}
                        onChange={(e) =>
                          updateDraft(qIdx, { stimulus: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateDraft(qIdx, { stimulus: '' })}
                      className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Stimulus / Wacana</span>
                    </button>
                  )}

                  {/* Prompt */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-600">
                      Pertanyaan Utama
                    </label>
                    <textarea
                      rows={2}
                      value={q.prompt}
                      onChange={(e) => updateDraft(qIdx, { prompt: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                    {showMathPreview && (
                      <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3.5 text-xs text-slate-800 space-y-1.5">
                        {q.stimulus && (
                          <div className="pb-1.5 border-b border-blue-200/60">
                            <MathText text={q.stimulus} />
                          </div>
                        )}
                        <div className="font-medium">
                          <MathText text={q.prompt} />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Type-specific editor */}
                  {(q.type === 'multiple_choice' || q.type === 'multiple_select') && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {q.options.map((opt, oIdx) => {
                        const isMulti = q.type === 'multiple_select';
                        const isKey = Array.isArray(q.correctAnswer)
                          ? q.correctAnswer.includes(oIdx)
                          : Number(q.correctAnswer) === oIdx;
                        const letter = String.fromCharCode(65 + oIdx);

                        return (
                          <div key={oIdx} className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (isMulti) {
                                  const cur = Array.isArray(q.correctAnswer)
                                    ? q.correctAnswer
                                    : [];
                                  const next = cur.includes(oIdx)
                                    ? cur.filter((x) => x !== oIdx)
                                    : [...cur, oIdx].sort((a, b) => a - b);
                                  updateDraft(qIdx, { correctAnswer: next });
                                } else {
                                  updateDraft(qIdx, { correctAnswer: oIdx });
                                }
                              }}
                              title="Tandai sebagai kunci jawaban"
                              className={`w-7 h-7 ${
                                isMulti ? 'rounded-md' : 'rounded-full'
                              } text-xs font-bold shrink-0 flex items-center justify-center cursor-pointer transition-colors ${
                                isKey
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-white border border-slate-300 text-slate-600 hover:border-blue-400'
                              }`}
                            >
                              {isMulti ? (
                                isKey ? (
                                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                                ) : (
                                  ''
                                )
                              ) : (
                                letter
                              )}
                            </button>
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => {
                                const nextOpts = [...q.options];
                                nextOpts[oIdx] = e.target.value;
                                updateDraft(qIdx, { options: nextOpts });
                              }}
                              className={`flex-1 px-3 py-2 rounded-xl border text-xs focus:outline-none ${
                                isKey
                                  ? 'bg-emerald-50/70 border-emerald-300 font-semibold text-slate-900'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.type === 'true_false' && (
                    <div className="space-y-2 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                      {q.options.map((stmt, sIdx) => {
                        const keys = Array.isArray(q.correctAnswer)
                          ? q.correctAnswer.map(Number)
                          : [0];
                        const rowKey = keys[sIdx] ?? 0;
                        return (
                          <div key={sIdx} className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-400 w-5">
                              {sIdx + 1}.
                            </span>
                            <input
                              type="text"
                              value={stmt}
                              onChange={(e) => {
                                const nextOpts = [...q.options];
                                nextOpts[sIdx] = e.target.value;
                                updateDraft(qIdx, { options: nextOpts });
                              }}
                              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const nextKeys = q.options.map((_, i) =>
                                  i === sIdx ? 0 : (keys[i] ?? 0)
                                );
                                updateDraft(qIdx, { correctAnswer: nextKeys });
                              }}
                              className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                                rowKey === 0
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              Benar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const nextKeys = q.options.map((_, i) =>
                                  i === sIdx ? 1 : (keys[i] ?? 0)
                                );
                                updateDraft(qIdx, { correctAnswer: nextKeys });
                              }}
                              className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                                rowKey === 1
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              Salah
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {(q.type === 'short_answer' || q.type === 'essay') && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {q.type === 'short_answer'
                          ? 'Kunci Jawaban Singkat'
                          : 'Pedoman / Rubrik Penilaian Esai'}
                      </label>
                      <input
                        type="text"
                        value={typeof q.correctAnswer === 'string' ? q.correctAnswer : ''}
                        onChange={(e) =>
                          updateDraft(qIdx, { correctAnswer: e.target.value })
                        }
                        className="w-full px-3.5 py-2 rounded-xl bg-emerald-50/50 border border-emerald-200 text-xs text-slate-800"
                      />
                    </div>
                  )}

                  {q.type === 'ordering' && (
                    <div className="space-y-1.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                      <div className="text-xs font-semibold text-slate-600">
                        Urutan Benar:
                      </div>
                      {q.options.map((step, sIdx) => (
                        <div key={sIdx} className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-md bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center shrink-0">
                            {sIdx + 1}
                          </span>
                          <input
                            type="text"
                            value={step}
                            onChange={(e) => {
                              const nextOpts = [...q.options];
                              nextOpts[sIdx] = e.target.value;
                              updateDraft(qIdx, {
                                options: nextOpts,
                                correctAnswer: nextOpts.map((_, i) => i),
                              });
                            }}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {q.type === 'matching' && (
                    <div className="space-y-1.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                      {(q.matchingPairs ?? []).map((pair, pIdx) => (
                        <div key={pIdx} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={pair.left}
                            onChange={(e) => {
                              const next = [...(q.matchingPairs ?? [])];
                              next[pIdx] = { ...pair, left: e.target.value };
                              updateDraft(qIdx, { matchingPairs: next });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                          />
                          <input
                            type="text"
                            value={pair.right}
                            onChange={(e) => {
                              const next = [...(q.matchingPairs ?? [])];
                              next[pIdx] = { ...pair, right: e.target.value };
                              updateDraft(qIdx, { matchingPairs: next });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {q.type === 'numerical' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Angka Kunci
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={q.numericalConfig?.answer ?? Number(q.correctAnswer || 0)}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            updateDraft(qIdx, {
                              correctAnswer: String(val),
                              numericalConfig: {
                                answer: val,
                                tolerance: q.numericalConfig?.tolerance ?? 0,
                                unit: q.numericalConfig?.unit,
                              },
                            });
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Toleransi (±)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={q.numericalConfig?.tolerance ?? 0}
                          onChange={(e) =>
                            updateDraft(qIdx, {
                              numericalConfig: {
                                answer: q.numericalConfig?.answer ?? 0,
                                tolerance: Math.abs(Number(e.target.value) || 0),
                                unit: q.numericalConfig?.unit,
                              },
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Satuan
                        </label>
                        <input
                          type="text"
                          value={q.numericalConfig?.unit ?? ''}
                          onChange={(e) =>
                            updateDraft(qIdx, {
                              numericalConfig: {
                                answer: q.numericalConfig?.answer ?? 0,
                                tolerance: q.numericalConfig?.tolerance ?? 0,
                                unit: e.target.value,
                              },
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {(q.type === 'cloze_select' || q.type === 'drag_drop_text') && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1">
                      {q.type === 'cloze_select' &&
                        (q.clozeBlanks ?? []).map((b) => (
                          <div key={b.index}>
                            <span className="font-mono font-bold text-blue-700">
                              [[{b.index}]]
                            </span>
                            :{' '}
                            {b.choices
                              .map((c, idx) => (idx === b.correctIndex ? `✓ ${c}` : c))
                              .join(' | ')}
                          </div>
                        ))}
                      {q.type === 'drag_drop_text' && (
                        <>
                          {(q.dragDropItems?.answers ?? []).map((a) => (
                            <div key={a.index}>
                              <span className="font-mono font-bold text-blue-700">
                                [[{a.index}]]
                              </span>
                              :{' '}
                              <span className="font-semibold text-emerald-700">
                                {a.text}
                              </span>
                            </div>
                          ))}
                          {(q.dragDropItems?.distractors?.length ?? 0) > 0 && (
                            <div className="text-slate-500">
                              Pengecoh: {q.dragDropItems?.distractors.join(', ')}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Topic & Explanation */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Topik / Materi
                      </label>
                      <input
                        type="text"
                        value={q.topic}
                        onChange={(e) => updateDraft(qIdx, { topic: e.target.value })}
                        className="w-full px-3 py-1.5 rounded-xl cbt-inset text-xs text-slate-700"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Pembahasan (Opsional)
                      </label>
                      <input
                        type="text"
                        value={q.explanation ?? ''}
                        onChange={(e) =>
                          updateDraft(qIdx, { explanation: e.target.value })
                        }
                        placeholder="Penjelasan kunci jawaban..."
                        className="w-full px-3 py-1.5 rounded-xl cbt-inset text-xs text-slate-700"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
