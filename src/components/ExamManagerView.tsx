import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  Camera,
  Check,
  CheckSquare,
  ChevronRight,
  ClipboardList,
  Columns2,
  Copy,
  Database,
  Edit3,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  KeyRound,
  LayoutGrid,
  Link2,
  LockKeyhole,
  Monitor,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  SquarePen,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AuthSession,
  CbtDatabase,
  Exam,
  ExamCategory,
  ExamLayoutMode,
  ExamStatus,
  RemedialTargetMode,
  SchoolSettings,
} from '../types';
import {
  canManageExam,
  hasSuperAdminPrivileges,
  resolveSessionTeacher,
} from '../utils/accessControl';
import {
  DEFAULT_SMP_SUBJECTS,
  EXAM_CATEGORIES,
  cleanSubjectDisplayName,
  collectUniqueSubjects,
  detectExamCategory,
  getExamCategoryLabel,
  isDefaultSmpSubject,
  isNonSubjectRoleLabel,
  normalizeSubjectKey,
  readLocalCustomSubjects,
  saveLocalCustomSubjects,
  splitTeacherSubjects,
} from '../utils/examCategories';
import {
  ALL_CLASSES_TARGET_TOKEN,
  DEFAULT_ENTRY_PIN,
  DEFAULT_EXIT_APK_PIN,
  DEFAULT_PROCTOR_PIN,
  fromDateTimeLocalInput,
  generateSixCharToken,
  getCombinedExamTargets,
  getExamScheduleStatus,
  isExplicitAllClassesTarget,
  normalizeExamToken,
  resolveClassIdsFromTargets,
  resolveExamSecurityPins,
  resolveUniversalExitApkPin,
  syncExitPinToAndroidBridge,
  toDateTimeLocalInput,
} from '../utils/examProtector';
import {
  formatIndonesianDateTime,
  formatQuestionTypeLabel,
  stripHtmlToText,
} from '../utils/mathAndText';
import {
  getCategoriesForSubject,
  mergeQuestionCategoriesMaps,
  normalizeQuestionCategoryKey,
  readLocalQuestionCategoriesMap,
  resolveQuestionCategory,
} from '../utils/questionCategories';
import { useSubjectBanners } from '../hooks/useSubjectBanners';
import { ExamProtectorPanel, QrCodeTokenModal } from './ExamProtectorPanel';
import {
  SubjectBannerHeaderControls,
  SubjectBannerUploaderHost,
  SubjectFolderCard,
} from './SubjectFolderCard';

interface ExamManagerViewProps {
  db: CbtDatabase;
  session?: AuthSession;
  activeCategoryFilter?: ExamCategory | null;
  prefillCreateDateKey?: string | null;
  prefillEditExamId?: string | null;
  onConsumePrefill?: () => void;
  onClearCategoryFilter?: () => void;
  onOpenResults?: () => void;
  onCreateExam: (exam: Omit<Exam, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateExam: (id: string, patch: Partial<Exam>) => Promise<void>;
  onUpdateSettings?: (patch: Partial<SchoolSettings>) => Promise<void>;
  onDeleteExam: (id: string) => Promise<void>;
  onOpenBuilderForExam: (examId: string) => void;
  onPreviewExam: (exam: Exam) => void;
}

export const ExamManagerView: React.FC<ExamManagerViewProps> = ({
  db,
  session,
  activeCategoryFilter = null,
  prefillCreateDateKey = null,
  prefillEditExamId = null,
  onConsumePrefill,
  onClearCategoryFilter,
  onOpenResults,
  onCreateExam,
  onUpdateExam,
  onUpdateSettings,
  onDeleteExam,
  onOpenBuilderForExam,
  onPreviewExam,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [copiedExamId, setCopiedExamId] = useState<string | null>(null);
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);
  const [qrModalExamId, setQrModalExamId] = useState<string | null>(null);
  const [bankPickerExamId, setBankPickerExamId] = useState<string | null>(null);
  const [bankPickerSubject, setBankPickerSubject] = useState<string>('ALL');
  const [bankPickerCategory, setBankPickerCategory] = useState<string>('ALL');
  const [bankPickerShowAllCategories, setBankPickerShowAllCategories] = useState<boolean>(true);
  const [bankPickerType, setBankPickerType] = useState<string>('ALL');
  const [bankPickerSearch, setBankPickerSearch] = useState<string>('');
  const [bankPickerSelectedIds, setBankPickerSelectedIds] = useState<string[]>([]);
  const [bankPickerSaving, setBankPickerSaving] = useState<boolean>(false);
  const [bankPickerToast, setBankPickerToast] = useState<string>('');
  const copyTimeoutRef = useRef<number | null>(null);
  const tokenCopyTimeoutRef = useRef<number | null>(null);

  const bankPickerExam = useMemo(
    () => (bankPickerExamId ? db.exams.find((e) => e.id === bankPickerExamId) ?? null : null),
    [bankPickerExamId, db.exams]
  );

  const questionCategoriesMap = useMemo(
    () =>
      mergeQuestionCategoriesMaps(
        readLocalQuestionCategoriesMap(),
        db.settings.questionCategoriesBySubject
      ),
    [db.settings.questionCategoriesBySubject]
  );

  const bankQuestionsPool = useMemo(
    () => db.questions.filter((q) => q.inBank !== false),
    [db.questions]
  );

  const bankPickerSubjects = useMemo(
    () =>
      collectUniqueSubjects([
        ...DEFAULT_SMP_SUBJECTS,
        ...(db.settings.customSubjects ?? []),
        ...readLocalCustomSubjects(),
        ...bankQuestionsPool.map((q) => q.subject),
        ...db.exams.map((ex) => ex.subject),
      ]),
    [bankQuestionsPool, db.exams, db.settings.customSubjects]
  );

  const bankPickerCategoryOptions = useMemo(() => {
    const subjectPool =
      bankPickerSubject === 'ALL'
        ? bankQuestionsPool
        : bankQuestionsPool.filter(
            (q) => normalizeSubjectKey(q.subject) === normalizeSubjectKey(bankPickerSubject)
          );
    const counts = new Map<string, number>();
    for (const q of subjectPool) {
      const key = normalizeQuestionCategoryKey(resolveQuestionCategory(q));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const baseList =
      bankPickerSubject === 'ALL'
        ? Array.from(new Set(subjectPool.map((q) => resolveQuestionCategory(q))))
        : getCategoriesForSubject(bankPickerSubject, bankQuestionsPool, questionCategoriesMap);
    return baseList.map((name) => ({
      name,
      key: normalizeQuestionCategoryKey(name),
      count: counts.get(normalizeQuestionCategoryKey(name)) ?? 0,
    }));
  }, [bankPickerSubject, bankQuestionsPool, questionCategoriesMap]);

  const bankPickerFilteredQuestions = useMemo(() => {
    const subjKey = bankPickerSubject !== 'ALL' ? normalizeSubjectKey(bankPickerSubject) : '';
    const catKey =
      !bankPickerShowAllCategories && bankPickerCategory !== 'ALL'
        ? normalizeQuestionCategoryKey(bankPickerCategory)
        : '';
    const kw = bankPickerSearch.trim().toLowerCase();

    return bankQuestionsPool.filter((q) => {
      if (subjKey && normalizeSubjectKey(q.subject) !== subjKey) return false;
      if (catKey && normalizeQuestionCategoryKey(resolveQuestionCategory(q)) !== catKey) {
        return false;
      }
      if (bankPickerType !== 'ALL' && q.type !== bankPickerType) return false;
      if (
        kw &&
        !stripHtmlToText(q.prompt).toLowerCase().includes(kw) &&
        !stripHtmlToText(q.stimulus ?? '').toLowerCase().includes(kw) &&
        !q.topic.toLowerCase().includes(kw) &&
        !resolveQuestionCategory(q).toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [
    bankQuestionsPool,
    bankPickerSubject,
    bankPickerShowAllCategories,
    bankPickerCategory,
    bankPickerType,
    bankPickerSearch,
  ]);

  const openBankPickerModal = useCallback((exam: Exam) => {
    setBankPickerExamId(exam.id);
    setBankPickerSubject(exam.subject?.trim() || 'ALL');
    setBankPickerCategory('ALL');
    setBankPickerShowAllCategories(true);
    setBankPickerType('ALL');
    setBankPickerSearch('');
    setBankPickerSelectedIds([]);
  }, []);

  const handleConfirmAttachFromBank = async () => {
    if (!bankPickerExam || bankPickerSelectedIds.length === 0 || bankPickerSaving) return;
    setBankPickerSaving(true);
    try {
      const existingSet = new Set(bankPickerExam.questionIds);
      const addedCount = bankPickerSelectedIds.filter((id) => !existingSet.has(id)).length;
      const merged = Array.from(new Set([...bankPickerExam.questionIds, ...bankPickerSelectedIds]));
      await onUpdateExam(bankPickerExam.id, { questionIds: merged });
      setBankPickerToast(
        `${addedCount > 0 ? addedCount : bankPickerSelectedIds.length} soal dari Bank Soal berhasil ditambahkan ke "${bankPickerExam.title}".`
      );
      setTimeout(() => setBankPickerToast(''), 4000);
      setBankPickerExamId(null);
      setBankPickerSelectedIds([]);
    } finally {
      setBankPickerSaving(false);
    }
  };

  const matchedTeacher = useMemo(
    () => resolveSessionTeacher(session, db.teachers),
    [session, db.teachers]
  );
  const isSuperAdmin = useMemo(
    () => hasSuperAdminPrivileges(session, db.teachers),
    [session, db.teachers]
  );
  const isTeacherScoped = Boolean(session && !isSuperAdmin);

  const canManageThisExam = useCallback(
    (ex: Exam) => {
      if (!session) return true;
      return canManageExam(ex, session, db.teachers);
    },
    [session, db.teachers]
  );

  const activeCategoryMeta = useMemo(
    () =>
      activeCategoryFilter
        ? EXAM_CATEGORIES.find((c) => c.id === activeCategoryFilter) ?? null
        : null,
    [activeCategoryFilter]
  );

  // Tampilkan seluruh ujian terdaftar untuk semua guru (ujian milik Admin/guru lain tetap tampil dengan mode Uji Coba Saja)
  const teacherScopedExams = useMemo(() => db.exams, [db.exams]);

  const visibleExams = useMemo(() => {
    if (!activeCategoryFilter) return teacherScopedExams;
    return teacherScopedExams.filter((ex) => detectExamCategory(ex) === activeCategoryFilter);
  }, [teacherScopedExams, activeCategoryFilter]);

  const [viewMode, setViewMode] = useState<'folders' | 'all'>('folders');
  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(null);
  const [customSubjects, setCustomSubjects] = useState<string[]>(() =>
    collectUniqueSubjects([
      ...(db.settings.customSubjects ?? []),
      ...readLocalCustomSubjects(),
    ])
  );
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderModalError, setFolderModalError] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);
  const [deletingFolderKey, setDeletingFolderKey] = useState<string | null>(null);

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

  useEffect(() => {
    if (Array.isArray(db.settings.customSubjects)) {
      const cleaned = collectUniqueSubjects(db.settings.customSubjects);
      setCustomSubjects(cleaned);
      saveLocalCustomSubjects(cleaned);
    }
  }, [db.settings.customSubjects]);

  useEffect(() => {
    setSelectedFolderKey(null);
    setViewMode('folders');
  }, [activeCategoryFilter]);

  const customSubjectKeys = useMemo(
    () => new Set(customSubjects.map((sub) => normalizeSubjectKey(sub))),
    [customSubjects]
  );

  const subjectFolders = useMemo(() => {
    const teacherSubjects = db.teachers.flatMap((t) => splitTeacherSubjects(t.subject));

    // Daftar standar SMP (termasuk Sirah Nabawiyah) selalu tampil di semua kategori ujian (termasuk Remedial Test)
    const uniqueNames = collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...customSubjects,
      ...visibleExams.map((ex) => ex.subject),
      ...teacherSubjects,
    ]);

    return uniqueNames.map((name) => {
      const key = normalizeSubjectKey(name);
      const exams = visibleExams.filter((ex) => normalizeSubjectKey(ex.subject) === key);
      const totalQuestions = exams.reduce((sum, ex) => sum + ex.questionIds.length, 0);
      const activeCount = exams.filter((ex) => ex.status === 'active').length;
      const isManual = customSubjectKeys.has(key) && !isDefaultSmpSubject(name);
      return {
        key,
        name,
        exams,
        examCount: exams.length,
        activeCount,
        totalQuestions,
        isManual,
        canDelete: isManual && exams.length === 0,
      };
    });
  }, [
    visibleExams,
    db.teachers,
    activeCategoryFilter,
    customSubjects,
    customSubjectKeys,
  ]);

  const handleCreateCustomFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanSubjectDisplayName(newFolderName);
    if (!cleaned) {
      setFolderModalError('Nama mata pelajaran wajib diisi.');
      return;
    }
    if (isNonSubjectRoleLabel(cleaned)) {
      setFolderModalError(
        'Nama tersebut termasuk jabatan/peran staf, bukan nama mata pelajaran akademik.'
      );
      return;
    }
    const newKey = normalizeSubjectKey(cleaned);
    const alreadyExists = subjectFolders.some((f) => f.key === newKey);
    if (alreadyExists) {
      setFolderModalError(`Folder mata pelajaran "${cleaned}" sudah tersedia.`);
      return;
    }

    setSavingFolder(true);
    setFolderModalError('');
    try {
      const nextCustom = collectUniqueSubjects([...customSubjects, cleaned]);
      setCustomSubjects(nextCustom);
      saveLocalCustomSubjects(nextCustom);
      if (onUpdateSettings) {
        await onUpdateSettings({ customSubjects: nextCustom });
      }
      setNewFolderName('');
      setFolderModalOpen(false);
    } catch (err) {
      setFolderModalError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan folder mata pelajaran baru.'
      );
    } finally {
      setSavingFolder(false);
    }
  };

