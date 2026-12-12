import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bold,
  BookOpen,
  Calculator,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudUpload,
  Copy,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  ListChecks,
  Lock,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Table,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AuthSession,
  CbtDatabase,
  ClozeBlank,
  DifficultyLevel,
  DragDropTextConfig,
  Exam,
  ExamCategory,
  ExamLayoutMode,
  MatchingPair,
  NumericalConfig,
  Question,
  QuestionType,
} from '../types';
import {
  canManageExam,
  hasSuperAdminPrivileges,
  resolveSessionTeacher,
} from '../utils/accessControl';
import { uploadImageFileToCloudinary } from '../lib/cloudinary';
import {
  DEFAULT_SMP_SUBJECTS,
  EXAM_CATEGORIES,
  collectUniqueSubjects,
  isExamScopedToTeacher,
  normalizeSubjectKey,
  readLocalCustomSubjects,
  splitTeacherSubjects,
} from '../utils/examCategories';
import {
  ALL_CLASSES_TARGET_TOKEN,
  DEFAULT_ENTRY_PIN,
  DEFAULT_PROCTOR_PIN,
  generateSixCharToken,
  readLocalExamOptionsMap,
  resolveUniversalExitApkPin,
} from '../utils/examProtector';
import { downloadQuestionExcelTemplate, exportQuestionsToExcel } from '../utils/importers';
import {
  containsRichHtmlTags,
  formatQuestionTypeLabel,
  isAudioMedia,
  isVideoMedia,
  optimizeCloudinaryMediaUrl,
  parseSmartPastedOptions,
  stripHtmlToText,
  type SafeTextAlign,
} from '../utils/mathAndText';
import {
  DEFAULT_QUESTION_CATEGORY,
  cleanQuestionCategoryName,
  getCategoriesForSubject,
  isDefaultQuestionCategory,
  mergeQuestionCategoriesMaps,
  readLocalQuestionCategoriesMap,
} from '../utils/questionCategories';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { CloudImportModal } from './CloudImportModal';
import {
  ClozeInteractivePreviewCard,
  DragDropInteractivePreviewCard,
  extractInlineBlankNumbers,
  isValidClozeChoice,
  isValidDragDropWord,
} from './DragDropTextInteractive';
import { MathText } from './MathText';
import { MatchingInteractivePreviewCard } from './MatchingPreviewBoard';
import {
  QuestionLivePreviewModal,
  type PreviewQuestionData,
} from './QuestionLivePreviewModal';
import {
  applyAlignmentInEditor,
  applyColorInEditor,
  getEditorCommandStates,
  getTextBeforeCaretInEditor,
  insertHtmlInEditor,
  insertTextInEditor,
  RichTextEditor,
  saveEditorSelection,
  toggleCommandInEditor,
  type TextAlignCommand,
} from './RichTextEditor';
import { RadialMediaMenu, type RadialMediaAction } from './RadialMediaMenu';
import { MediaInsertModal } from './MediaInsertModal';
import { AiQuestionAuditModal } from './AiQuestionAuditModal';
import { useSubjectBanners } from '../hooks/useSubjectBanners';
import {
  SubjectBannerHeaderControls,
  SubjectBannerUploaderHost,
  SubjectFolderCard,
} from './SubjectFolderCard';

