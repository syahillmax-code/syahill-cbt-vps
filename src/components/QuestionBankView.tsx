import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckSquare,
  ChevronRight,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Lock,
  PlusCircle,
  Search,
  Square,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { AuthSession, CbtDatabase, Exam, Question } from '../types';
import {
  canManageExam,
  canManageQuestion,
  hasSuperAdminPrivileges,
  resolveSessionTeacher,
} from '../utils/accessControl';
import {
  questionHasBase64Images,
  uploadQuestionImagesToCloudinary,
} from '../lib/cloudinary';
import {
  DEFAULT_SMP_SUBJECTS,
  collectUniqueSubjects,
  normalizeSubjectKey,
  readLocalCustomSubjects,
  splitTeacherSubjects,
} from '../utils/examCategories';
import { exportAikenFormat, exportQuestionsToExcel } from '../utils/importers';
import {
  formatQuestionTypeLabel,
  isAudioMedia,
  isVideoMedia,
  optimizeCloudinaryMediaUrl,
  stripHtmlToText,
} from '../utils/mathAndText';
import {
  DEFAULT_QUESTION_CATEGORY,
  cleanQuestionCategoryName,
  getCategoriesForSubject,
  isDefaultQuestionCategory,
  mergeQuestionCategoriesMaps,
  normalizeQuestionCategoryKey,
  readLocalQuestionCategoriesMap,
  resolveQuestionCategory,
} from '../utils/questionCategories';
import { CloudImportModal } from './CloudImportModal';
import { MathText } from './MathText';
import { useSubjectBanners } from '../hooks/useSubjectBanners';
import {
  SubjectBannerHeaderControls,
  SubjectBannerUploaderHost,
  SubjectFolderCard,
} from './SubjectFolderCard';

interface QuestionBankViewProps {
  db: CbtDatabase;
  session?: AuthSession | null;
  externalNotice?: string;
  onBulkImport: (questions: Array<Omit<Question, 'id' | 'createdAt'>>) => Promise<void>;
  onUpdateQuestion?: (id: string, patch: Partial<Question>) => Promise<void>;
  onBulkUpdateSubject?: (ids: string[], subject: string) => Promise<void>;
  onBulkUpdateCategory?: (ids: string[], category: string) => Promise<void>;
  onRegisterCategory?: (subject: string, categoryName: string) => Promise<void> | void;
  onDeleteQuestion: (id: string) => Promise<void>;
  onBulkDeleteQuestions: (ids: string[]) => Promise<void>;
  onAttachToExam: (examId: string, questionIds: string[]) => Promise<void>;
}