  const handleDeleteCustomFolder = async (folderName: string) => {
    const key = normalizeSubjectKey(folderName);
    if (deletingFolderKey === key) return;
    setDeletingFolderKey(key);
    try {
      const nextCustom = customSubjects.filter(
        (sub) => normalizeSubjectKey(sub) !== key
      );
      setCustomSubjects(nextCustom);
      saveLocalCustomSubjects(nextCustom);
      if (selectedFolderKey === key) {
        setSelectedFolderKey(null);
      }
      if (onUpdateSettings) {
        await onUpdateSettings({ customSubjects: nextCustom });
      }
    } finally {
      setDeletingFolderKey(null);
    }
  };

  const activeFolder = useMemo(
    () =>
      selectedFolderKey
        ? subjectFolders.find((f) => f.key === selectedFolderKey) ?? null
        : null,
    [subjectFolders, selectedFolderKey]
  );

  const displayedExams = useMemo(() => {
    if (viewMode === 'folders' && activeFolder) {
      return activeFolder.exams;
    }
    return visibleExams;
  }, [viewMode, activeFolder, visibleExams]);

  const scopedDb = useMemo(
    () => ({ ...db, exams: displayedExams }),
    [db, displayedExams]
  );

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      if (tokenCopyTimeoutRef.current !== null) {
        window.clearTimeout(tokenCopyTimeoutRef.current);
      }
    };
  }, []);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [examCategory, setExamCategory] = useState<ExamCategory | ''>('');
  const [description, setDescription] = useState('');
  const [durationInput, setDurationInput] = useState('60');
  const [kkmInput, setKkmInput] = useState(String(db.settings.defaultKkm ?? 75));
  const [useToken, setUseToken] = useState(true);
  const [token, setToken] = useState(generateSixCharToken());
  const [startDateInput, setStartDateInput] = useState('');
  const [endDateInput, setEndDateInput] = useState('');
  const universalExitApkPin = resolveUniversalExitApkPin(db.settings);
  const [entryPin, setEntryPin] = useState(db.settings.defaultEntryPin || DEFAULT_ENTRY_PIN);
  const [proctorPin, setProctorPin] = useState(db.settings.defaultProctorPin || DEFAULT_PROCTOR_PIN);
  const [exitApkPin, setExitApkPin] = useState(universalExitApkPin);
  const [maxTabSwitchesInput, setMaxTabSwitchesInput] = useState('3');
  const [maxAttemptsInput, setMaxAttemptsInput] = useState('1');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [showResultToStudent, setShowResultToStudent] = useState(true);
  const [showReviewAfterSubmit, setShowReviewAfterSubmit] = useState(true);
  const [enableAiProctoring, setEnableAiProctoring] = useState(false);
  const [targetAllClasses, setTargetAllClasses] = useState(false);
  const [targetClassIds, setTargetClassIds] = useState<string[]>([]);
  const [targetClassError, setTargetClassError] = useState('');
  const [remedialTargetMode, setRemedialTargetMode] = useState<RemedialTargetMode>('all_class');
  const [remedialSourceExamId, setRemedialSourceExamId] = useState<string>('');
  const [allowedStudentIds, setAllowedStudentIds] = useState<string[]>([]);
  const [layoutMode, setLayoutMode] = useState<ExamLayoutMode>('standard');
  const [status, setStatus] = useState<ExamStatus>('active');

  const isRemedialForm =
    examCategory === 'remedial_test' ||
    (examCategory === '' && /\b(remedial|remidi|perbaikan)\b/i.test(title));

  // Daftar ujian referensi untuk deteksi siswa di bawah KKM
  const referenceExamOptions = useMemo(
    () =>
      teacherScopedExams.filter(
        (ex) => ex.id !== editingExam?.id && detectExamCategory(ex) !== 'remedial_test'
      ),
    [teacherScopedExams, editingExam?.id]
  );

  // Hitung siswa di bawah KKM berdasarkan ujian referensi & kelas target
  const belowKkmCandidates = useMemo(() => {
    if (!remedialSourceExamId) return [];
    const sourceExam = db.exams.find((ex) => ex.id === remedialSourceExamId);
    if (!sourceExam) return [];
    const threshold = Number(sourceExam.kkm) || 75;

    // Ambil nilai terbaik tiap siswa pada ujian referensi
    const bestScoreByStudent = new Map<string, { score: number; passed: boolean }>();
    for (const res of db.results) {
      if (res.examId !== remedialSourceExamId) continue;
      const existing = bestScoreByStudent.get(res.studentId);
      const scoreNum = Number(res.score) || 0;
      if (!existing || scoreNum > existing.score) {
        bestScoreByStudent.set(res.studentId, {
          score: scoreNum,
          passed: Boolean(res.passed) && scoreNum >= threshold,
        });
      }
    }

    const targetClassSet = new Set(targetClassIds);
    const list: Array<{
      studentId: string;
      name: string;
      nisn: string;
      className: string;
      score: number;
    }> = [];

    for (const [sid, info] of bestScoreByStudent.entries()) {
      if (info.score >= threshold && info.passed) continue;
      const stu = db.students.find((s) => s.id === sid);
      if (!targetAllClasses && stu && targetClassSet.size > 0 && !targetClassSet.has(stu.classId)) {
        continue;
      }
      const fallbackResult = db.results.find(
        (r) => r.examId === remedialSourceExamId && r.studentId === sid
      );
      list.push({
        studentId: sid,
        name: stu?.name || fallbackResult?.studentName || 'Siswa',
        nisn: stu?.nisn || fallbackResult?.studentNisn || '-',
        className: stu?.className || fallbackResult?.className || '-',
        score: info.score,
      });
    }

    return list.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
  }, [db.exams, db.results, db.students, remedialSourceExamId, targetAllClasses, targetClassIds]);

  const openCreateModal = useCallback(
    (prefillDateKey?: string, prefillSubject?: string) => {
      setEditingExam(null);
      setTitle('');
      const initialSubject =
        prefillSubject ??
        (activeFolder ? activeFolder.name : '') ??
        '';
      setSubject(
        initialSubject ||
          (isTeacherScoped && matchedTeacher?.subject ? matchedTeacher.subject : '')
      );
      setExamCategory(activeCategoryFilter ?? '');
      setDescription('');
      setDurationInput('60');
      setKkmInput(String(db.settings.defaultKkm ?? 75));
      setUseToken(true);
      setToken(generateSixCharToken());
      if (prefillDateKey && /^\d{4}-\d{2}-\d{2}$/.test(prefillDateKey)) {
        setStartDateInput(`${prefillDateKey}T07:30`);
        setEndDateInput(`${prefillDateKey}T09:30`);
      } else {
        setStartDateInput('');
        setEndDateInput('');
      }
      setEntryPin(db.settings.defaultEntryPin || DEFAULT_ENTRY_PIN);
      setProctorPin(db.settings.defaultProctorPin || DEFAULT_PROCTOR_PIN);
      setExitApkPin(universalExitApkPin);
      setMaxTabSwitchesInput('3');
      setMaxAttemptsInput('1');
      setShuffleQuestions(true);
      setShuffleOptions(true);
      setShowResultToStudent(true);
      setShowReviewAfterSubmit(true);
      setEnableAiProctoring(false);
      setTargetAllClasses(false);
      setTargetClassIds([]);
      setTargetClassError('');
      setRemedialTargetMode('all_class');
      setRemedialSourceExamId('');
      setAllowedStudentIds([]);
      setLayoutMode('standard');
      setStatus('active');
      setModalOpen(true);
    },
    [
      activeCategoryFilter,
      activeFolder,
      db.settings,
      isTeacherScoped,
      matchedTeacher,
      universalExitApkPin,
    ]
  );

  const openEditModal = useCallback(
    (ex: Exam) => {
      if (!canManageThisExam(ex)) return;
      const resolvedPins = resolveExamSecurityPins(ex, db.settings);
      const resolvedReview =
        ex.showReviewAfterSubmit !== undefined
          ? Boolean(ex.showReviewAfterSubmit)
          : ex.showExplanation !== undefined
            ? Boolean(ex.showExplanation)
            : true;
      const combinedTargets = getCombinedExamTargets(ex);
      const isAllTargets = isExplicitAllClassesTarget(combinedTargets);
      setEditingExam(ex);
      setTitle(ex.title);
      setSubject(ex.subject);
      setExamCategory(ex.examCategory ?? '');
      setDescription(ex.description);
      setDurationInput(String(ex.durationMinutes ?? 60));
      setKkmInput(String(ex.kkm ?? db.settings.defaultKkm ?? 75));
      setUseToken(Boolean(ex.useToken));
      setToken(normalizeExamToken(ex.token));
      setStartDateInput(toDateTimeLocalInput(ex.startDate));
      setEndDateInput(toDateTimeLocalInput(ex.endDate));
      setEntryPin(resolvedPins.entryPin);
      setProctorPin(resolvedPins.proctorPin);
      setExitApkPin(universalExitApkPin);
      setMaxTabSwitchesInput(String(ex.maxTabSwitches ?? 3));
      setMaxAttemptsInput(String(Math.max(1, Math.floor(Number(ex.maxAttempts ?? 1) || 1))));
      setShuffleQuestions(ex.shuffleQuestions);
      setShuffleOptions(ex.shuffleOptions);
      setShowResultToStudent(ex.showResultToStudent);
      setShowReviewAfterSubmit(resolvedReview);
      setEnableAiProctoring(Boolean(ex.enableAiProctoring));
      setTargetAllClasses(isAllTargets);
      setTargetClassIds(
        isAllTargets ? [] : resolveClassIdsFromTargets(combinedTargets, db.classes)
      );
      setTargetClassError('');
      setRemedialTargetMode(ex.remedialTargetMode ?? 'all_class');
      setRemedialSourceExamId(ex.remedialSourceExamId ?? '');
      setAllowedStudentIds(Array.isArray(ex.allowedStudentIds) ? ex.allowedStudentIds : []);
      setLayoutMode(ex.layoutMode === 'tka' ? 'tka' : 'standard');
      setStatus(ex.status);
      setModalOpen(true);
    },
    [canManageThisExam, db.classes, db.settings, universalExitApkPin]
  );

  // Buka modal otomatis jika dipicu dari halaman Kalender Jadwal Ujian Admin/Guru
  useEffect(() => {
    if (prefillEditExamId) {
      const target = db.exams.find((e) => e.id === prefillEditExamId);
      if (target && canManageThisExam(target)) {
        openEditModal(target);
      }
      onConsumePrefill?.();
      return;
    }
    if (prefillCreateDateKey) {
      openCreateModal(prefillCreateDateKey);
      onConsumePrefill?.();
    }
  }, [
    db.exams,
    onConsumePrefill,
    openCreateModal,
    openEditModal,
    prefillCreateDateKey,
    prefillEditExamId,
  ]);

  const handleSelectRemedialSource = (sourceId: string) => {
    setRemedialSourceExamId(sourceId);
    if (!sourceId) {
      setAllowedStudentIds([]);
      return;
    }
    const sourceExam = db.exams.find((ex) => ex.id === sourceId);
    if (!sourceExam) return;
    const threshold = Number(sourceExam.kkm) || 75;
    const bestScoreByStudent = new Map<string, { score: number; passed: boolean }>();
    for (const res of db.results) {
      if (res.examId !== sourceId) continue;
      const existing = bestScoreByStudent.get(res.studentId);
      const scoreNum = Number(res.score) || 0;
      if (!existing || scoreNum > existing.score) {
        bestScoreByStudent.set(res.studentId, {
          score: scoreNum,
          passed: Boolean(res.passed) && scoreNum >= threshold,
        });
      }
    }
    const targetClassSet = new Set(targetClassIds);
    const autoIds: string[] = [];
    for (const [sid, info] of bestScoreByStudent.entries()) {
      if (info.score >= threshold && info.passed) continue;
      const stu = db.students.find((s) => s.id === sid);
      if (!targetAllClasses && stu && targetClassSet.size > 0 && !targetClassSet.has(stu.classId)) continue;
      autoIds.push(sid);
    }
    setAllowedStudentIds(autoIds);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !subject.trim()) return;
    if (!targetAllClasses && targetClassIds.length === 0) {
      setTargetClassError('Pilih minimal 1 kelas peserta atau centang opsi "Semua Kelas".');
      return;
    }
    setTargetClassError('');

    const effectiveTargetClassIds = targetAllClasses
      ? [ALL_CLASSES_TARGET_TOKEN]
      : targetClassIds;
    const effectiveTargetClasses = targetAllClasses
      ? [ALL_CLASSES_TARGET_TOKEN]
      : targetClassIds
          .map((id) => db.classes.find((c) => c.id === id)?.name?.trim() || id)
          .filter(Boolean);

    const cleanToken = normalizeExamToken(token);
    const cleanEntryPin = entryPin.trim() || DEFAULT_ENTRY_PIN;
    const cleanProctorPin = proctorPin.trim() || DEFAULT_PROCTOR_PIN;
    const cleanExitApkPin = exitApkPin.trim() || DEFAULT_EXIT_APK_PIN;

    const parsedDurationRaw = parseInt(durationInput.trim(), 10);
    const cleanDuration = Number.isNaN(parsedDurationRaw)
      ? 60
      : Math.max(5, Math.min(600, parsedDurationRaw));

    const parsedKkmRaw = parseInt(kkmInput.trim(), 10);
    const cleanKkm = Number.isNaN(parsedKkmRaw)
      ? db.settings.defaultKkm ?? 75
      : Math.max(0, Math.min(100, parsedKkmRaw));

    const parsedMaxTabRaw = parseInt(maxTabSwitchesInput.trim(), 10);
    const cleanMaxTabSwitches = Number.isNaN(parsedMaxTabRaw)
      ? 3
      : Math.max(1, Math.min(20, parsedMaxTabRaw));

    const parsedMaxAttemptsRaw = parseInt(maxAttemptsInput.trim(), 10);
    const cleanMaxAttempts = Number.isNaN(parsedMaxAttemptsRaw)
      ? 1
      : Math.max(1, Math.min(99, parsedMaxAttemptsRaw));

    const effectiveRemedialMode: RemedialTargetMode | undefined = isRemedialForm
      ? remedialTargetMode
      : undefined;
    const effectiveRemedialSourceId =
      effectiveRemedialMode === 'below_kkm' && remedialSourceExamId
        ? remedialSourceExamId
        : undefined;
    const effectiveAllowedStudentIds =
      effectiveRemedialMode === 'below_kkm' ? allowedStudentIds : undefined;

    const latestEditingExam = editingExam
      ? db.exams.find((item) => item.id === editingExam.id) ?? editingExam
      : null;

    const payload: Omit<Exam, 'id' | 'createdAt'> = {
      title: title.trim(),
      subject: subject.trim(),
      examCategory: examCategory || undefined,
      category: examCategory || undefined,
      remedialTargetMode: effectiveRemedialMode,
      remedialSourceExamId: effectiveRemedialSourceId,
      allowedStudentIds: effectiveAllowedStudentIds,
      createdByTeacherId: latestEditingExam?.createdByTeacherId ?? matchedTeacher?.id,
      createdByName: latestEditingExam?.createdByName ?? matchedTeacher?.name ?? session?.name,
      description: description.trim(),
      targetClassIds: effectiveTargetClassIds,
      targetClasses: effectiveTargetClasses,
      durationMinutes: cleanDuration,
      kkm: cleanKkm,
      token: cleanToken,
      useToken: Boolean(useToken),
      startDate: fromDateTimeLocalInput(startDateInput),
      endDate: fromDateTimeLocalInput(endDateInput),
      entryPin: cleanEntryPin,
      proctorPin: cleanProctorPin,
      exitApkPin: cleanExitApkPin,
      shuffleQuestions,
      shuffleOptions,
      maxTabSwitches: cleanMaxTabSwitches,
      maxAttempts: cleanMaxAttempts,
      showResultToStudent,
      showExplanation: showReviewAfterSubmit,
      showReviewAfterSubmit,
      enableAiProctoring,
      layoutMode,
      status,
      questionIds: latestEditingExam ? latestEditingExam.questionIds : [],
      ...(latestEditingExam?.questions ? { questions: latestEditingExam.questions } : {}),
    };

    if (latestEditingExam) {
      if (!canManageThisExam(latestEditingExam)) return;
      await onUpdateExam(latestEditingExam.id, payload);
    } else {
      await onCreateExam(payload);
    }
    // Otomatis samakan PIN Keluar APK Universal ke app_settings, seluruh baris ujian Supabase, state lokal & APK Exambro
    if (onUpdateSettings) {
      await onUpdateSettings({ defaultExitApkPin: cleanExitApkPin });
    }
    syncExitPinToAndroidBridge(cleanExitApkPin, {
      examId: editingExam?.id,
      token: cleanToken,
    });
    setModalOpen(false);
  };

  const handleDuplicate = async (ex: Exam) => {
    if (!canManageThisExam(ex)) return;
    const resolvedPins = resolveExamSecurityPins(ex, db.settings);
    await onCreateExam({
      ...ex,
      title: `${ex.title} (Salinan)`,
      createdByTeacherId: matchedTeacher?.id ?? session?.teacherId,
      createdByName: matchedTeacher?.name ?? session?.name,
      token: generateSixCharToken(),
      entryPin: resolvedPins.entryPin,
      proctorPin: resolvedPins.proctorPin,
      exitApkPin: resolvedPins.exitApkPin,
      status: 'draft',
    });
  };

  const copyToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // Fallback below
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  };

  const getSimulationUrl = (examId: string): string => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('simulasi', examId);
    return url.toString();
  };

  const handleCopySimulationLink = async (ex: Exam) => {
    await copyToClipboard(getSimulationUrl(ex.id));
    setCopiedExamId(ex.id);
    if (copyTimeoutRef.current !== null) {
      window.clearTimeout(copyTimeoutRef.current);
    }
    copyTimeoutRef.current = window.setTimeout(() => {
      setCopiedExamId((prev) => (prev === ex.id ? null : prev));
    }, 2200);
  };

  const handleCopyToken = async (ex: Exam) => {
    await copyToClipboard(normalizeExamToken(ex.token));
    setCopiedTokenId(ex.id);
    if (tokenCopyTimeoutRef.current !== null) {
      window.clearTimeout(tokenCopyTimeoutRef.current);
    }
    tokenCopyTimeoutRef.current = window.setTimeout(() => {
      setCopiedTokenId((prev) => (prev === ex.id ? null : prev));
    }, 2000);
  };

  const activeQrModalExam = qrModalExamId
    ? db.exams.find((e) => e.id === qrModalExamId) ?? null
    : null;

  const folderPalettes = [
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
  ];

  const isFolderOverview = viewMode === 'folders' && !activeFolder;

  return (
    <div className="space-y-5">
      <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 font-display">
              {activeCategoryMeta
                ? activeFolder && viewMode === 'folders'
                  ? `Kelola Ujian — ${activeCategoryMeta.label} (${activeFolder.name})`
                  : `Kelola Ujian — ${activeCategoryMeta.label}`
                : activeFolder && viewMode === 'folders'
                  ? `Folder Mapel — ${activeFolder.name}`
                  : 'Kelola Daftar Ujian'}
            </h2>
            {isFolderOverview ? (
              <span className="px-2.5 py-0.5 rounded-lg bg-pink-50 border border-pink-200 text-pink-700 text-[11px] font-bold tabular-nums">
                {subjectFolders.length} Folder Mapel · {visibleExams.length} Ujian
              </span>
            ) : (
              activeCategoryMeta && (
                <span className="px-2.5 py-0.5 rounded-lg bg-pink-50 border border-pink-200 text-pink-700 text-[11px] font-bold tabular-nums">
                  {displayedExams.length} Ujian
                </span>
              )
            )}
            {isTeacherScoped && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-semibold">
                <UserCheck className="w-3 h-3" />
                <span>
                  Mode Guru · Ujian milik Admin/guru lain dapat diuji coba (Simulasi)
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {activeCategoryMeta
              ? isFolderOverview
                ? `${activeCategoryMeta.description} Pilih folder mata pelajaran untuk mengelola atau membuat paket ujian ${activeCategoryMeta.label} per mapel.`
                : `${activeCategoryMeta.description} Kelola pengaturan, soal, Token/QR Code, serta rekap nilai kategori ${activeCategoryMeta.label}.`
              : isFolderOverview
                ? 'Pilih folder mata pelajaran untuk mengelola paket ujian, ABSM Exam Protector, dan bank soal tiap mapel secara terstruktur.'
                : 'Atur jadwal buka–tutup, ABSM Exam Protector (Token 6 karakter, QR Code & 3 PIN keamanan), serta paket soal tiap ujian.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Toggle Tampilan Folder Mapel / Semua Ujian */}
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 border border-slate-200/80">
            <button
              type="button"
              onClick={() => {
                setViewMode('folders');
                setSelectedFolderKey(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-all ${
                viewMode === 'folders'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Folder className="w-3.5 h-3.5 text-pink-600" />
              <span>Tampilan Folder Mapel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('all');
                setSelectedFolderKey(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-all ${
                viewMode === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 text-sky-600" />
              <span>Tampilan Semua Ujian</span>
            </button>
          </div>

          {activeCategoryMeta && onClearCategoryFilter && (
            <button
              type="button"
              onClick={onClearCategoryFilter}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
            >
              Semua Ujian
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setNewFolderName('');
              setFolderModalError('');
              setFolderModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-pink-50/70 border border-pink-200 text-pink-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-colors"
          >
            <FolderPlus className="w-4 h-4" />
            <span>+ Tambah Folder Mapel</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal(undefined, activeFolder?.name)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-md shadow-pink-500/20 flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>
              {activeFolder && viewMode === 'folders'
                ? `Buat Ujian ${activeFolder.name}`
                : activeCategoryMeta
                  ? `Tambah ${activeCategoryMeta.label}`
                  : 'Buat Ujian Baru'}
            </span>
          </button>
        </div>
      </div>

      {/* Folder Breadcrumb Toolbar saat membuka salah satu Folder Mapel */}
      {viewMode === 'folders' && activeFolder && (
        <div className="space-y-2.5">
          <div className="cbt-surface rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50/60 via-white to-sky-50/60">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedFolderKey(null)}
                className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Semua Folder Mapel</span>
              </button>
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm">
                  <FolderOpen className="w-4.5 h-4.5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 font-display leading-tight">
                    {activeFolder.name}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {activeFolder.examCount} Paket Ujian · {activeFolder.totalQuestions} Total Soal
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SubjectBannerHeaderControls
                folderName={activeFolder.name}
                bannerUrl={getBannerUrl(activeFolder.name, activeFolder.key)}
                canEdit={canEditBanner(activeFolder.name, activeFolder.key)}
                isUploading={uploadingBannerKey === activeFolder.key}
                isDeleting={deletingBannerKey === activeFolder.key}
                onUpload={() => triggerBannerUpload(activeFolder.key, activeFolder.name)}
                onDelete={() => {
                  void handleDeleteBanner(activeFolder.key, activeFolder.name);
                }}
              />
              <button
                type="button"
                onClick={() => openCreateModal(undefined, activeFolder.name)}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Buat Ujian {activeFolder.name}</span>
              </button>
            </div>
          </div>

          <SubjectBannerUploaderHost
            fileInputRef={bannerFileInputRef}
            onFileChange={handleBannerFileChange}
            toast={bannerToast}
            onDismissToast={clearBannerToast}
          />
        </div>
      )}

      {/* Tampilan Grid Folder Mata Pelajaran */}
      {isFolderOverview ? (
        subjectFolders.length === 0 ? (
          <div className="cbt-surface rounded-2xl p-10 text-center space-y-3">
            <Folder className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-sm font-bold text-slate-800">
              Belum ada Folder Mata Pelajaran
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Buat ujian baru atau lengkapi mata pelajaran di Data Guru agar folder mata pelajaran muncul otomatis di sini.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Ujian Baru</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {subjectFolders.map((folder, idx) => {
              const palette = folderPalettes[idx % folderPalettes.length];
              const isDeletingThis = deletingFolderKey === folder.key;
              const bannerUrl = getBannerUrl(folder.name, folder.key);
              return (
                <SubjectFolderCard
                  key={folder.key}
                  folderName={folder.name}
                  paletteIndex={idx}
                  palette={palette}
                  bannerUrl={bannerUrl}
                  onBannerError={markBannerBroken}
                  onClick={() => setSelectedFolderKey(folder.key)}
                  topBadges={
                    <>
                      {folder.activeCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold tabular-nums">
                          {folder.activeCount} Aktif
                        </span>
                      )}
                      {folder.isManual && (
                        <span className="px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold">
                          Manual
                        </span>
                      )}
                    </>
                  }
                  extraActions={
                    folder.canDelete ? (
                      <button
                        type="button"
                        disabled={isDeletingThis}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteCustomFolder(folder.name);
                        }}
                        title={`Hapus folder manual "${folder.name}"`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : undefined
                  }
                  bottomBadges={
                    <>
                      <span className={`px-2 py-0.5 rounded-md border ${palette.badge}`}>
                        {folder.examCount} Paket Ujian
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600">
                        {folder.totalQuestions} Total Soal
                      </span>
                    </>
                  }
                />
              );
            })}
          </div>
        )
      ) : (
        <>
          {/* ABSM Exam Protector Security Table & Controls */}
          <ExamProtectorPanel
            db={scopedDb}
            session={session}
            onUpdateExam={onUpdateExam}
            onUpdateSettings={onUpdateSettings}
          />

          {/* Exam Cards */}
          {displayedExams.length === 0 ? (
            <div className="cbt-surface rounded-2xl p-10 text-center space-y-3">
              <ClipboardList className="w-9 h-9 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                {activeFolder && viewMode === 'folders'
                  ? `Belum ada paket ujian di folder ${activeFolder.name}`
                  : activeCategoryMeta
                    ? `Belum ada ujian pada kategori ${activeCategoryMeta.label}`
                    : 'Belum ada ujian yang terdaftar'}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                {activeFolder && viewMode === 'folders'
                  ? `Klik tombol "Buat Ujian ${activeFolder.name}" untuk langsung menambahkan paket ujian baru pada mata pelajaran ini.`
                  : activeCategoryMeta
                    ? `Klik tombol "Tambah ${activeCategoryMeta.label}" untuk langsung membuat ujian baru pada kategori ini lengkap dengan pengaturan jadwal, soal, dan Token/QR Code.`
                    : 'Buat ujian baru untuk mulai menjadwalkan evaluasi siswa.'}
              </p>
              <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openCreateModal(undefined, activeFolder?.name)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {activeFolder && viewMode === 'folders'
                      ? `Buat Ujian ${activeFolder.name}`
                      : activeCategoryMeta
                        ? `Tambah ${activeCategoryMeta.label}`
                        : 'Buat Ujian Baru'}
                  </span>
                </button>
                {activeCategoryMeta && onClearCategoryFilter && (
                  <button
                    type="button"
                    onClick={onClearCategoryFilter}
                    className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Lihat Semua Ujian
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {displayedExams.map((ex) => {
            const combinedTargets = getCombinedExamTargets(ex);
            const isAllClassExam = isExplicitAllClassesTarget(combinedTargets);
            const resolvedClassIds = resolveClassIdsFromTargets(combinedTargets, db.classes);
            const matchedClassNames = db.classes
              .filter((c) => resolvedClassIds.includes(c.id))
              .map((c) => c.name);
            const fallbackRawNames = combinedTargets.filter((t) => {
              if (!t || isExplicitAllClassesTarget([t])) return false;
              const resolvedSingle = resolveClassIdsFromTargets([t], db.classes);
              return resolvedSingle.length === 0;
            });
            const targetNames = isAllClassExam
              ? 'Semua Kelas'
              : Array.from(new Set([...matchedClassNames, ...fallbackRawNames])).join(', ');
            const cleanToken = normalizeExamToken(ex.token);
            const pins = resolveExamSecurityPins(ex, db.settings);
            const scheduleStatus = getExamScheduleStatus(ex);
            const detectedCat = detectExamCategory(ex);
            const catLabel = getExamCategoryLabel(detectedCat);
            const canEditThisExam = canManageThisExam(ex);

            return (
              <div key={ex.id} className="cbt-surface rounded-2xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                        <span className="text-blue-700">{ex.subject}</span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${
                            detectedCat === 'remedial_test'
                              ? 'bg-rose-50 border-rose-200 text-rose-700'
                              : 'bg-slate-100 border-slate-200 text-slate-700'
                          }`}
                        >
                          {catLabel}
                        </span>
                        {!canEditThisExam && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-amber-50 border border-amber-300 text-amber-800">
                            <LockKeyhole className="w-3 h-3 shrink-0" />
                            <span>Milik Admin / Guru Lain (Hanya Uji Coba)</span>
                          </span>
                        )}
                        {ex.remedialTargetMode === 'below_kkm' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-amber-50 border border-amber-200 text-amber-800">
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>
                              Khusus Bawah KKM
                              {Array.isArray(ex.allowedStudentIds) && ex.allowedStudentIds.length > 0
                                ? ` (${ex.allowedStudentIds.length} siswa)`
                                : ''}
                            </span>
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 font-display mt-1">
                        {ex.title}
                      </h3>
                    </div>

                  {canEditThisExam ? (
                    <select
                      value={ex.status}
                      onChange={(e) =>
                        onUpdateExam(ex.id, { status: e.target.value as ExamStatus })
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer focus:outline-none ${
                        ex.status === 'active'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : ex.status === 'draft'
                            ? 'bg-amber-50 border-amber-200 text-amber-700'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                      }`}
                    >
                      <option value="active">Aktif</option>
                      <option value="draft">Draft</option>
                      <option value="closed">Ditutup</option>
                    </select>
                  ) : (
                    <span
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border shrink-0 ${
                        ex.status === 'active'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : ex.status === 'draft'
                            ? 'bg-amber-50 border-amber-200 text-amber-700'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                      }`}
                    >
                      {ex.status === 'active'
                        ? 'Aktif'
                        : ex.status === 'draft'
                          ? 'Draft'
                          : 'Ditutup'}
                    </span>
                  )}
                </div>

                {ex.description && (
                  <p className="text-xs text-slate-500 leading-relaxed">{ex.description}</p>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums pt-1">
                  <span>{ex.questionIds.length} Soal</span>
                  <span>·</span>
                  <span>{ex.durationMinutes} Menit</span>
                  <span>·</span>
                  <span>KKM {ex.kkm}</span>
                  <span>·</span>
                  <span>Maks {Math.max(1, Number(ex.maxAttempts ?? 1) || 1)}x Mengerjakan</span>
                  <span>·</span>
                  <span>Kelas: {targetNames || 'Belum dipilih'}</span>
                </div>

                {/* ABSM Exam Protector Summary Box on Card */}
                <div className="rounded-xl cbt-inset p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-xs font-extrabold tracking-[0.16em]">
                        <KeyRound className="w-3 h-3 text-pink-300" />
                        {cleanToken}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border ${
                          ex.useToken
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                      >
                        {ex.useToken ? 'Token Wajib Aktif' : 'Opsional'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyToken(ex)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          copiedTokenId === ex.id
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {copiedTokenId === ex.id ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Disalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Salin Token</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrModalExamId(ex.id)}
                        className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>QR Code Token</span>
                      </button>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        scheduleStatus.state === 'open'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : scheduleStatus.state === 'upcoming'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {scheduleStatus.label}
                    </span>
                  </div>

                  {(ex.startDate || ex.endDate) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="w-3 h-3 text-sky-600" />
                        Buka: <strong>{ex.startDate ? formatIndonesianDateTime(ex.startDate) : 'Bebas'}</strong>
                      </span>
                      <span>
                        Tutup: <strong>{ex.endDate ? formatIndonesianDateTime(ex.endDate) : 'Bebas'}</strong>
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                    <div className="rounded-lg bg-white/90 border border-sky-200/80 px-2 py-1 text-[10px]">
                      <span className="text-sky-700 font-bold block">PIN Masuk</span>
                      <span className="font-mono font-extrabold text-xs text-slate-900">
                        {pins.entryPin}
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/90 border border-amber-200/80 px-2 py-1 text-[10px]">
                      <span className="text-amber-700 font-bold block">PIN Pengawas</span>
                      <span className="font-mono font-extrabold text-xs text-slate-900">
                        {pins.proctorPin}
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/90 border border-pink-200/80 px-2 py-1 text-[10px]">
                      <span className="text-pink-700 font-bold block">PIN Keluar (Universal)</span>
                      <span className="font-mono font-extrabold text-xs text-slate-900">
                        {universalExitApkPin}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    Maks Pindah Tab: {ex.maxTabSwitches}x
                  </span>
                  {ex.enableAiProctoring && (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <Camera className="w-3.5 h-3.5 text-emerald-600" />
                      AI Camera Pengawas
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-md border ${
                      ex.layoutMode === 'tka'
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {ex.layoutMode === 'tka' ? (
                      <>
                        <Columns2 className="w-3 h-3 text-indigo-600" />
                        <span>Format TKA (Split-Screen)</span>
                      </>
                    ) : (
                      <>
                        <Monitor className="w-3 h-3 text-slate-500" />
                        <span>Format Standar</span>
                      </>
                    )}
                  </span>
                  {ex.shuffleQuestions && <span>Acak Soal Aktif</span>}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {canEditThisExam && (
                    <button
                      type="button"
                      onClick={() => onOpenBuilderForExam(ex.id)}
                      className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <SquarePen className="w-3.5 h-3.5" />
                      <span>Kelola Soal</span>
                    </button>
                  )}

                  {canEditThisExam && (
                    <button
                      type="button"
                      onClick={() => openBankPickerModal(ex)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 text-indigo-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>Ambil dari Bank</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={ex.questionIds.length === 0}
                    onClick={() => onPreviewExam(ex)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Simulasi Ujian</span>
                  </button>

                  {canEditThisExam && onOpenResults && (
                    <button
                      type="button"
                      onClick={onOpenResults}
                      className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200/80 text-sky-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Rekap Nilai</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopySimulationLink(ex)}
                    title="Salin link URL simulasi ujian ke clipboard"
                    className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      copiedExamId === ex.id
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {copiedExamId === ex.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Tersalin!</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Salin Link</span>
                      </>
                    )}
                  </button>
                </div>

                {canEditThisExam ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(ex)}
                      title="Edit pengaturan ujian"
                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(ex)}
                      title="Duplikasi ujian"
                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteExam(ex.id)}
                      title="Hapus ujian"
                      className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-medium text-amber-700">
                    Mode Uji Coba Saja
                  </span>
                )}
              </div>
            </div>
          );
        })}
            </div>
          )}
        </>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <form
            onSubmit={handleSave}
            className="cbt-surface rounded-3xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 font-display">
                {editingExam ? 'Edit Pengaturan Ujian' : 'Buat Ujian Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-[#F8FAFE]">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Judul Ujian
                  </label>
                  <input
                    required
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: ASAS Bahasa Inggris"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Mata Pelajaran
                  </label>
                  <input
                    required
                    type="text"
                    list="exam-subject-suggestions"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Contoh: Bahasa Inggris"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm"
                  />
                  <datalist id="exam-subject-suggestions">
                    {subjectFolders.map((folder) => (
                      <option key={folder.key} value={folder.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Kategori Jenis Ujian
                  </label>
                  <select
                    value={examCategory}
                    onChange={(e) => setExamCategory(e.target.value as ExamCategory | '')}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm"
                  >
                    <option value="">Deteksi Otomatis dari Judul</option>
                    {EXAM_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Deskripsi / Petunjuk Ujian
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="60"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Nilai KKM
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={kkmInput}
                    onChange={(e) => setKkmInput(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="75"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Batas Pindah Tab
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={maxTabSwitchesInput}
                    onChange={(e) =>
                      setMaxTabSwitchesInput(e.target.value.replace(/[^\d]/g, ''))
                    }
                    placeholder="3"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Maks. Mengerjakan (Kali)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={maxAttemptsInput}
                    onChange={(e) => setMaxAttemptsInput(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="1"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ExamStatus)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
                  >
                    <option value="active">Aktif</option>
                    <option value="draft">Draft</option>
                    <option value="closed">Ditutup</option>
                  </select>
                </div>
              </div>

              {/* Jadwal Buka & Tutup Ujian */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1 inline-flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5 text-sky-600" />
                    <span>Jadwal Buka Ujian (Opsional)</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={startDateInput}
                    onChange={(e) => setStartDateInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1 inline-flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5 text-pink-600" />
                    <span>Jadwal Tutup Ujian (Opsional)</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={endDateInput}
                    onChange={(e) => setEndDateInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                  />
                </div>
              </div>

              {/* Target Classes */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-slate-600">
                    Target Kelas Peserta{' '}
                    <span className="text-rose-600 font-bold">*</span>
                  </label>
                  <span className="text-[11px] text-slate-500">
                    {targetAllClasses
                      ? 'Terpilih: Semua Kelas'
                      : targetClassIds.length > 0
                        ? `Terpilih: ${targetClassIds.length} kelas`
                        : 'Wajib pilih minimal 1 kelas atau Semua Kelas'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTargetAllClasses((prev) => {
                        const next = !prev;
                        if (next) setTargetClassIds([]);
                        return next;
                      });
                      setTargetClassError('');
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      targetAllClasses
                        ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white border-transparent shadow-xs'
                        : 'bg-pink-50/60 hover:bg-pink-50 text-pink-700 border-pink-200'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                        targetAllClasses
                          ? 'bg-white/25 border-white text-white'
                          : 'bg-white border-pink-300'
                      }`}
                    >
                      {targetAllClasses && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span>Semua Kelas</span>
                  </button>

                  {db.classes.map((cls) => {
                    const selected = !targetAllClasses && targetClassIds.includes(cls.id);
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => {
                          setTargetAllClasses(false);
                          setTargetClassIds((prev) =>
                            prev.includes(cls.id)
                              ? prev.filter((id) => id !== cls.id)
                              : [...prev, cls.id]
                          );
                          setTargetClassError('');
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                          selected
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        {cls.name}
                      </button>
                    );
                  })}
                </div>
                {targetClassError && (
                  <p className="mt-1.5 text-xs font-semibold text-rose-600">
                    {targetClassError}
                  </p>
                )}
              </div>

              {/* Filter Target Peserta Khusus Remedial Test */}
              {isRemedialForm && (
                <div className="bg-white rounded-2xl border border-rose-200/90 p-4 space-y-3.5 shadow-2xs">
                  <div className="flex items-center gap-2 pb-2 border-b border-rose-100">
                    <div className="w-7 h-7 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                      <RotateCcw className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">
                        Filter Target Peserta Remedial Test
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Tentukan apakah remedial terbuka untuk seluruh kelas target atau khusus siswa
                        yang nilainya di bawah KKM pada ujian sebelumnya.
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setRemedialTargetMode('all_class')}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        remedialTargetMode === 'all_class'
                          ? 'bg-sky-50 border-sky-400 ring-1 ring-sky-400/40'
                          : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <Users className="w-3.5 h-3.5 text-sky-600" />
                        <span>Semua Siswa di Kelas Target</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        Seluruh siswa pada kelas yang dipilih di atas dapat mengikuti remedial ini.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRemedialTargetMode('below_kkm')}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        remedialTargetMode === 'below_kkm'
                          ? 'bg-rose-50 border-rose-400 ring-1 ring-rose-400/40'
                          : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <UserCheck className="w-3.5 h-3.5 text-rose-600" />
                        <span>Khusus Siswa di Bawah KKM</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        Hanya siswa yang belum tuntas KKM pada ujian sebelumnya yang dapat melihat
                        remedial.
                      </p>
                    </button>
                  </div>

                  {remedialTargetMode === 'below_kkm' && (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Pilih Ujian Sebelumnya (Sumber Nilai KKM)
                        </label>
                        <select
                          value={remedialSourceExamId}
                          onChange={(e) => handleSelectRemedialSource(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                        >
                          <option value="">-- Pilih Ujian Sebelumnya --</option>
                          {referenceExamOptions.map((refEx) => (
                            <option key={refEx.id} value={refEx.id}>
                              {refEx.title} · {refEx.subject} (KKM {refEx.kkm})
                            </option>
                          ))}
                        </select>
                      </div>

                      {remedialSourceExamId && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                              Siswa di Bawah KKM Terdeteksi: {belowKkmCandidates.length} siswa (
                              {allowedStudentIds.length} dipilih)
                            </span>
                            {belowKkmCandidates.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setAllowedStudentIds(belowKkmCandidates.map((c) => c.studentId))
                                }
                                className="text-[11px] font-bold text-sky-700 hover:underline cursor-pointer"
                              >
                                Pilih Semua
                              </button>
                            )}
                          </div>

                          {belowKkmCandidates.length === 0 ? (
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              Belum ada siswa tercatat di bawah KKM untuk ujian tersebut pada kelas
                              target yang dipilih. Sistem juga akan otomatis mengecek hasil nilai
                              terbaru saat siswa membuka portal.
                            </p>
                          ) : (
                            <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                              {belowKkmCandidates.map((cand) => {
                                const checked = allowedStudentIds.includes(cand.studentId);
                                return (
                                  <label
                                    key={cand.studentId}
                                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${
                                      checked
                                        ? 'bg-rose-50/80 border-rose-200 text-slate-900'
                                        : 'bg-white border-slate-200 text-slate-500'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) =>
                                          setAllowedStudentIds((prev) =>
                                            e.target.checked
                                              ? Array.from(new Set([...prev, cand.studentId]))
                                              : prev.filter((id) => id !== cand.studentId)
                                          )
                                        }
                                        className="w-3.5 h-3.5 accent-rose-600 shrink-0"
                                      />
                                      <span className="truncate font-semibold">{cand.name}</span>
                                    </span>
                                    <span className="font-bold text-rose-700 tabular-nums shrink-0">
                                      {cand.score}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ABSM Exam Protector: Token 6 Karakter & 3 Kode Keamanan PIN */}
              <div className="bg-white rounded-2xl border border-pink-200/80 p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-pink-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">
                        ABSM Exam Protector (Token &amp; 3 Kode Keamanan)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Tersimpan ke Server Cloud &amp; disinkronkan otomatis ke aplikasi Exambro Android.
                      </div>
                    </div>
                  </div>
                </div>

                {/* Token 6 Karakter */}
                <div className="space-y-2">
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-xs font-semibold text-slate-700">
                      Wajibkan Token Ujian (6 Karakter) &amp; PIN Masuk saat Siswa Mulai
                    </span>
                    <input
                      type="checkbox"
                      checked={useToken}
                      onChange={(e) => setUseToken(e.target.checked)}
                      className="w-4 h-4 accent-pink-600"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={token}
                      onChange={(e) =>
                        setToken(
                          e.target.value
                            .toUpperCase()
                            .replace(/[^A-Z0-9]/g, '')
                            .slice(0, 6)
                        )
                      }
                      placeholder="6 KARAKTER"
                      className="px-3.5 py-2 rounded-xl cbt-inset text-sm font-mono font-extrabold tracking-[0.2em] uppercase w-40 text-center"
                    />
                    <button
                      type="button"
                      onClick={() => setToken(generateSixCharToken())}
                      className="px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak Token</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(normalizeExamToken(token))}
                      className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Token</span>
                    </button>
                  </div>
                </div>

                {/* 3 Kode Keamanan PIN */}
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="text-xs font-bold text-slate-700 inline-flex items-center gap-1.5">
                    <LockKeyhole className="w-3.5 h-3.5 text-pink-600" />
                    <span>3 Kode Keamanan PIN</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-2.5">
                      <label className="block text-[11px] font-bold text-sky-800 mb-1">
                        PIN Masuk Ujian
                      </label>
                      <input
                        type="text"
                        required
                        value={entryPin}
                        onChange={(e) => setEntryPin(e.target.value)}
                        placeholder="1234"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-sky-200 font-mono text-sm font-extrabold tracking-widest text-slate-900"
                      />
                    </div>
                    <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-2.5">
                      <label className="block text-[11px] font-bold text-amber-800 mb-1">
                        PIN Pengawas (Buka Kunci)
                      </label>
                      <input
                        type="text"
                        required
                        value={proctorPin}
                        onChange={(e) => setProctorPin(e.target.value)}
                        placeholder="1212"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 font-mono text-sm font-extrabold tracking-widest text-slate-900"
                      />
                    </div>
                    <div className="rounded-xl bg-pink-50/70 border border-pink-200/80 p-2.5">
                      <label className="block text-[11px] font-bold text-pink-800 mb-1">
                        PIN Keluar APK (Universal)
                      </label>
                      <input
                        type="text"
                        required
                        value={exitApkPin}
                        onChange={(e) => setExitApkPin(e.target.value)}
                        placeholder="1111"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-pink-200 font-mono text-sm font-extrabold tracking-widest text-slate-900"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-pink-800/85 bg-pink-50/60 border border-pink-200/70 rounded-xl px-3 py-1.5 leading-snug">
                    Mengubah PIN ini akan otomatis menyamakan PIN Keluar APK untuk semua ujian &amp; tablet Exambro.
                  </p>
                </div>
              </div>

              {/* Additional Exam Options */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-semibold text-slate-700">
                    Acak Urutan Soal &amp; Opsi Jawaban
                  </span>
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => {
                      setShuffleQuestions(e.target.checked);
                      setShuffleOptions(e.target.checked);
                    }}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-semibold text-slate-700">
                    Tampilkan Nilai Akhir ke Siswa Setelah Submit
                  </span>
                  <input
                    type="checkbox"
                    checked={showResultToStudent}
                    onChange={(e) => setShowResultToStudent(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-slate-700 block">
                      Tampilkan Pembahasan &amp; Letak Kesalahan Setelah Selesai
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Siswa dapat melihat koreksi jawaban salah (merah), kunci jawaban benar (hijau), dan pembahasan soal setelah mengumpulkan.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={showReviewAfterSubmit}
                    onChange={(e) => setShowReviewAfterSubmit(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 pt-2 border-t border-slate-100 cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-emerald-600" />
                      Aktifkan AI Camera Pengawas
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Memantau wajah dan kantuk siswa secara lokal di browser (tanpa mengunggah video ke server).
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={enableAiProctoring}
                    onChange={(e) => setEnableAiProctoring(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-emerald-600 shrink-0"
                  />
                </label>

                {/* Pemilih Format Tampilan Layar Ujian Siswa */}
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div>
                    <div className="text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5">
                      <Columns2 className="w-3.5 h-3.5 text-blue-600" />
                      <span>Format Tampilan Layar Ujian Siswa</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Pilih tata letak layar pengerjaan ujian untuk siswa (dapat juga dialihkan langsung melalui tombol switch di header layar ujian).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setLayoutMode('standard')}
                      className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        layoutMode === 'standard'
                          ? 'bg-blue-50/75 border-blue-600 ring-2 ring-blue-500/20 shadow-xs'
                          : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              layoutMode === 'standard'
                                ? 'bg-blue-600 text-white'
                                : 'bg-white border border-slate-200 text-slate-600'
                            }`}
                          >
                            <Monitor className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900">
                              Format Standar (Default)
                            </div>
                            <span className="text-[10px] font-semibold text-blue-700">
                              1 Kolom Klasik + Sidebar Peta Soal
                            </span>
                          </div>
                        </div>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                            layoutMode === 'standard'
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {layoutMode === 'standard' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        Tampilan 1 kolom klasik Syahill CBT seperti yang sudah berjalan saat ini.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setLayoutMode('tka')}
                      className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        layoutMode === 'tka'
                          ? 'bg-indigo-50/80 border-indigo-600 ring-2 ring-indigo-500/20 shadow-xs'
                          : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              layoutMode === 'tka'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-white border border-slate-200 text-slate-600'
                            }`}
                          >
                            <Columns2 className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900">
                              Format TKA / Pusmendik (Split-Screen)
                            </div>
                            <span className="text-[10px] font-semibold text-indigo-700">
                              2 Kolom Berdampingan (Wacana Kiri · Soal Kanan)
                            </span>
                          </div>
                        </div>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                            layoutMode === 'tka'
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {layoutMode === 'tka' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        Tampilan 2 kolom berdampingan (Wacana &amp; gambar di sisi kiri, Pertanyaan &amp; opsi jawaban di sisi kanan) ala simulasi TKA Kemendikdasmen.
                      </p>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-white border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold cursor-pointer"
              >
                Simpan Ujian
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah Folder Mata Pelajaran Manual */}
      {folderModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-subject-folder-title"
        >
          <form
            onSubmit={handleCreateCustomFolder}
            className="cbt-surface rounded-3xl w-full max-w-md overflow-hidden shadow-2xl bg-white"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm">
                  <FolderPlus className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3
                    id="add-subject-folder-title"
                    className="text-sm font-bold text-slate-900 font-display"
                  >
                    Tambah Folder Mata Pelajaran
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Otomatis tersinkron ke Kelola Ujian, Bank Soal &amp; Buat Soal
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingFolder}
                onClick={() => setFolderModalOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 bg-[#F8FAFE]">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Mata Pelajaran Baru
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={newFolderName}
                  onChange={(e) => {
                    setNewFolderName(e.target.value);
                    if (folderModalError) setFolderModalError('');
                  }}
                  placeholder="Contoh: Prakarya, Khot / Kaligrafi, Coding"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/35"
                />
                <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                  Folder yang ditambahkan akan tersimpan di perangkat ini dan disinkronkan ke Server Cloud.
                </p>
              </div>

              {folderModalError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {folderModalError}
                </div>
              )}
            </div>

            <div className="px-6 py-4 bg-white border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={savingFolder}
                onClick={() => setFolderModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingFolder || !newFolderName.trim()}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {savingFolder ? 'Menyimpan...' : 'Simpan Folder Mapel'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notifikasi Ambil Soal dari Bank */}
      {bankPickerToast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md rounded-2xl bg-emerald-600 text-white px-4 py-3 text-xs font-semibold shadow-xl flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{bankPickerToast}</span>
        </div>
      )}

      {/* Modal Ambil Soal dari Bank Soal dengan Filter Kategori */}
      {bankPickerExam && (() => {
        const existingIdSet = new Set(bankPickerExam.questionIds);
        const selectableFiltered = bankPickerFilteredQuestions.filter(
          (q) => !existingIdSet.has(q.id)
        );
        const allSelectableChecked =
          selectableFiltered.length > 0 &&
          selectableFiltered.every((q) => bankPickerSelectedIds.includes(q.id));

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-gradient-to-r from-indigo-50/80 via-white to-sky-50/70">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Database className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 font-display truncate">
                      Ambil Soal dari Bank Soal
                    </h3>
                    <p className="text-xs text-slate-500 truncate">
                      Ujian tujuan: <strong>{bankPickerExam.title}</strong> ({bankPickerExam.questionIds.length} soal terpasang)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={bankPickerSaving}
                  onClick={() => setBankPickerExamId(null)}
                  className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Filter Bar (Mapel + Kategori Moodle-style + Search + Tipe) */}
              <div className="p-4 sm:px-6 border-b border-slate-200 bg-slate-50/80 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Folder Mata Pelajaran
                    </label>
                    <select
                      value={bankPickerSubject}
                      onChange={(e) => {
                        setBankPickerSubject(e.target.value);
                        setBankPickerCategory('ALL');
                        setBankPickerShowAllCategories(true);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <option value="ALL">Semua Mata Pelajaran ({bankQuestionsPool.length})</option>
                      {bankPickerSubjects.map((sub) => {
                        const count = bankQuestionsPool.filter(
                          (q) => normalizeSubjectKey(q.subject) === normalizeSubjectKey(sub)
                        ).length;
                        return (
                          <option key={sub} value={sub}>
                            {sub} ({count})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-indigo-700 mb-1 flex items-center gap-1">
                      <FolderTree className="w-3.5 h-3.5" />
                      <span>Kategori / Paket Soal</span>
                    </label>
                    <select
                      value={bankPickerShowAllCategories ? 'ALL' : bankPickerCategory}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'ALL') {
                          setBankPickerCategory('ALL');
                          setBankPickerShowAllCategories(true);
                        } else {
                          setBankPickerCategory(val);
                          setBankPickerShowAllCategories(false);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400/35"
                    >
                      <option value="ALL">Semua Kategori</option>
                      {bankPickerCategoryOptions.map((cat) => (
                        <option key={cat.key} value={cat.name}>
                          {cat.name} ({cat.count})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={bankPickerShowAllCategories}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setBankPickerShowAllCategories(checked);
                        if (!checked && bankPickerCategory === 'ALL') {
                          const firstCat =
                            bankPickerCategoryOptions.find((c) => c.count > 0) ??
                            bankPickerCategoryOptions[0];
                          if (firstCat) setBankPickerCategory(firstCat.name);
                        }
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>Tampilkan juga soal dari semua kategori mapel ini</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
                    <div className="relative min-w-[180px] flex-1 sm:w-52">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={bankPickerSearch}
                        onChange={(e) => setBankPickerSearch(e.target.value)}
                        placeholder="Cari soal atau topik..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400/30"
                      />
                    </div>
                    <select
                      value={bankPickerType}
                      onChange={(e) => setBankPickerType(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700"
                    >
                      <option value="ALL">Semua Tipe</option>
                      <option value="multiple_choice">Pilihan Ganda</option>
                      <option value="multiple_select">PG Kompleks</option>
                      <option value="true_false">Benar / Salah</option>
                      <option value="short_answer">Isian Singkat</option>
                      <option value="essay">Esai</option>
                      <option value="matching">Mencocokkan</option>
                      <option value="ordering">Mengurutkan</option>
                      <option value="numerical">Numerik</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Select All Toolbar */}
              <div className="px-6 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  disabled={selectableFiltered.length === 0}
                  onClick={() => {
                    if (allSelectableChecked) {
                      const removeSet = new Set(selectableFiltered.map((q) => q.id));
                      setBankPickerSelectedIds((prev) => prev.filter((id) => !removeSet.has(id)));
                    } else {
                      setBankPickerSelectedIds((prev) =>
                        Array.from(new Set([...prev, ...selectableFiltered.map((q) => q.id)]))
                      );
                    }
                  }}
                  className="inline-flex items-center gap-2 font-semibold text-indigo-700 hover:text-indigo-800 disabled:opacity-40 cursor-pointer"
                >
                  {allSelectableChecked ? (
                    <CheckSquare className="w-4 h-4 text-indigo-600" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400" />
                  )}
                  <span>
                    Pilih Semua di Filter Ini ({selectableFiltered.length} belum terpasang)
                  </span>
                </button>
                <span className="text-slate-500 tabular-nums">
                  Menampilkan {bankPickerFilteredQuestions.length} soal ·{' '}
                  <strong className="text-indigo-700">{bankPickerSelectedIds.length}</strong> dipilih
                </span>
              </div>

              {/* Question List */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 bg-white">
                {bankPickerFilteredQuestions.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    Tidak ada soal yang cocok dengan filter mata pelajaran &amp; kategori ini.
                  </div>
                ) : (
                  bankPickerFilteredQuestions.map((q) => {
                    const alreadyInExam = existingIdSet.has(q.id);
                    const checked = bankPickerSelectedIds.includes(q.id);
                    const previewPrompt = stripHtmlToText(q.prompt).trim() || '(Tanpa teks pertanyaan)';
                    return (
                      <label
                        key={q.id}
                        className={`px-6 py-3.5 flex items-start gap-3 transition-colors ${
                          alreadyInExam
                            ? 'bg-emerald-50/40 cursor-default'
                            : checked
                              ? 'bg-indigo-50/50 cursor-pointer'
                              : 'hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={alreadyInExam}
                          checked={alreadyInExam || checked}
                          onChange={() => {
                            if (alreadyInExam) return;
                            setBankPickerSelectedIds((prev) =>
                              prev.includes(q.id)
                                ? prev.filter((id) => id !== q.id)
                                : [...prev, q.id]
                            );
                          }}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:opacity-60"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-semibold text-blue-700">{q.subject}</span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold">
                              <FolderTree className="w-3 h-3" />
                              <span>{resolveQuestionCategory(q)}</span>
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                              {formatQuestionTypeLabel(q.type)}
                            </span>
                            <span className="text-slate-400">Bobot {q.weight}</span>
                            {alreadyInExam && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">
                                Sudah di Ujian
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-slate-800 line-clamp-2 leading-relaxed">
                            {previewPrompt}
                          </p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Tip: Filter kategori terlebih dahulu lalu klik <strong>Pilih Semua di Filter Ini</strong> untuk menarik 1 paket penuh.
                </span>
                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    disabled={bankPickerSaving}
                    onClick={() => setBankPickerExamId(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={bankPickerSelectedIds.length === 0 || bankPickerSaving}
                    onClick={handleConfirmAttachFromBank}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      {bankPickerSaving
                        ? 'Menambahkan...'
                        : `Tambahkan ${bankPickerSelectedIds.length} Soal ke Ujian`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Large QR Code Token Modal */}
      {activeQrModalExam && (
        <QrCodeTokenModal
          exam={activeQrModalExam}
          settings={db.settings}
          onClose={() => setQrModalExamId(null)}
          onRegenerateToken={
            canManageThisExam(activeQrModalExam)
              ? async (ex, nextToken) => {
                  await onUpdateExam(ex.id, { token: nextToken });
                }
              : undefined
          }
        />
      )}
    </div>
  );
};