interface QuestionBuilderViewProps {
  db: CbtDatabase;
  session?: AuthSession | null;
  selectedExamId: string;
  autoOpenExamId?: string | null;
  onConsumeAutoOpenExam?: () => void;
  onSelectExamId: (examId: string) => void;
  onCreateExam?: (exam: Omit<Exam, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateExam: (id: string, patch: Partial<Exam>) => Promise<void>;
  onCreateQuestion: (
    q: Omit<Question, 'id' | 'createdAt'>,
    attachExamId: string
  ) => Promise<void>;
  onUpdateQuestion: (id: string, patch: Partial<Question>) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onBulkDeleteQuestions: (questionIds: string[]) => Promise<void>;
  onBulkImport: (
    questions: Array<Omit<Question, 'id' | 'createdAt'>>,
    examId: string
  ) => Promise<void>;
  onRegisterCategory?: (subject: string, categoryName: string) => Promise<void> | void;
  onOpenBank: () => void;
  onPreviewExam?: (exam: Exam) => void;
  syncStatus?: 'idle' | 'saving' | 'saved' | 'error';
  onSaveAllChanges?: (examId?: string) => Promise<void>;
}

const BUILDER_FOLDER_PALETTES = [
  {
    iconBg: 'bg-gradient-to-br from-pink-500 to-rose-500 text-white shadow-pink-500/20',
    badge: 'bg-pink-50 border-pink-200 text-pink-700',
    hoverBorder: 'hover:border-pink-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sky-500/20',
    badge: 'bg-sky-50 border-sky-200 text-sky-700',
    hoverBorder: 'hover:border-sky-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-500/20',
    badge: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    hoverBorder: 'hover:border-emerald-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-violet-500/20',
    badge: 'bg-violet-50 border-violet-200 text-violet-700',
    hoverBorder: 'hover:border-violet-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-amber-500/20',
    badge: 'bg-amber-50 border-amber-200 text-amber-800',
    hoverBorder: 'hover:border-amber-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-cyan-500 to-blue-500 text-white shadow-cyan-500/20',
    badge: 'bg-cyan-50 border-cyan-200 text-cyan-700',
    hoverBorder: 'hover:border-cyan-300',
  },
] as const;

interface FormulaButton {
  label: string;
  snippet: string;
  title: string;
}

interface FormulaCategory {
  category: string;
  items: FormulaButton[];
}

const FORMULA_CATEGORIES: FormulaCategory[] = [
  {
    category: 'Aljabar & Operasi',
    items: [
      { label: 'a/b', snippet: '\\frac{a}{b}', title: 'Pecahan \\frac{a}{b}' },
      { label: '√', snippet: '\\sqrt{x}', title: 'Akar Kuadrat \\sqrt{x}' },
      { label: 'ⁿ√', snippet: '\\sqrt[n]{x}', title: 'Akar Pangkat n \\sqrt[n]{x}' },
      { label: 'xⁿ', snippet: 'x^{n}', title: 'Pangkat x^{n}' },
      { label: 'xₙ', snippet: 'x_{n}', title: 'Subskrip x_{n}' },
      { label: '×', snippet: '\\times ', title: 'Kali \\times' },
      { label: '÷', snippet: '\\div ', title: 'Bagi \\div' },
      { label: '±', snippet: '\\pm ', title: 'Plus Minus \\pm' },
      { label: '·', snippet: '\\cdot ', title: 'Dot Kali \\cdot' },
      { label: '|x|', snippet: '|x|', title: 'Nilai Mutlak |x|' },
      { label: '()', snippet: '\\left(  \\right)', title: 'Kurung Dinamis \\left( \\right)' },
      { label: 'matriks', snippet: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', title: 'Matriks 2x2' },
    ],
  },
  {
    category: 'Fungsi & Trigonometri',
    items: [
      { label: 'log', snippet: '\\log ', title: 'Logaritma \\log' },
      { label: 'ln', snippet: '\\ln ', title: 'Log Natural \\ln' },
      { label: 'sin', snippet: '\\sin ', title: 'Sinus \\sin' },
      { label: 'cos', snippet: '\\cos ', title: 'Cosinus \\cos' },
      { label: 'tan', snippet: '\\tan ', title: 'Tangen \\tan' },
      { label: 'lim', snippet: '\\lim_{x \\to 0} ', title: 'Limit \\lim' },
      { label: '°', snippet: '^\\circ ', title: 'Derajat ^\\circ' },
    ],
  },
  {
    category: 'Relasi & Himpunan',
    items: [
      { label: '≤', snippet: '\\leq ', title: 'Kurang Dari atau Sama Dengan \\leq' },
      { label: '≥', snippet: '\\geq ', title: 'Lebih Dari atau Sama Dengan \\geq' },
      { label: '≠', snippet: '\\neq ', title: 'Tidak Sama Dengan \\neq' },
      { label: '≈', snippet: '\\approx ', title: 'Mendekati / Kira-kira \\approx' },
      { label: '∞', snippet: '\\infty ', title: 'Tak Hingga \\infty' },
      { label: '∈', snippet: '\\in ', title: 'Elemen / Anggota \\in' },
      { label: '∪', snippet: '\\cup ', title: 'Gabungan (Union) \\cup' },
      { label: '∩', snippet: '\\cap ', title: 'Irisan (Intersection) \\cap' },
      { label: '⊂', snippet: '\\subset ', title: 'Himpunan Bagian \\subset' },
    ],
  },
  {
    category: 'Kalkulus & Vektor',
    items: [
      { label: 'Σ', snippet: '\\sum_{i=1}^{n} ', title: 'Notasi Sigma / Penjumlahan \\sum' },
      { label: '∫', snippet: '\\int_{a}^{b} ', title: 'Integral Tentu \\int' },
      { label: 'vektor', snippet: '\\vec{v}', title: 'Vektor Berpanah \\vec{v}' },
      { label: '→', snippet: '\\rightarrow ', title: 'Panah Kanan \\rightarrow' },
    ],
  },
  {
    category: 'Simbol Yunani & Fisika',
    items: [
      { label: 'π', snippet: '\\pi ', title: 'Pi \\pi (3.14159...)' },
      { label: 'θ', snippet: '\\theta ', title: 'Sudut Theta \\theta' },
      { label: 'α', snippet: '\\alpha ', title: 'Alpha \\alpha' },
      { label: 'β', snippet: '\\beta ', title: 'Beta \\beta' },
      { label: 'Δ', snippet: '\\Delta ', title: 'Delta / Selisih \\Delta' },
    ],
  },
  {
    category: 'Format Rumus LaTeX',
    items: [
      { label: '$ ... $', snippet: '$  $', title: 'Rumus Sebaris (Inline Math)' },
      { label: '$$ ... $$', snippet: '$$  $$', title: 'Rumus Blok Terpisah (Display Math)' },
    ],
  },
];

const QUICK_FORMULA_BUTTONS: FormulaButton[] = [
  { label: '$ $', snippet: '$  $', title: 'Rumus Sebaris (Inline Math)' },
  { label: '$$ $$', snippet: '$$  $$', title: 'Rumus Blok (Display Math)' },
  { label: 'a/b', snippet: '\\frac{a}{b}', title: 'Pecahan' },
  { label: 'xⁿ', snippet: 'x^{n}', title: 'Pangkat' },
  { label: '√', snippet: '\\sqrt{x}', title: 'Akar Kuadrat' },
  { label: '×', snippet: '\\times ', title: 'Kali' },
  { label: '÷', snippet: '\\div ', title: 'Bagi' },
  { label: '±', snippet: '\\pm ', title: 'Plus Minus' },
];

const TEXT_COLOR_SWATCHES = [
  { label: 'Hitam', hex: '#111827' },
  { label: 'Merah', hex: '#DC2626' },
  { label: 'Biru', hex: '#2563EB' },
  { label: 'Hijau', hex: '#16A34A' },
  { label: 'Ungu', hex: '#7C3AED' },
  { label: 'Oranye', hex: '#EA580C' },
  { label: 'Kuning Emas', hex: '#CA8A04' },
  { label: 'Abu-abu', hex: '#64748B' },
] as const;

const HIGHLIGHT_COLOR_SWATCHES = [
  { label: 'Kuning Stabilo', hex: '#FEF08A' },
  { label: 'Hijau Muda', hex: '#BBF7D0' },
  { label: 'Biru Muda', hex: '#BAE6FD' },
  { label: 'Pink Muda', hex: '#FBCFE8' },
] as const;

function stripInlineStyleFromFragment(
  fragment: string,
  cssProp: 'color' | 'background-color'
): string {
  if (!fragment) return fragment;
  if (typeof DOMParser === 'undefined') {
    return fragment.replace(/<\/?span\b[^>]*>/gi, '');
  }
  const doc = new DOMParser().parseFromString(`<div>${fragment}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return fragment;

  const spans = Array.from(root.querySelectorAll('span, font, mark'));
  for (const node of spans) {
    const el = node as HTMLElement;
    if (cssProp === 'color') {
      el.style.removeProperty('color');
      el.removeAttribute('color');
    } else {
      el.style.removeProperty('background-color');
    }
    if (!(el.getAttribute('style') ?? '').trim()) {
      el.removeAttribute('style');
    }
    const isEmptyWrapper =
      !(el.getAttribute('style') ?? '').trim() &&
      !el.getAttribute('class') &&
      !el.getAttribute('color');
    if (isEmptyWrapper) {
      const parent = el.parentNode;
      if (parent) {
        while (el.firstChild) {
          parent.insertBefore(el.firstChild, el);
        }
        parent.removeChild(el);
      }
    }
  }
  return root.innerHTML;
}

type FocusedField =
  | { kind: 'stimulus'; questionId: string }
  | { kind: 'prompt'; questionId: string }
  | { kind: 'option'; questionId: string; optIndex: number }
  | { kind: 'new-stimulus' }
  | { kind: 'new-prompt' }
  | { kind: 'new-option'; optIndex: number };

interface QuestionEditableSnapshot {
  stimulus: string;
  prompt: string;
  options: string[];
  explanation: string;
  matchingPairs?: MatchingPair[];
  clozeBlanks?: ClozeBlank[];
  dragDropItems?: DragDropTextConfig;
}

interface BuilderHistorySnapshot {
  newStimulus: string;
  newPrompt: string;
  newOptions: string[];
  newTfRows: Array<{ text: string; key: 0 | 1 }>;
  newMatchingPairs: MatchingPair[];
  newOrderingItems: string[];
  newClozeBlanks: ClozeBlank[];
  newDragDropAnswers: Array<{ index: number; text: string }>;
  newDragDropDistractors: string;
  newExplanation: string;
  questionsById: Record<string, QuestionEditableSnapshot>;
}

export const QuestionBuilderView: React.FC<QuestionBuilderViewProps> = ({
  db,
  session = null,
  selectedExamId,
  autoOpenExamId = null,
  onConsumeAutoOpenExam,
  onSelectExamId,
  onCreateExam,
  onUpdateExam,
  onCreateQuestion,
  onUpdateQuestion,
  onDeleteQuestion,
  onBulkDeleteQuestions,
  onBulkImport,
  onRegisterCategory,
  onOpenBank,
  onPreviewExam,
  syncStatus = 'idle',
  onSaveAllChanges,
}) => {
  const matchedTeacher = useMemo(
    () => resolveSessionTeacher(session, db.teachers),
    [session, db.teachers]
  );
  const isSuperAdmin = useMemo(
    () => !session || hasSuperAdminPrivileges(session, db.teachers),
    [session, db.teachers]
  );
  const isTeacherScoped = Boolean(session && !isSuperAdmin);

  const {
    getBannerUrl,
    markBannerBroken,
    canEditBanner,
    uploadingKey: uploadingBannerKey,
    deletingKey: deletingBannerKey,
    bannerToast,
    clearBannerToast,
    triggerBannerUpload,
    handleDeleteBanner,
    fileInputRef: bannerFileInputRef,
    handleFileInputChange: handleBannerFileChange,
  } = useSubjectBanners({
    session,
    teachers: db.teachers,
  });

  const [selectedSubjectKey, setSelectedSubjectKey] = useState<string | null>(() => {
    if (!autoOpenExamId) return null;
    const found = db.exams.find((e) => e.id === autoOpenExamId);
    return found ? normalizeSubjectKey(found.subject || 'Umum') : null;
  });

  const [isManualSaving, setIsManualSaving] = useState(false);

  // Modal cepat "+ Buat Ujian Baru di Mapel Ini"
  const [quickExamModalOpen, setQuickExamModalOpen] = useState(false);
  const [quickExamTitle, setQuickExamTitle] = useState('');
  const [quickExamCategory, setQuickExamCategory] = useState<ExamCategory | ''>('ulangan_harian');
  const [quickExamDuration, setQuickExamDuration] = useState(60);
  const [quickExamKkm, setQuickExamKkm] = useState(75);
  const [quickExamError, setQuickExamError] = useState('');
  const [creatingQuickExam, setCreatingQuickExam] = useState(false);

  const subjectFolders = useMemo(() => {
    const teacherSubjects = db.teachers.flatMap((t) => splitTeacherSubjects(t.subject));
    const baseUniqueNames = collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...(db.settings.customSubjects ?? []),
      ...readLocalCustomSubjects(),
      ...db.exams.map((ex) => ex.subject),
      ...teacherSubjects,
    ]);
    const existingKeySet = new Set(baseUniqueNames.map((n) => normalizeSubjectKey(n)));
    const extraExamSubjects: string[] = [];
    for (const ex of db.exams) {
      const rawSubject = (ex.subject || 'Umum').trim() || 'Umum';
      const key = normalizeSubjectKey(rawSubject);
      if (key && !existingKeySet.has(key)) {
        existingKeySet.add(key);
        extraExamSubjects.push(rawSubject);
      }
    }
    const uniqueNames = [...baseUniqueNames, ...extraExamSubjects];

    const teacherDirectKeys = new Set(
      matchedTeacher
        ? splitTeacherSubjects(matchedTeacher.subject).map((sub) => normalizeSubjectKey(sub))
        : []
    );

    const folders = uniqueNames.map((name) => {
      const key = normalizeSubjectKey(name);
      const exams = db.exams.filter((ex) => normalizeSubjectKey(ex.subject || 'Umum') === key);
      const totalQuestions = exams.reduce((sum, ex) => sum + ex.questionIds.length, 0);
      const ownedExamCount = exams.filter(
        (ex) => !session || canManageExam(ex, session, db.teachers)
      ).length;
      const isTeacherSubject =
        isTeacherScoped &&
        (teacherDirectKeys.has(key) ||
          (matchedTeacher
            ? exams.some(
                (ex) =>
                  canManageExam(ex, session, db.teachers) ||
                  isExamScopedToTeacher(ex, matchedTeacher)
              )
            : false));
      return {
        key,
        name,
        exams,
        examCount: exams.length,
        totalQuestions,
        ownedExamCount,
        isTeacherSubject,
      };
    });

    if (isTeacherScoped) {
      return [...folders].sort((a, b) => {
        if (a.isTeacherSubject !== b.isTeacherSubject) {
          return a.isTeacherSubject ? -1 : 1;
        }
        return a.name.localeCompare(b.name, 'id-ID', { sensitivity: 'base' });
      });
    }
    return folders;
  }, [
    db.exams,
    db.teachers,
    db.settings.customSubjects,
    isTeacherScoped,
    matchedTeacher,
    session,
  ]);

  const autoOpenTargetExam = useMemo(
    () => (autoOpenExamId ? db.exams.find((e) => e.id === autoOpenExamId) ?? null : null),
    [autoOpenExamId, db.exams]
  );

  const effectiveSubjectKey = autoOpenTargetExam
    ? normalizeSubjectKey(autoOpenTargetExam.subject || 'Umum')
    : selectedSubjectKey;

  const effectiveSelectedExamId = autoOpenTargetExam ? autoOpenTargetExam.id : selectedExamId;

  const activeSubjectFolder = useMemo(
    () =>
      effectiveSubjectKey
        ? subjectFolders.find((f) => f.key === effectiveSubjectKey) ?? null
        : null,
    [subjectFolders, effectiveSubjectKey]
  );

  const subjectExams = useMemo(
    () => (activeSubjectFolder ? activeSubjectFolder.exams : []),
    [activeSubjectFolder]
  );

  // Jika masuk lewat tombol "Kelola Soal" dari Kelola Ujian / Kalender, buka langsung folder mapel & ujiannya
  useEffect(() => {
    if (!autoOpenExamId) return;
    const targetExam = db.exams.find((e) => e.id === autoOpenExamId);
    if (targetExam) {
      setSelectedSubjectKey(normalizeSubjectKey(targetExam.subject || 'Umum'));
      onSelectExamId(targetExam.id);
      onConsumeAutoOpenExam?.();
    }
  }, [autoOpenExamId, db.exams, onSelectExamId, onConsumeAutoOpenExam]);

  const activeExam = activeSubjectFolder
    ? subjectExams.find((e) => e.id === effectiveSelectedExamId) ?? subjectExams[0]
    : undefined;

  const canEditActiveExam = !activeExam
    ? false
    : !session
      ? true
      : canManageExam(activeExam, session, db.teachers);

  const firstOwnedExam = useMemo(
    () =>
      subjectExams.find((ex) => !session || canManageExam(ex, session, db.teachers)) ??
      db.exams.find((ex) => !session || canManageExam(ex, session, db.teachers)) ??
      null,
    [subjectExams, db.exams, session, db.teachers]
  );

  const examQuestions = useMemo(
    () =>
      activeExam
        ? activeExam.questionIds
            .map((qid) => db.questions.find((q) => q.id === qid))
            .filter((q): q is Question => Boolean(q))
        : [],
    [activeExam, db.questions]
  );

  const handleOpenSubjectFolder = useCallback(
    (folderKey: string, folderExams: Exam[]) => {
      setSelectedSubjectKey(folderKey);
      const alreadyInFolder = folderExams.find((ex) => ex.id === selectedExamId);
      if (alreadyInFolder) {
        onSelectExamId(alreadyInFolder.id);
        return;
      }
      const preferredExam =
        folderExams.find((ex) => !session || canManageExam(ex, session, db.teachers)) ??
        folderExams[0];
      if (preferredExam) {
        onSelectExamId(preferredExam.id);
      }
    },
    [session, db.teachers, onSelectExamId, selectedExamId]
  );

  const handleManualSaveChanges = useCallback(async () => {
    if (!activeExam) return;
    setIsManualSaving(true);
    try {
      await onSaveAllChanges?.(activeExam.id);
    } finally {
      setIsManualSaving(false);
    }
  }, [activeExam, onSaveAllChanges]);

  const isCurrentlySaving = syncStatus === 'saving' || isManualSaving;

  const handleOpenQuickCreateExam = useCallback(() => {
    setQuickExamTitle('');
    setQuickExamCategory('ulangan_harian');
    setQuickExamDuration(60);
    setQuickExamKkm(75);
    setQuickExamError('');
    setQuickExamModalOpen(true);
  }, []);

  const handleSubmitQuickCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateExam || !activeSubjectFolder) return;
    const cleanTitle = quickExamTitle.trim();
    if (!cleanTitle) {
      setQuickExamError('Judul paket ujian wajib diisi.');
      return;
    }
    setCreatingQuickExam(true);
    setQuickExamError('');
    try {
      const cleanDuration = Math.max(5, Math.min(360, Number(quickExamDuration) || 60));
      const cleanKkm = Math.max(0, Math.min(100, Number(quickExamKkm) || 75));
      const universalExitPin = resolveUniversalExitApkPin(db.settings);
      await onCreateExam({
        title: cleanTitle,
        subject: activeSubjectFolder.name,
        examCategory: quickExamCategory || undefined,
        category: quickExamCategory || undefined,
        createdByTeacherId: matchedTeacher?.id ?? session?.teacherId,
        createdByName: matchedTeacher?.name ?? session?.name,
        description: `Paket ujian mata pelajaran ${activeSubjectFolder.name}`,
        targetClassIds: [],
        targetClasses: [ALL_CLASSES_TARGET_TOKEN],
        durationMinutes: cleanDuration,
        kkm: cleanKkm,
        token: generateSixCharToken(),
        useToken: true,
        entryPin: db.settings.defaultEntryPin || DEFAULT_ENTRY_PIN,
        proctorPin: db.settings.defaultProctorPin || DEFAULT_PROCTOR_PIN,
        exitApkPin: universalExitPin,
        shuffleQuestions: false,
        shuffleOptions: false,
        maxTabSwitches: 3,
        maxAttempts: 1,
        showResultToStudent: true,
        showExplanation: true,
        showReviewAfterSubmit: true,
        enableAiProctoring: false,
        status: 'draft',
        questionIds: [],
      });
      setQuickExamModalOpen(false);
      setQuickExamTitle('');
    } catch (err) {
      setQuickExamError(
        err instanceof Error ? err.message : 'Gagal membuat paket ujian baru.'
      );
    } finally {
      setCreatingQuickExam(false);
    }
  };

  const [excelMenuOpen, setExcelMenuOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [aiAuditOpen, setAiAuditOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState<{
    mode: 'selected' | 'all';
    ids: string[];
  } | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusedField>({ kind: 'new-prompt' });
  const activeInputRef = useRef<HTMLDivElement | HTMLInputElement | HTMLTextAreaElement | null>(
    null
  );
  const newPromptEditorRef = useRef<HTMLDivElement | null>(null);
  const toolbarContainerRef = useRef<HTMLDivElement | null>(null);
  const savedInputSelectionRef = useRef<{
    el: HTMLInputElement | HTMLTextAreaElement;
    start: number;
    end: number;
  } | null>(null);
  const [livePreviewQuestion, setLivePreviewQuestion] = useState<PreviewQuestionData | null>(null);
  const [isBoldActive, setIsBoldActive] = useState(false);
  const [isItalicActive, setIsItalicActive] = useState(false);
  const [activeAlign, setActiveAlign] = useState<SafeTextAlign | null>(null);
  const [activeTextColor, setActiveTextColor] = useState<string | null>(null);
  const [activeBgColor, setActiveBgColor] = useState<string | null>(null);
  const [textColorPopoverOpen, setTextColorPopoverOpen] = useState(false);
  const [highlightPopoverOpen, setHighlightPopoverOpen] = useState(false);
  const [customTextColor, setCustomTextColor] = useState('#2563EB');
  const [savedNotice, setSavedNotice] = useState('');
  const [uploadingImageCount, setUploadingImageCount] = useState(0);

  // Radial menu & Media insert modal states
  const [radialMenuOpen, setRadialMenuOpen] = useState(false);
  const [mediaModalAction, setMediaModalAction] = useState<RadialMediaAction | null>(null);

  const isPlainTextInput = (
    el: EventTarget | null
  ): el is HTMLInputElement | HTMLTextAreaElement =>
    (el instanceof HTMLInputElement && el.type === 'text') ||
    el instanceof HTMLTextAreaElement;

  const activeExamDefaultLayoutMode = useMemo<ExamLayoutMode>(() => {
    if (!activeExam) return 'standard';
    const rawMode =
      activeExam.layoutMode ??
      (activeExam as Exam & { layout_mode?: string }).layout_mode;
    if (rawMode === 'tka' || rawMode === 'standard') return rawMode;
    const localOpt = readLocalExamOptionsMap()[activeExam.id];
    if (localOpt?.layoutMode === 'tka' || localOpt?.layoutMode === 'standard') {
      return localOpt.layoutMode;
    }
    return 'standard';
  }, [activeExam]);

  // Categorized formula & symbol catalog state
  const [formulaPopoverOpen, setFormulaPopoverOpen] = useState(false);
  const [formulaCategoryTab, setFormulaCategoryTab] = useState(0);
  const [formulaSearchQuery, setFormulaSearchQuery] = useState('');

  useEffect(() => {
    const handleOutsideClick = (ev: MouseEvent) => {
      if (
        toolbarContainerRef.current &&
        !toolbarContainerRef.current.contains(ev.target as Node)
      ) {
        setTextColorPopoverOpen(false);
        setHighlightPopoverOpen(false);
        setFormulaPopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    setSelectionMode(false);
    setSelectedQuestionIds([]);
    setConfirmBulkDelete(null);
  }, [activeExam?.id]);

  useEffect(() => {
    const validIds = new Set(examQuestions.map((q) => q.id));
    setSelectedQuestionIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
    if (examQuestions.length === 0) {
      setSelectionMode(false);
    }
  }, [examQuestions]);

  const syncCommandStates = useCallback(() => {
    const el = activeInputRef.current;
    if (el && el instanceof HTMLDivElement && el.isContentEditable) {
      const states = getEditorCommandStates(el);
      setIsBoldActive(states.bold);
      setIsItalicActive(states.italic);
      setActiveAlign(states.align);
      setActiveTextColor(states.textColor);
      setActiveBgColor(states.bgColor);
      return;
    }
    setIsBoldActive(false);
    setIsItalicActive(false);
    setActiveAlign(null);
    setActiveTextColor(null);
    setActiveBgColor(null);
  }, []);

  useEffect(() => {
    const onSelectionChange = () => {
      const activeEl = document.activeElement;
      if (activeEl && activeEl instanceof HTMLDivElement && activeEl.isContentEditable) {
        activeInputRef.current = activeEl;
        saveEditorSelection(activeEl);
      } else if (isPlainTextInput(activeEl)) {
        if (activeEl === activeInputRef.current) {
          savedInputSelectionRef.current = {
            el: activeEl,
            start: activeEl.selectionStart ?? activeEl.value.length,
            end: activeEl.selectionEnd ?? activeEl.value.length,
          };
        }
      }
      syncCommandStates();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [syncCommandStates]);

  const subjectOptions = useMemo(() => {
    const teacherSubjects = db.teachers.flatMap((t) => splitTeacherSubjects(t.subject));
    const customSubjects = db.settings.customSubjects ?? readLocalCustomSubjects();
    return collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...customSubjects,
      activeExam?.subject,
      ...db.exams.map((ex) => ex.subject),
      ...db.questions.map((q) => q.subject),
      ...teacherSubjects,
    ]);
  }, [activeExam?.subject, db.exams, db.questions, db.teachers, db.settings.customSubjects]);

  // Draft new question state
  const [newSubject, setNewSubject] = useState<string>(activeExam?.subject ?? '');
  const [newCategory, setNewCategory] = useState<string>(DEFAULT_QUESTION_CATEGORY);
  const [newType, setNewType] = useState<QuestionType>('multiple_choice');
  const [newDifficulty, setNewDifficulty] = useState<DifficultyLevel>('sedang');

  const categoriesMap = useMemo(
    () =>
      mergeQuestionCategoriesMaps(
        readLocalQuestionCategoriesMap(),
        db.settings.questionCategoriesBySubject
      ),
    [db.settings.questionCategoriesBySubject]
  );

  const builderCategoryOptions = useMemo(
    () =>
      getCategoriesForSubject(
        newSubject.trim() || activeExam?.subject || 'Umum',
        db.questions,
        categoriesMap
      ),
    [newSubject, activeExam?.subject, db.questions, categoriesMap]
  );

  useEffect(() => {
    setNewSubject(activeExam?.subject ?? '');
  }, [activeExam?.id, activeExam?.subject]);
  const [showNewStimulus, setShowNewStimulus] = useState(false);
  const [newStimulus, setNewStimulus] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [newOptions, setNewOptions] = useState<string[]>(['', '', '', '']);
  const [newOptionImages, setNewOptionImages] = useState<string[]>(['', '', '', '']);
  const [newCorrect, setNewCorrect] = useState<number | number[] | string>(0);
  const [newTfRows, setNewTfRows] = useState<Array<{ text: string; key: 0 | 1 }>>([
    { text: '', key: 0 },
    { text: '', key: 1 },
  ]);
  const [newMatchingPairs, setNewMatchingPairs] = useState<MatchingPair[]>([
    { left: '', right: '' },
    { left: '', right: '' },
  ]);
  const [newOrderingItems, setNewOrderingItems] = useState<string[]>(['', '', '']);
  const [newClozeBlanks, setNewClozeBlanks] = useState<ClozeBlank[]>([
    { index: 1, choices: ['', ''], correctIndex: 0 },
  ]);
  const [newDragDropAnswers, setNewDragDropAnswers] = useState<Array<{ index: number; text: string }>>([
    { index: 1, text: '' },
  ]);
  const [newDragDropDistractors, setNewDragDropDistractors] = useState<string>('');
  const [newNumerical, setNewNumerical] = useState<NumericalConfig>({
    answer: 0,
    tolerance: 0.01,
    unit: '',
  });
  const [newWeight, setNewWeight] = useState(10);
  const [newExplanation, setNewExplanation] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [expandedStimulusIds, setExpandedStimulusIds] = useState<Record<string, boolean>>({});

  // Riwayat Undo (Batalkan) & Redo (Ulang) dengan Debounce 450ms & Maks 25 Riwayat (Zero-Lag 60fps)
  const MAX_HISTORY_SNAPSHOTS = 25;
  const HISTORY_DEBOUNCE_MS = 450;
  const [historyStack, setHistoryStack] = useState<BuilderHistorySnapshot[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);
  const historyStackRef = useRef<BuilderHistorySnapshot[]>([]);
  const historyIndexRef = useRef<number>(0);
  const isRestoringHistoryRef = useRef(false);
  const forceNewHistoryStepRef = useRef(false);
  const lastSnapshotDigestRef = useRef<string>('');
  const prevStructureKeyRef = useRef<string>('');
  const historyDebounceTimerRef = useRef<number | null>(null);

  historyStackRef.current = historyStack;
  historyIndexRef.current = historyIndex;

  const buildSnapshotNowRef = useRef<() => BuilderHistorySnapshot>(() => ({
    newStimulus: '',
    newPrompt: '',
    newOptions: [],
    newTfRows: [],
    newMatchingPairs: [],
    newOrderingItems: [],
    newClozeBlanks: [],
    newDragDropAnswers: [],
    newDragDropDistractors: '',
    newExplanation: '',
    questionsById: {},
  }));

  buildSnapshotNowRef.current = () => {
    const questionsById: Record<string, QuestionEditableSnapshot> = {};
    for (const q of examQuestions) {
      questionsById[q.id] = {
        stimulus: q.stimulus ?? '',
        prompt: q.prompt ?? '',
        options: [...(q.options ?? [])],
        explanation: q.explanation ?? '',
        matchingPairs: q.matchingPairs ? q.matchingPairs.map((p) => ({ ...p })) : undefined,
        clozeBlanks: q.clozeBlanks
          ? q.clozeBlanks.map((b) => ({ ...b, choices: [...b.choices] }))
          : undefined,
        dragDropItems: q.dragDropItems
          ? {
              answers: q.dragDropItems.answers.map((a) => ({ ...a })),
              distractors: [...q.dragDropItems.distractors],
            }
          : undefined,
      };
    }
    return {
      newStimulus,
      newPrompt,
      newOptions: [...newOptions],
      newTfRows: newTfRows.map((r) => ({ ...r })),
      newMatchingPairs: newMatchingPairs.map((p) => ({ ...p })),
      newOrderingItems: [...newOrderingItems],
      newClozeBlanks: newClozeBlanks.map((b) => ({ ...b, choices: [...b.choices] })),
      newDragDropAnswers: newDragDropAnswers.map((a) => ({ ...a })),
      newDragDropDistractors,
      newExplanation,
      questionsById,
    };
  };

  const structureKey = useMemo(
    () => `${activeExam?.id ?? 'none'}::${examQuestions.map((q) => q.id).join(',')}`,
    [activeExam?.id, examQuestions]
  );

  useEffect(() => {
    if (structureKey !== prevStructureKeyRef.current) {
      if (historyDebounceTimerRef.current !== null) {
        window.clearTimeout(historyDebounceTimerRef.current);
        historyDebounceTimerRef.current = null;
      }
      prevStructureKeyRef.current = structureKey;
      const initialSnap = buildSnapshotNowRef.current();
      lastSnapshotDigestRef.current = JSON.stringify(initialSnap);
      isRestoringHistoryRef.current = false;
      forceNewHistoryStepRef.current = false;
      historyStackRef.current = [initialSnap];
      historyIndexRef.current = 0;
      setHistoryStack([initialSnap]);
      setHistoryIndex(0);
      return;
    }

    if (isRestoringHistoryRef.current) {
      isRestoringHistoryRef.current = false;
      return;
    }

    if (historyDebounceTimerRef.current !== null) {
      window.clearTimeout(historyDebounceTimerRef.current);
    }

    historyDebounceTimerRef.current = window.setTimeout(() => {
      historyDebounceTimerRef.current = null;
      const snap = buildSnapshotNowRef.current();
      const digest = JSON.stringify(snap);
      if (digest === lastSnapshotDigestRef.current) {
        return;
      }
      forceNewHistoryStepRef.current = false;
      lastSnapshotDigestRef.current = digest;
      const baseStack = historyStackRef.current.slice(0, historyIndexRef.current + 1);
      const nextStack = [...baseStack, snap].slice(-MAX_HISTORY_SNAPSHOTS);
      const nextIndex = nextStack.length - 1;
      historyStackRef.current = nextStack;
      historyIndexRef.current = nextIndex;
      setHistoryStack(nextStack);
      setHistoryIndex(nextIndex);
    }, HISTORY_DEBOUNCE_MS);

    return () => {
      if (historyDebounceTimerRef.current !== null) {
        window.clearTimeout(historyDebounceTimerRef.current);
        historyDebounceTimerRef.current = null;
      }
    };
  }, [
    structureKey,
    examQuestions,
    newStimulus,
    newPrompt,
    newOptions,
    newTfRows,
    newMatchingPairs,
    newOrderingItems,
    newClozeBlanks,
    newDragDropAnswers,
    newDragDropDistractors,
    newExplanation,
  ]);

  const canUndo = historyIndex > 0 && historyStack.length > 1;
  const canRedo = historyIndex < historyStack.length - 1;

  const applyHistorySnapshot = useCallback(
    (targetSnap: BuilderHistorySnapshot) => {
      if (historyDebounceTimerRef.current !== null) {
        window.clearTimeout(historyDebounceTimerRef.current);
        historyDebounceTimerRef.current = null;
      }
      isRestoringHistoryRef.current = true;
      lastSnapshotDigestRef.current = JSON.stringify(targetSnap);

      setNewStimulus(targetSnap.newStimulus);
      setNewPrompt(targetSnap.newPrompt);
      setNewOptions([...targetSnap.newOptions]);
      setNewTfRows(targetSnap.newTfRows.map((r) => ({ ...r })));
      setNewMatchingPairs(targetSnap.newMatchingPairs.map((p) => ({ ...p })));
      setNewOrderingItems([...targetSnap.newOrderingItems]);
      setNewClozeBlanks(targetSnap.newClozeBlanks.map((b) => ({ ...b, choices: [...b.choices] })));
      setNewDragDropAnswers(targetSnap.newDragDropAnswers.map((a) => ({ ...a })));
      setNewDragDropDistractors(targetSnap.newDragDropDistractors);
      setNewExplanation(targetSnap.newExplanation);

      for (const q of examQuestions) {
        const targetQ = targetSnap.questionsById[q.id];
        if (!targetQ) continue;
        const curSnap: QuestionEditableSnapshot = {
          stimulus: q.stimulus ?? '',
          prompt: q.prompt ?? '',
          options: [...(q.options ?? [])],
          explanation: q.explanation ?? '',
          matchingPairs: q.matchingPairs,
          clozeBlanks: q.clozeBlanks,
          dragDropItems: q.dragDropItems,
        };
        if (JSON.stringify(curSnap) !== JSON.stringify(targetQ)) {
          void onUpdateQuestion(q.id, {
            stimulus: targetQ.stimulus || undefined,
            prompt: targetQ.prompt,
            options: [...targetQ.options],
            explanation: targetQ.explanation || undefined,
            matchingPairs: targetQ.matchingPairs,
            clozeBlanks: targetQ.clozeBlanks,
            dragDropItems: targetQ.dragDropItems,
          });
        }
      }
      setTimeout(() => {
        syncCommandStates();
      }, 0);
    },
    [examQuestions, onUpdateQuestion, syncCommandStates]
  );

  const handleUndo = useCallback(() => {
    // Jika masih ada ketikan dalam 450ms yang belum masuk stack, kembalikan ke snapshot terakhir atau simpan lalu mundur 1 langkah
    if (historyDebounceTimerRef.current !== null) {
      window.clearTimeout(historyDebounceTimerRef.current);
      historyDebounceTimerRef.current = null;
      const currentSnap = buildSnapshotNowRef.current();
      const currentDigest = JSON.stringify(currentSnap);
      if (currentDigest !== lastSnapshotDigestRef.current) {
        const baseStack = historyStackRef.current.slice(0, historyIndexRef.current + 1);
        const nextStack = [...baseStack, currentSnap].slice(-MAX_HISTORY_SNAPSHOTS);
        const prevIdx = Math.max(0, nextStack.length - 2);
        const targetSnap = nextStack[prevIdx];
        if (targetSnap) {
          historyStackRef.current = nextStack;
          historyIndexRef.current = prevIdx;
          setHistoryStack(nextStack);
          setHistoryIndex(prevIdx);
          applyHistorySnapshot(targetSnap);
          return;
        }
      }
    }
    if (historyIndexRef.current <= 0 || historyStackRef.current.length <= 1) return;
    const nextIdx = historyIndexRef.current - 1;
    const targetSnap = historyStackRef.current[nextIdx];
    if (!targetSnap) return;
    historyIndexRef.current = nextIdx;
    setHistoryIndex(nextIdx);
    applyHistorySnapshot(targetSnap);
  }, [applyHistorySnapshot]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current >= historyStackRef.current.length - 1) return;
    const nextIdx = historyIndexRef.current + 1;
    const targetSnap = historyStackRef.current[nextIdx];
    if (!targetSnap) return;
    historyIndexRef.current = nextIdx;
    setHistoryIndex(nextIdx);
    applyHistorySnapshot(targetSnap);
  }, [applyHistorySnapshot]);

  useEffect(() => {
    if (!activeExam || !canEditActiveExam) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeExam, canEditActiveExam, handleUndo, handleRedo]);

  const flashNotice = useCallback((msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(''), 2500);
  }, []);

  const toggleSelectQuestion = useCallback((id: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const allQuestionsSelected =
    examQuestions.length > 0 && selectedQuestionIds.length === examQuestions.length;

  const toggleSelectAllQuestions = () => {
    if (allQuestionsSelected) {
      setSelectedQuestionIds([]);
    } else {
      setSelectedQuestionIds(examQuestions.map((q) => q.id));
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (!confirmBulkDelete || isBulkDeleting) return;
    setIsBulkDeleting(true);
    try {
      const targetIds = confirmBulkDelete.ids;
      const mode = confirmBulkDelete.mode;
      await onBulkDeleteQuestions(targetIds);
      setConfirmBulkDelete(null);
      setSelectedQuestionIds([]);
      setSelectionMode(false);
      flashNotice(
        mode === 'all'
          ? 'Seluruh soal pada paket ujian berhasil dihapus.'
          : `${targetIds.length} soal terpilih berhasil dihapus.`
      );
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const applyTextTransformAtFocus = (
    transform: (current: string, start: number, end: number) => string
  ) => {
    const el = activeInputRef.current;
    const inputEl = isPlainTextInput(el) ? el : null;
    const start = inputEl?.selectionStart ?? null;
    const end = inputEl?.selectionEnd ?? null;

    if (focusedField.kind === 'new-stimulus') {
      const s = start ?? newStimulus.length;
      const e = end ?? newStimulus.length;
      setNewStimulus(transform(newStimulus, s, e));
    } else if (focusedField.kind === 'new-prompt') {
      const s = start ?? newPrompt.length;
      const e = end ?? newPrompt.length;
      setNewPrompt(transform(newPrompt, s, e));
    } else if (focusedField.kind === 'new-option') {
      const idx = focusedField.optIndex;
      if (newType === 'true_false') {
        const cur = newTfRows[idx]?.text ?? '';
        const s = start ?? cur.length;
        const e = end ?? cur.length;
        const updated = [...newTfRows];
        updated[idx] = { ...updated[idx], text: transform(cur, s, e) };
        setNewTfRows(updated);
      } else {
        const cur = newOptions[idx] ?? '';
        const s = start ?? cur.length;
        const e = end ?? cur.length;
        const updated = [...newOptions];
        updated[idx] = transform(cur, s, e);
        setNewOptions(updated);
      }
    } else if (focusedField.kind === 'stimulus') {
      const q = examQuestions.find((item) => item.id === focusedField.questionId);
      if (q) {
        const cur = q.stimulus ?? '';
        const s = start ?? cur.length;
        const e = end ?? cur.length;
        onUpdateQuestion(q.id, { stimulus: transform(cur, s, e) });
      }
    } else if (focusedField.kind === 'prompt') {
      const q = examQuestions.find((item) => item.id === focusedField.questionId);
      if (q) {
        const s = start ?? q.prompt.length;
        const e = end ?? q.prompt.length;
        onUpdateQuestion(q.id, { prompt: transform(q.prompt, s, e) });
      }
    } else if (focusedField.kind === 'option') {
      const q = examQuestions.find((item) => item.id === focusedField.questionId);
      if (q) {
        const cur = q.options[focusedField.optIndex] ?? '';
        const s = start ?? cur.length;
        const e = end ?? cur.length;
        const updatedOpts = [...q.options];
        updatedOpts[focusedField.optIndex] = transform(cur, s, e);
        onUpdateQuestion(q.id, { options: updatedOpts });
      }
    }
  };

  const getActiveRichEditor = useCallback((): HTMLDivElement | null => {
    const el = activeInputRef.current;
    if (el && el instanceof HTMLDivElement && el.isContentEditable) {
      return el;
    }
    if (
      (focusedField.kind === 'new-prompt' || focusedField.kind === 'new-stimulus') &&
      newPromptEditorRef.current
    ) {
      return newPromptEditorRef.current;
    }
    return null;
  }, [focusedField.kind]);

  const insertFormulaAtFocus = (snippet: string) => {
    forceNewHistoryStepRef.current = true;
    const isWrapper = snippet === '$  $' || snippet === '$$  $$';
    const richEl =
      activeInputRef.current instanceof HTMLDivElement && activeInputRef.current.isContentEditable
        ? activeInputRef.current
        : isPlainTextInput(activeInputRef.current)
          ? null
          : getActiveRichEditor();

    if (richEl) {
      const before = getTextBeforeCaretInEditor(richEl);
      const dollarCount = (before.match(/\$/g) || []).length;
      const toInsert = isWrapper ? snippet : dollarCount % 2 === 1 ? snippet : `$${snippet}$`;
      insertTextInEditor(richEl, toInsert);
      syncCommandStates();
      return;
    }

    applyTextTransformAtFocus((current, start, end) => {
      if (isWrapper) {
        return current.slice(0, start) + snippet + current.slice(end);
      }
      const before = current.slice(0, start);
      const dollarCount = (before.match(/\$/g) || []).length;
      const wrapped = dollarCount % 2 === 1 ? snippet : `$${snippet}$`;
      return current.slice(0, start) + wrapped + current.slice(end);
    });
  };

  const wrapFormattingAtFocus = (marker: '**' | '*') => {
    forceNewHistoryStepRef.current = true;
    const richEl =
      activeInputRef.current instanceof HTMLDivElement && activeInputRef.current.isContentEditable
        ? activeInputRef.current
        : isPlainTextInput(activeInputRef.current)
          ? null
          : getActiveRichEditor();

    if (richEl) {
      activeInputRef.current = richEl;
      toggleCommandInEditor(richEl, marker === '**' ? 'bold' : 'italic');
      syncCommandStates();
      return;
    }

    applyTextTransformAtFocus((current, start, end) => {
      const selected = current.slice(start, end) || 'teks';
      return current.slice(0, start) + `${marker}${selected}${marker}` + current.slice(end);
    });
  };

  const applyAlignmentAtFocus = (command: TextAlignCommand) => {
    forceNewHistoryStepRef.current = true;
    const richEl =
      activeInputRef.current instanceof HTMLDivElement && activeInputRef.current.isContentEditable
        ? activeInputRef.current
        : isPlainTextInput(activeInputRef.current)
          ? null
          : getActiveRichEditor();

    if (richEl) {
      activeInputRef.current = richEl;
      applyAlignmentInEditor(richEl, command);
      syncCommandStates();
    }
  };

  const captureCurrentSelectionBeforeToolbarAction = () => {
    const el = activeInputRef.current;
    if (el instanceof HTMLDivElement && el.isContentEditable) {
      saveEditorSelection(el);
    } else if (isPlainTextInput(el)) {
      savedInputSelectionRef.current = {
        el,
        start: el.selectionStart ?? el.value.length,
        end: el.selectionEnd ?? el.value.length,
      };
    }
  };

  const applyColorAtFocus = (kind: 'color' | 'backgroundColor', color: string | null) => {
    forceNewHistoryStepRef.current = true;
    const richEl =
      activeInputRef.current instanceof HTMLDivElement && activeInputRef.current.isContentEditable
        ? activeInputRef.current
        : isPlainTextInput(activeInputRef.current)
          ? null
          : getActiveRichEditor();

    if (richEl) {
      activeInputRef.current = richEl;
      applyColorInEditor(richEl, kind, color);
      syncCommandStates();
      return;
    }

    const cssProp = kind === 'color' ? 'color' : 'background-color';
    const inputEl = isPlainTextInput(activeInputRef.current) ? activeInputRef.current : null;
    const savedRange =
      inputEl && savedInputSelectionRef.current?.el === inputEl
        ? savedInputSelectionRef.current
        : null;

    applyTextTransformAtFocus((current, detectedStart, detectedEnd) => {
      const hasLiveSelection = detectedEnd > detectedStart;
      const start = hasLiveSelection ? detectedStart : savedRange ? savedRange.start : detectedStart;
      const end = hasLiveSelection ? detectedEnd : savedRange ? savedRange.end : detectedEnd;

      if (!color) {
        if (end > start) {
          const cleaned = stripInlineStyleFromFragment(current.slice(start, end), cssProp);
          if (inputEl) {
            savedInputSelectionRef.current = { el: inputEl, start, end: start + cleaned.length };
          }
          return current.slice(0, start) + cleaned + current.slice(end);
        }
        return stripInlineStyleFromFragment(current, cssProp);
      }

      const rawSelected = current.slice(start, end);
      const cleanSelected = rawSelected
        ? stripInlineStyleFromFragment(rawSelected, cssProp)
        : 'teks';
      const wrapped = `<span style="${cssProp}: ${color};">${cleanSelected}</span>`;
      if (inputEl) {
        savedInputSelectionRef.current = { el: inputEl, start, end: start + wrapped.length };
      }
      return current.slice(0, start) + wrapped + current.slice(end);
    });
  };

  const openNewQuestionLivePreview = () => {
    const resolvedOptions =
      newType === 'true_false'
        ? newTfRows.map((r) => r.text)
        : newType === 'ordering'
          ? newOrderingItems
          : newOptions;
    const resolvedCorrect: number | number[] | string =
      newType === 'true_false'
        ? newTfRows.map((r) => r.key)
        : newType === 'ordering'
          ? newOrderingItems.map((_, idx) => idx)
          : newCorrect;

    setLivePreviewQuestion({
      numberLabel: `Draft Soal #${examQuestions.length + 1}`,
      type: newType,
      stimulus: newStimulus,
      prompt: newPrompt,
      imageUrl: newImageUrl || undefined,
      options: resolvedOptions,
      optionImages:
        newType === 'multiple_choice' || newType === 'multiple_select'
          ? newOptionImages
          : undefined,
      correctAnswer: resolvedCorrect,
      matchingPairs: newType === 'matching' ? newMatchingPairs : undefined,
      clozeBlanks: newType === 'cloze_select' ? newClozeBlanks : undefined,
      dragDropItems:
        newType === 'drag_drop_text'
          ? {
              answers: newDragDropAnswers,
              distractors: newDragDropDistractors
                .split(/[,;\n]+/)
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : undefined,
      numericalConfig: newType === 'numerical' ? newNumerical : undefined,
      difficulty: newDifficulty,
      weight: newType === 'description' ? 0 : newWeight,
      explanation: newExplanation || undefined,
    });
  };

  const openSavedQuestionLivePreview = useCallback((q: Question, qIdx: number) => {
    setLivePreviewQuestion({
      numberLabel: `Soal #${qIdx + 1}`,
      type: q.type,
      stimulus: q.stimulus,
      prompt: q.prompt,
      imageUrl: q.imageUrl,
      options: q.options,
      optionImages: q.optionImages,
      correctAnswer: q.correctAnswer,
      matchingPairs: q.matchingPairs,
      clozeBlanks: q.clozeBlanks,
      dragDropItems: q.dragDropItems,
      numericalConfig: q.numericalConfig,
      difficulty: q.difficulty,
      weight: q.weight,
      isRtl: q.isRtl,
      explanation: q.explanation,
    });
  }, []);

  const handleToggleExpandStimulus = useCallback((questionId: string, expanded: boolean) => {
    setExpandedStimulusIds((prev) => ({ ...prev, [questionId]: expanded }));
  }, []);

  const handleOpenRadialMenu = useCallback(() => {
    setRadialMenuOpen(true);
  }, []);

  const getTargetDescription = useCallback((): string => {
    if (focusedField.kind === 'new-stimulus') return 'Wacana Soal Baru';
    if (focusedField.kind === 'new-prompt') return 'Pertanyaan Soal Baru';
    if (focusedField.kind === 'new-option') {
      const letter = String.fromCharCode(65 + focusedField.optIndex);
      return `Pilihan ${letter} (Soal Baru)`;
    }
    if (focusedField.kind === 'stimulus') {
      const idx = examQuestions.findIndex((item) => item.id === focusedField.questionId);
      return idx >= 0 ? `Wacana Soal #${idx + 1}` : 'Wacana Soal';
    }
    if (focusedField.kind === 'prompt') {
      const idx = examQuestions.findIndex((item) => item.id === focusedField.questionId);
      return idx >= 0 ? `Pertanyaan Soal #${idx + 1}` : 'Pertanyaan Soal';
    }
    if (focusedField.kind === 'option') {
      const idx = examQuestions.findIndex((item) => item.id === focusedField.questionId);
      const letter = String.fromCharCode(65 + focusedField.optIndex);
      return idx >= 0 ? `Pilihan ${letter} (Soal #${idx + 1})` : `Pilihan ${letter}`;
    }
    return 'Pertanyaan Soal';
  }, [examQuestions, focusedField]);

  const insertMediaHtmlAtFocus = useCallback(
    (html: string) => {
      const richEl =
        activeInputRef.current instanceof HTMLDivElement && activeInputRef.current.isContentEditable
          ? activeInputRef.current
          : getActiveRichEditor();

      if (richEl) {
        insertHtmlInEditor(richEl, html);
        syncCommandStates();
        return;
      }

      if (focusedField.kind === 'new-stimulus') {
        setNewStimulus((prev) => (prev ? `${prev}<p><br></p>${html}` : html));
      } else if (focusedField.kind === 'new-prompt') {
        setNewPrompt((prev) => (prev ? `${prev}<p><br></p>${html}` : html));
      } else if (focusedField.kind === 'new-option') {
        setNewOptions((prev) => {
          const next = [...prev];
          const cur = next[focusedField.optIndex] ?? '';
          next[focusedField.optIndex] = cur ? `${cur} ${html}` : html;
          return next;
        });
        flashNotice(
          `Sisipan berhasil ditambahkan ke teks Pilihan ${String.fromCharCode(
            65 + focusedField.optIndex
          )}.`
        );
      } else if (focusedField.kind === 'stimulus') {
        const q = examQuestions.find((item) => item.id === focusedField.questionId);
        if (q) {
          const cur = q.stimulus ?? '';
          void onUpdateQuestion(q.id, { stimulus: cur ? `${cur}<p><br></p>${html}` : html });
        }
      } else if (focusedField.kind === 'prompt') {
        const q = examQuestions.find((item) => item.id === focusedField.questionId);
        if (q) {
          const cur = q.prompt ?? '';
          void onUpdateQuestion(q.id, { prompt: cur ? `${cur}<p><br></p>${html}` : html });
        }
      } else if (focusedField.kind === 'option') {
        const q = examQuestions.find((item) => item.id === focusedField.questionId);
        if (q) {
          const nextOpts = [...q.options];
          const cur = nextOpts[focusedField.optIndex] ?? '';
          nextOpts[focusedField.optIndex] = cur ? `${cur} ${html}` : html;
          void onUpdateQuestion(q.id, { options: nextOpts });
          flashNotice(
            `Sisipan berhasil ditambahkan ke teks Pilihan ${String.fromCharCode(
              65 + focusedField.optIndex
            )}.`
          );
        }
      } else {
        setNewPrompt((prev) => (prev ? `${prev}<p><br></p>${html}` : html));
      }
    },
    [examQuestions, flashNotice, focusedField, getActiveRichEditor, onUpdateQuestion, syncCommandStates]
  );

  const setQuestionImageAtFocus = useCallback(
    (mediaUrl: string) => {
      if (focusedField.kind === 'new-option') {
        setNewOptionImages((prev) => {
          const next = [...prev];
          next[focusedField.optIndex] = mediaUrl;
          return next;
        });
        flashNotice(
          `Media berhasil dilampirkan ke Pilihan ${String.fromCharCode(65 + focusedField.optIndex)}.`
        );
        return;
      }
      if (focusedField.kind === 'option') {
        const q = examQuestions.find((item) => item.id === focusedField.questionId);
        if (q) {
          const nextImgs = q.options.map((_, i) => q.optionImages?.[i] ?? '');
          nextImgs[focusedField.optIndex] = mediaUrl;
          void onUpdateQuestion(q.id, { optionImages: nextImgs });
          flashNotice(
            `Media berhasil dilampirkan ke Pilihan ${String.fromCharCode(65 + focusedField.optIndex)}.`
          );
        }
        return;
      }
      if (focusedField.kind === 'prompt' || focusedField.kind === 'stimulus') {
        const q = examQuestions.find((item) => item.id === focusedField.questionId);
        if (q) {
          void onUpdateQuestion(q.id, { imageUrl: mediaUrl });
          flashNotice('Media berhasil dilampirkan ke soal.');
          return;
        }
      }
      setNewImageUrl(mediaUrl);
      flashNotice('Media berhasil dilampirkan ke form soal baru.');
    },
    [examQuestions, flashNotice, focusedField, onUpdateQuestion]
  );

  const extractPlaceholderNumbers = (text: string): number[] => {
    return extractInlineBlankNumbers(null, text);
  };

  const syncNewBlanksFromPrompt = (promptText: string, type: QuestionType) => {
    const nums = extractPlaceholderNumbers(promptText);
    if (nums.length === 0) return;
    if (type === 'cloze_select') {
      setNewClozeBlanks((prev) => {
        const map = new Map(prev.map((b) => [b.index, b]));
        let changed = false;
        const next = nums.map((idx) => {
          if (map.has(idx)) return map.get(idx)!;
          changed = true;
          return { index: idx, choices: ['', ''], correctIndex: 0 };
        });
        for (const old of prev) {
          if (!nums.includes(old.index)) next.push(old);
        }
        return changed ? next.sort((a, b) => a.index - b.index) : prev;
      });
    } else if (type === 'drag_drop_text') {
      setNewDragDropAnswers((prev) => {
        const map = new Map(prev.map((a) => [a.index, a]));
        let changed = false;
        const next = nums.map((idx) => {
          if (map.has(idx)) return map.get(idx)!;
          changed = true;
          return { index: idx, text: '' };
        });
        for (const old of prev) {
          if (!nums.includes(old.index)) next.push(old);
        }
        return changed ? next.sort((a, b) => a.index - b.index) : prev;
      });
    }
  };

  const handleAddNewQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExam) return;
    const plainPrompt = stripHtmlToText(newPrompt).trim();
    const plainStimulus = stripHtmlToText(newStimulus).trim();
    if (newType === 'description') {
      if (!plainPrompt && !plainStimulus && !newImageUrl.trim()) return;
    } else if (!plainPrompt) {
      return;
    }

