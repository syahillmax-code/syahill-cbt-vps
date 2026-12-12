import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Eye,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Grid3X3,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { makeExtraTimeCompositeKey, supabaseDb } from '../lib/supabaseDb';
import type {
  ActiveProctoringSession,
  AuthSession,
  CbtDatabase,
  Exam,
  ExamResult,
  Question,
  Student,
} from '../types';
import { hasSuperAdminPrivileges, resolveSessionTeacher } from '../utils/accessControl';
import {
  collectUniqueSubjects,
  DEFAULT_SMP_SUBJECTS,
  isExamScopedToTeacher,
  normalizeSubjectKey,
  readLocalCustomSubjects,
  splitTeacherSubjects,
} from '../utils/examCategories';
import { isQuestionAnswerCorrect } from '../utils/grading';
import { formatIndonesianDateTime, formatTimeClock } from '../utils/mathAndText';
import {
  buildStudentAnswerMatrix,
  exportRekapitulasiToExcel,
  formatQuestionKey,
  indexToLetter,
  isAnswerBlank,
  printRekapitulasiToPdf,
  type ItemAnalysisRow,
  type StudentAnswerMatrixRow,
  type StudentPreviewRow,
  type SummaryStats,
} from '../utils/resultsExport';
import { MathText } from './MathText';
import { useSubjectBanners } from '../hooks/useSubjectBanners';
import {
  SubjectBannerHeaderControls,
  SubjectBannerUploaderHost,
  SubjectFolderCard,
} from './SubjectFolderCard';

interface ResultsAnalyticsViewProps {
  db: CbtDatabase;
  session?: AuthSession;
  cloudConnected?: boolean;
  onRefreshResults?: (examId?: string) => Promise<void>;
  onGradeEssay: (
    resultId: string,
    essayScores: Record<string, number>,
    essayNotes: Record<string, string>
  ) => Promise<void>;
  onDeleteResult: (resultId: string) => Promise<void>;
}