const BANK_FOLDER_PALETTES = [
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

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  db,
  session = null,
  externalNotice,
  onBulkImport,
  onUpdateQuestion,
  onBulkUpdateSubject,
  onBulkUpdateCategory,
  onRegisterCategory,
  onDeleteQuestion,
  onBulkDeleteQuestions,
  onAttachToExam,
}) => {
  const isSuperAdmin = !session || hasSuperAdminPrivileges(session, db.teachers);
  const matchedTeacher = useMemo(
    () => resolveSessionTeacher(session, db.teachers),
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

  const ownedQuestionIdSet = useMemo(
    () =>
      new Set(
        db.questions
          .filter((q) => !session || canManageQuestion(q, session, db.teachers, db.exams))
          .map((q) => q.id)
      ),
    [db.questions, session, db.teachers, db.exams]
  );

  const ownedExams = useMemo(
    () => db.exams.filter((ex) => !session || canManageExam(ex, session, db.teachers)),
    [db.exams, session, db.teachers]
  );

  const [selectedSubjectKey, setSelectedSubjectKey] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [showAllCategoriesInSubject, setShowAllCategoriesInSubject] = useState<boolean>(true);
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetExamId, setTargetExamId] = useState<string>(ownedExams[0]?.id ?? '');
  const [bulkTargetSubject, setBulkTargetSubject] = useState<string>('');
  const [isBulkUpdatingSubject, setIsBulkUpdatingSubject] = useState(false);
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [moveCategoryModalOpen, setMoveCategoryModalOpen] = useState(false);
  const [bulkMoveCatMode, setBulkMoveCatMode] = useState<'existing' | 'new'>('existing');
  const [bulkTargetCategory, setBulkTargetCategory] = useState<string>(DEFAULT_QUESTION_CATEGORY);
  const [bulkNewCategoryName, setBulkNewCategoryName] = useState<string>('');
  const [isBulkUpdatingCategory, setIsBulkUpdatingCategory] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [migratingImages, setMigratingImages] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<{
    mode: 'selected' | 'all';
    ids: string[];
  } | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  useEffect(() => {
    if (ownedExams.length === 0) {
      if (targetExamId) setTargetExamId('');
    } else if (!ownedExams.some((ex) => ex.id === targetExamId)) {
      setTargetExamId(ownedExams[0].id);
    }
  }, [ownedExams, targetExamId]);

  useEffect(() => {
    const validIds = new Set(db.questions.map((q) => q.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [db.questions]);

  const ownedSelectedIds = useMemo(
    () => selectedIds.filter((id) => ownedQuestionIdSet.has(id)),
    [selectedIds, ownedQuestionIdSet]
  );

  const bankQuestions = useMemo(
    () => db.questions.filter((q) => q.inBank !== false),
    [db.questions]
  );

  const base64Questions = useMemo(
    () =>
      db.questions.filter(
        (q) =>
          questionHasBase64Images(q) &&
          (isSuperAdmin || ownedQuestionIdSet.has(q.id))
      ),
    [db.questions, isSuperAdmin, ownedQuestionIdSet]
  );

  const subjects = useMemo(() => {
    const teacherSubjects = db.teachers.flatMap((t) => splitTeacherSubjects(t.subject));
    const customSubjects = db.settings.customSubjects ?? readLocalCustomSubjects();
    return collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...customSubjects,
      ...bankQuestions.map((q) => q.subject),
      ...db.exams.map((ex) => ex.subject),
      ...teacherSubjects,
    ]);
  }, [bankQuestions, db.exams, db.teachers, db.settings.customSubjects]);

  const categoriesMap = useMemo(
    () =>
      mergeQuestionCategoriesMaps(
        readLocalQuestionCategoriesMap(),
        db.settings.questionCategoriesBySubject
      ),
    [db.settings.questionCategoriesBySubject]
  );

  const subjectFolders = useMemo(() => {
    const teacherDirectKeys = new Set(
      matchedTeacher
        ? splitTeacherSubjects(matchedTeacher.subject).map((sub) => normalizeSubjectKey(sub))
        : []
    );

    const folders = subjects.map((name) => {
      const key = normalizeSubjectKey(name);
      const questions = bankQuestions.filter((q) => normalizeSubjectKey(q.subject) === key);
      const ownedCount = questions.filter((q) => ownedQuestionIdSet.has(q.id)).length;
      const isTeacherSubject = isTeacherScoped && teacherDirectKeys.has(key);
      const usedCategoryKeys = new Set(
        questions.map((q) => normalizeQuestionCategoryKey(resolveQuestionCategory(q)))
      );
      return {
        key,
        name,
        questions,
        questionCount: questions.length,
        ownedCount,
        categoryCount: usedCategoryKeys.size,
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
  }, [subjects, bankQuestions, ownedQuestionIdSet, isTeacherScoped, matchedTeacher]);

  const activeSubjectFolder = useMemo(
    () =>
      selectedSubjectKey
        ? subjectFolders.find((folder) => folder.key === selectedSubjectKey) ?? null
        : null,
    [subjectFolders, selectedSubjectKey]
  );

  const activeSubjectCategories = useMemo(() => {
    if (!activeSubjectFolder) return [];
    const list = getCategoriesForSubject(
      activeSubjectFolder.name,
      bankQuestions,
      categoriesMap
    );
    const counts = new Map<string, number>();
    for (const q of activeSubjectFolder.questions) {
      const key = normalizeQuestionCategoryKey(resolveQuestionCategory(q));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return list.map((name) => ({
      name,
      key: normalizeQuestionCategoryKey(name),
      count: counts.get(normalizeQuestionCategoryKey(name)) ?? 0,
    }));
  }, [activeSubjectFolder, bankQuestions, categoriesMap]);

  const handleOpenSubjectFolder = (folderKey: string, folderName: string) => {
    setSelectedSubjectKey(folderKey);
    setSubjectFilter(folderName);
    setSelectedCategory('ALL');
    setShowAllCategoriesInSubject(true);
    setTypeFilter('ALL');
    setSearch('');
    setSelectedIds([]);
  };

  const handleBackToAllFolders = () => {
    setSelectedSubjectKey(null);
    setSubjectFilter('ALL');
    setSelectedCategory('ALL');
    setShowAllCategoriesInSubject(true);
    setTypeFilter('ALL');
    setSearch('');
    setSelectedIds([]);
  };

  const bulkSubjectOptions = useMemo(() => {
    const hasUmum = subjects.some((s) => normalizeSubjectKey(s) === 'umum');
    return hasUmum ? subjects : [...subjects, 'Umum'];
  }, [subjects]);

  useEffect(() => {
    if (!bulkTargetSubject && bulkSubjectOptions.length > 0) {
      setBulkTargetSubject(bulkSubjectOptions[0]);
    }
  }, [bulkTargetSubject, bulkSubjectOptions]);

  const filtered = useMemo(() => {
    const activeKey = activeSubjectFolder
      ? activeSubjectFolder.key
      : subjectFilter !== 'ALL'
        ? normalizeSubjectKey(subjectFilter)
        : '';
    const activeCategoryKey =
      activeSubjectFolder && !showAllCategoriesInSubject && selectedCategory !== 'ALL'
        ? normalizeQuestionCategoryKey(selectedCategory)
        : '';

    return bankQuestions.filter((q) => {
      if (activeKey && normalizeSubjectKey(q.subject) !== activeKey) {
        return false;
      }
      if (
        activeCategoryKey &&
        normalizeQuestionCategoryKey(resolveQuestionCategory(q)) !== activeCategoryKey
      ) {
        return false;
      }
      if (typeFilter !== 'ALL' && q.type !== typeFilter) return false;
      if (
        search.trim() &&
        !stripHtmlToText(q.prompt).toLowerCase().includes(search.toLowerCase()) &&
        !stripHtmlToText(q.stimulus ?? '').toLowerCase().includes(search.toLowerCase()) &&
        !q.topic.toLowerCase().includes(search.toLowerCase()) &&
        !resolveQuestionCategory(q).toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [
    bankQuestions,
    activeSubjectFolder,
    subjectFilter,
    showAllCategoriesInSubject,
    selectedCategory,
    typeFilter,
    search,
  ]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((q) => selectedIds.includes(q.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filtered.map((q) => q.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filtered.map((q) => q.id)])));
    }
  };

  const handleAttachSelected = async () => {
    const exam: Exam | undefined =
      ownedExams.find((e) => e.id === targetExamId) ?? ownedExams[0];
    if (!exam || selectedIds.length === 0) return;

    const merged = Array.from(new Set([...exam.questionIds, ...selectedIds]));
    await onAttachToExam(exam.id, merged);
    setFeedback(`${selectedIds.length} soal berhasil ditambahkan ke "${exam.title}".`);
    setSelectedIds([]);
    setTimeout(() => setFeedback(''), 3000);
  };

  const handleApplyBulkSubject = async () => {
    const chosen = bulkTargetSubject.trim();
    const editableIds = isSuperAdmin ? selectedIds : ownedSelectedIds;
    if (!chosen || editableIds.length === 0 || isBulkUpdatingSubject) return;
    setIsBulkUpdatingSubject(true);
    try {
      const count = editableIds.length;
      if (onBulkUpdateSubject) {
        await onBulkUpdateSubject(editableIds, chosen);
      } else if (onUpdateQuestion) {
        for (const id of editableIds) {
          await onUpdateQuestion(id, { subject: chosen });
        }
      }
      setSelectedIds([]);
      setFeedback(
        `Mata pelajaran ${count} soal berhasil diubah menjadi "${chosen}" & disinkronkan.`
      );
      setTimeout(() => setFeedback(''), 4000);
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? `Gagal mengubah mata pelajaran soal: ${err.message}`
          : 'Gagal mengubah mata pelajaran soal terpilih.'
      );
    } finally {
      setIsBulkUpdatingSubject(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubjectFolder || creatingCategory) return;
    const cleaned = cleanQuestionCategoryName(newCategoryName);
    if (!cleaned) return;
    setCreatingCategory(true);
    try {
      if (onRegisterCategory && !isDefaultQuestionCategory(cleaned)) {
        await onRegisterCategory(activeSubjectFolder.name, cleaned);
      }
      setSelectedCategory(cleaned);
      setShowAllCategoriesInSubject(false);
      setNewCategoryName('');
      setCreateCategoryOpen(false);
      setFeedback(
        `Kategori "${cleaned}" berhasil dibuat di folder ${activeSubjectFolder.name}.`
      );
      setTimeout(() => setFeedback(''), 4000);
    } finally {
      setCreatingCategory(false);
    }
  };

  const handleApplyBulkCategory = async () => {
    if (!activeSubjectFolder || isBulkUpdatingCategory) return;
    const editableIds = isSuperAdmin ? selectedIds : ownedSelectedIds;
    if (editableIds.length === 0) return;

    const chosenRaw =
      bulkMoveCatMode === 'new' ? bulkNewCategoryName : bulkTargetCategory;
    const chosen = cleanQuestionCategoryName(chosenRaw);
    if (!chosen) return;

    setIsBulkUpdatingCategory(true);
    try {
      const normalizedVal = isDefaultQuestionCategory(chosen) ? '' : chosen;
      if (normalizedVal && onRegisterCategory) {
        await onRegisterCategory(activeSubjectFolder.name, normalizedVal);
      }
      if (onBulkUpdateCategory) {
        await onBulkUpdateCategory(editableIds, normalizedVal);
      } else if (onUpdateQuestion) {
        for (const id of editableIds) {
          await onUpdateQuestion(id, { category: normalizedVal || undefined });
        }
      }
      const count = editableIds.length;
      setMoveCategoryModalOpen(false);
      setBulkNewCategoryName('');
      setBulkMoveCatMode('existing');
      setSelectedIds([]);
      setFeedback(
        `${count} soal berhasil dipindahkan ke kategori "${normalizedVal || DEFAULT_QUESTION_CATEGORY}".`
      );
      setTimeout(() => setFeedback(''), 4000);
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? `Gagal memindahkan kategori soal: ${err.message}`
          : 'Gagal memindahkan kategori soal terpilih.'
      );
    } finally {
      setIsBulkUpdatingCategory(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (!confirmDelete || isBulkDeleting) return;
    const targetIds = isSuperAdmin
      ? confirmDelete.ids
      : confirmDelete.ids.filter((id) => ownedQuestionIdSet.has(id));
    if (targetIds.length === 0) {
      setConfirmDelete(null);
      return;
    }
    setIsBulkDeleting(true);
    try {
      const mode = confirmDelete.mode;
      await onBulkDeleteQuestions(targetIds);
      setConfirmDelete(null);
      setSelectedIds([]);
      setFeedback(
        mode === 'all'
          ? 'Seluruh soal dari Bank Soal berhasil dihapus.'
          : `${targetIds.length} soal terpilih berhasil dihapus dari Bank Soal.`
      );
      setTimeout(() => setFeedback(''), 3000);
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleMigrateBase64ToCloudinary = async () => {
    if (!onUpdateQuestion || base64Questions.length === 0 || migratingImages) return;
    setMigratingImages(true);
    setFeedback('');
    const cache = new Map<string, string>();
    let migratedCount = 0;

    try {
      for (let i = 0; i < base64Questions.length; i++) {
        const q = base64Questions[i];
        setMigrationStatus(
          `Mengoptimalkan gambar soal... (${i + 1}/${base64Questions.length})`
        );
        const migrated = await uploadQuestionImagesToCloudinary(q, cache);
        const patch: Partial<Question> = {};
        if (migrated.imageUrl !== q.imageUrl) patch.imageUrl = migrated.imageUrl;
        if (migrated.optionImages !== q.optionImages) patch.optionImages = migrated.optionImages;
        if (migrated.prompt !== q.prompt) patch.prompt = migrated.prompt;
        if (migrated.stimulus !== q.stimulus) patch.stimulus = migrated.stimulus;

        if (Object.keys(patch).length > 0) {
          await onUpdateQuestion(q.id, patch);
          migratedCount += 1;
        }
      }

      setFeedback(
        `${migratedCount} soal bergambar berhasil dioptimalkan & URL gambar disimpan.`
      );
      setTimeout(() => setFeedback(''), 5000);
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? `Sebagian optimasi gagal: ${err.message}`
          : 'Gagal mengoptimalkan gambar soal.'
      );
    } finally {
      setMigratingImages(false);
      setMigrationStatus('');
    }
  };

  const handleExportAiken = () => {
    const target = selectedIds.length > 0
      ? db.questions.filter((q) => selectedIds.includes(q.id))
      : filtered;
    const text = exportAikenFormat(target);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Bank_Soal_Aiken_SyahillCBT.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const target = selectedIds.length > 0
      ? db.questions.filter((q) => selectedIds.includes(q.id))
      : filtered;
    const blob = new Blob([JSON.stringify({ questions: target }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Bank_Soal_SyahillCBT.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Tampilan Awal Bank Soal: Grid Kartu Folder Mata Pelajaran
  if (!activeSubjectFolder) {
    return (
      <div className="space-y-5">
        <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg md:text-xl font-extrabold text-slate-900 font-display">
                Bank Soal Terpusat
              </h2>
              <span className="px-2.5 py-0.5 rounded-lg bg-pink-50 border border-pink-200 text-pink-700 text-[11px] font-bold tabular-nums">
                {subjectFolders.length} Folder Mapel · {bankQuestions.length} Total Butir Soal
              </span>
              {isTeacherScoped && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-semibold">
                  <UserCheck className="w-3 h-3" />
                  <span>Mapel Anda diprioritaskan di atas</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Pilih folder mata pelajaran untuk melihat, mencari, mengimpor, mengekspor, atau memasukkan butir soal ke paket ujian.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-md shadow-pink-500/20 flex items-center gap-2 cursor-pointer"
            >
              <CloudUpload className="w-4 h-4" />
              <span>Impor Soal (Excel / Aiken / GIFT)</span>
            </button>

            {base64Questions.length > 0 && onUpdateQuestion && (
              <button
                type="button"
                disabled={migratingImages}
                onClick={handleMigrateBase64ToCloudinary}
                className="px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
              >
                <CloudUpload className="w-4 h-4" />
                <span>
                  {migratingImages
                    ? migrationStatus || 'Mengoptimalkan gambar soal...'
                    : `Optimalkan Gambar Soal (${base64Questions.length})`}
                </span>
              </button>
            )}
          </div>
        </div>

        {(feedback || externalNotice) && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-700">
            {feedback || externalNotice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {subjectFolders.map((folder, idx) => {
            const palette = BANK_FOLDER_PALETTES[idx % BANK_FOLDER_PALETTES.length];
            const bannerUrl = getBannerUrl(folder.name, folder.key);
            return (
              <SubjectFolderCard
                key={folder.key}
                folderName={folder.name}
                paletteIndex={idx}
                palette={palette}
                bannerUrl={bannerUrl}
                onBannerError={markBannerBroken}
                onClick={() => handleOpenSubjectFolder(folder.key, folder.name)}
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
                      {folder.questionCount} Butir Soal
                    </span>
                    {folder.categoryCount > 1 && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 inline-flex items-center gap-1">
                        <FolderTree className="w-3 h-3" />
                        <span>{folder.categoryCount} Kategori</span>
                      </span>
                    )}
                    {isTeacherScoped && folder.ownedCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700">
                        {folder.ownedCount} Milik Anda
                      </span>
                    )}
                  </>
                }
              />
            );
          })}
        </div>

        <CloudImportModal
          open={importOpen}
          defaultSubject={subjects[0] || ''}
          subjectOptions={subjects}
          categoriesBySubject={categoriesMap}
          existingQuestions={bankQuestions}
          onClose={() => setImportOpen(false)}
          onConfirmImport={(qs) => onBulkImport(qs)}
          onRegisterCategory={onRegisterCategory}
          onImportSuccess={(msg) => {
            setFeedback(msg);
            setTimeout(() => setFeedback(''), 5000);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Folder Breadcrumb Toolbar */}
      <div className="space-y-2.5">
        <div className="cbt-surface rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50/60 via-white to-sky-50/60">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleBackToAllFolders}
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
                  {activeSubjectFolder.questionCount} Butir Soal Tersimpan
                </div>
              </div>
            </div>
          </div>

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
        </div>

        <SubjectBannerUploaderHost
          fileInputRef={bannerFileInputRef}
          onFileChange={handleBannerFileChange}
          toast={bannerToast}
          onDismissToast={clearBannerToast}
        />
      </div>

      {/* Header & Cloud Import Actions */}
      <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 font-display">
            Bank Soal — {activeSubjectFolder.name}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeSubjectFolder.questionCount} soal tersedia di folder {activeSubjectFolder.name} · Total {db.questions.length} soal di repositori cloud
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-md shadow-pink-500/20 flex items-center gap-2 cursor-pointer"
          >
            <CloudUpload className="w-4 h-4" />
            <span>Impor Soal (Excel / Aiken / GIFT)</span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportQuestionsToExcel(
                selectedIds.length > 0
                  ? db.questions.filter((q) => selectedIds.includes(q.id))
                  : filtered
              )
            }
            className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Excel</span>
          </button>

          <button
            type="button"
            onClick={handleExportAiken}
            className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>Export Aiken</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>JSON</span>
          </button>

          {base64Questions.length > 0 && onUpdateQuestion && (
            <button
              type="button"
              disabled={migratingImages}
              onClick={handleMigrateBase64ToCloudinary}
              className="px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
            >
              <CloudUpload className="w-4 h-4" />
              <span>
                {migratingImages
                  ? migrationStatus || 'Mengoptimalkan gambar soal...'
                  : `Optimalkan Gambar Soal (${base64Questions.length})`}
              </span>
            </button>
          )}

          {isSuperAdmin && activeSubjectFolder.questions.length > 0 && (
            <button
              type="button"
              disabled={isBulkDeleting}
              onClick={() =>
                setConfirmDelete({
                  mode: 'all',
                  ids: activeSubjectFolder.questions.map((q) => q.id),
                })
              }
              className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              <span>Hapus Semua ({activeSubjectFolder.questionCount})</span>
            </button>
          )}
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="rounded-2xl bg-amber-50/90 border border-amber-200/90 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
          <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Hak Akses Guru:</strong> Anda dapat melihat seluruh soal di Bank Soal, mengekspor, serta mengimpor/membuat soal baru. Aksi ubah mata pelajaran dan hapus hanya berlaku pada soal yang Anda buat sendiri; soal milik Admin atau guru lain terlindungi.
          </p>
        </div>
      )}

      {/* Moodle-Style Kategori / Sub-Folder Paket Soal */}
      <div className="cbt-surface rounded-2xl p-4 border border-indigo-200/70 bg-gradient-to-r from-indigo-50/60 via-white to-sky-50/50 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <label
              htmlFor="bank-category-select"
              className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FolderTree className="w-4 h-4 text-indigo-600" />
              <span>Kategori:</span>
            </label>
            <select
              id="bank-category-select"
              value={showAllCategoriesInSubject ? 'ALL' : selectedCategory}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedIds([]);
                if (val === 'ALL') {
                  setSelectedCategory('ALL');
                  setShowAllCategoriesInSubject(true);
                } else {
                  setSelectedCategory(val);
                  setShowAllCategoriesInSubject(false);
                }
              }}
              className="px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-semibold text-slate-800 min-w-[220px] max-w-full cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400/35"
            >
              <option value="ALL">
                Semua Kategori ({activeSubjectFolder.questionCount})
              </option>
              {activeSubjectCategories.map((cat) => (
                <option key={cat.key} value={cat.name}>
                  {cat.name} ({cat.count})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setNewCategoryName('');
                setCreateCategoryOpen(true);
              }}
              className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>+ Buat Kategori</span>
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showAllCategoriesInSubject}
              onChange={(e) => {
                const checked = e.target.checked;
                setShowAllCategoriesInSubject(checked);
                setSelectedIds([]);
                if (!checked && selectedCategory === 'ALL') {
                  const firstWithQuestions =
                    activeSubjectCategories.find((c) => c.count > 0) ??
                    activeSubjectCategories[0];
                  if (firstWithQuestions) {
                    setSelectedCategory(firstWithQuestions.name);
                  }
                }
              }}
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
            />
            <span>Tampilkan juga soal dari semua kategori mapel ini</span>
          </label>
        </div>

        {/* Filter Pencarian, Mapel & Tipe Soal */}
        <div className="pt-2.5 border-t border-slate-200/70 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
              placeholder={`Cari pertanyaan di ${activeSubjectFolder.name}...`}
              className="w-full pl-9 pr-8 py-2 rounded-xl cbt-inset text-xs text-slate-800 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Pindah Folder Mata Pelajaran"
              value={activeSubjectFolder.key}
              onChange={(e) => {
                const target = subjectFolders.find((f) => f.key === e.target.value);
                if (target) {
                  handleOpenSubjectFolder(target.key, target.name);
                }
              }}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700"
            >
              {subjectFolders.map((folder) => (
                <option key={folder.key} value={folder.key}>
                  {folder.name} ({folder.questionCount})
                </option>
              ))}
            </select>
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Tipe Soal</option>
            <option value="multiple_choice">Pilihan Ganda</option>
            <option value="multiple_select">PG Kompleks</option>
            <option value="true_false">Benar / Salah</option>
            <option value="short_answer">Isian Singkat</option>
            <option value="essay">Esai</option>
            <option value="matching">Mencocokkan</option>
            <option value="ordering">Mengurutkan</option>
            <option value="cloze_select">Rumpang (Dropdown)</option>
            <option value="drag_drop_text">Seret &amp; Lepas ke Teks</option>
            <option value="numerical">Numerik Eksak</option>
            <option value="description">Deskripsi / Wacana</option>
          </select>
        </div>
      </div>

      {/* Bilah Aksi Massal saat >= 1 soal dicentang */}
      {selectedIds.length > 0 && (
        <div className="cbt-surface rounded-2xl p-4 border border-pink-200/80 bg-gradient-to-r from-pink-50/70 via-white to-sky-50/70 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold tabular-nums">
              {selectedIds.length} Soal Terpilih
            </span>

            {/* Pindahkan / Ubah Mata Pelajaran & Kategori Massal */}
            {(isSuperAdmin || ownedSelectedIds.length > 0) ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBulkTargetCategory(
                      selectedCategory !== 'ALL'
                        ? selectedCategory
                        : activeSubjectCategories[0]?.name || DEFAULT_QUESTION_CATEGORY
                    );
                    setBulkNewCategoryName('');
                    setBulkMoveCatMode('existing');
                    setMoveCategoryModalOpen(true);
                  }}
                  className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap transition-colors"
                >
                  <FolderTree className="w-3.5 h-3.5" />
                  <span>Pindahkan ke Kategori...</span>
                </button>

                <div className="flex flex-wrap items-center gap-2 bg-white border border-pink-200/90 rounded-xl px-2.5 py-1.5">
                  <span className="text-[11px] font-bold text-slate-600 inline-flex items-center gap-1 whitespace-nowrap">
                    <FolderInput className="w-3.5 h-3.5 text-pink-600" />
                    <span>Ubah Mapel:</span>
                  </span>
                  <select
                    aria-label="Pilih Mata Pelajaran tujuan"
                    value={bulkTargetSubject}
                    onChange={(e) => setBulkTargetSubject(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-pink-400/30"
                  >
                    {bulkSubjectOptions.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!bulkTargetSubject.trim() || isBulkUpdatingSubject}
                    onClick={handleApplyBulkSubject}
                    className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap disabled:opacity-50 transition-all"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                    <span className="tabular-nums">
                      {isBulkUpdatingSubject
                        ? 'Menyimpan...'
                        : !isSuperAdmin && ownedSelectedIds.length < selectedIds.length
                          ? `Terapkan Mapel (${ownedSelectedIds.length})`
                          : `Terapkan Mapel (${isSuperAdmin ? selectedIds.length : ownedSelectedIds.length})`}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>Soal terpilih milik Admin / guru lain (tidak dapat diubah atau dihapus)</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ownedExams.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 bg-white border border-blue-200 rounded-xl px-2 py-1">
                <select
                  value={targetExamId}
                  onChange={(e) => setTargetExamId(e.target.value)}
                  className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 max-w-[180px]"
                >
                  {ownedExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAttachSelected}
                  className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Masukkan ke Ujian</span>
                </button>
              </div>
            )}
            {(isSuperAdmin || ownedSelectedIds.length > 0) && (
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() =>
                  setConfirmDelete({
                    mode: 'selected',
                    ids: isSuperAdmin ? selectedIds : ownedSelectedIds,
                  })
                }
                className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="tabular-nums">
                  {!isSuperAdmin && ownedSelectedIds.length < selectedIds.length
                    ? `Hapus Milik Anda (${ownedSelectedIds.length})`
                    : `Hapus Terpilih (${isSuperAdmin ? selectedIds.length : ownedSelectedIds.length})`}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {(feedback || externalNotice) && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-700">
          {feedback || externalNotice}
        </div>
      )}

      {/* Questions List */}
      <div className="cbt-surface rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200/80 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
          <button
            type="button"
            onClick={toggleSelectAll}
            className="flex items-center gap-2 font-semibold hover:text-slate-900 cursor-pointer"
          >
            {allFilteredSelected ? (
              <CheckSquare className="w-4 h-4 text-blue-600" />
            ) : (
              <Square className="w-4 h-4 text-slate-400" />
            )}
            <span>Pilih Semua ({filtered.length})</span>
          </button>
          <span className="tabular-nums">
            Menampilkan {filtered.length} dari {activeSubjectFolder.questionCount} soal di {activeSubjectFolder.name}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Belum ada soal di folder {activeSubjectFolder.name} yang sesuai filter. Klik tombol Impor Soal untuk menambahkan soal baru.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/70">
            {filtered.map((q) => {
              const checked = selectedIds.includes(q.id);
              const isOwned = ownedQuestionIdSet.has(q.id);
              return (
                <div
                  key={q.id}
                  className={`p-4 md:p-5 flex items-start gap-3.5 transition-colors ${
                    checked ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSelect(q.id)}
                    className="mt-1 text-slate-400 hover:text-blue-600 cursor-pointer shrink-0"
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-blue-700">{q.subject}</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold text-[11px]">
                        <FolderTree className="w-3 h-3 shrink-0" />
                        <span>{resolveQuestionCategory(q)}</span>
                      </span>
                      <span>·</span>
                      <span>{q.topic}</span>
                      <span>·</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        {formatQuestionTypeLabel(q.type)}
                      </span>
                      <span>·</span>
                      <span className="capitalize">{q.difficulty}</span>
                      <span>·</span>
                      <span>Bobot {q.weight}</span>
                      {!isOwned && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                          <Lock className="w-3 h-3 text-amber-600" />
                          <span>Milik Admin / Guru Lain</span>
                        </span>
                      )}
                    </div>

                    {q.stimulus && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-700 w-full max-w-prose text-left">
                        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                          Wacana / Stimulus
                        </div>
                        <MathText text={q.stimulus} className="block w-full" />
                      </div>
                    )}

                    <div className="text-sm font-medium text-slate-800 w-full max-w-prose text-left">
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
                            alt="Ilustrasi Soal"
                            className="max-h-36 rounded-lg border border-slate-200 bg-white object-contain p-1"
                          />
                        )}
                      </div>
                    )}

                    {q.type === 'true_false' && q.options.length > 0 ? (
                      <div className="space-y-1 text-xs text-slate-600">
                        {q.options.map((stmt, sIdx) => {
                          const keyArr = Array.isArray(q.correctAnswer)
                            ? q.correctAnswer.map(Number)
                            : [Number(q.correctAnswer) || 0];
                          const isTrue = (keyArr[sIdx] ?? 0) === 0;
                          return (
                            <div key={sIdx} className="flex items-center gap-2">
                              <span
                                className={`font-bold ${
                                  isTrue ? 'text-emerald-700' : 'text-rose-600'
                                }`}
                              >
                                [{isTrue ? 'Benar' : 'Salah'}]
                              </span>
                              <MathText text={stmt} />
                            </div>
                          );
                        })}
                      </div>
                    ) : q.type === 'matching' && (q.matchingPairs?.length ?? 0) > 0 ? (
                      <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                        {(q.matchingPairs ?? []).map((p, idx) => (
                          <span key={idx} className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                            {p.left} → <strong>{p.right}</strong>
                          </span>
                        ))}
                      </div>
                    ) : q.type === 'ordering' && q.options.length > 0 ? (
                      <div className="text-xs text-slate-600">
                        Urutan: <strong className="text-emerald-700">{q.options.join(' → ')}</strong>
                      </div>
                    ) : q.type === 'numerical' && q.numericalConfig ? (
                      <div className="text-xs text-emerald-700 font-semibold">
                        Kunci: {q.numericalConfig.answer} (±{q.numericalConfig.tolerance}) {q.numericalConfig.unit ?? ''}
                      </div>
                    ) : (
                      q.options.length > 0 && (
                        <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
                          {q.options.map((opt, oIdx) => {
                            const isKey = Array.isArray(q.correctAnswer)
                              ? q.correctAnswer.includes(oIdx)
                              : Number(q.correctAnswer) === oIdx;
                            const optImg = q.optionImages?.[oIdx];
                            return (
                              <span
                                key={oIdx}
                                className={`inline-flex items-center gap-1.5 ${
                                  isKey ? 'font-bold text-emerald-700' : ''
                                }`}
                              >
                                {q.type === 'multiple_select' ? (
                                  <span
                                    className={`w-3.5 h-3.5 rounded-[3px] border inline-flex items-center justify-center text-[9px] shrink-0 ${
                                      isKey
                                        ? 'bg-emerald-600 border-emerald-600 text-white'
                                        : 'border-slate-400 bg-white'
                                    }`}
                                  >
                                    {isKey ? '✓' : ''}
                                  </span>
                                ) : (
                                  <span>{String.fromCharCode(65 + oIdx)}.</span>
                                )}
                                {opt && <MathText text={opt} />}
                                {optImg && (
                                  isVideoMedia(optImg) ? (
                                    <video
                                      controls
                                      src={optimizeCloudinaryMediaUrl(optImg)}
                                      className="h-14 max-w-[120px] rounded border border-slate-200 bg-black/5"
                                    />
                                  ) : isAudioMedia(optImg) ? (
                                    <audio
                                      controls
                                      src={optimizeCloudinaryMediaUrl(optImg)}
                                      className="h-7 max-w-[150px]"
                                    />
                                  ) : (
                                    <img
                                      src={optImg}
                                      alt={`Opsi ${oIdx + 1}`}
                                      className="h-8 w-8 object-contain rounded border border-slate-200 bg-white"
                                    />
                                  )
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )
                    )}
                  </div>

                  {isOwned ? (
                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(q.id)}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                      title="Hapus soal dari bank"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : (
                    <span
                      className="p-2 rounded-lg text-amber-500/80 shrink-0"
                      title="Soal milik Admin / guru lain tidak dapat diubah atau dihapus"
                    >
                      <Lock className="w-4 h-4" />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bank-bulk-delete-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h3 id="bank-bulk-delete-title" className="text-base font-bold text-slate-900">
                  {confirmDelete.mode === 'all'
                    ? 'Hapus Semua Soal'
                    : 'Hapus Soal Terpilih'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {confirmDelete.mode === 'all'
                    ? `Apakah Anda yakin ingin menghapus seluruh ${confirmDelete.ids.length} soal pada folder ${activeSubjectFolder.name}? Tindakan ini tidak dapat dibatalkan.`
                    : `Apakah Anda yakin ingin menghapus ${confirmDelete.ids.length} soal yang dipilih dari Bank Soal? Tindakan ini tidak dapat dibatalkan.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() => setConfirmDelete(null)}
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
                    : confirmDelete.mode === 'all'
                      ? 'Ya, Hapus Semua'
                      : `Ya, Hapus (${confirmDelete.ids.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Buat Kategori Baru */}
      {createCategoryOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateCategory}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                  <FolderPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 font-display">
                    Buat Kategori / Paket Soal Baru
                  </h3>
                  <p className="text-xs text-slate-500">
                    Folder Mapel: <strong>{activeSubjectFolder.name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateCategoryOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Nama Kategori / Paket Soal
              </label>
              <input
                type="text"
                required
                autoFocus
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder='Contoh: ASAS Kelas 7 - Paket A, Ulangan Bab 3'
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400/35"
              />
              <p className="text-[11px] text-slate-500">
                Kategori baru langsung tersimpan dan dapat dipilih saat mengimpor atau membuat soal baru.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={creatingCategory}
                onClick={() => setCreateCategoryOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creatingCategory || !newCategoryName.trim()}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{creatingCategory ? 'Menyimpan...' : 'Simpan Kategori'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pindahkan Soal Massal ke Kategori */}
      {moveCategoryModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                  <FolderTree className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 font-display">
                    Pindahkan Soal ke Kategori
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isSuperAdmin ? selectedIds.length : ownedSelectedIds.length} soal terpilih pada mapel{' '}
                    <strong>{activeSubjectFolder.name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoveCategoryModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 p-1 w-full">
              <button
                type="button"
                onClick={() => setBulkMoveCatMode('existing')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  bulkMoveCatMode === 'existing'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Pilih Kategori Tersedia
              </button>
              <button
                type="button"
                onClick={() => setBulkMoveCatMode('new')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  bulkMoveCatMode === 'new'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                + Buat Kategori Baru
              </button>
            </div>

            {bulkMoveCatMode === 'existing' ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Kategori Tujuan
                </label>
                <select
                  value={bulkTargetCategory}
                  onChange={(e) => setBulkTargetCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400/35"
                >
                  {activeSubjectCategories.map((cat) => (
                    <option key={cat.key} value={cat.name}>
                      {cat.name} ({cat.count})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Nama Kategori Baru
                </label>
                <input
                  type="text"
                  autoFocus
                  value={bulkNewCategoryName}
                  onChange={(e) => setBulkNewCategoryName(e.target.value)}
                  placeholder='Contoh: ASAS Kelas 8 - Paket B'
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-emerald-300 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-400/35"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isBulkUpdatingCategory}
                onClick={() => setMoveCategoryModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  isBulkUpdatingCategory ||
                  (bulkMoveCatMode === 'new' ? !bulkNewCategoryName.trim() : !bulkTargetCategory.trim())
                }
                onClick={handleApplyBulkCategory}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>
                  {isBulkUpdatingCategory
                    ? 'Memindahkan...'
                    : `Pindahkan (${isSuperAdmin ? selectedIds.length : ownedSelectedIds.length} Soal)`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <CloudImportModal
        open={importOpen}
        defaultSubject={activeSubjectFolder.name}
        defaultCategory={
          !showAllCategoriesInSubject && selectedCategory !== 'ALL'
            ? selectedCategory
            : DEFAULT_QUESTION_CATEGORY
        }
        subjectOptions={subjects}
        categoriesBySubject={categoriesMap}
        existingQuestions={bankQuestions}
        onClose={() => setImportOpen(false)}
        onConfirmImport={(qs) => onBulkImport(qs)}
        onRegisterCategory={onRegisterCategory}
        onImportSuccess={(msg) => {
          setFeedback(msg);
          setTimeout(() => setFeedback(''), 5000);
        }}
      />
    </div>
  );
};