    let cleanOptions: string[] = [];
    let cleanOptionImages: string[] | undefined = undefined;
    let finalCorrect: number | number[] | string = newCorrect;
    let matchingPairs: MatchingPair[] | undefined = undefined;
    let clozeBlanks: ClozeBlank[] | undefined = undefined;
    let dragDropItems: DragDropTextConfig | undefined = undefined;
    let numericalConfig: NumericalConfig | undefined = undefined;
    let finalWeight = newWeight;

    if (newType === 'multiple_choice' || newType === 'multiple_select') {
      cleanOptions = newOptions.map((o, idx) => {
        const trimmed = o.trim();
        if (trimmed) return trimmed;
        if (newOptionImages[idx]) return '';
        return newType === 'multiple_select'
          ? `Pernyataan ${idx + 1}`
          : `Pilihan ${String.fromCharCode(65 + idx)}`;
      });
      if (newOptionImages.some((img) => Boolean(img))) {
        cleanOptionImages = newOptions.map((_, idx) => newOptionImages[idx] || '');
      }
    } else if (newType === 'true_false') {
      cleanOptions = newTfRows.map((r, idx) => r.text.trim() || `Pernyataan ${idx + 1}`);
      finalCorrect = newTfRows.map((r) => r.key);
    } else if (newType === 'matching') {
      matchingPairs = newMatchingPairs.map((p, idx) => ({
        left: p.left.trim() || `Item Kiri ${idx + 1}`,
        right: p.right.trim() || `Pasangan ${idx + 1}`,
      }));
      finalCorrect = '';
    } else if (newType === 'ordering') {
      cleanOptions = newOrderingItems.map((s, idx) => s.trim() || `Langkah ${idx + 1}`);
      finalCorrect = cleanOptions.map((_, idx) => idx);
    } else if (newType === 'cloze_select') {
      const validBlanks = newClozeBlanks.filter((b) =>
        b.choices.some((c) => isValidClozeChoice(c))
      );
      const targetBlanks = validBlanks.length > 0 ? validBlanks : newClozeBlanks;
      clozeBlanks = targetBlanks.map((b) => {
        const cleanedChoices = b.choices.map((c, idx) => c.trim() || `Opsi ${idx + 1}`);
        return {
          index: b.index,
          choices: cleanedChoices,
          correctIndex: Math.min(b.correctIndex, Math.max(0, cleanedChoices.length - 1)),
        };
      });
      finalCorrect = '';
    } else if (newType === 'drag_drop_text') {
      const distractors = newDragDropDistractors
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter((s) => isValidDragDropWord(s));
      const validAnswers = newDragDropAnswers.filter((a) => isValidDragDropWord(a.text));
      const targetAnswers =
        validAnswers.length > 0
          ? validAnswers.map((a) => ({ index: a.index, text: a.text.trim() }))
          : newDragDropAnswers.map((a) => ({
              index: a.index,
              text: a.text.trim() || `Kata ${a.index}`,
            }));
      dragDropItems = {
        answers: targetAnswers,
        distractors,
      };
      finalCorrect = '';
    } else if (newType === 'numerical') {
      numericalConfig = {
        answer: Number(newNumerical.answer) || 0,
        tolerance: Math.abs(Number(newNumerical.tolerance) || 0),
        unit: newNumerical.unit?.trim() || undefined,
      };
      finalCorrect = String(numericalConfig.answer);
    } else if (newType === 'description') {
      finalWeight = 0;
      finalCorrect = '';
    }

    const resolvedSubject = newSubject.trim() || activeExam.subject.trim() || 'Umum';
    const cleanedCat = cleanQuestionCategoryName(newCategory);
    const normalizedCategory =
      !cleanedCat || isDefaultQuestionCategory(cleanedCat) ? undefined : cleanedCat;
    if (normalizedCategory && onRegisterCategory) {
      await onRegisterCategory(resolvedSubject, normalizedCategory);
    }

    await onCreateQuestion(
      {
        subject: resolvedSubject,
        category: normalizedCategory,
        topic: activeExam.title,
        difficulty: newDifficulty,
        type: newType,
        stimulus: stripHtmlToText(newStimulus).trim() ? newStimulus : undefined,
        prompt: stripHtmlToText(newPrompt).trim()
          ? newPrompt
          : stripHtmlToText(newStimulus).trim()
            ? newStimulus
            : 'Informasi / Bacaan Pengantar',
        imageUrl: newImageUrl.trim() || undefined,
        options: cleanOptions,
        optionImages: cleanOptionImages,
        correctAnswer: finalCorrect,
        matchingPairs,
        clozeBlanks,
        dragDropItems,
        numericalConfig,
        weight: finalWeight,
        explanation: newExplanation.trim() || undefined,
      },
      activeExam.id
    );