const FOLDER_PALETTES = [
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

type ReportTab = 'preview' | 'item_analysis' | 'student_answers';

function normalizeIdKey(val: unknown): string {
  return String(val ?? '').trim().toLowerCase();
}

function normalizeNisnExact(val: unknown): string {
  return String(val ?? '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

function normalizeNisnNoLeadingZeros(val: unknown): string {
  const digits = String(val ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  return digits.replace(/^0+/, '') || '0';
}

function normalizeStudentNameKey(val: unknown): string {
  return String(val ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeClassKey(val: unknown): string {
  return String(val ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export const ResultsAnalyticsView: React.FC<ResultsAnalyticsViewProps> = ({
  db,
  session,
  cloudConnected = false,
  onRefreshResults,
  onGradeEssay,
  onDeleteResult,
}) => {
  const [selectedSubjectKey, setSelectedSubjectKey] = useState<string | null>(null);
  const [tab, setTab] = useState<ReportTab>('preview');
  const [examFilter, setExamFilter] = useState<string>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'done' | 'not_started'>('all');
  const [refreshingResults, setRefreshingResults] = useState<boolean>(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');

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

  // Inline confirmation for Reset/Delete result (no window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<{
    result: ExamResult;
    studentName: string;
    studentNisn: string;
    className: string;
  } | null>(null);
  const [deleteFeedback, setDeleteFeedback] = useState<string>('');
  const [deleteError, setDeleteError] = useState<string>('');

  // Tambahan Waktu Darurat per Siswa (Extra Time) & Sesi Peserta Aktif
  const [activeSessions, setActiveSessions] = useState<ActiveProctoringSession[]>([]);
  const [extraTimesByKey, setExtraTimesByKey] = useState<Record<string, number>>({});
  const [openExtraTimeRowKey, setOpenExtraTimeRowKey] = useState<string | null>(null);
  const [addingExtraTimeKey, setAddingExtraTimeKey] = useState<string | null>(null);

  // Student Detail Answer Modal
  const [detailMatrixRow, setDetailMatrixRow] = useState<StudentAnswerMatrixRow | null>(null);
  const [detailHighlightQuestionId, setDetailHighlightQuestionId] = useState<string | null>(null);

  // Essay Grading Modal
  const [essayModalOpen, setEssayModalOpen] = useState<boolean>(false);
  const [gradingResultId, setGradingResultId] = useState<string | null>(null);
  const [essayScores, setEssayScores] = useState<Record<string, number>>({});
  const [essayNotes, setEssayNotes] = useState<Record<string, string>>({});
  const [savingEssay, setSavingEssay] = useState<boolean>(false);

  const hasManualExamSelectRef = React.useRef(false);

  const matchedTeacher = useMemo(
    () => resolveSessionTeacher(session, db.teachers),
    [session, db.teachers]
  );
  const isSuperAdmin = useMemo(
    () => hasSuperAdminPrivileges(session, db.teachers),
    [session, db.teachers]
  );
  const isTeacherScoped = Boolean(session && !isSuperAdmin);

  const examByIdNormalized = useMemo(() => {
    const map = new Map<string, Exam>();
    for (const ex of db.exams) {
      map.set(normalizeIdKey(ex.id), ex);
    }
    return map;
  }, [db.exams]);

  const subjectFolders = useMemo(() => {
    const teacherSubjects = db.teachers.flatMap((t) => splitTeacherSubjects(t.subject));
    const uniqueNames = collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...(db.settings.customSubjects ?? []),
      ...readLocalCustomSubjects(),
      ...db.exams.map((ex) => ex.subject),
      ...teacherSubjects,
    ]);

    const allFolders = uniqueNames.map((name) => {
      const key = normalizeSubjectKey(name);
      const exams = db.exams.filter((ex) => normalizeSubjectKey(ex.subject) === key);
      const examIdSet = new Set(exams.map((ex) => normalizeIdKey(ex.id)));
      const folderResults = db.results.filter((r) => {
        const resExamKey = normalizeIdKey(r.examId);
        if (examIdSet.has(resExamKey)) return true;
        if (!examByIdNormalized.has(resExamKey) && normalizeSubjectKey(r.subject) === key) {
          return true;
        }
        return false;
      });
      const pendingEssays = folderResults.filter((r) => r.needsManualGrading).length;
      return {
        key,
        name,
        exams,
        examIdSet,
        examCount: exams.length,
        participantCount: folderResults.length,
        pendingEssays,
      };
    });

    if (!isTeacherScoped || !matchedTeacher) {
      return allFolders;
    }

    const teacherDirectKeys = new Set(
      splitTeacherSubjects(matchedTeacher.subject).map((sub) => normalizeSubjectKey(sub))
    );
    const scopedFolders = allFolders.filter((folder) => {
      if (teacherDirectKeys.has(folder.key)) return true;
      return folder.exams.some((ex) => isExamScopedToTeacher(ex, matchedTeacher));
    });

    // Jika akun guru belum memiliki mapel eksplisit maupun ujian terkait, tampilkan seluruh folder agar tidak kosong total
    return scopedFolders.length > 0 || teacherDirectKeys.size > 0 ? scopedFolders : allFolders;
  }, [db.exams, db.results, db.teachers, db.settings.customSubjects, examByIdNormalized, isTeacherScoped, matchedTeacher]);

  const activeSubjectFolder = useMemo(
    () =>
      selectedSubjectKey
        ? subjectFolders.find((folder) => folder.key === selectedSubjectKey) ?? null
        : null,
    [subjectFolders, selectedSubjectKey]
  );

  const subjectExams = useMemo(
    () => (activeSubjectFolder ? activeSubjectFolder.exams : []),
    [activeSubjectFolder]
  );

  const totalOverviewExams = useMemo(
    () => subjectFolders.reduce((sum, folder) => sum + folder.examCount, 0),
    [subjectFolders]
  );

  const totalOverviewParticipants = useMemo(
    () => subjectFolders.reduce((sum, folder) => sum + folder.participantCount, 0),
    [subjectFolders]
  );

  const handleOpenSubjectFolder = useCallback((folderKey: string, folderExams: Exam[]) => {
    hasManualExamSelectRef.current = false;
    setSelectedSubjectKey(folderKey);
    setExamFilter(folderExams[0]?.id ?? 'ALL');
    setClassFilter('ALL');
    setSearchQuery('');
    setStatusFilter('all');
    setTab('preview');
  }, []);

  const handleBackToAllSubjects = useCallback(() => {
    setSelectedSubjectKey(null);
    setConfirmDeleteId(null);
  }, []);

  // Auto-sync examFilter inside the active subject folder when exams load or change
  useEffect(() => {
    if (!activeSubjectFolder) return;
    if (subjectExams.length === 0) {
      if (examFilter !== 'ALL') {
        setExamFilter('ALL');
      }
      return;
    }
    if (examFilter === 'ALL') {
      if (!hasManualExamSelectRef.current) {
        setExamFilter(subjectExams[0].id);
      }
      return;
    }
    const stillExistsInSubject = subjectExams.some((e) => e.id === examFilter);
    if (!stillExistsInSubject) {
      setExamFilter(subjectExams[0].id);
    }
  }, [activeSubjectFolder, subjectExams, examFilter]);

  const triggerFreshResultsFetch = useCallback(
    async (targetExamId?: string) => {
      if (!onRefreshResults) return;
      setRefreshingResults(true);
      try {
        await onRefreshResults(targetExamId);
        setLastRefreshedAt(new Date().toISOString());
      } finally {
        setRefreshingResults(false);
      }
    },
    [onRefreshResults]
  );

  // Tarik data hasil ujian terbaru langsung dari Supabase saat halaman dibuka atau ujian yang dipilih berubah
  useEffect(() => {
    if (
      selectedSubjectKey &&
      examFilter === 'ALL' &&
      subjectExams.length > 0 &&
      !hasManualExamSelectRef.current
    ) {
      return;
    }
    const targetId =
      selectedSubjectKey && examFilter !== 'ALL' ? examFilter : undefined;
    void triggerFreshResultsFetch(targetId);
  }, [selectedSubjectKey, examFilter, subjectExams.length, triggerFreshResultsFetch]);

  const selectedExam: Exam | null = useMemo(() => {
    if (!activeSubjectFolder || examFilter === 'ALL') return null;
    return subjectExams.find((e) => e.id === examFilter) ?? null;
  }, [activeSubjectFolder, subjectExams, examFilter]);

  // Tarik sesi peserta aktif & catatan tambahan waktu (exam_extra_times) secara real-time
  useEffect(() => {
    if (!selectedSubjectKey) return;
    let active = true;

    const loadActiveAndExtraTimes = async () => {
      try {
        const [sessions, extraRows] = await Promise.all([
          supabaseDb.fetchActiveProctoringSessions(90_000).catch(() => []),
          supabaseDb.fetchExamExtraTimes(selectedExam?.id).catch(() => []),
        ]);
        if (!active) return;
        setActiveSessions(Array.isArray(sessions) ? sessions : []);
        const nextMap: Record<string, number> = {};
        for (const rec of extraRows) {
          if (rec.extraMinutes > 0) {
            nextMap[makeExtraTimeCompositeKey(rec.examId, rec.studentId)] = rec.extraMinutes;
          }
        }
        setExtraTimesByKey(nextMap);
      } catch {
        // Ignore transient network errors
      }
    };

    void loadActiveAndExtraTimes();

    const unsubExtraTimes = supabaseDb.subscribeExamExtraTimes({
      examId: selectedExam?.id,
      onChange: (record) => {
        if (!active) return;
        const candidateKeys = new Set<string>([
          makeExtraTimeCompositeKey(record.examId, record.studentId),
        ]);
        if (record.rawExamId || record.rawStudentId) {
          candidateKeys.add(
            makeExtraTimeCompositeKey(
              record.rawExamId || record.examId,
              record.rawStudentId || record.studentId
            )
          );
          if (record.rawExamId) {
            candidateKeys.add(makeExtraTimeCompositeKey(record.rawExamId, record.studentId));
          }
          if (record.rawStudentId) {
            candidateKeys.add(makeExtraTimeCompositeKey(record.examId, record.rawStudentId));
          }
        }
        setExtraTimesByKey((prev) => {
          const next = { ...prev };
          if (record.extraMinutes > 0) {
            for (const key of candidateKeys) {
              next[key] = record.extraMinutes;
            }
          } else {
            for (const key of candidateKeys) {
              delete next[key];
            }
          }
          return next;
        });
      },
    });

    const pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadActiveAndExtraTimes();
    }, 25_000);

    return () => {
      active = false;
      unsubExtraTimes();
      window.clearInterval(pollTimer);
    };
  }, [selectedExam?.id, selectedSubjectKey]);

  const activeInExamSessionByStudentKey = useMemo(() => {
    const map = new Map<string, ActiveProctoringSession>();
    for (const s of activeSessions) {
      if (s.activityStatus !== 'in_exam' || !s.examId) continue;
      if (selectedExam && normalizeIdKey(s.examId) !== normalizeIdKey(selectedExam.id)) {
        continue;
      }
      if (
        !selectedExam &&
        activeSubjectFolder &&
        !activeSubjectFolder.examIdSet.has(normalizeIdKey(s.examId))
      ) {
        continue;
      }
      const sidKey = normalizeIdKey(s.studentId);
      if (sidKey) map.set(sidKey, s);
    }
    return map;
  }, [activeSessions, activeSubjectFolder, selectedExam]);

  const handleGrantRowExtraTime = useCallback(
    async (examId: string, studentId: string, studentName: string, addMinutes: number) => {
      const cleanExamId = examId.trim();
      const cleanStudentId = studentId.trim();
      if (!cleanExamId || !cleanStudentId) return;
      const compositeKey = makeExtraTimeCompositeKey(cleanExamId, cleanStudentId);
      setAddingExtraTimeKey(compositeKey);
      setDeleteError('');
      try {
        const res = await supabaseDb.addStudentExtraTime(cleanExamId, cleanStudentId, addMinutes);
        setExtraTimesByKey((prev) => ({
          ...prev,
          [compositeKey]: res.extraMinutes,
        }));
        setOpenExtraTimeRowKey(null);
        setDeleteFeedback(
          `Tambahan waktu +${addMinutes} menit berhasil diberikan kepada ${studentName} (Total tambahan: +${res.extraMinutes} menit).`
        );
      } catch (err) {
        setDeleteError(
          err instanceof Error
            ? err.message
            : `Gagal memberikan tambahan waktu kepada ${studentName}. Silakan coba lagi.`
        );
      } finally {
        setAddingExtraTimeKey(null);
      }
    },
    []
  );

  // For tabs that require a specific exam (Item Analysis & Analisa Jawaban Siswa), fall back to first exam in active subject
  const activeAnalysisExam: Exam | null = useMemo(() => {
    if (!activeSubjectFolder) return null;
    return selectedExam ?? subjectExams[0] ?? null;
  }, [activeSubjectFolder, selectedExam, subjectExams]);

  // Fast student lookup indices by ID, exact/no-leading-zero NISN, and normalized full name
  const studentLookup = useMemo(() => {
    const byId = new Map<string, Student>();
    const byNisnExact = new Map<string, Student>();
    const byNisnNoZero = new Map<string, Student>();
    const byName = new Map<string, Student>();
    for (const st of db.students) {
      const idKey = normalizeIdKey(st.id);
      if (idKey) byId.set(idKey, st);
      const nisnEx = normalizeNisnExact(st.nisn);
      if (nisnEx) byNisnExact.set(nisnEx, st);
      const nisnNz = normalizeNisnNoLeadingZeros(st.nisn);
      if (nisnNz) byNisnNoZero.set(nisnNz, st);
      const nameKey = normalizeStudentNameKey(st.name);
      if (nameKey && !byName.has(nameKey)) byName.set(nameKey, st);
    }
    const resolveForResult = (res: ExamResult): Student | null => {
      const idKey = normalizeIdKey(res.studentId);
      if (idKey && byId.has(idKey)) return byId.get(idKey) ?? null;
      const nisnEx = normalizeNisnExact(res.studentNisn);
      if (nisnEx && byNisnExact.has(nisnEx)) return byNisnExact.get(nisnEx) ?? null;
      const nisnNz = normalizeNisnNoLeadingZeros(res.studentNisn);
      if (nisnNz && byNisnNoZero.has(nisnNz)) return byNisnNoZero.get(nisnNz) ?? null;
      const nameKey = normalizeStudentNameKey(res.studentName);
      if (nameKey && byName.has(nameKey)) return byName.get(nameKey) ?? null;
      return null;
    };
    return { resolveForResult };
  }, [db.students]);

  // Class options derived from db.classes + any className present in students/results
  const classOptions = useMemo(() => {
    const map = new Map<string, { id?: string; name: string }>();
    for (const c of db.classes) {
      if (c.name.trim()) {
        map.set(c.name.trim(), { id: c.id, name: c.name.trim() });
      }
    }
    for (const s of db.students) {
      if (s.className?.trim() && !map.has(s.className.trim())) {
        map.set(s.className.trim(), { id: s.classId, name: s.className.trim() });
      }
    }
    for (const r of db.results) {
      if (r.className?.trim() && !map.has(r.className.trim())) {
        map.set(r.className.trim(), { name: r.className.trim() });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [db.classes, db.students, db.results]);

  const selectedClassLabel = classFilter === 'ALL' ? 'Semua Kelas' : classFilter;

  const resultMatchesClassFilter = useCallback(
    (r: ExamResult): boolean => {
      if (classFilter === 'ALL') return true;
      const targetKey = normalizeClassKey(classFilter);
      if (normalizeClassKey(r.className) === targetKey) return true;
      const matchedStudent = studentLookup.resolveForResult(r);
      if (matchedStudent && normalizeClassKey(matchedStudent.className) === targetKey) {
        return true;
      }
      return false;
    },
    [classFilter, studentLookup]
  );

  // Filtered submitted results matching activeSubjectFolder, examFilter & classFilter
  const filteredResults = useMemo(() => {
    if (!activeSubjectFolder) return [];
    const targetExamKey = normalizeIdKey(examFilter);
    return db.results.filter((r) => {
      const resExamKey = normalizeIdKey(r.examId);
      if (examFilter !== 'ALL') {
        if (resExamKey !== targetExamKey) return false;
      } else {
        const inFolderByExam = activeSubjectFolder.examIdSet.has(resExamKey);
        const inFolderByLegacySubject =
          !examByIdNormalized.has(resExamKey) &&
          normalizeSubjectKey(r.subject) === activeSubjectFolder.key;
        if (!inFolderByExam && !inFolderByLegacySubject) return false;
      }
      if (!resultMatchesClassFilter(r)) return false;
      return true;
    });
  }, [db.results, activeSubjectFolder, examByIdNormalized, examFilter, resultMatchesClassFilter]);

  // Results specifically for activeAnalysisExam + classFilter
  const analysisExamResults = useMemo(() => {
    if (!activeAnalysisExam) return [];
    const targetExamKey = normalizeIdKey(activeAnalysisExam.id);
    return db.results.filter((r) => {
      if (normalizeIdKey(r.examId) !== targetExamKey) return false;
      if (!resultMatchesClassFilter(r)) return false;
      return true;
    });
  }, [db.results, activeAnalysisExam, resultMatchesClassFilter]);

  // Ordered questions for activeAnalysisExam
  const analysisQuestions: Question[] = useMemo(() => {
    if (!activeAnalysisExam) return [];
    const byId = new Map(db.questions.map((q) => [q.id, q]));
    const ordered = activeAnalysisExam.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => Boolean(q));
    if (ordered.length > 0) return ordered;
    return db.questions.filter((q) => q.examId === activeAnalysisExam.id);
  }, [activeAnalysisExam, db.questions]);

  const gradableAnalysisQuestions = useMemo(
    () => analysisQuestions.filter((q) => q.type !== 'description'),
    [analysisQuestions]
  );

  // Build Pratinjau Laporan Siswa rows (includes BOTH submitted students AND "Belum Mengerjakan" students)
  const previewRows: StudentPreviewRow[] = useMemo(() => {
    const rows: StudentPreviewRow[] = [];

    if (selectedExam) {
      // Latest result per student for this exam (matched by student_id, exact/stripped NISN, or full name)
      const resultByStudentId = new Map<string, ExamResult>();
      const resultByNisnExact = new Map<string, ExamResult>();
      const resultByNisnNoZero = new Map<string, ExamResult>();
      const resultByName = new Map<string, ExamResult>();

      for (const res of filteredResults) {
        const sidKey = normalizeIdKey(res.studentId);
        if (sidKey && !resultByStudentId.has(sidKey)) {
          resultByStudentId.set(sidKey, res);
        }
        const nisnEx = normalizeNisnExact(res.studentNisn);
        if (nisnEx && !resultByNisnExact.has(nisnEx)) {
          resultByNisnExact.set(nisnEx, res);
        }
        const nisnNz = normalizeNisnNoLeadingZeros(res.studentNisn);
        if (nisnNz && !resultByNisnNoZero.has(nisnNz)) {
          resultByNisnNoZero.set(nisnNz, res);
        }
        const nameKey = normalizeStudentNameKey(res.studentName);
        if (nameKey && !resultByName.has(nameKey)) {
          resultByName.set(nameKey, res);
        }
      }

      const targetClassIdSet = new Set(selectedExam.targetClassIds ?? []);
      const targetClassNameSet = new Set(
        db.classes
          .filter((c) => targetClassIdSet.has(c.id))
          .map((c) => normalizeClassKey(c.name))
      );
      const explicitTargetClasses = (selectedExam.targetClasses ?? [])
        .map((t) => normalizeClassKey(t))
        .filter((t) => t && t !== 'all' && t !== 'semua' && t !== 'semua kelas');
      const hasExplicitClassTargeting =
        targetClassIdSet.size > 0 || explicitTargetClasses.length > 0;

      const usedResultIds = new Set<string>();
      const classFilterKey = normalizeClassKey(classFilter);

      const eligibleStudents = db.students.filter((st) => {
        if (classFilter !== 'ALL' && normalizeClassKey(st.className) !== classFilterKey) {
          return false;
        }
        if (!hasExplicitClassTargeting) return true;
        const stClassKey = normalizeClassKey(st.className);
        if (targetClassIdSet.has(st.classId) || targetClassNameSet.has(stClassKey)) {
          return true;
        }
        if (explicitTargetClasses.length > 0) {
          const stGradeDigits = stClassKey.match(/\d+/)?.[0] ?? '';
          return explicitTargetClasses.some((tc) => {
            if (tc === stClassKey) return true;
            const tcDigits = tc.match(/\d+/)?.[0] ?? '';
            return Boolean(tcDigits && stGradeDigits && tcDigits === stGradeDigits && !/[a-z]$/i.test(tc.replace(/^kelas\s*/i, '')));
          });
        }
        return false;
      });

      for (const st of eligibleStudents) {
        const sidKey = normalizeIdKey(st.id);
        const nisnEx = normalizeNisnExact(st.nisn);
        const nisnNz = normalizeNisnNoLeadingZeros(st.nisn);
        const nameKey = normalizeStudentNameKey(st.name);

        const res =
          (sidKey ? resultByStudentId.get(sidKey) : undefined) ??
          (nisnEx ? resultByNisnExact.get(nisnEx) : undefined) ??
          (nisnNz ? resultByNisnNoZero.get(nisnNz) : undefined) ??
          (nameKey ? resultByName.get(nameKey) : undefined) ??
          null;
        if (res) usedResultIds.add(res.id);

        const statusType: StudentPreviewRow['statusType'] = !res
          ? 'not_started'
          : res.needsManualGrading
            ? 'needs_grading'
            : res.score >= selectedExam.kkm || res.passed
              ? 'passed'
              : 'remedial';
        const statusLabel =
          statusType === 'not_started'
            ? 'Belum Mengerjakan'
            : statusType === 'needs_grading'
              ? 'Perlu Koreksi Esai'
              : statusType === 'passed'
                ? 'Lulus'
                : 'Remedial';

        rows.push({
          key: `stu-${st.id}`,
          studentId: st.id,
          studentName: st.name,
          studentNisn: st.nisn,
          className: st.className,
          result: res,
          statusType,
          statusLabel,
        });
      }

      // Include any submitted results whose student record was deleted/moved class so no score is ever hidden
      for (const res of filteredResults) {
        if (usedResultIds.has(res.id)) continue;
        const matchedStudent = studentLookup.resolveForResult(res);
        const statusType: StudentPreviewRow['statusType'] = res.needsManualGrading
          ? 'needs_grading'
          : res.score >= selectedExam.kkm || res.passed
            ? 'passed'
            : 'remedial';
        const statusLabel =
          statusType === 'needs_grading'
            ? 'Perlu Koreksi Esai'
            : statusType === 'passed'
              ? 'Lulus'
              : 'Remedial';
        rows.push({
          key: `res-${res.id}`,
          studentId: matchedStudent?.id ?? res.studentId,
          studentName: matchedStudent?.name ?? res.studentName,
          studentNisn: matchedStudent?.nisn ?? res.studentNisn,
          className: matchedStudent?.className ?? res.className,
          result: res,
          statusType,
          statusLabel,
        });
      }

      // Sort: Completed first (highest score first, then name), then Belum Mengerjakan alphabetically
      rows.sort((a, b) => {
        if (Boolean(a.result) !== Boolean(b.result)) {
          return a.result ? -1 : 1;
        }
        if (a.result && b.result && b.result.score !== a.result.score) {
          return b.result.score - a.result.score;
        }
        return a.studentName.localeCompare(b.studentName, 'id');
      });
    } else {
      // ALL exams selected: show all filtered submitted results + students who have not taken any exam
      const submittedStudentIds = new Set<string>();
      const submittedNisnsNoZero = new Set<string>();
      const submittedNames = new Set<string>();

      for (const res of filteredResults) {
        const matchedStudent = studentLookup.resolveForResult(res);
        const sidKey = normalizeIdKey(matchedStudent?.id ?? res.studentId);
        if (sidKey) submittedStudentIds.add(sidKey);
        const resSidKey = normalizeIdKey(res.studentId);
        if (resSidKey) submittedStudentIds.add(resSidKey);
        const nisnNz = normalizeNisnNoLeadingZeros(matchedStudent?.nisn ?? res.studentNisn);
        if (nisnNz) submittedNisnsNoZero.add(nisnNz);
        const nameKey = normalizeStudentNameKey(matchedStudent?.name ?? res.studentName);
        if (nameKey) submittedNames.add(nameKey);

        const statusType: StudentPreviewRow['statusType'] = res.needsManualGrading
          ? 'needs_grading'
          : res.passed
            ? 'passed'
            : 'remedial';
        const statusLabel =
          statusType === 'needs_grading'
            ? 'Perlu Koreksi Esai'
            : statusType === 'passed'
              ? 'Lulus'
              : 'Remedial';
        rows.push({
          key: `res-${res.id}`,
          studentId: matchedStudent?.id ?? res.studentId,
          studentName: matchedStudent?.name ?? res.studentName,
          studentNisn: matchedStudent?.nisn ?? res.studentNisn,
          className: matchedStudent?.className ?? res.className,
          result: res,
          statusType,
          statusLabel,
        });
      }

      const classFilterKey = normalizeClassKey(classFilter);
      const unsubmittedStudents = db.students.filter((st) => {
        if (classFilter !== 'ALL' && normalizeClassKey(st.className) !== classFilterKey) {
          return false;
        }
        if (submittedStudentIds.has(normalizeIdKey(st.id))) return false;
        const nisnNz = normalizeNisnNoLeadingZeros(st.nisn);
        if (nisnNz && submittedNisnsNoZero.has(nisnNz)) return false;
        const nameKey = normalizeStudentNameKey(st.name);
        if (nameKey && submittedNames.has(nameKey)) return false;
        return true;
      });

      for (const st of unsubmittedStudents) {
        rows.push({
          key: `stu-${st.id}`,
          studentId: st.id,
          studentName: st.name,
          studentNisn: st.nisn,
          className: st.className,
          result: null,
          statusType: 'not_started',
          statusLabel: 'Belum Mengerjakan',
        });
      }
    }

    return rows;
  }, [selectedExam, filteredResults, db.students, db.classes, classFilter, studentLookup]);

  const visiblePreviewRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return previewRows.filter((row) => {
      if (statusFilter === 'done' && !row.result) return false;
      if (statusFilter === 'not_started' && row.result) return false;
      if (!q) return true;
      return (
        row.studentName.toLowerCase().includes(q) ||
        row.studentNisn.toLowerCase().includes(q) ||
        row.className.toLowerCase().includes(q) ||
        (row.result?.examTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [previewRows, searchQuery, statusFilter]);

  // 4 Real-Time Summary Statistics Cards
  const summaryStats: SummaryStats = useMemo(() => {
    const scores = filteredResults.map((r) => Number(r.score) || 0);
    const submittedCount = scores.length;
    const average =
      submittedCount > 0 ? scores.reduce((sum, val) => sum + val, 0) / submittedCount : 0;
    const highest = submittedCount > 0 ? Math.max(...scores) : null;
    const lowest = submittedCount > 0 ? Math.min(...scores) : null;
    const passedCount = filteredResults.filter((r) => {
      if (selectedExam) return r.score >= selectedExam.kkm;
      return r.passed;
    }).length;
    const passRate = submittedCount > 0 ? (passedCount / submittedCount) * 100 : 0;

    return {
      average,
      highest,
      lowest,
      passRate,
      submittedCount,
      passedCount,
      totalStudents: previewRows.length,
    };
  }, [filteredResults, selectedExam, previewRows.length]);

  // Tab 2: Analisis Butir Soal (with difficulty & option distribution)
  const itemAnalysis: ItemAnalysisRow[] = useMemo(() => {
    if (!activeAnalysisExam) return [];
    const attempts = analysisExamResults.length;

    return gradableAnalysisQuestions.map((q, index) => {
      let answered = 0;
      let correct = 0;
      let wrong = 0;
      let blank = 0;

      const optionCounts = new Array<number>(q.options?.length ?? 0).fill(0);

      for (const r of analysisExamResults) {
        const given = r.answers?.[q.id];
        if (isAnswerBlank(q, given)) {
          blank += 1;
          continue;
        }
        answered += 1;

        if (q.type === 'multiple_choice') {
          const pickedIdx = Number(given);
          if (Number.isInteger(pickedIdx) && pickedIdx >= 0 && pickedIdx < optionCounts.length) {
            optionCounts[pickedIdx] += 1;
          }
        } else if (q.type === 'multiple_select' && Array.isArray(given)) {
          for (const rawIdx of given) {
            const pickedIdx = Number(rawIdx);
            if (Number.isInteger(pickedIdx) && pickedIdx >= 0 && pickedIdx < optionCounts.length) {
              optionCounts[pickedIdx] += 1;
            }
          }
        }

        if (isQuestionAnswerCorrect(q, given, r.essayScores)) {
          correct += 1;
        } else {
          wrong += 1;
        }
      }

      const pct = attempts > 0 ? Math.round((correct / attempts) * 100) : 0;
      const difficultyLabel =
        attempts === 0
          ? 'Belum Ada Data'
          : pct >= 75
            ? 'Mudah'
            : pct >= 40
              ? 'Sedang'
              : 'Sulit';

      const correctSet = new Set<number>(
        q.type === 'multiple_choice'
          ? [Number(q.correctAnswer)]
          : q.type === 'multiple_select' && Array.isArray(q.correctAnswer)
            ? q.correctAnswer.map(Number)
            : []
      );

      const optionDistribution =
        q.type === 'multiple_choice' || q.type === 'multiple_select'
          ? (q.options ?? []).map((optText, idx) => ({
              letter: indexToLetter(idx),
              label: optText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
              count: optionCounts[idx] ?? 0,
              pct: attempts > 0 ? Math.round(((optionCounts[idx] ?? 0) / attempts) * 100) : 0,
              isCorrect: correctSet.has(idx),
            }))
          : [];

      return {
        index: index + 1,
        question: q,
        attempts,
        answered,
        correct,
        wrong,
        blank,
        pct,
        difficultyLabel,
        shortKey: formatQuestionKey(q).shortKey,
        optionDistribution,
      };
    });
  }, [activeAnalysisExam, analysisExamResults, gradableAnalysisQuestions]);

  // Tab 3: Analisa Jawaban Siswa (Matrix)
  const studentAnswerMatrix: StudentAnswerMatrixRow[] = useMemo(() => {
    const sortedResults = [...analysisExamResults].sort((a, b) =>
      a.studentName.localeCompare(b.studentName, 'id')
    );
    return buildStudentAnswerMatrix(analysisQuestions, sortedResults);
  }, [analysisQuestions, analysisExamResults]);

  const visibleMatrixRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return studentAnswerMatrix;
    return studentAnswerMatrix.filter(
      (row) =>
        row.result.studentName.toLowerCase().includes(q) ||
        row.result.studentNisn.toLowerCase().includes(q) ||
        row.result.className.toLowerCase().includes(q)
    );
  }, [studentAnswerMatrix, searchQuery]);

  // Essay Grading candidates for the purple "Koreksi Essay" button
  const essayCandidates = useMemo(() => {
    const examIdsWithEssay = new Set(
      db.exams
        .filter((ex) =>
          ex.questionIds.some((qid) => {
            const q = db.questions.find((item) => item.id === qid);
            return q?.type === 'essay';
          })
        )
        .map((ex) => ex.id)
    );
    return filteredResults.filter(
      (r) => r.needsManualGrading || examIdsWithEssay.has(r.examId)
    );
  }, [filteredResults, db.exams, db.questions]);

  const pendingEssayCount = useMemo(
    () => essayCandidates.filter((r) => r.needsManualGrading).length,
    [essayCandidates]
  );

  const gradingResult = useMemo(
    () =>
      gradingResultId
        ? db.results.find((r) => r.id === gradingResultId) ?? null
        : null,
    [db.results, gradingResultId]
  );

  const gradingExam = gradingResult
    ? db.exams.find((e) => e.id === gradingResult.examId)
    : undefined;

  const gradingEssayQuestions = useMemo(() => {
    if (!gradingExam) return [];
    const byId = new Map(db.questions.map((q) => [q.id, q]));
    const fromIds = gradingExam.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => Boolean(q && q.type === 'essay'));
    if (fromIds.length > 0) return fromIds;
    return db.questions.filter((q) => q.examId === gradingExam.id && q.type === 'essay');
  }, [gradingExam, db.questions]);

  const selectResultForEssayGrading = (res: ExamResult) => {
    setGradingResultId(res.id);
    setEssayScores(res.essayScores ?? {});
    setEssayNotes(res.essayNotes ?? {});
  };

  const openEssayModal = (targetResult?: ExamResult) => {
    setEssayModalOpen(true);
    if (targetResult) {
      selectResultForEssayGrading(targetResult);
      return;
    }
    const firstPending =
      essayCandidates.find((r) => r.needsManualGrading) ?? essayCandidates[0] ?? null;
    if (firstPending) {
      selectResultForEssayGrading(firstPending);
    } else {
      setGradingResultId(null);
      setEssayScores({});
      setEssayNotes({});
    }
  };

  const handleSaveEssayGrading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingResult) return;
    setSavingEssay(true);
    try {
      await onGradeEssay(gradingResult.id, essayScores, essayNotes);
      // Automatically move to next pending essay student if any, else close modal
      const nextPending = essayCandidates.find(
        (r) => r.id !== gradingResult.id && r.needsManualGrading
      );
      if (nextPending) {
        selectResultForEssayGrading(nextPending);
      } else {
        setEssayModalOpen(false);
        setGradingResultId(null);
      }
    } finally {
      setSavingEssay(false);
    }
  };

  const openStudentAnswerDetail = (res: ExamResult, highlightQuestionId?: string) => {
    const exam = db.exams.find((e) => e.id === res.examId);
    const byId = new Map(db.questions.map((q) => [q.id, q]));
    const qs = exam
      ? exam.questionIds
          .map((id) => byId.get(id))
          .filter((q): q is Question => Boolean(q))
      : [];
    const fallbackQs = qs.length > 0 ? qs : db.questions.filter((q) => q.examId === res.examId);
    const built = buildStudentAnswerMatrix(fallbackQs, [res])[0] ?? null;
    setDetailMatrixRow(built);
    setDetailHighlightQuestionId(highlightQuestionId ?? null);
  };

  const clearExtraTimeKeysForResult = useCallback(
    (res?: ExamResult | null) => {
      if (!res?.examId || !res?.studentId) return;
      const resolvedStudent = studentLookup.resolveForResult(res);
      const keysToClear = new Set<string>([
        makeExtraTimeCompositeKey(res.examId, res.studentId),
      ]);
      if (resolvedStudent?.id) {
        keysToClear.add(makeExtraTimeCompositeKey(res.examId, resolvedStudent.id));
      }
      setExtraTimesByKey((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const k of keysToClear) {
          if (k in next) {
            delete next[k];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [studentLookup]
  );

  const handleConfirmDelete = async (resultId: string) => {
    const targetRes = db.results.find((r) => r.id === resultId);
    setDeletingId(resultId);
    setDeleteError('');
    try {
      await onDeleteResult(resultId);
      clearExtraTimeKeysForResult(targetRes);
      setConfirmDeleteId(null);
      if (detailMatrixRow?.result.id === resultId) {
        setDetailMatrixRow(null);
      }
      setDeleteFeedback('Hasil ujian siswa berhasil direset. Status kembali ke Belum Mengerjakan.');
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Gagal menghapus hasil nilai ujian siswa.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!permanentDeleteTarget) return;
    const { result, studentName } = permanentDeleteTarget;
    setDeletingId(result.id);
    setDeleteError('');
    try {
      await onDeleteResult(result.id);
      clearExtraTimeKeysForResult(result);
      if (detailMatrixRow?.result.id === result.id) {
        setDetailMatrixRow(null);
      }
      setPermanentDeleteTarget(null);
      const examLabel = result.examTitle || selectedExam?.title || 'Ujian';
      setDeleteFeedback(
        `Hasil nilai "${examLabel}" milik ${studentName} berhasil dihapus permanen. Status siswa kembali ke Belum Mengerjakan.`
      );
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus hasil nilai ujian dari server cloud. Silakan coba lagi.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  useEffect(() => {
    if (!deleteFeedback) return;
    const timer = window.setTimeout(() => {
      setDeleteFeedback('');
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [deleteFeedback]);

  const handleExportExcel = (forceAnswerMatrix = false) => {
    exportRekapitulasiToExcel({
      exam: selectedExam ?? activeAnalysisExam,
      classLabel: selectedClassLabel,
      stats: summaryStats,
      previewRows,
      matrixRows: studentAnswerMatrix,
      itemAnalysis,
      questions: analysisQuestions,
      prioritizeAnswerMatrix: forceAnswerMatrix || tab === 'student_answers',
    });
  };

  const handleExportPdf = (forcedMode?: ReportTab) => {
    printRekapitulasiToPdf({
      mode: forcedMode ?? tab,
      settings: db.settings,
      exam: selectedExam ?? activeAnalysisExam,
      classLabel: selectedClassLabel,
      stats: summaryStats,
      previewRows,
      itemAnalysis,
      matrixRows: studentAnswerMatrix,
      questions: analysisQuestions,
    });
  };

  // Tampilan Awal: Grid Kartu Folder Mata Pelajaran (seragam dengan Kelola Ujian)
  if (!activeSubjectFolder) {
    return (
      <div className="space-y-5">
        <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg md:text-xl font-extrabold text-slate-900 font-display">
                Rekapitulasi Nilai
              </h2>
              <span className="px-2.5 py-0.5 rounded-lg bg-pink-50 border border-pink-200 text-pink-700 text-[11px] font-bold tabular-nums">
                {subjectFolders.length} Folder Mapel · {totalOverviewExams} Paket Ujian ·{' '}
                {totalOverviewParticipants} Peserta
              </span>
              {isTeacherScoped && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-semibold">
                  <UserCheck className="w-3 h-3" />
                  <span>Mode Guru · Mapel Diampu</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Pilih folder mata pelajaran untuk membuka laporan hasil ujian, filter kelas, koreksi essay, analisis butir soal, serta ekspor PDF & Excel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <span
                className={`w-2 h-2 rounded-full ${
                  cloudConnected ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              <span>
                {refreshingResults
                  ? 'Menyinkronkan Server Cloud...'
                  : lastRefreshedAt
                    ? `Diperbarui ${formatIndonesianDateTime(lastRefreshedAt)}`
                    : 'Live Sync Server Cloud Aktif'}
              </span>
            </span>

            {onRefreshResults && (
              <button
                type="button"
                disabled={refreshingResults}
                onClick={() => void triggerFreshResultsFetch(undefined)}
                className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                title="Ambil data nilai terbaru langsung dari Server Cloud"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingResults ? 'animate-spin' : ''}`}
                />
                <span>{refreshingResults ? 'Memuat...' : 'Refresh Nilai'}</span>
              </button>
            )}
          </div>
        </div>

        {subjectFolders.length === 0 ? (
          <div className="cbt-surface rounded-2xl p-10 text-center space-y-3">
            <Folder className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-sm font-bold text-slate-800">
              Belum ada Folder Mata Pelajaran
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Belum ditemukan folder mata pelajaran yang sesuai dengan akun Anda. Hubungi Super Admin untuk melengkapi mata pelajaran yang diampu pada Data Guru.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {subjectFolders.map((folder, idx) => {
              const palette = FOLDER_PALETTES[idx % FOLDER_PALETTES.length];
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
                  topBadges={
                    folder.pendingEssays > 0 ? (
                      <span className="px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-violet-700 text-[10px] font-bold tabular-nums">
                        {folder.pendingEssays} Esai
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
                          folder.participantCount > 0
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                      >
                        {folder.participantCount} Peserta Mengerjakan
                      </span>
                    </>
                  }
                />
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Folder Breadcrumb Toolbar saat membuka salah satu Folder Mapel */}
      <div className="space-y-2.5">
        <div className="cbt-surface rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50/60 via-white to-sky-50/60">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleBackToAllSubjects}
              className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Semua Mapel</span>
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm">
                <FolderOpen className="w-4.5 h-4.5" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900 font-display leading-tight">
                  {activeSubjectFolder.name}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {activeSubjectFolder.examCount} Paket Ujian ·{' '}
                  {activeSubjectFolder.participantCount} Peserta Mengerjakan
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

      {/* Top Header & Quick Action Bar */}
      <div className="cbt-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg md:text-xl font-extrabold text-slate-900 font-display">
              Rekapitulasi Nilai — {activeSubjectFolder.name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau rekap nilai, tingkat kelulusan, analisis butir soal, dan matriks analisa jawaban siswa untuk mata pelajaran {activeSubjectFolder.name}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Filter Ujian khusus Mapel Aktif */}
            <select
              aria-label="Filter Ujian"
              value={examFilter}
              onChange={(e) => {
                hasManualExamSelectRef.current = true;
                setExamFilter(e.target.value);
              }}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 min-w-[180px] max-w-[260px] focus:outline-none focus:ring-2 focus:ring-pink-400/40"
            >
              <option value="ALL">Semua Ujian ({activeSubjectFolder.name})</option>
              {subjectExams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                </option>
              ))}
            </select>

            {/* Filter Kelas */}
            <select
              aria-label="Filter Kelas"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 min-w-[140px] focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            >
              <option value="ALL">Semua Kelas</option>
              {classOptions.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            {/* Tombol Refresh Nilai Langsung dari Supabase */}
            {onRefreshResults && (
              <button
                type="button"
                disabled={refreshingResults}
                onClick={() =>
                  void triggerFreshResultsFetch(examFilter === 'ALL' ? undefined : examFilter)
                }
                className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                title="Ambil data nilai terbaru langsung dari Server Cloud"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingResults ? 'animate-spin' : ''}`}
                />
                <span>{refreshingResults ? 'Memuat...' : 'Refresh Nilai'}</span>
              </button>
            )}

            {/* Action Buttons: Red PDF, Green Excel, Purple Koreksi Essay */}
            <button
              type="button"
              onClick={() => handleExportPdf()}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white text-xs font-bold shadow-sm shadow-rose-600/20 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Cetak / Unduh Laporan PDF"
            >
              <FileText className="w-4 h-4" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportExcel(false)}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold shadow-sm shadow-emerald-600/20 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Unduh Rekap Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() => openEssayModal()}
              className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 active:bg-violet-800 text-white text-xs font-bold shadow-sm shadow-violet-600/20 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Koreksi Jawaban Essay Siswa"
            >
              <PenLine className="w-4 h-4" />
              <span>Koreksi Essay</span>
              {pendingEssayCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-md bg-white/25 text-[10px] font-extrabold tabular-nums">
                  {pendingEssayCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Dynamic Report Title Banner */}
        <div className="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm md:text-base font-extrabold text-slate-900 font-display">
              Laporan Hasil:{' '}
              {selectedExam ? selectedExam.title : `Semua Ujian (${activeSubjectFolder.name})`}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Kelas: <span className="font-semibold text-slate-700">{selectedClassLabel}</span>
              {' · '}Mata Pelajaran:{' '}
              <span className="font-semibold text-slate-700">
                {selectedExam ? selectedExam.subject : activeSubjectFolder.name}
              </span>
              {selectedExam && (
                <>
                  {' '}
                  · KKM:{' '}
                  <span className="font-semibold text-slate-700">{selectedExam.kkm}</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <span
                className={`w-2 h-2 rounded-full ${
                  cloudConnected ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              <span>
                {refreshingResults
                  ? 'Menyinkronkan Server Cloud...'
                  : lastRefreshedAt
                    ? `Live Sync · Diperbarui ${formatIndonesianDateTime(lastRefreshedAt)}`
                    : 'Live Sync Server Cloud Aktif'}
              </span>
            </span>
            <span>
              Peserta Selesai:{' '}
              <span className="font-bold text-slate-800">{summaryStats.submittedCount}</span>
              {' / '}
              <span className="font-semibold text-slate-700">{summaryStats.totalStudents}</span> siswa
            </span>
          </div>
        </div>

        {/* 4 Primary Real-Time Statistic Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              RATA-RATA
            </div>
            <div className="text-2xl md:text-3xl font-extrabold text-slate-900 mt-1 tabular-nums font-display">
              {summaryStats.average.toFixed(2)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Dari {summaryStats.submittedCount} peserta selesai
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/35 px-4 py-3.5 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700/80">
              TERTINGGI
            </div>
            <div className="text-2xl md:text-3xl font-extrabold text-emerald-600 mt-1 tabular-nums font-display">
              {summaryStats.highest !== null ? summaryStats.highest : '-'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Nilai maksimum kelas/ujian</div>
          </div>

          <div className="rounded-2xl border border-rose-200/80 bg-rose-50/35 px-4 py-3.5 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700/80">
              TERENDAH
            </div>
            <div className="text-2xl md:text-3xl font-extrabold text-rose-600 mt-1 tabular-nums font-display">
              {summaryStats.lowest !== null ? summaryStats.lowest : '-'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Nilai minimum kelas/ujian</div>
          </div>

          <div className="rounded-2xl border border-blue-200/80 bg-blue-50/35 px-4 py-3.5 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700/80">
              TINGKAT LULUS
            </div>
            <div className="text-2xl md:text-3xl font-extrabold text-blue-600 mt-1 tabular-nums font-display">
              {summaryStats.passRate.toFixed(1)}%
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {summaryStats.passedCount} lulus dari {summaryStats.submittedCount} peserta
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Tabs Container */}
      <div className="cbt-surface rounded-2xl overflow-hidden">
        <div className="px-5 pt-4 pb-3 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-white/70">
          <div className="flex flex-wrap items-center gap-1.5 p-1 cbt-inset rounded-xl">
            <button
              type="button"
              onClick={() => setTab('preview')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                tab === 'preview'
                  ? 'bg-[#2563EB] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Pratinjau Laporan Siswa</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('item_analysis')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                tab === 'item_analysis'
                  ? 'bg-[#2563EB] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Analisis Butir Soal</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('student_answers')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                tab === 'student_answers'
                  ? 'bg-[#2563EB] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Grid3X3 className="w-4 h-4" />
              <span>Analisa Jawaban Siswa</span>
            </button>
          </div>

          {/* Search & Status Filter for Table Tabs */}
          {tab !== 'item_analysis' && (
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'preview' && (
                <select
                  aria-label="Filter Status Pengerjaan"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | 'done' | 'not_started')
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700"
                >
                  <option value="all">Semua Status ({previewRows.length})</option>
                  <option value="done">Sudah Selesai ({summaryStats.submittedCount})</option>
                  <option value="not_started">
                    Belum Mengerjakan (
                    {Math.max(0, previewRows.length - summaryStats.submittedCount)})
                  </option>
                </select>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama / NISN siswa..."
                  className="pl-8 pr-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 w-52 focus:outline-none focus:ring-2 focus:ring-blue-400/40"
                />
              </div>
            </div>
          )}
        </div>

        {/* TAB 1: PRATINJAU LAPORAN SISWA */}
        {tab === 'preview' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4 font-bold w-10 text-center">No</th>
                  <th className="py-3 px-4 font-bold">Nama</th>
                  <th className="py-3 px-4 font-bold">NISN</th>
                  <th className="py-3 px-4 font-bold">Kelas</th>
                  {!selectedExam && <th className="py-3 px-4 font-bold">Ujian</th>}
                  <th className="py-3 px-4 font-bold text-right">Nilai</th>
                  <th className="py-3 px-4 font-bold">Status</th>
                  <th className="py-3 px-4 font-bold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 bg-white">
                {visiblePreviewRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={selectedExam ? 7 : 8}
                      className="py-12 text-center text-slate-500"
                    >
                      Belum ada data siswa yang cocok dengan filter ini.
                    </td>
                  </tr>
                ) : (
                  visiblePreviewRows.map((row, idx) => {
                    const res = row.result;
                    const activeSession = !res
                      ? activeInExamSessionByStudentKey.get(normalizeIdKey(row.studentId))
                      : undefined;
                    const rowExam = res
                      ? db.exams.find((e) => e.id === res.examId)
                      : activeSession?.examId
                        ? db.exams.find((e) => e.id === activeSession.examId) ?? selectedExam
                        : selectedExam;
                    const targetExtraExamId = res?.examId || activeSession?.examId || selectedExam?.id || '';
                    const rowExtraCompositeKey = targetExtraExamId
                      ? makeExtraTimeCompositeKey(targetExtraExamId, row.studentId)
                      : '';
                    const rowExtraMinutes = rowExtraCompositeKey
                      ? extraTimesByKey[rowExtraCompositeKey] ?? 0
                      : 0;
                    const hasEssayInExam = Boolean(
                      rowExam?.questionIds.some(
                        (qid) => db.questions.find((q) => q.id === qid)?.type === 'essay'
                      )
                    );

                    return (
                      <tr key={row.key} className="hover:bg-slate-50/75 transition-colors">
                        <td className="py-3 px-4 text-center text-slate-400 font-semibold tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-800">{row.studentName}</div>
                          {res ? (
                            <div className="text-[11px] text-slate-400 tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2">
                              <span>{formatIndonesianDateTime(res.submittedAt)}</span>
                              <span>· Durasi {formatTimeClock(res.durationSpentSeconds)}</span>
                              {res.tabSwitches > 0 && (
                                <span className="text-amber-600 font-semibold">
                                  · Tab {res.tabSwitches}x
                                </span>
                              )}
                              {(res.violations ?? 0) > 0 && (
                                <span className="text-rose-600 font-semibold">
                                  · AI {res.violations}x
                                </span>
                              )}
                            </div>
                          ) : activeSession ? (
                            <div className="text-[11px] text-sky-600 font-semibold tabular-nums mt-0.5">
                              Soal {activeSession.answeredCount}/{activeSession.totalQuestions} ·
                              Durasi {formatTimeClock(activeSession.durationSpentSeconds)}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Belum mengumpulkan jawaban
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 tabular-nums">
                          {row.studentNisn || '-'}
                        </td>
                        <td className="py-3 px-4 text-slate-700 font-medium">{row.className}</td>
                        {!selectedExam && (
                          <td className="py-3 px-4 text-slate-600">
                            {res ? res.examTitle : activeSession?.examTitle || '-'}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right tabular-nums">
                          {res ? (
                            <div>
                              <div className="text-sm font-extrabold text-slate-900">
                                {res.score}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                Benar {res.correctCount}/{res.totalQuestions}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400 font-semibold">-</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="inline-flex flex-wrap items-center gap-1.5">
                            {row.statusType === 'passed' && (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                                Lulus
                              </span>
                            )}
                            {row.statusType === 'remedial' && (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                                Remedial
                              </span>
                            )}
                            {row.statusType === 'needs_grading' && (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                                Perlu Koreksi Esai
                              </span>
                            )}
                            {row.statusType === 'not_started' &&
                              (activeSession ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-bold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-sky-600 animate-pulse" />
                                  <span>Sedang Mengerjakan</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold">
                                  Belum Mengerjakan
                                </span>
                              ))}
                            {!res && Boolean(activeSession) && rowExtraMinutes > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-extrabold tabular-nums"
                                title={`Tambahan waktu darurat: +${rowExtraMinutes} menit`}
                              >
                                <Clock className="w-3 h-3 text-emerald-700" />
                                <span>+{rowExtraMinutes}m</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {res ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openStudentAnswerDetail(res)}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title="Lihat rincian jawaban siswa"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Detail</span>
                              </button>

                              {(res.needsManualGrading || hasEssayInExam) && (
                                <button
                                  type="button"
                                  onClick={() => openEssayModal(res)}
                                  className="px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  title="Koreksi jawaban esai"
                                >
                                  <PenLine className="w-3.5 h-3.5" />
                                  <span>Koreksi</span>
                                </button>
                              )}

                              {confirmDeleteId === res.id ? (
                                <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                                  <span className="text-[10px] font-bold text-rose-700">
                                    Reset?
                                  </span>
                                  <button
                                    type="button"
                                    disabled={deletingId === res.id}
                                    onClick={() => handleConfirmDelete(res.id)}
                                    className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    Ya
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[10px] font-semibold cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(res.id)}
                                  className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 cursor-pointer"
                                  title="Reset cepat hasil ujian siswa"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  disabled={deletingId === res.id}
                                  onClick={() => {
                                    setDeleteError('');
                                    setConfirmDeleteId(null);
                                    setPermanentDeleteTarget({
                                      result: res,
                                      studentName: row.studentName,
                                      studentNisn: row.studentNisn,
                                      className: row.className,
                                    });
                                  }}
                                  className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 hover:text-rose-700 cursor-pointer transition-colors disabled:opacity-50"
                                  title="Hapus permanen hasil nilai ujian siswa"
                                  aria-label={`Hapus permanen nilai ${row.studentName}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ) : targetExtraExamId ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {openExtraTimeRowKey === row.key ? (
                                <div className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-200 rounded-lg px-1.5 py-1">
                                  {[5, 10, 15].map((mins) => (
                                    <button
                                      key={mins}
                                      type="button"
                                      disabled={addingExtraTimeKey === rowExtraCompositeKey}
                                      onClick={() =>
                                        void handleGrantRowExtraTime(
                                          targetExtraExamId,
                                          row.studentId,
                                          row.studentName,
                                          mins
                                        )
                                      }
                                      className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                                    >
                                      +{mins} Menit
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    disabled={addingExtraTimeKey === rowExtraCompositeKey}
                                    onClick={() => setOpenExtraTimeRowKey(null)}
                                    className="p-0.5 rounded bg-white border border-slate-200 text-slate-500 hover:text-slate-700 cursor-pointer"
                                    aria-label="Tutup pilihan tambah waktu"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={addingExtraTimeKey === rowExtraCompositeKey}
                                  onClick={() => setOpenExtraTimeRowKey(row.key)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-60"
                                  title={`Tambah waktu darurat untuk ${row.studentName}`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>
                                    {addingExtraTimeKey === rowExtraCompositeKey
                                      ? 'Menyimpan...'
                                      : 'Waktu'}
                                  </span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: ANALISIS BUTIR SOAL */}
        {tab === 'item_analysis' && (
          <div className="p-5 space-y-4 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Analisis Butir Soal: {activeAnalysisExam?.title || '-'}
                </h3>
                <p className="text-xs text-slate-500">
                  Tingkat kesukaran, ketepatan, dan distribusi jawaban siswa per nomor soal (Kelas:{' '}
                  {selectedClassLabel}, {analysisExamResults.length} peserta selesai).
                </p>
              </div>
              {examFilter === 'ALL' && activeAnalysisExam && (
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-semibold">
                  Menampilkan ujian: {activeAnalysisExam.title}
                </span>
              )}
            </div>

            {itemAnalysis.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-xs text-slate-500">
                Belum ada butir soal pada ujian ini untuk dianalisis.
              </div>
            ) : (
              <div className="space-y-3">
                {itemAnalysis.map((item) => (
                  <div
                    key={item.question.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 space-y-3"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-extrabold text-blue-700">Soal #{item.index}</span>
                          {item.question.topic && (
                            <span className="text-slate-500">· {item.question.topic}</span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-bold">
                            Kunci: {item.shortKey}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Bobot {item.question.weight || 10}
                          </span>
                        </div>
                        <div className="text-sm text-slate-800 line-clamp-2">
                          <MathText text={item.question.prompt} />
                        </div>
                      </div>

                      <div className="flex items-center gap-5 shrink-0 tabular-nums text-xs">
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <div className="text-[10px] text-slate-400 uppercase font-semibold">
                              Benar
                            </div>
                            <div className="font-bold text-emerald-700">{item.correct}</div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] text-slate-400 uppercase font-semibold">
                              Salah
                            </div>
                            <div className="font-bold text-rose-600">{item.wrong}</div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] text-slate-400 uppercase font-semibold">
                              Kosong
                            </div>
                            <div className="font-bold text-slate-500">{item.blank}</div>
                          </div>
                        </div>

                        <div className="w-36">
                          <div className="flex justify-between text-[11px] mb-1">
                            <span className="font-semibold text-slate-600">
                              {item.difficultyLabel}
                            </span>
                            <span className="font-extrabold text-slate-900">{item.pct}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                item.pct >= 75
                                  ? 'bg-emerald-500'
                                  : item.pct >= 40
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                              }`}
                              style={{ width: `${item.pct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Distribusi Jawaban Opsi (PG / PG Kompleks) */}
                    {item.optionDistribution.length > 0 && (
                      <div className="pt-2.5 border-t border-slate-200/80 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                        {item.optionDistribution.map((opt) => (
                          <div
                            key={opt.letter}
                            className={`rounded-xl px-2.5 py-2 border text-[11px] ${
                              opt.isCorrect
                                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                                : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 font-bold tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                <span>Opsi {opt.letter}</span>
                                {opt.isCorrect && (
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                )}
                              </span>
                              <span>
                                {opt.count} ({opt.pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-100 mt-1.5 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  opt.isCorrect ? 'bg-emerald-500' : 'bg-slate-400'
                                }`}
                                style={{ width: `${opt.pct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3 (BARU): ANALISA JAWABAN SISWA */}
        {tab === 'student_answers' && (
          <div className="p-5 space-y-4 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Analisa Jawaban Siswa: {activeAnalysisExam?.title || '-'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Matriks perbandingan jawaban siswa vs kunci jawaban benar per nomor soal (Kelas:{' '}
                  <span className="font-semibold text-slate-700">{selectedClassLabel}</span>). Klik
                  sel atau tombol <strong>Detail</strong> untuk melihat rincian &amp; skor tiap soal.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportPdf('student_answers')}
                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Cetak PDF Matriks</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportExcel(true)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export Excel Matriks</span>
                </button>
              </div>
            </div>

            {/* Color Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2">
              <span className="font-bold text-slate-600">Indikator:</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-300" />
                Benar
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                <span className="w-3 h-3 rounded bg-rose-100 border border-rose-300" />
                Salah
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                <span className="w-3 h-3 rounded bg-amber-100 border border-amber-300" />
                Esai (Menunggu Koreksi)
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500">
                <span className="w-3 h-3 rounded bg-slate-100 border border-slate-300" />
                Kosong (-)
              </span>
            </div>

            {gradableAnalysisQuestions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-xs text-slate-500">
                Belum ada soal pada ujian ini untuk dianalisa.
              </div>
            ) : visibleMatrixRows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-xs text-slate-500">
                Belum ada siswa yang mengumpulkan ujian untuk kelas &amp; filter ini.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100/90 border-b border-slate-200 text-slate-600 text-[11px]">
                      <th className="py-2.5 px-3 font-bold text-center w-10 sticky left-0 z-20 bg-slate-100 border-r border-slate-200">
                        No
                      </th>
                      <th className="py-2.5 px-3 font-bold min-w-[180px] sticky left-10 z-20 bg-slate-100 border-r border-slate-200">
                        Nama Siswa
                      </th>
                      <th className="py-2.5 px-2.5 font-bold whitespace-nowrap border-r border-slate-200">
                        Kelas
                      </th>
                      {gradableAnalysisQuestions.map((q, idx) => (
                        <th
                          key={q.id}
                          title={`Soal #${idx + 1}: ${q.topic || q.type} (Bobot ${q.weight || 10})`}
                          className="py-2.5 px-1.5 font-bold text-center min-w-[44px] border-r border-slate-200/80 tabular-nums"
                        >
                          {idx + 1}
                        </th>
                      ))}
                      <th className="py-2.5 px-2.5 font-bold text-center text-emerald-700 bg-emerald-50/70 border-l border-slate-200">
                        Benar
                      </th>
                      <th className="py-2.5 px-2.5 font-bold text-center text-rose-700 bg-rose-50/70">
                        Salah
                      </th>
                      <th className="py-2.5 px-2.5 font-bold text-center text-slate-600 bg-slate-50">
                        Kosong
                      </th>
                      <th className="py-2.5 px-2.5 font-bold text-right">Skor</th>
                      <th className="py-2.5 px-3 font-bold text-right">Nilai</th>
                      <th className="py-2.5 px-3 font-bold text-center">Detail</th>
                    </tr>

                    {/* Reference Row: KUNCI JAWABAN BENAR */}
                    <tr className="bg-blue-50/90 border-b-2 border-blue-200 text-[11px]">
                      <td className="py-2 px-3 text-center font-bold text-blue-700 sticky left-0 z-20 bg-blue-50 border-r border-blue-200">
                        ★
                      </td>
                      <td className="py-2 px-3 font-extrabold text-blue-800 sticky left-10 z-20 bg-blue-50 border-r border-blue-200 whitespace-nowrap">
                        KUNCI JAWABAN
                      </td>
                      <td className="py-2 px-2.5 text-[10px] font-bold text-blue-600 border-r border-blue-200 whitespace-nowrap">
                        {activeAnalysisExam ? `KKM ${activeAnalysisExam.kkm}` : '-'}
                      </td>
                      {gradableAnalysisQuestions.map((q) => {
                        const keyInfo = formatQuestionKey(q);
                        return (
                          <td
                            key={`key-${q.id}`}
                            title={`Kunci: ${keyInfo.fullKey} (Bobot ${q.weight || 10})`}
                            className="py-2 px-1.5 text-center font-extrabold text-blue-800 border-r border-blue-200/70 whitespace-nowrap"
                          >
                            {keyInfo.shortKey}
                          </td>
                        );
                      })}
                      <td
                        colSpan={6}
                        className="py-2 px-3 text-center text-[10px] font-bold text-blue-700 border-l border-blue-200"
                      >
                        Total {gradableAnalysisQuestions.length} Soal · Maks Poin{' '}
                        {gradableAnalysisQuestions.reduce((acc, q) => acc + (q.weight || 10), 0)}
                      </td>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200/70 bg-white">
                    {visibleMatrixRows.map((row, rowIdx) => (
                      <tr key={row.result.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-3 text-center text-slate-400 font-semibold sticky left-0 z-10 bg-white border-r border-slate-200 tabular-nums">
                          {rowIdx + 1}
                        </td>
                        <td className="py-2.5 px-3 sticky left-10 z-10 bg-white border-r border-slate-200">
                          <div className="font-bold text-slate-800 whitespace-nowrap">
                            {row.result.studentName}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {row.result.studentNisn}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-slate-600 whitespace-nowrap border-r border-slate-200">
                          {row.result.className}
                        </td>

                        {row.cells.map((cell) => {
                          const cellClass =
                            cell.status === 'correct'
                              ? 'bg-emerald-100/90 text-emerald-800 border-emerald-200 hover:bg-emerald-200/80'
                              : cell.status === 'wrong'
                                ? 'bg-rose-100/90 text-rose-800 border-rose-200 hover:bg-rose-200/80'
                                : cell.status === 'essay_pending'
                                  ? 'bg-amber-100/90 text-amber-800 border-amber-200 hover:bg-amber-200/80'
                                  : 'bg-slate-100/80 text-slate-400 border-slate-200 hover:bg-slate-200/70';

                          return (
                            <td
                              key={`${row.result.id}-${cell.question.id}`}
                              className="p-1 text-center border-r border-slate-200/60"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  openStudentAnswerDetail(row.result, cell.question.id)
                                }
                                title={`Soal #${cell.index} | Jawaban: ${cell.fullAnswer} | Kunci: ${cell.fullKey} | Skor: ${cell.earnedScore}/${cell.maxScore}`}
                                className={`w-full min-w-[36px] px-1.5 py-1 rounded-md border text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${cellClass}`}
                              >
                                {cell.shortAnswer}
                              </button>
                            </td>
                          );
                        })}

                        <td className="py-2.5 px-2.5 text-center font-extrabold text-emerald-700 bg-emerald-50/40 border-l border-slate-200 tabular-nums">
                          {row.correctCount}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-extrabold text-rose-600 bg-rose-50/40 tabular-nums">
                          {row.wrongCount}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-bold text-slate-500 bg-slate-50/50 tabular-nums">
                          {row.blankCount}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-[11px] font-semibold text-slate-600 whitespace-nowrap tabular-nums">
                          {row.totalEarnedPoints}/{row.totalMaxPoints}
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-slate-900 text-sm tabular-nums">
                          {row.result.score}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => openStudentAnswerDetail(row.result)}
                            className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Rincian Jawaban Siswa Per Nomor Soal */}
      {detailMatrixRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="cbt-surface rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden bg-white shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 font-display">
                  Rincian Analisa Jawaban — {detailMatrixRow.result.studentName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  NISN {detailMatrixRow.result.studentNisn} · {detailMatrixRow.result.className} ·{' '}
                  {detailMatrixRow.result.examTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailMatrixRow(null);
                  setDetailHighlightQuestionId(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Summary Strip */}
            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
              <div className="flex flex-wrap items-center gap-3">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold">
                  Benar: {detailMatrixRow.correctCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-bold">
                  Salah: {detailMatrixRow.wrongCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 font-bold">
                  Kosong: {detailMatrixRow.blankCount}
                </span>
                <span className="text-slate-600 font-semibold">
                  Poin: {detailMatrixRow.totalEarnedPoints}/{detailMatrixRow.totalMaxPoints}
                </span>
              </div>
              <div className="font-extrabold text-sm text-slate-900">
                Nilai Akhir: {detailMatrixRow.result.score}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#F8FAFE]">
              {detailMatrixRow.cells.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  Data butir soal tidak ditemukan untuk ujian ini.
                </div>
              ) : (
                detailMatrixRow.cells.map((cell) => {
                  const isHighlighted = detailHighlightQuestionId === cell.question.id;
                  return (
                    <div
                      key={cell.question.id}
                      className={`rounded-2xl border p-4 bg-white space-y-2.5 ${
                        isHighlighted
                          ? 'border-blue-400 ring-2 ring-blue-200'
                          : cell.status === 'correct'
                            ? 'border-emerald-200'
                            : cell.status === 'wrong'
                              ? 'border-rose-200'
                              : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-extrabold text-slate-900">Soal #{cell.index}</span>
                          {cell.question.topic && (
                            <span className="text-slate-500">· {cell.question.topic}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-[11px] font-bold text-slate-600">
                            Skor: {cell.earnedScore} / {cell.maxScore}
                          </span>
                          {cell.status === 'correct' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Benar
                            </span>
                          )}
                          {cell.status === 'wrong' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[11px] font-bold">
                              <XCircle className="w-3.5 h-3.5" />
                              Salah
                            </span>
                          )}
                          {cell.status === 'blank' && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold">
                              Kosong
                            </span>
                          )}
                          {cell.status === 'essay_pending' && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-bold">
                              Menunggu Koreksi
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-xs text-slate-800">
                        <MathText text={cell.question.prompt} />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div
                          className={`rounded-xl border p-2.5 ${
                            cell.status === 'correct'
                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                              : cell.status === 'wrong'
                                ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          <div className="text-[10px] font-bold uppercase tracking-wide opacity-75 mb-0.5">
                            Jawaban Siswa
                          </div>
                          <div className="font-semibold break-words">{cell.fullAnswer}</div>
                        </div>

                        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-2.5 text-blue-950">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-blue-700 mb-0.5">
                            Kunci Jawaban Benar
                          </div>
                          <div className="font-semibold break-words">{cell.fullKey}</div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setDetailMatrixRow(null);
                  setDetailHighlightQuestionId(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Essay Grading Modal (triggered by Purple "Koreksi Essay" button or row action) */}
      {essayModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEssayGrading}
            className="cbt-surface rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden bg-white shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 font-display flex items-center gap-2">
                  <PenLine className="w-4 h-4 text-violet-600" />
                  <span>Koreksi Jawaban Essay</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {gradingResult
                    ? `${gradingResult.studentName} (${gradingResult.className}) — ${gradingResult.examTitle}`
                    : 'Pilih peserta untuk memeriksa dan memberi nilai soal uraian/essay.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEssayModalOpen(false);
                  setGradingResultId(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Student Selector Strip when multiple essay submissions exist */}
            {essayCandidates.length > 0 && (
              <div className="px-6 py-3 bg-violet-50/60 border-b border-violet-200/70 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-violet-900">
                  Pilih Siswa ({essayCandidates.length} peserta):
                </label>
                <select
                  value={gradingResult?.id ?? ''}
                  onChange={(e) => {
                    const found = essayCandidates.find((r) => r.id === e.target.value);
                    if (found) selectResultForEssayGrading(found);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-semibold text-slate-800 min-w-[240px]"
                >
                  {essayCandidates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.studentName} ({r.className}) —{' '}
                      {r.needsManualGrading ? 'Perlu Koreksi' : `Nilai ${r.score}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-[#F8FAFE]">
              {!gradingResult ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-1.5">
                  <div className="text-sm font-bold text-slate-700">
                    Tidak ada jawaban essay yang perlu dikoreksi
                  </div>
                  <p className="text-xs text-slate-500">
                    Ujian terpilih tidak memiliki soal tipe esai atau belum ada siswa yang mengumpulkan jawaban.
                  </p>
                </div>
              ) : gradingEssayQuestions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
                  Tidak ada soal esai pada ujian ini.
                </div>
              ) : (
                gradingEssayQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-violet-700">
                        Soal Esai #{idx + 1} (Maks Bobot: {q.weight})
                      </span>
                      {q.topic && <span className="text-slate-400">{q.topic}</span>}
                    </div>
                    <div className="text-sm font-medium text-slate-800">
                      <MathText text={q.prompt} />
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">
                      <span className="font-semibold block text-slate-500 mb-1">
                        Jawaban Siswa:
                      </span>
                      <div className="whitespace-pre-wrap">
                        {String(gradingResult.answers[q.id] || '(Tidak dijawab)')}
                      </div>
                    </div>
                    {String(q.correctAnswer ?? '').trim() && (
                      <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3 text-xs text-blue-900">
                        <span className="font-semibold block text-blue-700 mb-0.5">
                          Rubrik / Referensi Jawaban:
                        </span>
                        {String(q.correctAnswer)}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Skor (0–{q.weight})
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={q.weight}
                          value={essayScores[q.id] ?? 0}
                          onChange={(e) =>
                            setEssayScores((prev) => ({
                              ...prev,
                              [q.id]: Number(e.target.value),
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl cbt-inset text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Catatan Korektor
                        </label>
                        <input
                          type="text"
                          value={essayNotes[q.id] ?? ''}
                          onChange={(e) =>
                            setEssayNotes((prev) => ({
                              ...prev,
                              [q.id]: e.target.value,
                            }))
                          }
                          placeholder="Catatan umpan balik untuk siswa"
                          className="w-full px-3 py-2 rounded-xl cbt-inset text-xs"
                        />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEssayModalOpen(false);
                  setGradingResultId(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Tutup
              </button>
              {gradingResult && gradingEssayQuestions.length > 0 && (
                <button
                  type="submit"
                  disabled={savingEssay}
                  className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{savingEssay ? 'Menyimpan...' : 'Simpan Nilai Akhir'}</span>
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Notifikasi Toast Penghapusan Hasil Nilai */}
      {deleteFeedback && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md bg-emerald-600 text-white rounded-2xl shadow-xl border border-emerald-500 px-4 py-3 flex items-start gap-2.5 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-100" />
          <p className="text-xs font-semibold leading-relaxed flex-1">{deleteFeedback}</p>
          <button
            type="button"
            onClick={() => setDeleteFeedback('')}
            className="p-0.5 rounded-lg hover:bg-emerald-500/50 text-emerald-100 cursor-pointer"
            aria-label="Tutup notifikasi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {deleteError && !permanentDeleteTarget && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md bg-rose-600 text-white rounded-2xl shadow-xl border border-rose-500 px-4 py-3 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-100" />
          <p className="text-xs font-semibold leading-relaxed flex-1">{deleteError}</p>
          <button
            type="button"
            onClick={() => setDeleteError('')}
            className="p-0.5 rounded-lg hover:bg-rose-500/50 text-rose-100 cursor-pointer"
            aria-label="Tutup pesan galat"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Hasil Nilai Ujian Permanen (Khusus Super Admin / Admin) */}
      {permanentDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-rose-200 overflow-hidden">
            <div className="px-5 py-4 bg-rose-50 border-b border-rose-200 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-rose-950">
                    Hapus Hasil Nilai Ujian Permanen?
                  </h3>
                  <p className="text-[11px] text-rose-700 mt-0.5">
                    Tindakan ini tidak dapat dibatalkan. Data nilai akan dihapus bersih dari sistem.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingId === permanentDeleteTarget.result.id}
                onClick={() => {
                  setPermanentDeleteTarget(null);
                  setDeleteError('');
                }}
                className="p-1.5 rounded-lg text-rose-400 hover:text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                aria-label="Tutup dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-500 font-medium">Nama Siswa</span>
                  <div className="text-right">
                    <div className="font-bold text-slate-900">
                      {permanentDeleteTarget.studentName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      NISN: {permanentDeleteTarget.studentNisn || '-'} • Kelas{' '}
                      {permanentDeleteTarget.className || '-'}
                    </div>
                  </div>
                </div>
                <div className="border-t border-slate-200/80 pt-2 flex items-start justify-between gap-3">
                  <span className="text-slate-500 font-medium">Judul Ujian</span>
                  <span className="font-bold text-slate-800 text-right max-w-[230px]">
                    {permanentDeleteTarget.result.examTitle || selectedExam?.title || '-'}
                  </span>
                </div>
                <div className="border-t border-slate-200/80 pt-2 flex items-center justify-between gap-3">
                  <span className="text-slate-500 font-medium">Nilai yang Dihapus</span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black tabular-nums text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-lg">
                      {permanentDeleteTarget.result.score}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      (Benar {permanentDeleteTarget.result.correctCount}/
                      {permanentDeleteTarget.result.totalQuestions})
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-900 space-y-1 leading-relaxed">
                <p className="font-bold text-amber-950">Dampak penghapusan permanen:</p>
                <p>• Skor, rincian jawaban, dan catatan sesi pengawasan ujian ini dihapus bersih dari server cloud.</p>
                <p>• Status siswa kembali menjadi <strong>Belum Mengerjakan</strong> dan kuota pengerjaan kembali penuh.</p>
                <p>• Riwayat ujian ini langsung hilang dari Portal Siswa.</p>
              </div>

              {deleteError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                  {deleteError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingId === permanentDeleteTarget.result.id}
                onClick={() => {
                  setPermanentDeleteTarget(null);
                  setDeleteError('');
                }}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingId === permanentDeleteTarget.result.id}
                onClick={() => void handleConfirmPermanentDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deletingId === permanentDeleteTarget.result.id
                    ? 'Menghapus...'
                    : 'Ya, Hapus Permanen'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