    setNewStimulus('');
    setShowNewStimulus(false);
    setNewPrompt('');
    setNewOptions(['', '', '', '']);
    setNewOptionImages(['', '', '', '']);
    setNewTfRows([
      { text: '', key: 0 },
      { text: '', key: 1 },
    ]);
    setNewMatchingPairs([
      { left: '', right: '' },
      { left: '', right: '' },
    ]);
    setNewOrderingItems(['', '', '']);
    setNewClozeBlanks([{ index: 1, choices: ['', ''], correctIndex: 0 }]);
    setNewDragDropAnswers([{ index: 1, text: '' }]);
    setNewDragDropDistractors('');
    setNewNumerical({ answer: 0, tolerance: 0.01, unit: '' });
    setNewCorrect(newType === 'multiple_select' ? [0] : 0);
    setNewExplanation('');
    setNewImageUrl('');
    flashNotice('Soal baru berhasil disimpan ke Ujian & Bank Soal.');
  };

  const handleMoveQuestion = useCallback(
    async (index: number, direction: -1 | 1) => {
      if (!activeExam) return;
      const next = [...activeExam.questionIds];
      const target = index + direction;
      if (target < 0 || target >= next.length) return;
      [next[index], next[target]] = [next[target], next[index]];
      await onUpdateExam(activeExam.id, { questionIds: next });
    },
    [activeExam, onUpdateExam]
  );

  const handleDuplicateQuestion = useCallback(
    async (q: Question) => {
      if (!activeExam) return;
      await onCreateQuestion(
        {
          subject: q.subject,
          category: q.category,
          topic: q.topic,
          difficulty: q.difficulty,
          type: q.type,
          stimulus: q.stimulus,
          prompt: /<\/(?:p|div)>\s*$/i.test(q.prompt.trim())
            ? q.prompt.trim().replace(/<\/(p|div)>\s*$/i, ' (Salinan)</$1>')
            : `${q.prompt} (Salinan)`,
          imageUrl: q.imageUrl,
          options: [...q.options],
          optionImages: q.optionImages ? [...q.optionImages] : undefined,
          correctAnswer: q.correctAnswer,
          matchingPairs: q.matchingPairs ? q.matchingPairs.map((p) => ({ ...p })) : undefined,
          clozeBlanks: q.clozeBlanks
            ? q.clozeBlanks.map((b) => ({ ...b, choices: [...b.choices] }))
            : undefined,
          dragDropItems: q.dragDropItems
            ? {
                answers: q.dragDropItems.answers.map((a) => ({ ...a })),
                distractors: [...q.dragDropItems.distractors],
              }
            : undefined,
          numericalConfig: q.numericalConfig ? { ...q.numericalConfig } : undefined,
          weight: q.weight,
          explanation: q.explanation,
        },
        activeExam.id
      );
      flashNotice('Soal berhasil diduplikasi.');
    },
    [activeExam, flashNotice, onCreateQuestion]
  );

  const handleChangeQuestionType = useCallback(
    async (q: Question, qIdx: number, nextType: QuestionType) => {
      if (q.type === nextType) return;

      const patch: Partial<Question> = {
        type: nextType,
      };

      if (nextType === 'description') {
        patch.weight = 0;
      } else if (q.type === 'description' && q.weight === 0) {
        patch.weight = 10;
      }

      const paddedOptions = (minCount: number): string[] => {
        if (q.options.length >= minCount) return [...q.options];
        return [
          ...q.options,
          ...Array.from({ length: minCount - q.options.length }, () => ''),
        ];
      };

      if (nextType === 'multiple_choice') {
        const nextOpts = paddedOptions(4);
        patch.options = nextOpts;
        if (q.optionImages && q.optionImages.length > 0) {
          patch.optionImages = nextOpts.map((_, i) => q.optionImages?.[i] ?? '');
        }
        if (typeof q.correctAnswer === 'number' && q.correctAnswer >= 0 && q.correctAnswer < nextOpts.length) {
          patch.correctAnswer = q.correctAnswer;
        } else if (Array.isArray(q.correctAnswer) && q.correctAnswer.length > 0) {
          const firstIdx = Number(q.correctAnswer[0]);
          patch.correctAnswer =
            Number.isFinite(firstIdx) && firstIdx >= 0 && firstIdx < nextOpts.length ? firstIdx : 0;
        } else {
          patch.correctAnswer = 0;
        }
      } else if (nextType === 'multiple_select') {
        const nextOpts = paddedOptions(4);
        patch.options = nextOpts;
        if (q.optionImages && q.optionImages.length > 0) {
          patch.optionImages = nextOpts.map((_, i) => q.optionImages?.[i] ?? '');
        }
        if (Array.isArray(q.correctAnswer) && q.type === 'multiple_select') {
          const valid = q.correctAnswer
            .map(Number)
            .filter((idx) => Number.isFinite(idx) && idx >= 0 && idx < nextOpts.length);
          patch.correctAnswer = valid.length > 0 ? valid : [0];
        } else if (typeof q.correctAnswer === 'number' && q.correctAnswer >= 0 && q.correctAnswer < nextOpts.length) {
          patch.correctAnswer = [q.correctAnswer];
        } else {
          patch.correctAnswer = [0];
        }
      } else if (nextType === 'true_false') {
        const nextOpts =
          q.options.length >= 1 && q.options.some((o) => o.trim().length > 0)
            ? [...q.options]
            : ['', ''];
        patch.options = nextOpts;
        if (q.type === 'true_false' && Array.isArray(q.correctAnswer)) {
          const curTfKeys = q.correctAnswer;
          patch.correctAnswer = nextOpts.map((_, i) => (Number(curTfKeys[i]) === 1 ? 1 : 0));
        } else {
          patch.correctAnswer = nextOpts.map((_, i) => (i === 1 ? 1 : 0));
        }
      } else if (nextType === 'ordering') {
        const nextOpts =
          q.options.length >= 2 && q.options.some((o) => o.trim().length > 0)
            ? [...q.options]
            : ['', '', ''];
        patch.options = nextOpts;
        patch.correctAnswer = nextOpts.map((_, i) => i);
      } else if (nextType === 'matching') {
        if (q.matchingPairs && q.matchingPairs.length >= 2) {
          patch.matchingPairs = q.matchingPairs.map((p) => ({ ...p }));
        } else {
          const usable = q.options.filter((o) => o.trim().length > 0);
          patch.matchingPairs =
            usable.length >= 2
              ? usable.map((left) => ({ left, right: '' }))
              : [
                  { left: '', right: '' },
                  { left: '', right: '' },
                ];
        }
        patch.correctAnswer = '';
      } else if (nextType === 'cloze_select') {
        if (q.clozeBlanks && q.clozeBlanks.length > 0) {
          patch.clozeBlanks = q.clozeBlanks.map((b) => ({ ...b, choices: [...b.choices] }));
        } else {
          const nums = extractInlineBlankNumbers(null, q.stimulus, q.prompt);
          patch.clozeBlanks =
            nums.length > 0
              ? nums.map((idx) => ({ index: idx, choices: ['', ''], correctIndex: 0 }))
              : [{ index: 1, choices: ['', ''], correctIndex: 0 }];
        }
        patch.correctAnswer = '';
      } else if (nextType === 'drag_drop_text') {
        if (q.dragDropItems && q.dragDropItems.answers.length > 0) {
          patch.dragDropItems = {
            answers: q.dragDropItems.answers.map((a) => ({ ...a })),
            distractors: [...q.dragDropItems.distractors],
          };
        } else {
          const nums = extractInlineBlankNumbers(null, q.stimulus, q.prompt);
          patch.dragDropItems = {
            answers:
              nums.length > 0
                ? nums.map((idx) => ({ index: idx, text: '' }))
                : [{ index: 1, text: '' }],
            distractors: [],
          };
        }
        patch.correctAnswer = '';
      } else if (nextType === 'numerical') {
        const parsedNum = Number(
          q.numericalConfig?.answer ??
            (typeof q.correctAnswer === 'string' ? q.correctAnswer.replace(',', '.') : 0)
        );
        const safeNum = Number.isFinite(parsedNum) ? parsedNum : 0;
        patch.numericalConfig = {
          answer: safeNum,
          tolerance: q.numericalConfig?.tolerance ?? 0.01,
          unit: q.numericalConfig?.unit ?? '',
        };
        patch.correctAnswer = String(safeNum);
      } else if (nextType === 'short_answer' || nextType === 'essay') {
        if (typeof q.correctAnswer === 'string') {
          patch.correctAnswer = q.correctAnswer;
        } else if (typeof q.correctAnswer === 'number' && q.options[q.correctAnswer]) {
          patch.correctAnswer = q.options[q.correctAnswer];
        } else {
          patch.correctAnswer = '';
        }
      } else if (nextType === 'description') {
        patch.correctAnswer = '';
      }

      await onUpdateQuestion(q.id, patch);
      flashNotice(`Tipe Soal ${qIdx + 1} diubah menjadi ${formatQuestionTypeLabel(nextType)}.`);
    },
    [flashNotice, onUpdateQuestion]
  );

  const handleImageUpload = (
    file: File,
    onDone: (imageUrl: string) => void
  ) => {
    setUploadingImageCount((c) => c + 1);
    uploadImageFileToCloudinary(file)
      .then((uploadedUrl) => {
        onDone(uploadedUrl);
        flashNotice('Gambar berhasil diunggah ke Cloudinary.');
      })
      .catch((err) => {
        flashNotice(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah gambar ke Cloudinary.'
        );
      })
      .finally(() => {
        setUploadingImageCount((c) => Math.max(0, c - 1));
      });
  };

  const totalOverviewQuestions = useMemo(
    () => subjectFolders.reduce((sum, f) => sum + f.totalQuestions, 0),
    [subjectFolders]
  );

  const quickCreateExamModalNode = quickExamModalOpen && activeSubjectFolder && onCreateExam && (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-create-exam-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="quick-create-exam-title" className="text-base font-bold text-slate-900 font-display">
              Buat Ujian Baru — {activeSubjectFolder.name}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Paket ujian baru akan langsung terbuka di halaman Buat Soal untuk mapel ini.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setQuickExamModalOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmitQuickCreateExam} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Mata Pelajaran
            </label>
            <input
              type="text"
              value={activeSubjectFolder.name}
              readOnly
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Judul Paket Ujian <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={quickExamTitle}
              onChange={(e) => setQuickExamTitle(e.target.value)}
              placeholder={`Contoh: UH 1 ${activeSubjectFolder.name} Kelas 7`}
              autoFocus
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
              <select
                value={quickExamCategory}
                onChange={(e) => setQuickExamCategory(e.target.value as ExamCategory | '')}
                className="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700"
              >
                <option value="">Ujian Umum</option>
                {EXAM_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Durasi (Menit)
              </label>
              <input
                type="number"
                min={5}
                max={360}
                value={quickExamDuration}
                onChange={(e) => setQuickExamDuration(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">KKM</label>
              <input
                type="number"
                min={0}
                max={100}
                value={quickExamKkm}
                onChange={(e) => setQuickExamKkm(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 tabular-nums"
              />
            </div>
          </div>

          {quickExamError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
              {quickExamError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={creatingQuickExam}
              onClick={() => setQuickExamModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creatingQuickExam}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creatingQuickExam ? 'Membuat...' : 'Buat & Mulai Tulis Soal'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  const subjectBreadcrumbAndPacketsNode = activeSubjectFolder && (
    <>
      {/* Folder Breadcrumb Toolbar */}
      <div className="space-y-2.5">
        <div className="cbt-surface rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50/60 via-white to-sky-50/60">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedSubjectKey(null)}
              className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Folder Mapel</span>
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm">
                <FolderOpen className="w-4.5 h-4.5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 font-display leading-tight">
                    {activeSubjectFolder.name}
                  </span>
                  {activeSubjectFolder.isTeacherSubject && (
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-bold">
                      Mapel Anda
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {activeSubjectFolder.examCount} Paket Ujian · {activeSubjectFolder.totalQuestions}{' '}
                  Total Soal
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SubjectBannerHeaderControls
              folderName={activeSubjectFolder.name}
              bannerUrl={getBannerUrl(activeSubjectFolder.name, activeSubjectFolder.key)}
              canEdit={canEditBanner(activeSubjectFolder.name, activeSubjectFolder.key)}
              isUploading={uploadingBannerKey === activeSubjectFolder.key}
              isDeleting={deletingBannerKey === activeSubjectFolder.key}
              onUpload={() =>
                triggerBannerUpload(activeSubjectFolder.key, activeSubjectFolder.name)
              }
              onDelete={() => {
                void handleDeleteBanner(activeSubjectFolder.key, activeSubjectFolder.name);
              }}
            />

            {onCreateExam && (
              <button
                type="button"
                onClick={handleOpenQuickCreateExam}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Buat Ujian Baru di Mapel Ini</span>
              </button>
            )}
          </div>
        </div>

        <SubjectBannerUploaderHost
          fileInputRef={bannerFileInputRef}
          onFileChange={handleBannerFileChange}
          toast={bannerToast}
          onDismissToast={clearBannerToast}
        />
      </div>

      {/* Daftar Paket Ujian Khusus Mapel Ini */}
      {subjectExams.length > 0 && (
        <div className="cbt-surface rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">
              Paket Ujian {activeSubjectFolder.name} ({subjectExams.length})
            </span>
            <span className="text-[11px] text-slate-500">
              Klik paket ujian untuk menulis, mengimpor, atau mengedit soal
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {subjectExams.map((ex) => {
              const isSelected = activeExam?.id === ex.id;
              const owned = !session || canManageExam(ex, session, db.teachers);
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => onSelectExamId(ex.id)}
                  className={`px-3 py-2 rounded-xl border text-left text-xs transition-all cursor-pointer flex items-center gap-2 ${
                    isSelected
                      ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-pink-300 hover:bg-pink-50/40'
                  }`}
                >
                  <span className="font-bold truncate max-w-[220px]">{ex.title}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {ex.questionIds.length} Soal
                  </span>
                  {!owned && (
                    <Lock
                      className={`w-3 h-3 shrink-0 ${
                        isSelected ? 'text-amber-300' : 'text-amber-600'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );

  // Tampilan Awal Menu "Buat Soal": Grid Folder per Mata Pelajaran
  if (!activeSubjectFolder) {
    return (
      <div className="space-y-5">
        <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg md:text-xl font-extrabold text-slate-900 font-display">
                Buat Soal
              </h2>
              <span className="px-2.5 py-0.5 rounded-lg bg-pink-50 border border-pink-200 text-pink-700 text-[11px] font-bold tabular-nums">
                {subjectFolders.length} Folder Mapel · {db.exams.length} Paket Ujian ·{' '}
                {totalOverviewQuestions} Total Soal
              </span>
              {isTeacherScoped && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-semibold">
                  <UserCheck className="w-3 h-3" />
                  <span>Mapel Anda diprioritaskan di atas</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Pilih folder mata pelajaran untuk membuka daftar paket ujian, membuat ujian baru, menulis, mengimpor, atau mengaudit soal per mapel.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenBank}
            className="px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-100 flex items-center gap-1.5 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Buka Bank Soal</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {subjectFolders.map((folder, idx) => {
            const palette = BUILDER_FOLDER_PALETTES[idx % BUILDER_FOLDER_PALETTES.length];
            const bannerUrl = getBannerUrl(folder.name, folder.key);
            return (
              <SubjectFolderCard
                key={folder.key}
                folderName={folder.name}
                paletteIndex={idx}
                palette={palette}
                bannerUrl={bannerUrl}
                onBannerError={markBannerBroken}
                onClick={() => handleOpenSubjectFolder(folder.key, folder.exams)}
                borderClassName={
                  folder.isTeacherSubject
                    ? 'border-sky-300/90 ring-1 ring-sky-200/70'
                    : 'border-slate-200/80'
                }
                topBadges={
                  folder.isTeacherSubject ? (
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-bold">
                      Mapel Anda
                    </span>
                  ) : undefined
                }
                bottomBadges={
                  <>
                    <span className={`px-2 py-0.5 rounded-md border ${palette.badge}`}>
                      {folder.examCount} Paket Ujian
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md border ${
                        folder.totalQuestions > 0
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-slate-100 border-slate-200 text-slate-600'
                      }`}
                    >
                      {folder.totalQuestions} Total Soal
                    </span>
                  </>
                }
              />
            );
          })}
        </div>
      </div>
    );
  }

  if (!activeExam) {
    return (
      <div className="space-y-5">
        {subjectBreadcrumbAndPacketsNode}
        <div className="cbt-surface rounded-2xl p-10 text-center space-y-3.5">
          <FolderOpen className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-800">
            Belum ada paket ujian di folder {activeSubjectFolder.name}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            Buat paket ujian baru pada mata pelajaran {activeSubjectFolder.name} untuk langsung menulis, mengimpor, atau mengedit soal di sini.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onCreateExam && (
              <button
                type="button"
                onClick={handleOpenQuickCreateExam}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Ujian Baru di Mapel Ini</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenBank}
              className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Database className="w-4 h-4" />
              <span>Buka Bank Soal</span>
            </button>
          </div>
        </div>
        {quickCreateExamModalNode}
      </div>
    );
  }

  if (!canEditActiveExam) {
    return (
      <div className="space-y-5">
        {subjectBreadcrumbAndPacketsNode}

        {/* Exam Selector Header */}
        <div className="cbt-surface rounded-2xl p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <span className="text-xs font-semibold text-slate-500">Ujian Aktif:</span>
            <select
              value={activeExam.id}
              onChange={(e) => onSelectExamId(e.target.value)}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              {subjectExams.map((ex) => {
                const owned = !session || canManageExam(ex, session, db.teachers);
                return (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({ex.subject}){owned ? '' : ' — [Hanya Uji Coba]'}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onPreviewExam && (
              <button
                type="button"
                disabled={examQuestions.length === 0}
                onClick={() => onPreviewExam(activeExam)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Simulasi Ujian</span>
              </button>
            )}
            <button
              type="button"
              disabled={examQuestions.length === 0}
              onClick={() => setAiAuditOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Korektor Soal &amp; Kunci</span>
            </button>
            <button
              type="button"
              onClick={onOpenBank}
              className="px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-100 flex items-center gap-1.5 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Buka Bank Soal</span>
            </button>
          </div>
        </div>

        {/* Read-Only Lock Banner */}
        <div className="cbt-surface rounded-2xl p-5 md:p-6 border border-amber-200/90 bg-gradient-to-r from-amber-50/90 via-white to-sky-50/70 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 max-w-2xl">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-bold">
                  <span>Mode Pratinjau Simulasi Saja</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Ujian &ldquo;{activeExam.title}&rdquo; Milik Admin / Guru Lain
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Akun Guru tidak dapat mengubah, menambah, mengimpor, atau menghapus soal maupun pengaturan jadwal pada ujian milik Admin atau guru lain. Anda dapat meninjau pratinjau soal di bawah ini atau menjalankan <strong>Simulasi Ujian</strong>.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onPreviewExam && (
                <button
                  type="button"
                  disabled={examQuestions.length === 0}
                  onClick={() => onPreviewExam(activeExam)}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Jalankan Simulasi Ujian</span>
                </button>
              )}
              {firstOwnedExam && firstOwnedExam.id !== activeExam.id && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSubjectKey(normalizeSubjectKey(firstOwnedExam.subject));
                    onSelectExamId(firstOwnedExam.id);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Buka Ujian Milik Saya
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Read-Only Question List Preview */}
        <div className="cbt-surface rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
            <div className="flex items-center gap-2 font-bold text-slate-800">
              <Eye className="w-4 h-4 text-sky-600" />
              <span>Pratinjau Daftar Soal ({examQuestions.length} soal)</span>
            </div>
            <span className="text-[11px] font-semibold text-amber-700">
              Hanya Baca (Read-Only)
            </span>
          </div>

          {examQuestions.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Belum ada soal pada paket ujian ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70">
              {examQuestions.map((q, qIdx) => (
                <div key={q.id} className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-bold tabular-nums">
                      Soal {qIdx + 1}
                    </span>
                    <span className="font-semibold text-blue-700">{q.subject}</span>
                    <span>·</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                      {formatQuestionTypeLabel(q.type)}
                    </span>
                    <span>·</span>
                    <span>Bobot {q.weight}</span>
                  </div>

                  {q.stimulus && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-700 max-w-prose">
                      <MathText text={q.stimulus} className="block w-full" />
                    </div>
                  )}

                  <div className="text-sm font-medium text-slate-800 max-w-prose">
                    <MathText text={q.prompt} forceRtl={q.isRtl} className="block w-full" />
                  </div>

                  {q.imageUrl && (
                    <div>
                      {isVideoMedia(q.imageUrl) ? (
                        <video
                          controls
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          className="max-h-40 max-w-xs rounded-lg border border-slate-200 bg-black/5"
                        />
                      ) : isAudioMedia(q.imageUrl) ? (
                        <audio
                          controls
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          className="h-8 max-w-xs"
                        />
                      ) : (
                        <img
                          src={q.imageUrl}
                          alt={`Ilustrasi Soal ${qIdx + 1}`}
                          className="max-h-40 rounded-lg border border-slate-200 bg-white object-contain p-1"
                        />
                      )}
                    </div>
                  )}

                  {q.options.length > 0 && q.type !== 'true_false' && q.type !== 'ordering' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-slate-700">
                      {q.options.map((opt, oIdx) => {
                        const optImg = q.optionImages?.[oIdx];
                        return (
                          <div
                            key={oIdx}
                            className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 flex items-center gap-2"
                          >
                            <span className="font-bold text-slate-500">
                              {String.fromCharCode(65 + oIdx)}.
                            </span>
                            {opt && <MathText text={opt} />}
                            {optImg && !isAudioMedia(optImg) && !isVideoMedia(optImg) && (
                              <img
                                src={optImg}
                                alt={`Opsi ${oIdx + 1}`}
                                className="h-8 w-8 object-contain rounded border border-slate-200 bg-white"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <AiQuestionAuditModal
          open={aiAuditOpen}
          onClose={() => setAiAuditOpen(false)}
          examTitle={activeExam.title}
          subject={activeExam.subject}
          questions={examQuestions}
          session={session}
          canApplyFixes={false}
        />

        {quickCreateExamModalNode}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {subjectBreadcrumbAndPacketsNode}

      {/* Exam Selector Header */}
      <div className="cbt-surface rounded-2xl p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span className="text-xs font-semibold text-slate-500">Ujian Aktif:</span>
          <select
            value={activeExam.id}
            onChange={(e) => onSelectExamId(e.target.value)}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            {subjectExams.map((ex) => {
              const owned = !session || canManageExam(ex, session, db.teachers);
              return (
                <option key={ex.id} value={ex.id}>
                  {ex.title} ({ex.subject}){owned ? '' : ' — [Hanya Uji Coba]'}
                </option>
              );
            })}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {savedNotice && (
            <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
              <Check className="w-3.5 h-3.5" />
              {savedNotice}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{showPreview ? 'Sembunyikan Pratinjau' : 'Pratinjau Rumus'}</span>
          </button>
          <button
            type="button"
            disabled={examQuestions.length === 0}
            onClick={() => setAiAuditOpen(true)}
            title="Audit kualitas soal, stimulus, opsi, dan kunci jawaban menggunakan Gemini AI"
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-semibold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Korektor Soal &amp; Kunci</span>
          </button>
          <button
            type="button"
            onClick={onOpenBank}
            className="px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-100 flex items-center gap-1.5 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Ambil dari Bank Soal</span>
          </button>
        </div>
      </div>

      {/* Pengacakan (anti-contek) & Jadwal Card matching Screenshot 3 */}
      <div className="cbt-surface rounded-2xl p-5 md:p-6 space-y-5">
        <div className="space-y-3">
          <h2 className="text-sm font-bold text-slate-800">Pengacakan (anti-contek)</h2>

          <label className="flex items-center gap-3 cursor-pointer select-none">
            <button
              type="button"
              role="switch"
              aria-checked={activeExam.shuffleQuestions}
              onClick={() =>
                onUpdateExam(activeExam.id, { shuffleQuestions: !activeExam.shuffleQuestions })
              }
              className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${
                activeExam.shuffleQuestions ? 'bg-[#2563EB] justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
            </button>
            <span className="text-sm text-slate-700">
              Acak urutan soal (tiap siswa urutannya berbeda)
            </span>
          </label>

          <label className="flex items-center gap-3 cursor-pointer select-none">
            <button
              type="button"
              role="switch"
              aria-checked={activeExam.shuffleOptions}
              onClick={() =>
                onUpdateExam(activeExam.id, { shuffleOptions: !activeExam.shuffleOptions })
              }
              className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${
                activeExam.shuffleOptions ? 'bg-[#2563EB] justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
            </button>
            <span className="text-sm text-slate-700">
              Acak urutan pilihan jawaban A-D pada soal pilihan ganda
            </span>
          </label>

          <p className="text-xs text-slate-500 leading-relaxed">
            Pilihan seperti &quot;Semua jawaban benar&quot; / &quot;Tidak ada jawaban yang benar&quot; otomatis tetap di posisi terakhir. Hindari pilihan yang menyebut huruf (mis. &quot;A dan B benar&quot;) bila pengacakan pilihan aktif.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tanggal Mulai (opsional)
            </label>
            <input
              type="datetime-local"
              value={activeExam.startDate ?? ''}
              onChange={(e) => onUpdateExam(activeExam.id, { startDate: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl cbt-inset text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tanggal Selesai (opsional)
            </label>
            <input
              type="datetime-local"
              value={activeExam.endDate ?? ''}
              onChange={(e) => onUpdateExam(activeExam.id, { endDate: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl cbt-inset text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
        </div>
      </div>

      {/* Formula Math Toolbar & Green Excel Dropdown matching Screenshot 3 */}
      <div className="cbt-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <ListChecks className="w-4 h-4 text-slate-600" />
              <span className="tabular-nums">{examQuestions.length} soal</span>
            </div>

            {selectionMode && examQuestions.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllQuestions}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <span
                  className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                    allQuestionsSelected
                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                      : 'bg-white border-slate-400 text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
                <span>Pilih Semua Soal</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {examQuestions.length > 0 && (
              <>
                {selectionMode && (
                  <button
                    type="button"
                    disabled={selectedQuestionIds.length === 0 || isBulkDeleting}
                    onClick={() =>
                      setConfirmBulkDelete({
                        mode: 'selected',
                        ids: selectedQuestionIds,
                      })
                    }
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="tabular-nums">
                      Hapus Terpilih ({selectedQuestionIds.length})
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode((prev) => {
                      const next = !prev;
                      if (!next) setSelectedQuestionIds([]);
                      return next;
                    });
                  }}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                    selectionMode
                      ? 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700'
                      : 'bg-slate-100/90 hover:bg-slate-200/80 border-slate-200 text-slate-700'
                  }`}
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>{selectionMode ? 'Batal Pilih' : 'Pilih Beberapa'}</span>
                </button>

                <button
                  type="button"
                  disabled={isBulkDeleting}
                  onClick={() =>
                    setConfirmBulkDelete({
                      mode: 'all',
                      ids: activeExam.questionIds,
                    })
                  }
                  className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Semua Soal</span>
                </button>
              </>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setExcelMenuOpen((v) => !v)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#22C55E] to-[#16A34A] hover:from-[#16A34A] hover:to-[#15803D] text-white text-xs font-semibold shadow-md shadow-emerald-600/20 flex items-center gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {excelMenuOpen && (
                <div
                  onMouseLeave={() => setExcelMenuOpen(false)}
                  className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-slate-200 shadow-xl py-2 z-30"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setExcelMenuOpen(false);
                      setImportModalOpen(true);
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 cursor-pointer"
                  >
                    <CloudUpload className="w-4 h-4 text-blue-600" />
                    <span>Import Excel / Aiken / GIFT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExcelMenuOpen(false);
                      downloadQuestionExcelTemplate();
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-emerald-600" />
                    <span>Download Template Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExcelMenuOpen(false);
                      exportQuestionsToExcel(
                        examQuestions,
                        `${activeExam.title.replace(/\s+/g, '_')}.xlsx`
                      );
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                    <span>Export Soal ke Excel (.xlsx)</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Formula & Rich Text Toolbar so editing Soal 1, 2, ... down the page stays effortless */}
      <div
        ref={toolbarContainerRef}
        className="sticky top-2 z-20 cbt-surface rounded-2xl p-3.5 md:p-4 shadow-md border border-blue-100/90 space-y-2"
      >
        <div className="flex flex-wrap gap-1.5 items-center">
          {/* Tombol Batalkan (Undo) & Ulang (Redo) gaya editor Moodle/TinyMCE di sebelah kiri tombol Tebal */}
          <div
            className="inline-flex items-center gap-1"
            role="group"
            aria-label="Riwayat Edit (Batalkan & Ulang)"
          >
            <button
              type="button"
              title="Batalkan (Ctrl+Z)"
              aria-label="Batalkan (Ctrl+Z)"
              disabled={!canUndo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleUndo}
              className={`px-2 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center shadow-2xs transition-all ${
                canUndo
                  ? 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700 hover:text-blue-700 cursor-pointer'
                  : 'bg-white border-slate-300 text-slate-500 opacity-40 cursor-not-allowed'
              }`}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Ulang (Ctrl+Y)"
              aria-label="Ulang (Ctrl+Y)"
              disabled={!canRedo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleRedo}
              className={`px-2 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center shadow-2xs transition-all ${
                canRedo
                  ? 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700 hover:text-blue-700 cursor-pointer'
                  : 'bg-white border-slate-300 text-slate-500 opacity-40 cursor-not-allowed'
              }`}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <span className="h-5 w-px bg-slate-300 mx-0.5" />

          <button
            type="button"
            title="Teks Tebal (WYSIWYG Bold)"
            aria-pressed={isBoldActive}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => wrapFormattingAtFocus('**')}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 shadow-2xs transition-all cursor-pointer ${
              isBoldActive
                ? 'bg-blue-600 border-blue-600 text-white ring-2 ring-blue-300'
                : 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
            <span>Tebal</span>
          </button>
          <button
            type="button"
            title="Teks Miring (WYSIWYG Italic)"
            aria-pressed={isItalicActive}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => wrapFormattingAtFocus('*')}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold italic inline-flex items-center gap-1 shadow-2xs transition-all cursor-pointer ${
              isItalicActive
                ? 'bg-blue-600 border-blue-600 text-white ring-2 ring-blue-300'
                : 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700'
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
            <span>Miring</span>
          </button>

          <span className="h-5 w-px bg-slate-300 mx-0.5" />

          {/* 4 Tombol Perataan Teks (Text Alignment) */}
          <div className="inline-flex items-center gap-1" role="group" aria-label="Perataan Teks">
            {(
              [
                {
                  cmd: 'justifyLeft',
                  align: 'left',
                  title: 'Rata Kiri',
                  icon: AlignLeft,
                },
                {
                  cmd: 'justifyCenter',
                  align: 'center',
                  title: 'Rata Tengah',
                  icon: AlignCenter,
                },
                {
                  cmd: 'justifyRight',
                  align: 'right',
                  title: 'Rata Kanan',
                  icon: AlignRight,
                },
                {
                  cmd: 'justifyFull',
                  align: 'justify',
                  title: 'Rata Kiri-Kanan (Justify)',
                  icon: AlignJustify,
                },
              ] as const
            ).map((btn) => {
              const Icon = btn.icon;
              const active = activeAlign === btn.align;
              return (
                <button
                  key={btn.cmd}
                  type="button"
                  title={btn.title}
                  aria-label={btn.title}
                  aria-pressed={active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyAlignmentAtFocus(btn.cmd)}
                  className={`p-1.5 rounded-lg border transition-all shadow-2xs cursor-pointer ${
                    active
                      ? 'bg-blue-600 border-blue-600 text-white ring-2 ring-blue-300'
                      : 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          <span className="h-5 w-px bg-slate-300 mx-0.5" />

          {/* Tombol Warna Teks (A) */}
          <div className="relative inline-block">
            <button
              type="button"
              title="Warna Teks"
              aria-expanded={textColorPopoverOpen}
              onMouseDown={(e) => {
                e.preventDefault();
                captureCurrentSelectionBeforeToolbarAction();
              }}
              onClick={() => {
                setHighlightPopoverOpen(false);
                setFormulaPopoverOpen(false);
                setTextColorPopoverOpen((v) => !v);
              }}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 shadow-2xs transition-all cursor-pointer ${
                textColorPopoverOpen
                  ? 'bg-blue-600 border-blue-600 text-white ring-2 ring-blue-300'
                  : 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700'
              }`}
            >
              <span className="inline-flex flex-col items-center leading-none">
                <span className="text-[12px] font-extrabold">A</span>
                <span
                  className="w-3.5 h-[3px] rounded-full mt-[1px]"
                  style={{
                    backgroundColor: activeTextColor || customTextColor,
                  }}
                />
              </span>
              <span className="hidden sm:inline">Warna</span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {textColorPopoverOpen && (
              <div className="absolute left-0 top-full mt-2 z-40 w-[260px] bg-white rounded-2xl shadow-2xl border border-slate-200 p-3 text-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                    Warna Teks
                  </span>
                  <button
                    type="button"
                    onClick={() => setTextColorPopoverOpen(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Tutup panel warna teks"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {TEXT_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={`${swatch.label} (${swatch.hex})`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setCustomTextColor(swatch.hex);
                        applyColorAtFocus('color', swatch.hex);
                        setTextColorPopoverOpen(false);
                      }}
                      className="flex flex-col items-center gap-1 p-1.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition-colors cursor-pointer"
                    >
                      <span
                        className="w-5 h-5 rounded-full border border-black/15 shadow-2xs"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <span className="text-[10px] font-semibold text-slate-600 leading-none truncate max-w-full">
                        {swatch.label.split(' ')[0]}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="color"
                      value={customTextColor}
                      onChange={(e) => {
                        const nextColor = e.target.value.toUpperCase();
                        setCustomTextColor(nextColor);
                        applyColorAtFocus('color', nextColor);
                      }}
                      className="w-7 h-7 rounded-lg border border-slate-300 bg-white p-0.5 cursor-pointer"
                    />
                    <span>Warna Bebas</span>
                  </label>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      applyColorAtFocus('color', customTextColor);
                      setTextColorPopoverOpen(false);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Terapkan
                  </button>
                </div>

                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    applyColorAtFocus('color', null);
                    setTextColorPopoverOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset ke Warna Default</span>
                </button>
              </div>
            )}
          </div>

          {/* Tombol Stabilo / Highlight */}
          <div className="relative inline-block">
            <button
              type="button"
              title="Stabilo / Highlight Teks"
              aria-expanded={highlightPopoverOpen}
              onMouseDown={(e) => {
                e.preventDefault();
                captureCurrentSelectionBeforeToolbarAction();
              }}
              onClick={() => {
                setTextColorPopoverOpen(false);
                setFormulaPopoverOpen(false);
                setHighlightPopoverOpen((v) => !v);
              }}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 shadow-2xs transition-all cursor-pointer ${
                highlightPopoverOpen
                  ? 'bg-blue-600 border-blue-600 text-white ring-2 ring-blue-300'
                  : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-700'
              }`}
            >
              <span className="inline-flex flex-col items-center leading-none">
                <Highlighter className="w-3.5 h-3.5" />
                <span
                  className="w-3.5 h-[3px] rounded-full mt-[1px]"
                  style={{
                    backgroundColor: activeBgColor || '#FACC15',
                  }}
                />
              </span>
              <span className="hidden sm:inline">Stabilo</span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {highlightPopoverOpen && (
              <div className="absolute left-0 top-full mt-2 z-40 w-[235px] bg-white rounded-2xl shadow-2xl border border-slate-200 p-3 text-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                    Stabilo / Highlight
                  </span>
                  <button
                    type="button"
                    onClick={() => setHighlightPopoverOpen(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Tutup panel stabilo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {HIGHLIGHT_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.label}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        applyColorAtFocus('backgroundColor', swatch.hex);
                        setHighlightPopoverOpen(false);
                      }}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-slate-50 transition-colors cursor-pointer text-left"
                    >
                      <span
                        className="w-4 h-4 rounded-md border border-black/15 shrink-0"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <span className="text-[11px] font-semibold text-slate-700 truncate">
                        {swatch.label}
                      </span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    applyColorAtFocus('backgroundColor', null);
                    setHighlightPopoverOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Hapus Stabilo</span>
                </button>
              </div>
            )}
          </div>

          <span className="h-5 w-px bg-slate-300 mx-0.5" />

          {/* Radial Menu Trigger Button */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setRadialMenuOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs hover:shadow-md transition-all cursor-pointer"
            title="Buka Radial Menu Media & Sisipan: Foto, Video, Audio, Link, Tabel"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Media &amp; Sisipan</span>
          </button>

          {/* Direct Table Button */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMediaModalAction('table')}
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-300 text-slate-700 hover:text-emerald-700 text-xs font-semibold inline-flex items-center gap-1 shadow-2xs transition-colors cursor-pointer"
            title="Sisipkan Tabel HTML (Pilih Baris & Kolom)"
          >
            <Table className="w-3.5 h-3.5 text-emerald-600" />
            <span>Tabel</span>
          </button>

          {/* Direct Link Button */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMediaModalAction('link')}
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-sky-50 border border-slate-300 text-slate-700 hover:text-sky-700 text-xs font-semibold inline-flex items-center gap-1 shadow-2xs transition-colors cursor-pointer"
            title="Sisipkan Tautan Hyperlink"
          >
            <Link2 className="w-3.5 h-3.5 text-sky-600" />
            <span>Link</span>
          </button>

          <span className="h-5 w-px bg-slate-300 mx-0.5" />

          {/* Categorized Formula & Symbol Dropdown Menu (mencakup semua simbol cepat di bagian atas) */}
          <div className="relative inline-block">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                captureCurrentSelectionBeforeToolbarAction();
              }}
              onClick={() => {
                setTextColorPopoverOpen(false);
                setHighlightPopoverOpen(false);
                setFormulaPopoverOpen((v) => !v);
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer ${
                formulaPopoverOpen
                  ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300'
                  : 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200'
              }`}
              title="Katalog Simbol & Rumus Lengkap (Simbol Cepat, Aljabar, Trigonometri, Kalkulus, Yunani, dsb.)"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Simbol &amp; Rumus Lengkap</span>
              {formulaPopoverOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>

            {formulaPopoverOpen && (
              <div className="absolute right-0 sm:left-0 sm:right-auto top-full mt-2 z-40 w-[350px] sm:w-[460px] bg-white rounded-2xl shadow-2xl border border-slate-200 p-3.5 text-slate-800 animate-in fade-in zoom-in-95 duration-150">
                {/* Simbol Cepat di bagian paling atas panel */}
                <div className="mb-3 pb-2.5 border-b border-slate-100">
                  <div className="text-[10px] font-bold text-blue-700 uppercase tracking-wider mb-1.5">
                    Simbol Cepat Matematika &amp; IPA
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                    {QUICK_FORMULA_BUTTONS.map((btn) => (
                      <button
                        key={`quick-${btn.label}`}
                        type="button"
                        title={btn.title}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertFormulaAtFocus(btn.snippet)}
                        className="px-1.5 py-1.5 rounded-lg bg-blue-50/70 hover:bg-blue-100 border border-blue-200/80 text-xs font-bold text-blue-900 hover:text-blue-700 shadow-2xs transition-colors cursor-pointer text-center"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Search Bar */}
                <div className="relative mb-2.5">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Cari simbol / rumus (contoh: akar, sin, pi, matriks)..."
                    value={formulaSearchQuery}
                    onChange={(e) => setFormulaSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>

                {/* Categories Tabs */}
                {!formulaSearchQuery && (
                  <div className="flex gap-1 overflow-x-auto pb-1.5 mb-2 border-b border-slate-100">
                    {FORMULA_CATEGORIES.map((cat, idx) => (
                      <button
                        key={cat.category}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setFormulaCategoryTab(idx)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                          formulaCategoryTab === idx
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {cat.category}
                      </button>
                    ))}
                  </div>
                )}

                {/* Symbols Grid */}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-52 overflow-y-auto p-1">
                  {(formulaSearchQuery
                    ? FORMULA_CATEGORIES.flatMap((c) => c.items).filter(
                        (item) =>
                          item.label.toLowerCase().includes(formulaSearchQuery.toLowerCase()) ||
                          item.title.toLowerCase().includes(formulaSearchQuery.toLowerCase()) ||
                          item.snippet.toLowerCase().includes(formulaSearchQuery.toLowerCase())
                      )
                    : FORMULA_CATEGORIES[formulaCategoryTab].items
                  ).map((item) => (
                    <button
                      key={item.snippet + item.label}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertFormulaAtFocus(item.snippet)}
                      title={item.title}
                      className="p-2 rounded-xl bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 hover:text-blue-700 flex flex-col items-center justify-center transition-all cursor-pointer group"
                    >
                      <span className="text-xs font-extrabold group-hover:scale-110 transition-transform">
                        {item.label}
                      </span>
                      <span className="text-[10px] text-slate-400 group-hover:text-blue-500 truncate max-w-full mt-0.5">
                        {item.title.split(' ')[0]}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                  <span>Klik simbol untuk langsung menyisipkan ke editor</span>
                  <button
                    type="button"
                    onClick={() => setFormulaPopoverOpen(false)}
                    className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Blok teks pada kotak wacana, pertanyaan, atau opsi jawaban lalu gunakan tombol <strong>Tebal</strong>, <em>Miring</em>, <strong>Perataan</strong>, <strong>Warna</strong>, <strong>Stabilo</strong>, atau <strong>Simbol &amp; Rumus Lengkap</strong> (<code className="font-mono text-blue-700">$...$</code>).
          </span>
          <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200/80 text-blue-700 font-semibold">
            {(() => {
              if (focusedField.kind === 'new-stimulus') return 'Fokus: Wacana Soal Baru';
              if (focusedField.kind === 'new-prompt') return 'Fokus: Pertanyaan Soal Baru';
              if (focusedField.kind === 'stimulus') {
                const idx = examQuestions.findIndex((item) => item.id === focusedField.questionId);
                return idx >= 0 ? `Fokus: Wacana Soal #${idx + 1}` : 'Fokus: Wacana Soal';
              }
              if (focusedField.kind === 'prompt') {
                const idx = examQuestions.findIndex((item) => item.id === focusedField.questionId);
                return idx >= 0 ? `Fokus: Pertanyaan Soal #${idx + 1}` : 'Fokus: Pertanyaan Soal';
              }
              return 'Fokus: Opsi Jawaban';
            })()}
          </span>
        </div>
      </div>

      {/* Form Tambah Soal Baru */}
      <form onSubmit={handleAddNewQuestion} className="cbt-surface rounded-2xl p-5 md:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-3.5 py-1.5 rounded-xl bg-[#2563EB] text-white text-xs font-bold shadow-sm">
              Soal Baru #{examQuestions.length + 1}
            </span>
            <select
              value={newType}
              onChange={(e) => {
                const nextType = e.target.value as QuestionType;
                setNewType(nextType);
                if (nextType === 'multiple_select') setNewCorrect([0]);
                else if (nextType === 'short_answer' || nextType === 'essay') setNewCorrect('');
                else setNewCorrect(0);

                if (nextType === 'description') {
                  setNewWeight(0);
                } else if (newWeight === 0) {
                  setNewWeight(10);
                }

                if (nextType === 'true_false' && !newPrompt.trim()) {
                  setNewPrompt('Tentukan Benar atau Salah untuk setiap pernyataan berikut:');
                } else if (nextType === 'matching' && !newPrompt.trim()) {
                  setNewPrompt('Pasangkan pernyataan di kiri dengan jawaban yang sesuai di kanan:');
                } else if (nextType === 'ordering' && !newPrompt.trim()) {
                  setNewPrompt('Susunlah urutan berikut dengan tepat dari awal hingga akhir:');
                } else if (nextType === 'cloze_select' || nextType === 'drag_drop_text') {
                  if (!newPrompt.trim() && !stripHtmlToText(newStimulus).trim()) {
                    setNewPrompt('Lengkapi kalimat berikut: Contoh bagian rumpang pertama (1).');
                    syncNewBlanksFromPrompt('(1)', nextType);
                  } else {
                    syncNewBlanksFromPrompt(
                      `${stripHtmlToText(newStimulus)} ${stripHtmlToText(newPrompt)}`,
                      nextType
                    );
                  }
                }
              }}
              className="px-3 py-1.5 rounded-xl cbt-inset text-xs font-semibold text-slate-700 focus:outline-none"
            >
              <option value="multiple_choice">Pilihan Ganda</option>
              <option value="multiple_select">Pilihan Ganda Kompleks</option>
              <option value="true_false">Benar / Salah (Tabel AKM)</option>
              <option value="short_answer">Isian Singkat</option>
              <option value="essay">Esai / Uraian</option>
              <option value="matching">Mencocokkan (Matching)</option>
              <option value="ordering">Mengurutkan (Ordering)</option>
              <option value="cloze_select">Pilih Kata Rumpang (Cloze Dropdown)</option>
              <option value="drag_drop_text">Seret &amp; Lepas ke Teks (Drag &amp; Drop)</option>
              <option value="numerical">Numerik / Perhitungan Eksak</option>
              <option value="description">Deskripsi / Wacana Pengantar</option>
            </select>

            <select
              value={newDifficulty}
              onChange={(e) => setNewDifficulty(e.target.value as DifficultyLevel)}
              className="px-3 py-1.5 rounded-xl cbt-inset text-xs font-semibold text-slate-700 focus:outline-none"
            >
              <option value="mudah">Mudah</option>
              <option value="sedang">Sedang</option>
              <option value="sulit">Sulit</option>
            </select>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-sky-50/80 border border-sky-200/80">
              <span className="text-[11px] font-bold text-sky-700 whitespace-nowrap">Mapel:</span>
              <input
                type="text"
                list="builder-subject-options"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                placeholder={activeExam.subject || 'Mata Pelajaran'}
                className="w-32 sm:w-40 px-2 py-0.5 rounded-lg bg-white border border-sky-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400/30"
              />
              <datalist id="builder-subject-options">
                {subjectOptions.map((sub) => (
                  <option key={sub} value={sub} />
                ))}
              </datalist>
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50/80 border border-indigo-200/80">
              <span className="text-[11px] font-bold text-indigo-700 whitespace-nowrap">Kategori:</span>
              <input
                type="text"
                list="builder-category-options"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Pilih / ketik kategori"
                className="w-36 sm:w-44 px-2 py-0.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400/30"
              />
              <datalist id="builder-category-options">
                {builderCategoryOptions.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600">Bobot:</label>
            <input
              type="number"
              min={newType === 'description' ? 0 : 1}
              max={100}
              disabled={newType === 'description'}
              value={newType === 'description' ? 0 : newWeight}
              onChange={(e) => setNewWeight(Number(e.target.value) || 10)}
              className="w-16 px-2.5 py-1.5 rounded-xl cbt-inset text-xs font-semibold text-center tabular-nums disabled:opacity-60"
            />
          </div>
        </div>

        {/* Optional Reading Passage / Stimulus (Wacana Panjang) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowNewStimulus((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-semibold text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>
                {showNewStimulus
                  ? 'Sembunyikan Teks Bacaan / Wacana (Stimulus)'
                  : '+ Tambah Teks Bacaan / Wacana (Stimulus)'}
              </span>
            </button>
            {stripHtmlToText(newStimulus).trim() && (
              <span className="text-[11px] text-slate-500 tabular-nums">
                {stripHtmlToText(newStimulus).trim().split(/\s+/).filter(Boolean).length} kata
              </span>
            )}
          </div>

          {showNewStimulus && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-600">
                  Teks Bacaan / Wacana (Stimulus Narasi)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setFocusedField({ kind: 'new-stimulus' });
                    setRadialMenuOpen(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-pink-50 hover:bg-pink-100 border border-pink-200 text-xs font-semibold text-pink-700 inline-flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                  title="Sisipkan Foto, Video, Audio, Link, atau Tabel ke Wacana"
                >
                  <Upload className="w-3.5 h-3.5 text-pink-600" />
                  <span>Upload Media / Sisipan</span>
                </button>
              </div>
              <RichTextEditor
                minHeightPx={150}
                value={newStimulus}
                onFocus={(el) => {
                  activeInputRef.current = el;
                  setFocusedField({ kind: 'new-stimulus' });
                }}
                onSelectionStateChange={syncCommandStates}
                onChange={(html) => {
                  setNewStimulus(html);
                  if (newType === 'cloze_select' || newType === 'drag_drop_text') {
                    syncNewBlanksFromPrompt(
                      `${stripHtmlToText(html)} ${stripHtmlToText(newPrompt)}`,
                      newType
                    );
                  }
                }}
                placeholder="Tempel atau ketik teks bacaan/wacana panjang di sini... Tekan Enter untuk jarak antar-paragraf."
                className="w-full p-4 rounded-2xl cbt-inset text-sm text-slate-800 focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          )}
        </div>

        {/* Prompt Input (WYSIWYG Rich Text Editor min-h-[150px]) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-semibold text-slate-600">
              {newType === 'description'
                ? 'Isi Deskripsi / Instruksi / Wacana Pengantar'
                : 'Pertanyaan / Teks Soal Utama'}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFocusedField({ kind: 'new-prompt' });
                  setRadialMenuOpen(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-xs font-semibold text-sky-700 inline-flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                title="Sisipkan Foto, Video, Audio, Link, atau Tabel ke Soal"
              >
                <Upload className="w-3.5 h-3.5 text-sky-600" />
                <span>Upload Media / Sisipan</span>
              </button>
            {(newType === 'cloze_select' || newType === 'drag_drop_text') && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const existing = extractInlineBlankNumbers(null, newStimulus, newPrompt);
                  const nextNum = existing.length > 0 ? Math.max(...existing) + 1 : 1;
                  const token = `(${nextNum})`;
                  if (newPromptEditorRef.current) {
                    insertTextInEditor(newPromptEditorRef.current, ` ${token}`);
                  } else {
                    const nextText = newPrompt ? `${newPrompt} ${token}` : token;
                    setNewPrompt(nextText);
                    syncNewBlanksFromPrompt(
                      `${stripHtmlToText(newStimulus)} ${stripHtmlToText(nextText)}`,
                      newType
                    );
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold text-blue-700 cursor-pointer"
              >
                + Sisipkan Rumpang ({(() => {
                  const ex = extractInlineBlankNumbers(null, newStimulus, newPrompt);
                  return ex.length > 0 ? Math.max(...ex) + 1 : 1;
                })()})
              </button>
            )}
            </div>
          </div>
          <RichTextEditor
            minHeightPx={150}
            value={newPrompt}
            editorRefCallback={(el) => {
              newPromptEditorRef.current = el;
            }}
            onFocus={(el) => {
              activeInputRef.current = el;
              setFocusedField({ kind: 'new-prompt' });
            }}
            onSelectionStateChange={syncCommandStates}
            onChange={(html) => {
              setNewPrompt(html);
              if (newType === 'cloze_select' || newType === 'drag_drop_text') {
                syncNewBlanksFromPrompt(
                  `${stripHtmlToText(newStimulus)} ${stripHtmlToText(html)}`,
                  newType
                );
              }
            }}
            placeholder={
              newType === 'cloze_select' || newType === 'drag_drop_text'
                ? 'Tulis kalimat/paragraf dengan penanda rumpang (1), (2), dst. Contoh: Ibu kota Indonesia adalah (1).'
                : 'Tulis pertanyaan di sini... Mendukung format Tebal/Miring visual (seperti MS Word), Enter paragraf, Arab RTL, dan rumus LaTeX $...$'
            }
            className="w-full p-4 rounded-2xl cbt-inset text-sm text-slate-800 focus:ring-2 focus:ring-blue-500/30"
          />

          {showPreview &&
            (stripHtmlToText(newStimulus).trim() ||
              stripHtmlToText(newPrompt).trim() ||
              (newType === 'matching' &&
                newMatchingPairs.some((p) => p.left.trim() || p.right.trim()))) && (
            <div className="rounded-2xl bg-blue-50/70 border border-blue-100 p-4 space-y-3 text-slate-800 max-w-full overflow-hidden break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
              <span className="text-[11px] font-bold text-blue-700 block uppercase tracking-wide">
                Pratinjau Tampilan Siswa
              </span>
              {newType === 'drag_drop_text' ? (
                <DragDropInteractivePreviewCard
                  stimulus={newStimulus}
                  prompt={newPrompt}
                  dragDropItems={{ answers: newDragDropAnswers, distractors: [] }}
                  extraDistractorsCsv={newDragDropDistractors}
                  compact
                />
              ) : newType === 'cloze_select' ? (
                <ClozeInteractivePreviewCard
                  stimulus={newStimulus}
                  prompt={newPrompt}
                  clozeBlanks={newClozeBlanks}
                />
              ) : newType === 'matching' ? (
                <MatchingInteractivePreviewCard
                  questionId="new-question-matching-preview"
                  stimulus={newStimulus}
                  prompt={newPrompt}
                  matchingPairs={newMatchingPairs}
                />
              ) : (
                <>
                  {stripHtmlToText(newStimulus).trim() && (
                    <div className="rounded-xl bg-white border border-blue-200/70 p-4 w-full max-w-full overflow-hidden text-left text-sm text-slate-800 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                        Teks Bacaan / Wacana
                      </div>
                      <MathText
                        text={newStimulus}
                        className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    </div>
                  )}
                  {stripHtmlToText(newPrompt).trim() && (
                    <div className="w-full max-w-full overflow-hidden text-left text-sm font-medium text-slate-900 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
                      <MathText
                        text={newPrompt}
                        className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Media / Lampiran Soal Baru (jika ada) */}
        {(uploadingImageCount > 0 || newImageUrl) && (
          <div className="space-y-2">
            {uploadingImageCount > 0 && (
              <span className="text-xs font-semibold text-blue-600 animate-pulse">
                Mengunggah media ke cloud...
              </span>
            )}
            {newImageUrl && (
              <div className="flex items-center gap-3">
                <div className="relative inline-block rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs">
                  {isVideoMedia(newImageUrl) ? (
                    <video
                      controls
                      src={optimizeCloudinaryMediaUrl(newImageUrl)}
                      className="max-h-40 max-w-xs rounded-lg object-contain bg-black/5"
                    />
                  ) : isAudioMedia(newImageUrl) ? (
                    <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2">
                      <Volume2 className="w-4 h-4 text-amber-600" />
                      <audio
                        controls
                        src={optimizeCloudinaryMediaUrl(newImageUrl)}
                        className="h-8 max-w-xs"
                      />
                    </div>
                  ) : (
                    <img
                      src={newImageUrl}
                      alt="Lampiran soal baru"
                      className="max-h-40 rounded-lg object-contain"
                    />
                  )}
                  <button
                    type="button"
                    title="Hapus media soal baru"
                    onClick={() => {
                      setNewImageUrl('');
                      flashNotice('Media pada form soal baru dihapus.');
                    }}
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white shadow-md flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewImageUrl('');
                    flashNotice('Media pada form soal baru dihapus.');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Media</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Options Builder */}
        {(newType === 'multiple_choice' || newType === 'multiple_select') && (
          <div className="space-y-2.5">
            {newType === 'multiple_select' && (
              <div className="text-xs font-semibold text-slate-600">
                Daftar Opsi Pernyataan (centang kotak di kiri untuk menandai kunci jawaban benar):
              </div>
            )}

            {newOptions.map((opt, idx) => {
              const letter = String.fromCharCode(65 + idx);
              const isMultiSelect = newType === 'multiple_select';
              const isSelected = isMultiSelect
                ? Array.isArray(newCorrect) && newCorrect.includes(idx)
                : Number(newCorrect) === idx;
              const optImg = newOptionImages[idx] ?? '';

              return (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isMultiSelect) {
                          const cur = Array.isArray(newCorrect) ? newCorrect : [];
                          setNewCorrect(
                            cur.includes(idx)
                              ? cur.filter((x) => x !== idx)
                              : [...cur, idx].sort((a, b) => a - b)
                          );
                        } else {
                          setNewCorrect(idx);
                        }
                      }}
                      title="Tandai sebagai kunci jawaban"
                      className={
                        isMultiSelect
                          ? `mt-1 w-8 h-8 rounded-md border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#2563EB] border-[#2563EB] text-white shadow-sm'
                                : 'bg-white border-slate-400 text-transparent hover:border-blue-500'
                            }`
                          : `mt-0.5 w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#2563EB] text-white shadow-md shadow-blue-600/25'
                                : 'bg-white border border-slate-300 text-slate-600 hover:border-blue-400'
                            }`
                      }
                    >
                      {isMultiSelect ? (
                        isSelected ? (
                          <Check className="w-4 h-4 stroke-[3]" />
                        ) : null
                      ) : (
                        letter
                      )}
                    </button>
                    <AutoResizeTextarea
                      rows={1}
                      minHeightPx={44}
                      value={opt}
                      onFocus={(e) => {
                        activeInputRef.current = e.currentTarget;
                        setFocusedField({ kind: 'new-option', optIndex: idx });
                      }}
                      onChange={(e) => {
                        const next = [...newOptions];
                        next[idx] = e.target.value;
                        setNewOptions(next);
                      }}
                      onPaste={(e) => {
                        if (idx !== 0) return;
                        const pasted = e.clipboardData.getData('text');
                        const split = parseSmartPastedOptions(pasted);
                        if (!split) return;
                        e.preventDefault();
                        const limited = isMultiSelect ? split : split.slice(0, 5);
                        const nextOptions =
                          limited.length >= newOptions.length
                            ? limited
                            : newOptions.map((old, i) => (i < limited.length ? limited[i] : old));
                        setNewOptions(nextOptions);
                        setNewOptionImages((prev) =>
                          nextOptions.map((_, i) => prev[i] ?? '')
                        );
                        flashNotice(`Smart Paste: ${limited.length} pilihan jawaban otomatis terisi.`);
                      }}
                      placeholder={
                        isMultiSelect
                          ? `Pernyataan ${idx + 1}... (opsional jika menggunakan gambar)`
                          : `Pilihan ${letter}... (opsional jika menggunakan gambar)`
                      }
                      className={`min-w-0 flex-1 px-4 py-2.5 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
                        isSelected
                          ? 'bg-blue-50/70 border border-blue-400 text-slate-900'
                          : 'cbt-inset text-slate-800'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setFocusedField({ kind: 'new-option', optIndex: idx });
                        setRadialMenuOpen(true);
                      }}
                      title={
                        isMultiSelect
                          ? `Upload media/sisipan (Foto, Video, Audio, Link) untuk Pernyataan ${idx + 1}`
                          : `Upload media/sisipan (Foto, Video, Audio, Link) untuk Pilihan ${letter}`
                      }
                      className="mt-0.5 p-2.5 rounded-xl bg-white border border-slate-200 hover:bg-sky-50 hover:border-sky-300 text-slate-600 hover:text-sky-700 shrink-0 cursor-pointer transition-colors shadow-2xs group"
                    >
                      <Upload className="w-4 h-4 transition-transform group-hover:-translate-y-0.5" />
                    </button>
                    {isMultiSelect && newOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewOptions((prev) => prev.filter((_, i) => i !== idx));
                          setNewOptionImages((prev) => prev.filter((_, i) => i !== idx));
                          setNewCorrect((prev) => {
                            const cur = Array.isArray(prev) ? prev : [];
                            return cur
                              .filter((x) => x !== idx)
                              .map((x) => (x > idx ? x - 1 : x));
                          });
                        }}
                        title="Hapus opsi pernyataan"
                        className="mt-0.5 p-2.5 rounded-xl bg-white border border-slate-200 hover:bg-rose-50 hover:border-rose-200 text-slate-400 hover:text-rose-600 shrink-0 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {optImg && (
                    <div className="pl-11 flex flex-wrap items-center gap-2.5">
                      {isVideoMedia(optImg) ? (
                        <div className="relative rounded-lg border border-slate-200 bg-black/5 overflow-hidden p-1 shadow-2xs">
                          <video
                            controls
                            src={optimizeCloudinaryMediaUrl(optImg)}
                            className="h-24 max-w-[200px] rounded object-contain"
                          />
                        </div>
                      ) : isAudioMedia(optImg) ? (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 shadow-2xs flex items-center gap-2">
                          <Volume2 className="w-4 h-4 text-amber-600 shrink-0" />
                          <audio
                            controls
                            src={optimizeCloudinaryMediaUrl(optImg)}
                            className="h-8 max-w-[220px]"
                          />
                        </div>
                      ) : (
                        <img
                          src={optImg}
                          alt={
                            isMultiSelect
                              ? `Media Pernyataan ${idx + 1}`
                              : `Media Pilihan ${letter}`
                          }
                          className="h-16 max-w-[160px] object-contain rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs"
                        />
                      )}
                      <button
                        type="button"
                        title={
                          isMultiSelect
                            ? `Hapus media Pernyataan ${idx + 1}`
                            : `Hapus media Pilihan ${letter}`
                        }
                        onClick={() =>
                          setNewOptionImages((prev) => {
                            const next = [...prev];
                            next[idx] = '';
                            return next;
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus Media</span>
                      </button>
                    </div>
                  )}

                  {showPreview && (opt.includes('$') || containsRichHtmlTags(opt)) && (
                    <div className="pl-12 text-xs text-slate-700 max-w-full overflow-hidden break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
                      <MathText
                        text={opt}
                        className="block max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                      />
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {newType === 'multiple_select' ? (
                <button
                  type="button"
                  onClick={() => {
                    setNewOptions([...newOptions, '']);
                    setNewOptionImages([...newOptionImages, '']);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-semibold text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Opsi Pernyataan</span>
                </button>
              ) : (
                newOptions.length < 5 && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewOptions([...newOptions, '']);
                      setNewOptionImages([...newOptionImages, '']);
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    + Tambah Opsi E
                  </button>
                )
              )}
              <button
                type="button"
                onClick={openNewQuestionLivePreview}
                title={`Buka Pratinjau Tampilan Soal Asli (Otomatis ${
                  activeExamDefaultLayoutMode === 'tka' ? 'Mode TKA' : 'Mode Standar'
                })`}
                className="px-3.5 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/90 text-xs font-semibold text-indigo-700 inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-indigo-600" />
                <span>Preview Soal Asli</span>
              </button>
            </div>
          </div>
        )}

        {newType === 'true_false' && (
          <div className="space-y-3 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Daftar Pernyataan (Model Tabel Benar / Salah AKM)
              </span>
              <button
                type="button"
                onClick={() =>
                  setNewTfRows((prev) => [...prev, { text: '', key: 0 }])
                }
                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Pernyataan</span>
              </button>
            </div>

            <div className="space-y-2">
              {newTfRows.map((row, idx) => (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row sm:items-start gap-2 bg-white p-2.5 rounded-xl border border-slate-200"
                >
                  <span className="sm:mt-2.5 text-xs font-bold text-slate-400 w-6 text-center shrink-0 tabular-nums">
                    {idx + 1}.
                  </span>
                  <AutoResizeTextarea
                    rows={1}
                    minHeightPx={44}
                    value={row.text}
                    onFocus={(e) => {
                      activeInputRef.current = e.currentTarget;
                      setFocusedField({ kind: 'new-option', optIndex: idx });
                    }}
                    onChange={(e) => {
                      const next = [...newTfRows];
                      next[idx] = { ...next[idx], text: e.target.value };
                      setNewTfRows(next);
                    }}
                    placeholder={`Tulis pernyataan ke-${idx + 1}...`}
                    className="min-w-0 flex-1 px-3 py-2.5 rounded-lg cbt-inset text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                  <div className="sm:mt-1 flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...newTfRows];
                        next[idx] = { ...next[idx], key: 0 };
                        setNewTfRows(next);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        row.key === 0
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Benar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...newTfRows];
                        next[idx] = { ...next[idx], key: 1 };
                        setNewTfRows(next);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        row.key === 1
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Salah
                    </button>
                    {newTfRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setNewTfRows((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Hapus pernyataan"
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {newType === 'matching' && (
          <div className="space-y-3 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Pasangan Mencocokkan (Kiri ↔ Kanan)
              </span>
              <button
                type="button"
                onClick={() =>
                  setNewMatchingPairs((prev) => [...prev, { left: '', right: '' }])
                }
                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Pasangan</span>
              </button>
            </div>
            <div className="space-y-2">
              {newMatchingPairs.map((pair, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200"
                >
                  <span className="sm:col-span-1 text-xs font-bold text-slate-400 text-center tabular-nums">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={pair.left}
                    onChange={(e) => {
                      const next = [...newMatchingPairs];
                      next[idx] = { ...next[idx], left: e.target.value };
                      setNewMatchingPairs(next);
                    }}
                    placeholder={`Item Kiri / Premis ${idx + 1}`}
                    className="sm:col-span-5 px-3 py-2 rounded-lg cbt-inset text-xs text-slate-800 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={pair.right}
                    onChange={(e) => {
                      const next = [...newMatchingPairs];
                      next[idx] = { ...next[idx], right: e.target.value };
                      setNewMatchingPairs(next);
                    }}
                    placeholder={`Pasangan Jawaban Kanan ${idx + 1}`}
                    className="sm:col-span-5 px-3 py-2 rounded-lg bg-emerald-50/50 border border-emerald-200 text-xs text-slate-800 focus:outline-none"
                  />
                  <div className="sm:col-span-1 flex justify-end">
                    {newMatchingPairs.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setNewMatchingPairs((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {newType === 'ordering' && (
          <div className="space-y-3 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Daftar Urutan yang Benar (1, 2, 3, dst. — akan diacak saat ujian siswa)
              </span>
              <button
                type="button"
                onClick={() => setNewOrderingItems((prev) => [...prev, ''])}
                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Item</span>
              </button>
            </div>
            <div className="space-y-2">
              {newOrderingItems.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-slate-200"
                >
                  <span className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <input
                    type="text"
                    value={item}
                    onChange={(e) => {
                      const next = [...newOrderingItems];
                      next[idx] = e.target.value;
                      setNewOrderingItems(next);
                    }}
                    placeholder={`Langkah / Peristiwa ke-${idx + 1}`}
                    className="flex-1 px-3 py-2 rounded-lg cbt-inset text-xs text-slate-800 focus:outline-none"
                  />
                  {newOrderingItems.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setNewOrderingItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {newType === 'cloze_select' && (
          <div className="space-y-3 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">
                Opsi Pilihan untuk Setiap Rumpang (1), (2), dst.
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextIdx =
                    newClozeBlanks.length > 0
                      ? Math.max(...newClozeBlanks.map((b) => b.index)) + 1
                      : 1;
                  setNewClozeBlanks((prev) => [
                    ...prev,
                    { index: nextIdx, choices: ['', ''], correctIndex: 0 },
                  ]);
                }}
                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Rumpang</span>
              </button>
            </div>
            <div className="space-y-3">
              {newClozeBlanks.map((blank, bIdx) => (
                <div
                  key={blank.index}
                  className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-xs font-bold text-blue-700 font-mono">
                      Rumpang ({blank.index})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...newClozeBlanks];
                          next[bIdx] = { ...blank, choices: [...blank.choices, ''] };
                          setNewClozeBlanks(next);
                        }}
                        className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        + Tambah Opsi
                      </button>
                      {newClozeBlanks.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setNewClozeBlanks((prev) => prev.filter((_, i) => i !== bIdx))
                          }
                          className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {blank.choices.map((ch, cIdx) => {
                      const isKey = blank.correctIndex === cIdx;
                      return (
                        <div key={cIdx} className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...newClozeBlanks];
                              next[bIdx] = { ...blank, correctIndex: cIdx };
                              setNewClozeBlanks(next);
                            }}
                            title="Tandai sebagai kunci jawaban"
                            className={`w-6 h-6 rounded-full text-[10px] font-bold shrink-0 flex items-center justify-center cursor-pointer ${
                              isKey
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 border border-slate-300 text-slate-500'
                            }`}
                          >
                            {isKey ? '✓' : cIdx + 1}
                          </button>
                          <input
                            type="text"
                            value={ch}
                            onChange={(e) => {
                              const next = [...newClozeBlanks];
                              const updatedChoices = [...blank.choices];
                              updatedChoices[cIdx] = e.target.value;
                              next[bIdx] = { ...blank, choices: updatedChoices };
                              setNewClozeBlanks(next);
                            }}
                            placeholder={`Opsi ${cIdx + 1}`}
                            className={`flex-1 px-3 py-1.5 rounded-lg text-xs focus:outline-none ${
                              isKey
                                ? 'bg-emerald-50 border border-emerald-300 text-slate-900 font-semibold'
                                : 'cbt-inset text-slate-700'
                            }`}
                          />
                          {blank.choices.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...newClozeBlanks];
                                const filtered = blank.choices.filter((_, i) => i !== cIdx);
                                next[bIdx] = {
                                  ...blank,
                                  choices: filtered,
                                  correctIndex:
                                    blank.correctIndex >= filtered.length
                                      ? 0
                                      : blank.correctIndex,
                                };
                                setNewClozeBlanks(next);
                              }}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {newType === 'drag_drop_text' && (
          <div className="space-y-3 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">
                Kunci Kata untuk Kotak Dropzone (1), (2), dst.
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextIdx =
                    newDragDropAnswers.length > 0
                      ? Math.max(...newDragDropAnswers.map((a) => a.index)) + 1
                      : 1;
                  setNewDragDropAnswers((prev) => [...prev, { index: nextIdx, text: '' }]);
                }}
                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Rumpang</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {newDragDropAnswers.map((item, idx) => (
                <div
                  key={item.index}
                  className="flex items-center gap-2 bg-white p-2 rounded-xl border border-slate-200"
                >
                  <span className="px-2 py-1 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-bold text-blue-700 font-mono shrink-0">
                    ({item.index})
                  </span>
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) => {
                      const next = [...newDragDropAnswers];
                      next[idx] = { ...item, text: e.target.value };
                      setNewDragDropAnswers(next);
                    }}
                    placeholder={`Kata kunci (${item.index})`}
                    className="flex-1 px-2.5 py-1.5 rounded-lg cbt-inset text-xs text-slate-800 focus:outline-none"
                  />
                  {newDragDropAnswers.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setNewDragDropAnswers((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Kata Pengecoh / Distraktor Opsional (pisahkan dengan koma)
              </label>
              <input
                type="text"
                value={newDragDropDistractors}
                onChange={(e) => setNewDragDropDistractors(e.target.value)}
                placeholder="Contoh: oksigen, nitrogen, respirasi"
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none"
              />
            </div>
          </div>
        )}

        {newType === 'numerical' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Kunci Jawaban Angka Eksak
              </label>
              <input
                type="number"
                step="any"
                value={newNumerical.answer}
                onChange={(e) =>
                  setNewNumerical((prev) => ({ ...prev, answer: Number(e.target.value) }))
                }
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Toleransi Kesalahan (±)
              </label>
              <input
                type="number"
                step="any"
                min={0}
                value={newNumerical.tolerance}
                onChange={(e) =>
                  setNewNumerical((prev) => ({
                    ...prev,
                    tolerance: Math.abs(Number(e.target.value) || 0),
                  }))
                }
                placeholder="0.01"
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Satuan (Opsional)
              </label>
              <input
                type="text"
                value={newNumerical.unit ?? ''}
                onChange={(e) =>
                  setNewNumerical((prev) => ({ ...prev, unit: e.target.value }))
                }
                placeholder="Contoh: m/s, cm², %"
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              />
            </div>
          </div>
        )}

        {newType === 'description' && (
          <div className="rounded-2xl bg-blue-50/70 border border-blue-200 px-4 py-3 text-xs text-blue-800">
            <strong>Mode Deskripsi / Wacana Pengantar:</strong> Halaman ini hanya menampilkan teks bacaan, gambar, atau instruksi kepada siswa tanpa opsi jawaban dan bernilai bobot <strong>0</strong> (tidak memengaruhi skor ujian).
          </div>
        )}

        {(newType === 'short_answer' || newType === 'essay') && (
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              {newType === 'short_answer'
                ? 'Kunci Jawaban Singkat (Auto-grade)'
                : 'Rubrik / Referensi Jawaban Esai'}
            </label>
            <input
              type="text"
              value={String(newCorrect)}
              onChange={(e) => setNewCorrect(e.target.value)}
              placeholder={
                newType === 'short_answer'
                  ? 'Contoh: Soekarno'
                  : 'Kata kunci atau pedoman penskoran guru'
              }
              className="w-full px-4 py-2.5 rounded-xl cbt-inset text-sm"
            />
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2">
          <input
            type="text"
            value={newExplanation}
            onChange={(e) => setNewExplanation(e.target.value)}
            placeholder="Pembahasan soal (opsional, tampil setelah ujian selesai)"
            className="flex-1 px-4 py-2.5 rounded-xl cbt-inset text-xs text-slate-700"
          />
          {newType !== 'multiple_choice' && newType !== 'multiple_select' && (
            <button
              type="button"
              onClick={openNewQuestionLivePreview}
              title={`Buka Pratinjau Tampilan Soal Asli (Otomatis ${
                activeExamDefaultLayoutMode === 'tka' ? 'Mode TKA' : 'Mode Standar'
              })`}
              className="px-4 py-2.5 rounded-full bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/90 text-xs font-semibold text-indigo-700 inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-indigo-600" />
              <span>Preview Soal Asli</span>
            </button>
          )}
          <button
            type="submit"
            disabled={
              newType === 'description'
                ? !stripHtmlToText(newPrompt).trim() &&
                  !stripHtmlToText(newStimulus).trim() &&
                  !newImageUrl.trim()
                : !stripHtmlToText(newPrompt).trim()
            }
            className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambahkan Soal</span>
          </button>
        </div>
      </form>

      {/* Top Save & Real-Time Sync Bar for Existing Questions */}
      <div className="cbt-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border border-emerald-200/80 bg-emerald-50/40">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
              isCurrentlySaving
                ? 'bg-amber-50 border-amber-200 text-amber-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            <Save className={`w-3.5 h-3.5 ${isCurrentlySaving ? 'animate-spin' : ''}`} />
            <span>
              {isCurrentlySaving
                ? 'Menyimpan...'
                : '✓ Tersinkron ke Kelola Ujian & Cloud'}
            </span>
          </span>
          <span className="text-xs text-slate-600">
            Daftar soal pada paket <strong className="text-slate-800">{activeExam.title}</strong> ({examQuestions.length} soal)
          </span>
        </div>
        <button
          type="button"
          disabled={!canEditActiveExam || isCurrentlySaving}
          onClick={() => void handleManualSaveChanges()}
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{isCurrentlySaving ? 'Menyimpan...' : 'Simpan Perubahan Soal'}</span>
        </button>
      </div>

      {/* Existing Questions List in Exam */}
      <div className="space-y-4">
        {examQuestions.map((q, qIdx) => (
          <ExistingQuestionItemCard
            key={q.id}
            q={q}
            qIdx={qIdx}
            totalQuestions={examQuestions.length}
            selectionMode={selectionMode}
            isSelectedForDelete={selectedQuestionIds.includes(q.id)}
            isStimulusExpanded={Boolean(expandedStimulusIds[q.id])}
            showPreview={showPreview}
            isCurrentlySaving={isCurrentlySaving}
            activeExamDefaultLayoutMode={activeExamDefaultLayoutMode}
            activeInputRef={activeInputRef}
            onToggleSelectQuestion={toggleSelectQuestion}
            onChangeQuestionType={handleChangeQuestionType}
            onUpdateQuestion={onUpdateQuestion}
            onOpenSavedQuestionLivePreview={openSavedQuestionLivePreview}
            onMoveQuestion={handleMoveQuestion}
            onDuplicateQuestion={handleDuplicateQuestion}
            onDeleteQuestion={onDeleteQuestion}
            onSetFocusedField={setFocusedField}
            onOpenRadialMenu={handleOpenRadialMenu}
            onToggleExpandStimulus={handleToggleExpandStimulus}
            onSyncCommandStates={syncCommandStates}
            onFlashNotice={flashNotice}
          />
        ))}
      </div>

      {/* Bottom Save & Real-Time Sync Bar for Existing Questions */}
      {examQuestions.length > 0 && (
        <div className="cbt-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border border-emerald-200/80 bg-emerald-50/40">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                isCurrentlySaving
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}
            >
              <Save className={`w-3.5 h-3.5 ${isCurrentlySaving ? 'animate-spin' : ''}`} />
              <span>
                {isCurrentlySaving
                  ? 'Menyimpan...'
                  : '✓ Tersinkron ke Kelola Ujian & Cloud'}
              </span>
            </span>
            <span className="text-xs text-slate-600">
              Seluruh perubahan pada <strong className="text-slate-800">{examQuestions.length} soal</strong> langsung diperbarui di Kelola Ujian &amp; Simulasi Ujian.
            </span>
          </div>
          <button
            type="button"
            disabled={!canEditActiveExam || isCurrentlySaving}
            onClick={() => void handleManualSaveChanges()}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isCurrentlySaving ? 'Menyimpan...' : 'Simpan Perubahan Soal'}</span>
          </button>
        </div>
      )}

      {confirmBulkDelete && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h3 id="bulk-delete-modal-title" className="text-base font-bold text-slate-900">
                  {confirmBulkDelete.mode === 'all'
                    ? 'Hapus Semua Soal'
                    : 'Hapus Soal Terpilih'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {confirmBulkDelete.mode === 'all'
                    ? `Apakah Anda yakin ingin menghapus seluruh ${examQuestions.length} soal pada paket ujian ini? Tindakan ini tidak dapat dibatalkan.`
                    : `Apakah Anda yakin ingin menghapus ${confirmBulkDelete.ids.length} soal yang dipilih pada paket ujian ini? Tindakan ini tidak dapat dibatalkan.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() => setConfirmBulkDelete(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={handleConfirmBulkDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isBulkDeleting
                    ? 'Menghapus...'
                    : confirmBulkDelete.mode === 'all'
                      ? 'Ya, Hapus Semua Soal'
                      : `Ya, Hapus (${confirmBulkDelete.ids.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <CloudImportModal
        open={importModalOpen}
        defaultSubject={activeExam.subject}
        defaultCategory={newCategory}
        subjectOptions={subjectOptions}
        categoriesBySubject={categoriesMap}
        existingQuestions={db.questions}
        targetExamTitle={activeExam.title}
        onClose={() => setImportModalOpen(false)}
        onConfirmImport={(qs) => onBulkImport(qs, activeExam.id)}
        onRegisterCategory={onRegisterCategory}
        onImportSuccess={(msg) => flashNotice(msg)}
      />

      {/* Radial Menu Media & Sisipan */}
      <RadialMediaMenu
        isOpen={radialMenuOpen}
        onClose={() => setRadialMenuOpen(false)}
        onSelectAction={(act) => setMediaModalAction(act)}
        targetDescription={getTargetDescription()}
      />

      {/* Modal Dialog Form untuk Sisipan Media, Video, Audio, Link, Tabel */}
      <MediaInsertModal
        isOpen={Boolean(mediaModalAction)}
        action={mediaModalAction}
        onClose={() => setMediaModalAction(null)}
        onInsertHtml={insertMediaHtmlAtFocus}
        onSetQuestionImage={setQuestionImageAtFocus}
        targetDescription={getTargetDescription()}
        supportsQuestionImageSlot={
          focusedField.kind === 'new-prompt' ||
          focusedField.kind === 'prompt' ||
          focusedField.kind === 'new-option' ||
          focusedField.kind === 'option'
        }
      />

      {/* Modal AI Korektor Soal & Kunci Jawaban (Gemini AI) */}
      <AiQuestionAuditModal
        open={aiAuditOpen}
        onClose={() => setAiAuditOpen(false)}
        examTitle={activeExam.title}
        subject={activeExam.subject}
        questions={examQuestions}
        session={session}
        canApplyFixes={canEditActiveExam}
        onApplyFix={async (questionId, patch) => {
          await onUpdateQuestion(questionId, patch);
          flashNotice('Saran kunci jawaban AI berhasil diterapkan');
        }}
      />

      {livePreviewQuestion && (
        <QuestionLivePreviewModal
          question={livePreviewQuestion}
          examTitle={activeExam.title}
          subject={activeExam.subject}
          defaultLayoutMode={activeExamDefaultLayoutMode}
          onClose={() => setLivePreviewQuestion(null)}
        />
      )}

      {quickCreateExamModalNode}
    </div>
  );
};

interface ExistingQuestionItemCardProps {
  q: Question;
  qIdx: number;
  totalQuestions: number;
  selectionMode: boolean;
  isSelectedForDelete: boolean;
  isStimulusExpanded: boolean;
  showPreview: boolean;
  isCurrentlySaving: boolean;
  activeExamDefaultLayoutMode: ExamLayoutMode;
  activeInputRef: React.MutableRefObject<
    HTMLDivElement | HTMLInputElement | HTMLTextAreaElement | null
  >;
  onToggleSelectQuestion: (id: string) => void;
  onChangeQuestionType: (q: Question, qIdx: number, nextType: QuestionType) => Promise<void> | void;
  onUpdateQuestion: (id: string, patch: Partial<Question>) => Promise<void> | void;
  onOpenSavedQuestionLivePreview: (q: Question, qIdx: number) => void;
  onMoveQuestion: (index: number, direction: -1 | 1) => Promise<void> | void;
  onDuplicateQuestion: (q: Question) => Promise<void> | void;
  onDeleteQuestion: (id: string) => Promise<void> | void;
  onSetFocusedField: React.Dispatch<React.SetStateAction<FocusedField>>;
  onOpenRadialMenu: () => void;
  onToggleExpandStimulus: (questionId: string, expanded: boolean) => void;
  onSyncCommandStates: () => void;
  onFlashNotice: (msg: string) => void;
}

const ExistingQuestionItemCard = React.memo<ExistingQuestionItemCardProps>(
  ({
    q,
    qIdx,
    totalQuestions,
    selectionMode,
    isSelectedForDelete,
    isStimulusExpanded,
    showPreview,
    isCurrentlySaving,
    activeExamDefaultLayoutMode,
    activeInputRef,
    onToggleSelectQuestion,
    onChangeQuestionType,
    onUpdateQuestion,
    onOpenSavedQuestionLivePreview,
    onMoveQuestion,
    onDuplicateQuestion,
    onDeleteQuestion,
    onSetFocusedField,
    onOpenRadialMenu,
    onToggleExpandStimulus,
    onSyncCommandStates,
    onFlashNotice,
  }) => {
    return (
      <div
        className={`cbt-surface rounded-2xl p-5 md:p-6 space-y-4 transition-all ${
          selectionMode && isSelectedForDelete
            ? 'ring-2 ring-rose-400 border border-rose-200 bg-rose-50/20'
            : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {selectionMode && (
              <button
                type="button"
                role="checkbox"
                aria-checked={isSelectedForDelete}
                aria-label={`Pilih Soal ${qIdx + 1}`}
                onClick={() => onToggleSelectQuestion(q.id)}
                className={`w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                  isSelectedForDelete
                    ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                    : 'bg-white border-slate-300 hover:border-rose-400 text-transparent'
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </button>
            )}
            <span className="px-3.5 py-1.5 rounded-xl bg-[#2563EB] text-white text-xs font-bold shadow-sm">
              Soal {qIdx + 1}
            </span>
            <select
              aria-label={`Ubah tipe Soal ${qIdx + 1}`}
              value={q.type}
              onChange={(e) => {
                const nextType = e.target.value as QuestionType;
                void onChangeQuestionType(q, qIdx, nextType);
              }}
              className="px-3 py-1.5 rounded-xl cbt-inset text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              <option value="multiple_choice">Pilihan Ganda</option>
              <option value="multiple_select">Pilihan Ganda Kompleks</option>
              <option value="true_false">Benar / Salah (Tabel AKM)</option>
              <option value="short_answer">Isian Singkat</option>
              <option value="essay">Esai / Uraian</option>
              <option value="matching">Mencocokkan (Matching)</option>
              <option value="ordering">Mengurutkan (Ordering)</option>
              <option value="cloze_select">Pilih Kata Rumpang (Cloze Dropdown)</option>
              <option value="drag_drop_text">Seret &amp; Lepas ke Teks (Drag &amp; Drop)</option>
              <option value="numerical">Numerik / Perhitungan Eksak</option>
              <option value="description">Deskripsi / Wacana Pengantar</option>
            </select>
            <select
              aria-label={`Ubah tingkat kesulitan Soal ${qIdx + 1}`}
              value={q.difficulty || 'sedang'}
              onChange={(e) =>
                void onUpdateQuestion(q.id, {
                  difficulty: e.target.value as DifficultyLevel,
                })
              }
              className="px-2.5 py-1.5 rounded-xl cbt-inset text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              <option value="mudah">Mudah</option>
              <option value="sedang">Sedang</option>
              <option value="sulit">Sulit</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium">
              <span>Bobot:</span>
              <input
                type="number"
                min={0}
                max={100}
                disabled={q.type === 'description'}
                aria-label={`Ubah bobot Soal ${qIdx + 1}`}
                value={q.type === 'description' ? 0 : q.weight}
                onChange={(e) =>
                  void onUpdateQuestion(q.id, {
                    weight: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-16 px-2 py-1 rounded-lg cbt-inset text-xs font-bold text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-50"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenSavedQuestionLivePreview(q, qIdx)}
              title={`Pratinjau Tampilan Soal Asli (Otomatis ${
                activeExamDefaultLayoutMode === 'tka' ? 'Mode TKA' : 'Mode Standar'
              })`}
              className="px-3 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/90 text-[11px] font-semibold text-indigo-700 inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer mr-1"
            >
              <Eye className="w-3.5 h-3.5 text-indigo-600" />
              <span>Preview Soal Asli</span>
            </button>
            <button
              type="button"
              disabled={qIdx === 0}
              onClick={() => void onMoveQuestion(qIdx, -1)}
              title="Geser ke atas"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={qIdx === totalQuestions - 1}
              onClick={() => void onMoveQuestion(qIdx, 1)}
              title="Geser ke bawah"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void onDuplicateQuestion(q)}
              title="Duplikasi soal"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <Copy className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void onDeleteQuestion(q.id)}
              title="Hapus soal"
              className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional Stimulus Editor for Existing Question */}
        {q.stimulus || isStimulusExpanded ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600">
                Teks Bacaan / Wacana (Stimulus)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSetFocusedField({ kind: 'stimulus', questionId: q.id });
                    onOpenRadialMenu();
                  }}
                  className="px-2 py-0.5 rounded-lg bg-pink-50 hover:bg-pink-100 border border-pink-200 text-[11px] font-semibold text-pink-700 inline-flex items-center gap-1 cursor-pointer"
                  title="Buka Radial Menu untuk wacana ini"
                >
                  <Upload className="w-3 h-3 text-pink-600" />
                  <span>Upload Sisipan</span>
                </button>
                {!q.stimulus && (
                  <button
                    type="button"
                    onClick={() => onToggleExpandStimulus(q.id, false)}
                    className="text-[11px] text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    Tutup
                  </button>
                )}
              </div>
            </div>
            <RichTextEditor
              minHeightPx={150}
              value={q.stimulus ?? ''}
              onFocus={(el) => {
                activeInputRef.current = el;
                onSetFocusedField({ kind: 'stimulus', questionId: q.id });
              }}
              onSelectionStateChange={onSyncCommandStates}
              onChange={(html) => {
                const patch: Partial<Question> = { stimulus: html };
                if (q.type === 'cloze_select') {
                  const nums = extractInlineBlankNumbers(null, html, q.prompt);
                  const existing = q.clozeBlanks ?? [];
                  const existingIds = new Set(existing.map((b) => b.index));
                  const missing = nums.filter((n) => !existingIds.has(n));
                  if (missing.length > 0) {
                    patch.clozeBlanks = [
                      ...existing,
                      ...missing.map((idx) => ({ index: idx, choices: ['', ''], correctIndex: 0 })),
                    ].sort((a, b) => a.index - b.index);
                  }
                } else if (q.type === 'drag_drop_text') {
                  const nums = extractInlineBlankNumbers(null, html, q.prompt);
                  const existing = q.dragDropItems?.answers ?? [];
                  const existingIds = new Set(existing.map((a) => a.index));
                  const missing = nums.filter((n) => !existingIds.has(n));
                  if (missing.length > 0) {
                    patch.dragDropItems = {
                      answers: [
                        ...existing,
                        ...missing.map((idx) => ({ index: idx, text: '' })),
                      ].sort((a, b) => a.index - b.index),
                      distractors: q.dragDropItems?.distractors ?? [],
                    };
                  }
                }
                void onUpdateQuestion(q.id, patch);
              }}
              placeholder="Tempel atau ketik teks bacaan/wacana panjang di sini..."
              className="w-full p-4 rounded-2xl cbt-inset text-sm text-slate-800 focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => onToggleExpandStimulus(q.id, true)}
              className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>+ Tambah Teks Bacaan / Wacana (Stimulus)</span>
            </button>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <label className="text-xs font-semibold text-slate-600">
            Pertanyaan / Teks Soal #{qIdx + 1}
          </label>
          <button
            type="button"
            onClick={() => {
              onSetFocusedField({ kind: 'prompt', questionId: q.id });
              onOpenRadialMenu();
            }}
            className="px-2 py-0.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[11px] font-semibold text-sky-700 inline-flex items-center gap-1 cursor-pointer"
            title="Buka Radial Menu untuk pertanyaan ini"
          >
            <Upload className="w-3 h-3 text-sky-600" />
            <span>Upload Sisipan</span>
          </button>
        </div>
        <RichTextEditor
          minHeightPx={150}
          value={q.prompt}
          onFocus={(el) => {
            activeInputRef.current = el;
            onSetFocusedField({ kind: 'prompt', questionId: q.id });
          }}
          onSelectionStateChange={onSyncCommandStates}
          onChange={(html) => {
            const patch: Partial<Question> = { prompt: html };
            if (q.type === 'cloze_select') {
              const nums = extractInlineBlankNumbers(null, q.stimulus, html);
              const existing = q.clozeBlanks ?? [];
              const existingIds = new Set(existing.map((b) => b.index));
              const missing = nums.filter((n) => !existingIds.has(n));
              if (missing.length > 0) {
                patch.clozeBlanks = [
                  ...existing,
                  ...missing.map((idx) => ({ index: idx, choices: ['', ''], correctIndex: 0 })),
                ].sort((a, b) => a.index - b.index);
              }
            } else if (q.type === 'drag_drop_text') {
              const nums = extractInlineBlankNumbers(null, q.stimulus, html);
              const existing = q.dragDropItems?.answers ?? [];
              const existingIds = new Set(existing.map((a) => a.index));
              const missing = nums.filter((n) => !existingIds.has(n));
              if (missing.length > 0) {
                patch.dragDropItems = {
                  answers: [
                    ...existing,
                    ...missing.map((idx) => ({ index: idx, text: '' })),
                  ].sort((a, b) => a.index - b.index),
                  distractors: q.dragDropItems?.distractors ?? [],
                };
              }
            }
            void onUpdateQuestion(q.id, patch);
          }}
          placeholder="Tulis pertanyaan di sini..."
          className="w-full p-4 rounded-2xl cbt-inset text-sm text-slate-800 focus:ring-2 focus:ring-blue-500/30"
        />

        {showPreview && (
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-2.5 text-sm text-slate-800 max-w-full overflow-hidden break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
            {q.type === 'drag_drop_text' ? (
              <DragDropInteractivePreviewCard
                stimulus={q.stimulus}
                prompt={q.prompt}
                dragDropItems={q.dragDropItems}
                forceRtl={q.isRtl}
                compact
              />
            ) : q.type === 'cloze_select' ? (
              <ClozeInteractivePreviewCard
                stimulus={q.stimulus}
                prompt={q.prompt}
                clozeBlanks={q.clozeBlanks}
                forceRtl={q.isRtl}
              />
            ) : q.type === 'matching' ? (
              <MatchingInteractivePreviewCard
                questionId={`saved-matching-preview-${q.id}`}
                stimulus={q.stimulus}
                prompt={q.prompt}
                matchingPairs={q.matchingPairs}
                forceRtl={q.isRtl}
              />
            ) : (
              <>
                {q.stimulus && (
                  <div className="rounded-lg bg-white border border-slate-200 p-3.5 w-full max-w-full overflow-hidden text-left break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Wacana / Stimulus
                    </div>
                    <MathText
                      text={q.stimulus}
                      className="block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                    />
                  </div>
                )}
                <div
                  className={`w-full max-w-full overflow-hidden break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${
                    q.isRtl ? 'text-right' : 'text-left'
                  }`}
                >
                  <MathText
                    text={q.prompt}
                    forceRtl={q.isRtl}
                    className={`block w-full max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${
                      q.isRtl ? 'text-right' : ''
                    }`}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {q.imageUrl ? (
          <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 p-3 space-y-2.5">
            <div className="relative inline-block rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs">
              {isVideoMedia(q.imageUrl) ? (
                <video
                  controls
                  src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                  className="max-h-48 max-w-xs rounded-lg object-contain bg-black/5"
                />
              ) : isAudioMedia(q.imageUrl) ? (
                <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-amber-600" />
                  <audio
                    controls
                    src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                    className="h-8 max-w-xs"
                  />
                </div>
              ) : (
                <img
                  src={q.imageUrl}
                  alt={`Lampiran Soal ${qIdx + 1}`}
                  className="max-h-48 rounded-lg object-contain"
                />
              )}
              <button
                type="button"
                title="Hapus media soal"
                aria-label={`Hapus media Soal ${qIdx + 1}`}
                onClick={async () => {
                  await onUpdateQuestion(q.id, { imageUrl: '' });
                  onFlashNotice(`Media pada Soal ${qIdx + 1} berhasil dihapus.`);
                }}
                className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-rose-600 hover:bg-rose-700 text-white shadow-md flex items-center justify-center cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onUpdateQuestion(q.id, { imageUrl: '' });
                  onFlashNotice(`Media pada Soal ${qIdx + 1} berhasil dihapus.`);
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Media</span>
              </button>
            </div>
          </div>
        ) : null}

        {q.type === 'true_false' ? (
          <div className="space-y-2.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Tabel Pernyataan Benar / Salah (Model AKM)
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextOpts = [...q.options, `Pernyataan ${q.options.length + 1}`];
                  const curKeys = Array.isArray(q.correctAnswer)
                    ? q.correctAnswer.map(Number)
                    : q.options.map(() => Number(q.correctAnswer) || 0);
                  void onUpdateQuestion(q.id, {
                    options: nextOpts,
                    correctAnswer: [...curKeys, 0],
                  });
                }}
                className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Pernyataan</span>
              </button>
            </div>

            <div className="space-y-2">
              {q.options.map((stmt, sIdx) => {
                const keyArr = Array.isArray(q.correctAnswer)
                  ? q.correctAnswer.map(Number)
                  : [Number(q.correctAnswer) || 0];
                const rowKey = keyArr[sIdx] ?? 0;

                return (
                  <div
                    key={sIdx}
                    className="flex flex-col sm:flex-row sm:items-start gap-2 bg-white p-2.5 rounded-xl border border-slate-200"
                  >
                    <span className="sm:mt-2.5 text-xs font-bold text-slate-400 w-6 text-center shrink-0 tabular-nums">
                      {sIdx + 1}.
                    </span>
                    <AutoResizeTextarea
                      rows={1}
                      minHeightPx={44}
                      value={stmt}
                      onFocus={(e) => {
                        activeInputRef.current = e.currentTarget;
                        onSetFocusedField({ kind: 'option', questionId: q.id, optIndex: sIdx });
                      }}
                      onChange={(e) => {
                        const nextOpts = [...q.options];
                        nextOpts[sIdx] = e.target.value;
                        void onUpdateQuestion(q.id, { options: nextOpts });
                      }}
                      className="min-w-0 flex-1 px-3 py-2.5 rounded-lg cbt-inset text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                    <div className="sm:mt-1 flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const nextKeys = q.options.map((_, i) =>
                            i === sIdx ? 0 : (keyArr[i] ?? 0)
                          );
                          void onUpdateQuestion(q.id, { correctAnswer: nextKeys });
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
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
                            i === sIdx ? 1 : (keyArr[i] ?? 0)
                          );
                          void onUpdateQuestion(q.id, { correctAnswer: nextKeys });
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          rowKey === 1
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        Salah
                      </button>
                      {q.options.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpts = q.options.filter((_, i) => i !== sIdx);
                            const nextKeys = q.options
                              .map((_, i) => keyArr[i] ?? 0)
                              .filter((_, i) => i !== sIdx);
                            void onUpdateQuestion(q.id, {
                              options: nextOpts,
                              correctAnswer: nextKeys,
                            });
                          }}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : q.type === 'matching' ? (
          <div className="space-y-2 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Pasangan Mencocokkan</span>
              <button
                type="button"
                onClick={() =>
                  void onUpdateQuestion(q.id, {
                    matchingPairs: [...(q.matchingPairs ?? []), { left: '', right: '' }],
                  })
                }
                className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Pasangan</span>
              </button>
            </div>
            {(q.matchingPairs ?? []).map((pair, pIdx) => (
              <div key={pIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <span className="sm:col-span-1 text-xs font-bold text-slate-400 text-center">
                  {pIdx + 1}.
                </span>
                <input
                  type="text"
                  value={pair.left}
                  onChange={(e) => {
                    const next = [...(q.matchingPairs ?? [])];
                    next[pIdx] = { ...pair, left: e.target.value };
                    void onUpdateQuestion(q.id, { matchingPairs: next });
                  }}
                  className="sm:col-span-5 px-3 py-1.5 rounded-lg cbt-inset text-xs"
                />
                <input
                  type="text"
                  value={pair.right}
                  onChange={(e) => {
                    const next = [...(q.matchingPairs ?? [])];
                    next[pIdx] = { ...pair, right: e.target.value };
                    void onUpdateQuestion(q.id, { matchingPairs: next });
                  }}
                  className="sm:col-span-5 px-3 py-1.5 rounded-lg bg-emerald-50/60 border border-emerald-200 text-xs"
                />
                <div className="sm:col-span-1 flex justify-end">
                  {(q.matchingPairs?.length ?? 0) > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateQuestion(q.id, {
                          matchingPairs: (q.matchingPairs ?? []).filter((_, i) => i !== pIdx),
                        })
                      }
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : q.type === 'ordering' ? (
          <div className="space-y-2 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Urutan Langkah Benar</span>
              <button
                type="button"
                onClick={() => {
                  const nextOpts = [...q.options, `Langkah ${q.options.length + 1}`];
                  void onUpdateQuestion(q.id, {
                    options: nextOpts,
                    correctAnswer: nextOpts.map((_, i) => i),
                  });
                }}
                className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Item</span>
              </button>
            </div>
            {q.options.map((step, sIdx) => (
              <div key={sIdx} className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold flex items-center justify-center shrink-0">
                  {sIdx + 1}
                </span>
                <input
                  type="text"
                  value={step}
                  onChange={(e) => {
                    const next = [...q.options];
                    next[sIdx] = e.target.value;
                    void onUpdateQuestion(q.id, { options: next });
                  }}
                  className="flex-1 px-3 py-1.5 rounded-lg cbt-inset text-xs"
                />
                {q.options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = q.options.filter((_, i) => i !== sIdx);
                      void onUpdateQuestion(q.id, {
                        options: next,
                        correctAnswer: next.map((_, i) => i),
                      });
                    }}
                    className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : q.type === 'cloze_select' ? (
          <div className="space-y-2.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Rumpang Dropdown (1), (2), dst.</span>
              <button
                type="button"
                onClick={() => {
                  const blanks = q.clozeBlanks ?? [];
                  const nextIdx = blanks.length > 0 ? Math.max(...blanks.map((b) => b.index)) + 1 : 1;
                  void onUpdateQuestion(q.id, {
                    clozeBlanks: [...blanks, { index: nextIdx, choices: ['', ''], correctIndex: 0 }],
                  });
                }}
                className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Rumpang</span>
              </button>
            </div>
            {(q.clozeBlanks ?? []).map((blank, bIdx) => (
              <div key={blank.index} className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-xs font-bold text-blue-700 font-mono">
                    Rumpang ({blank.index})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...(q.clozeBlanks ?? [])];
                      next[bIdx] = { ...blank, choices: [...blank.choices, ''] };
                      void onUpdateQuestion(q.id, { clozeBlanks: next });
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    + Opsi
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {blank.choices.map((ch, cIdx) => (
                    <div key={cIdx} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...(q.clozeBlanks ?? [])];
                          next[bIdx] = { ...blank, correctIndex: cIdx };
                          void onUpdateQuestion(q.id, { clozeBlanks: next });
                        }}
                        className={`w-6 h-6 rounded-full text-[10px] font-bold shrink-0 cursor-pointer ${
                          blank.correctIndex === cIdx
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 border border-slate-300 text-slate-500'
                        }`}
                      >
                        {blank.correctIndex === cIdx ? '✓' : cIdx + 1}
                      </button>
                      <input
                        type="text"
                        value={ch}
                        onChange={(e) => {
                          const next = [...(q.clozeBlanks ?? [])];
                          const chs = [...blank.choices];
                          chs[cIdx] = e.target.value;
                          next[bIdx] = { ...blank, choices: chs };
                          void onUpdateQuestion(q.id, { clozeBlanks: next });
                        }}
                        className="flex-1 px-2.5 py-1.5 rounded-lg cbt-inset text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : q.type === 'drag_drop_text' ? (
          <div className="space-y-2.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Kunci Kata Dropzone (1), (2), dst. &amp; Pengecoh
              </span>
              <button
                type="button"
                onClick={() => {
                  const cur = q.dragDropItems?.answers ?? [];
                  const nextIdx = cur.length > 0 ? Math.max(...cur.map((a) => a.index)) + 1 : 1;
                  void onUpdateQuestion(q.id, {
                    dragDropItems: {
                      answers: [...cur, { index: nextIdx, text: '' }],
                      distractors: q.dragDropItems?.distractors ?? [],
                    },
                  });
                }}
                className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Rumpang</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(q.dragDropItems?.answers ?? []).map((item, idx) => (
                <div key={item.index} className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-xs font-bold text-blue-700 font-mono shrink-0">
                    ({item.index})
                  </span>
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) => {
                      const nextAns = [...(q.dragDropItems?.answers ?? [])];
                      nextAns[idx] = { ...item, text: e.target.value };
                      void onUpdateQuestion(q.id, {
                        dragDropItems: {
                          answers: nextAns,
                          distractors: q.dragDropItems?.distractors ?? [],
                        },
                      });
                    }}
                    placeholder={`Kata kunci (${item.index})`}
                    className="flex-1 px-2.5 py-1.5 rounded-lg cbt-inset text-xs"
                  />
                </div>
              ))}
            </div>
            <input
              type="text"
              value={(q.dragDropItems?.distractors ?? []).join(', ')}
              onChange={(e) =>
                void onUpdateQuestion(q.id, {
                  dragDropItems: {
                    answers: q.dragDropItems?.answers ?? [],
                    distractors: e.target.value
                      .split(/[,;]+/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                })
              }
              placeholder="Kata pengecoh dipisah koma..."
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
            />
          </div>
        ) : q.type === 'numerical' ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Kunci Angka
              </label>
              <input
                type="number"
                step="any"
                value={q.numericalConfig?.answer ?? Number(q.correctAnswer || 0)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  void onUpdateQuestion(q.id, {
                    correctAnswer: String(val),
                    numericalConfig: {
                      answer: val,
                      tolerance: q.numericalConfig?.tolerance ?? 0,
                      unit: q.numericalConfig?.unit,
                    },
                  });
                }}
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Toleransi (±)
              </label>
              <input
                type="number"
                step="any"
                min={0}
                value={q.numericalConfig?.tolerance ?? 0}
                onChange={(e) =>
                  void onUpdateQuestion(q.id, {
                    numericalConfig: {
                      answer: q.numericalConfig?.answer ?? 0,
                      tolerance: Math.abs(Number(e.target.value) || 0),
                      unit: q.numericalConfig?.unit,
                    },
                  })
                }
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Satuan
              </label>
              <input
                type="text"
                value={q.numericalConfig?.unit ?? ''}
                onChange={(e) =>
                  void onUpdateQuestion(q.id, {
                    numericalConfig: {
                      answer: q.numericalConfig?.answer ?? 0,
                      tolerance: q.numericalConfig?.tolerance ?? 0,
                      unit: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
          </div>
        ) : q.type === 'description' ? (
          <div className="rounded-xl bg-blue-50/60 border border-blue-200 px-3.5 py-2 text-xs text-blue-800">
            Mode Deskripsi / Wacana Pengantar (Bobot 0, tanpa opsi jawaban).
          </div>
        ) : q.type === 'short_answer' || q.type === 'essay' ? (
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              {q.type === 'short_answer'
                ? 'Kunci Jawaban Singkat (Auto-grade)'
                : 'Rubrik / Referensi Jawaban Esai'}
            </label>
            <input
              type="text"
              value={typeof q.correctAnswer === 'string' ? q.correctAnswer : ''}
              onChange={(e) => void onUpdateQuestion(q.id, { correctAnswer: e.target.value })}
              placeholder={
                q.type === 'short_answer'
                  ? 'Tulis kunci jawaban singkat...'
                  : 'Kata kunci atau pedoman penskoran guru...'
              }
              className="w-full px-3.5 py-2 rounded-xl cbt-inset text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
        ) : (
          (q.type === 'multiple_choice' || q.type === 'multiple_select') && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {q.options.map((opt, oIdx) => {
                  const isMultiSelect = q.type === 'multiple_select';
                  const isKey = Array.isArray(q.correctAnswer)
                    ? q.correctAnswer.includes(oIdx)
                    : Number(q.correctAnswer) === oIdx;
                  const letter = String.fromCharCode(65 + oIdx);
                  const optImg = q.optionImages?.[oIdx] ?? '';

                  return (
                    <div key={oIdx} className="space-y-1.5">
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isMultiSelect) {
                              const cur = Array.isArray(q.correctAnswer) ? q.correctAnswer : [];
                              const next = cur.includes(oIdx)
                                ? cur.filter((x) => x !== oIdx)
                                : [...cur, oIdx].sort((a, b) => a - b);
                              void onUpdateQuestion(q.id, { correctAnswer: next });
                            } else {
                              void onUpdateQuestion(q.id, { correctAnswer: oIdx });
                            }
                          }}
                          title="Tandai sebagai kunci jawaban"
                          className={
                            isMultiSelect
                              ? `mt-1.5 w-7 h-7 rounded-md border-2 shrink-0 flex items-center justify-center cursor-pointer transition-all ${
                                  isKey
                                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                                    : 'bg-white border-slate-400 text-transparent hover:border-blue-500'
                                }`
                              : `mt-1 w-8 h-8 rounded-full text-xs font-bold shrink-0 flex items-center justify-center cursor-pointer ${
                                  isKey
                                    ? 'bg-[#2563EB] text-white'
                                    : 'bg-white border border-slate-300 text-slate-600'
                                }`
                          }
                        >
                          {isMultiSelect ? (
                            isKey ? (
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            ) : null
                          ) : (
                            letter
                          )}
                        </button>
                        <AutoResizeTextarea
                          rows={1}
                          minHeightPx={44}
                          value={opt}
                          onFocus={(e) => {
                            activeInputRef.current = e.currentTarget;
                            onSetFocusedField({ kind: 'option', questionId: q.id, optIndex: oIdx });
                          }}
                          onChange={(e) => {
                            const nextOpts = [...q.options];
                            nextOpts[oIdx] = e.target.value;
                            void onUpdateQuestion(q.id, { options: nextOpts });
                          }}
                          onPaste={(e) => {
                            if (
                              oIdx !== 0 ||
                              (q.type !== 'multiple_choice' && q.type !== 'multiple_select')
                            ) {
                              return;
                            }
                            const pasted = e.clipboardData.getData('text');
                            const split = parseSmartPastedOptions(pasted);
                            if (!split) return;
                            e.preventDefault();
                            const limited = isMultiSelect ? split : split.slice(0, 5);
                            const nextOpts =
                              limited.length >= q.options.length
                                ? limited
                                : q.options.map((old, i) => (i < limited.length ? limited[i] : old));
                            const nextImgs = q.optionImages
                              ? nextOpts.map((_, i) => q.optionImages?.[i] ?? '')
                              : undefined;
                            void onUpdateQuestion(q.id, {
                              options: nextOpts,
                              ...(nextImgs ? { optionImages: nextImgs } : {}),
                            });
                            onFlashNotice(`Smart Paste: ${limited.length} pilihan jawaban diperbarui.`);
                          }}
                          placeholder={
                            isMultiSelect
                              ? `Pernyataan ${oIdx + 1}...`
                              : `Pilihan ${letter}...`
                          }
                          className={`min-w-0 flex-1 px-3 py-2.5 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
                            isKey
                              ? 'bg-blue-50 border border-blue-400 text-slate-900 font-semibold'
                              : 'cbt-inset text-slate-700'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onSetFocusedField({
                              kind: 'option',
                              questionId: q.id,
                              optIndex: oIdx,
                            });
                            onOpenRadialMenu();
                          }}
                          title={
                            isMultiSelect
                              ? `Upload media/sisipan (Foto, Video, Audio, Link) Pernyataan ${oIdx + 1}`
                              : `Upload media/sisipan (Foto, Video, Audio, Link) Pilihan ${letter}`
                          }
                          className="mt-1 p-2 rounded-xl bg-white border border-slate-200 hover:bg-sky-50 hover:border-sky-300 text-slate-600 hover:text-sky-700 shrink-0 cursor-pointer transition-colors shadow-2xs group"
                        >
                          <Upload className="w-3.5 h-3.5 transition-transform group-hover:-translate-y-0.5" />
                        </button>
                        {isMultiSelect && q.options.length > 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextOpts = q.options.filter((_, i) => i !== oIdx);
                              const nextImgs = q.optionImages
                                ? q.optionImages.filter((_, i) => i !== oIdx)
                                : undefined;
                              const curKeys = Array.isArray(q.correctAnswer)
                                ? q.correctAnswer
                                : [];
                              const nextKeys = curKeys
                                .filter((x) => x !== oIdx)
                                .map((x) => (x > oIdx ? x - 1 : x));
                              void onUpdateQuestion(q.id, {
                                options: nextOpts,
                                correctAnswer: nextKeys,
                                ...(nextImgs ? { optionImages: nextImgs } : {}),
                              });
                            }}
                            title="Hapus opsi pernyataan"
                            className="mt-1 p-2 rounded-xl bg-white border border-slate-200 hover:bg-rose-50 hover:border-rose-200 text-slate-400 hover:text-rose-600 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {optImg && (
                        <div className="pl-10 flex flex-wrap items-center gap-2">
                          {isVideoMedia(optImg) ? (
                            <div className="relative rounded-lg border border-slate-200 bg-black/5 overflow-hidden p-1 shadow-2xs">
                              <video
                                controls
                                src={optimizeCloudinaryMediaUrl(optImg)}
                                className="h-20 max-w-[170px] rounded object-contain"
                              />
                            </div>
                          ) : isAudioMedia(optImg) ? (
                            <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 shadow-2xs flex items-center gap-2">
                              <Volume2 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <audio
                                controls
                                src={optimizeCloudinaryMediaUrl(optImg)}
                                className="h-7 max-w-[190px]"
                              />
                            </div>
                          ) : (
                            <img
                              src={optImg}
                              alt={
                                isMultiSelect
                                  ? `Media Pernyataan ${oIdx + 1}`
                                  : `Media Pilihan ${letter}`
                              }
                              className="h-14 max-w-[130px] object-contain rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs"
                            />
                          )}
                          <button
                            type="button"
                            title={
                              isMultiSelect
                                ? `Hapus media Pernyataan ${oIdx + 1}`
                                : `Hapus media Pilihan ${letter}`
                            }
                            onClick={async () => {
                              const nextImgs = q.options.map(
                                (_, i) => q.optionImages?.[i] ?? ''
                              );
                              nextImgs[oIdx] = '';
                              const hasAnyOptImg = nextImgs.some((img) => Boolean(img && img.trim()));
                              await onUpdateQuestion(q.id, {
                                optionImages: hasAnyOptImg ? nextImgs : [],
                              });
                              onFlashNotice(
                                isMultiSelect
                                  ? `Media Pernyataan ${oIdx + 1} berhasil dihapus.`
                                  : `Media Pilihan ${letter} berhasil dihapus.`
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Hapus Media</span>
                          </button>
                        </div>
                      )}

                      {showPreview && (opt.includes('$') || containsRichHtmlTags(opt)) && (
                        <div className="pl-10 text-xs text-slate-700 max-w-full overflow-hidden break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
                          <MathText
                            text={opt}
                            className="block max-w-full break-words [overflow-wrap:anywhere] whitespace-pre-wrap"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {q.type === 'multiple_select' ? (
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpts = [...q.options, ''];
                      const nextImgs = q.optionImages ? [...q.optionImages, ''] : undefined;
                      void onUpdateQuestion(q.id, {
                        options: nextOpts,
                        ...(nextImgs ? { optionImages: nextImgs } : {}),
                      });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-semibold text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Opsi Pernyataan</span>
                  </button>
                ) : (
                  q.options.length < 5 && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextOpts = [...q.options, ''];
                        const nextImgs = q.optionImages ? [...q.optionImages, ''] : undefined;
                        void onUpdateQuestion(q.id, {
                          options: nextOpts,
                          ...(nextImgs ? { optionImages: nextImgs } : {}),
                        });
                      }}
                      className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      + Tambah Opsi {String.fromCharCode(65 + q.options.length)}
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => onOpenSavedQuestionLivePreview(q, qIdx)}
                  title={`Buka Pratinjau Tampilan Soal Asli (Otomatis ${
                    activeExamDefaultLayoutMode === 'tka' ? 'Mode TKA' : 'Mode Standar'
                  })`}
                  className="px-3.5 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/90 text-xs font-semibold text-indigo-700 inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Preview Soal Asli</span>
                </button>
              </div>
            </div>
          )
        )}

        <div className="pt-2 border-t border-slate-200/70 space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Pembahasan / Catatan Jawaban Guru
              </label>
              <input
                type="text"
                value={q.explanation ?? ''}
                onChange={(e) =>
                  void onUpdateQuestion(q.id, { explanation: e.target.value })
                }
                placeholder="Pembahasan soal (opsional, tampil setelah ujian selesai)"
                className="w-full px-3 py-2 rounded-xl cbt-inset text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Topik / Kompetensi
              </label>
              <input
                type="text"
                value={q.topic ?? ''}
                onChange={(e) =>
                  void onUpdateQuestion(q.id, { topic: e.target.value })
                }
                placeholder="Topik soal"
                className="w-full px-3 py-2 rounded-xl cbt-inset text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Topik: {q.topic || 'Umum'}</span>
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                isCurrentlySaving ? 'text-amber-600' : 'text-emerald-700'
              }`}
            >
              <Save className={`w-3 h-3 ${isCurrentlySaving ? 'animate-spin' : ''}`} />
              {isCurrentlySaving
                ? 'Menyimpan...'
                : '✓ Tersinkron ke Kelola Ujian & Cloud'}
            </span>
          </div>
        </div>
      </div>
    );
  },
  (prev, next) =>
    prev.q === next.q &&
    prev.qIdx === next.qIdx &&
    prev.totalQuestions === next.totalQuestions &&
    prev.selectionMode === next.selectionMode &&
    prev.isSelectedForDelete === next.isSelectedForDelete &&
    prev.isStimulusExpanded === next.isStimulusExpanded &&
    prev.showPreview === next.showPreview &&
    prev.isCurrentlySaving === next.isCurrentlySaving &&
    prev.activeExamDefaultLayoutMode === next.activeExamDefaultLayoutMode
);

