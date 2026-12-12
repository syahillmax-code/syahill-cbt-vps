import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookMarked,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Cloud,
  CloudOff,
  FileCheck2,
  FileText,
  Folder,
  FolderOpen,
  GraduationCap,
  IdCard,
  Info,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LockKeyhole,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import { api } from '../api/client';
import {
  fetchAndCacheExamQuestions,
  normalizeNisnStripLeadingZeros,
  readLocalExamResultRecords,
  reconcileSyncedLocalExamResultsForStudent,
  removeLocalExamResultRecord,
  supabaseDb,
  syncAbsmExamProtectorFromSupabase,
} from '../lib/supabaseDb';
import type {
  AuthSession,
  CbtDatabase,
  Exam,
  ExamCategory,
  ExamResult,
  Question,
  Student,
} from '../types';
import {
  isCameraDeviceUnavailableError,
  requestCameraAndMicPermissionWarmup,
  type MediaPermissionCheckResult,
} from '../utils/aiCameraHelpers';
import {
  DEFAULT_SMP_SUBJECTS,
  EXAM_CATEGORIES,
  collectUniqueSubjects,
  detectExamCategory,
  getExamCategoryLabel,
  normalizeSubjectKey,
  readLocalCustomSubjects,
} from '../utils/examCategories';
import {
  doesExamTargetMatchStudent,
  getCombinedExamTargets,
  getExamScheduleStatus,
  isAndroidDeviceOrExambro,
  isSystemProtectorAnnouncement,
  normalizeExamToken,
  parseScannedExamQrPayload,
  resolveExamSecurityPins,
  resolveUniversalExitApkPin,
  syncExamModeToAndroidBridge,
  syncExitPinToAndroidBridge,
  type AbsmProtectorSyncedConfig,
} from '../utils/examProtector';
import { unlockExamAlarmAudio } from '../utils/examSecurityAudio';
import { formatIndonesianDateTime } from '../utils/mathAndText';
import { DataSiswaView, StudentPhotoLightboxModal } from './ClassAndStudentViews';
import { ExamAdministrationView } from './ExamAdministrationView';
import { ExamBlueprintsView } from './ExamBlueprintsView';
import { ExamQrScannerBox } from './ExamQrScannerBox';
import { SchoolLogo } from './SchoolLogo';
import { StudentExamCalendarView } from './StudentExamCalendarView';
import { StudentResultReviewModal } from './StudentResultReviewModal';
import { useSubjectBanners } from '../hooks/useSubjectBanners';
import { SubjectFolderCard } from './SubjectFolderCard';
import { TeacherManagementView } from './TeacherManagementView';
import { AboutAppView } from './AboutAppView';

interface StudentPortalProps {
  db: CbtDatabase;
  session: AuthSession;
  isAdminPreview?: boolean;
  cloudConnected?: boolean;
  onStartExam: (
    exam: Exam,
    options?: { tokenVerified?: boolean; cameraFallbackMode?: boolean }
  ) => void | Promise<void>;
  onResultsSynced?: (results: ExamResult[]) => void;
  onBackToAdmin?: () => void;
  onLogout: () => void;
}

type StudentMenuKey =
  | 'home'
  | 'schedule'
  | 'blueprints'
  | 'cat:ulangan_harian'
  | 'cat:asas'
  | 'cat:pas'
  | 'cat:uas'
  | 'cat:asat'
  | 'cat:remedial_test'
  | 'results'
  | 'students'
  | 'teachers'
  | 'exam_admin'
  | 'about';

interface StudentNavSection {
  title: string;
  items: Array<{
    id: StudentMenuKey;
    label: string;
    categoryId?: ExamCategory;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const STUDENT_NAV_SECTIONS: StudentNavSection[] = [
  {
    title: 'Utama',
    items: [
      { id: 'home', label: 'Beranda Ujian', icon: LayoutDashboard },
      { id: 'schedule', label: 'Jadwal Ujian', icon: CalendarDays },
      { id: 'blueprints', label: 'Kisi-Kisi Ujian', icon: ClipboardCheck },
    ],
  },
  {
    title: 'Kategori Ujian',
    items: [
      {
        id: 'cat:ulangan_harian',
        label: 'Ulangan Harian',
        categoryId: 'ulangan_harian',
        icon: FileText,
      },
      { id: 'cat:asas', label: 'ASAS', categoryId: 'asas', icon: ClipboardList },
      { id: 'cat:pas', label: 'PAS', categoryId: 'pas', icon: BookMarked },
      { id: 'cat:uas', label: 'UAS', categoryId: 'uas', icon: GraduationCap },
      { id: 'cat:asat', label: 'ASAT', categoryId: 'asat', icon: Layers },
      {
        id: 'cat:remedial_test',
        label: 'Remedial Test',
        categoryId: 'remedial_test',
        icon: RotateCcw,
      },
    ],
  },
  {
    title: 'Laporan Pribadi',
    items: [{ id: 'results', label: 'Rekap Hasil Nilai', icon: BarChart3 }],
  },
  {
    title: 'Direktori & Ruang Ujian',
    items: [
      { id: 'students', label: 'Data Siswa', icon: Users },
      { id: 'teachers', label: 'Data Guru', icon: UserCheck },
      { id: 'exam_admin', label: 'Administrasi Ujian', icon: FileCheck2 },
    ],
  },
  {
    title: 'Sistem',
    items: [{ id: 'about', label: 'Tentang Aplikasi', icon: Info }],
  },
];

const STUDENT_META_OVERRIDES_KEY = 'cbt_student_meta_overrides_v1';

const STUDENT_FOLDER_PALETTES = [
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

const EXAM_RULES_GUIDE = [
  {
    number: '01',
    title: 'Dilarang Keluar Aplikasi & Jendela Mengambang',
    detail:
      'Tetap berada pada mode layar penuh selama ujian. Jangan membuka split-screen, floating window, atau aplikasi lain.',
  },
  {
    number: '02',
    title: 'Batas Pindah Tab Terpantau Otomatis',
    detail:
      'Setiap perpindahan tab atau kehilangan fokus dicatat sistem dan dapat mengunci ujian hingga dibuka pengawas.',
  },
  {
    number: '03',
    title: 'Kamera Pengawas Aktif (Jika Diwajibkan)',
    detail:
      'Pada ujian ber-AI Proctoring, pastikan wajah terlihat menghadap layar dan berikan izin kamera sebelum masuk.',
  },
  {
    number: '04',
    title: 'Jawaban Tersimpan Otomatis ke Cloud',
    detail:
      'Seluruh jawaban tersimpan berkala secara real-time. Pastikan menekan tombol selesai ketika semua soal terjawab.',
  },
] as const;

function getStudentInitials(name: string): string {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function getIndonesianGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'Selamat Pagi';
  if (hour >= 11 && hour < 15) return 'Selamat Siang';
  if (hour >= 15 && hour < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

function formatRealtimeDate(date: Date): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString('id-ID');
  }
}

function formatRealtimeClock(date: Date): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .format(date)
      .replace(/\./g, ':');
  } catch {
    return date.toTimeString().slice(0, 8);
  }
}

function resolveStudentAvatarUrl(student?: Student | null, fallbackAvatar?: string): string {
  let overridePhoto: string | undefined;
  if (student && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STUDENT_META_OVERRIDES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, { photoUrl?: string }>;
        const cleanNisn = String(student.nisn ?? '').replace(/\D+/g, '');
        overridePhoto =
          parsed[student.id]?.photoUrl ||
          (cleanNisn ? parsed[`nisn:${cleanNisn}`]?.photoUrl : undefined);
      }
    } catch {
      // Ignore storage parse failure
    }
  }

  const record = (student ?? {}) as unknown as Record<string, unknown>;
  const candidates: unknown[] = [
    student?.photoUrl,
    record.photo_url,
    record.photo,
    record.avatar,
    record.avatarUrl,
    record.avatar_url,
    record.imageUrl,
    record.image_url,
    record.cloudinaryUrl,
    record.cloudinary_url,
    overridePhoto,
    fallbackAvatar,
  ];

  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (
      /^https?:\/\//i.test(trimmed) ||
      /^data:image\//i.test(trimmed) ||
      trimmed.startsWith('/')
    ) {
      return trimmed;
    }
  }
  return '';
}

function mergeExamWithProtectorConfig(
  ex: Exam,
  cfg?: AbsmProtectorSyncedConfig | null
): Exam {
  if (!cfg) return ex;
  const examCfg = cfg.exams?.[ex.id];
  if (!examCfg) return ex;

  const syncedUseToken =
    examCfg.useToken !== undefined
      ? Boolean(examCfg.useToken)
      : examCfg.requireToken !== undefined
        ? Boolean(examCfg.requireToken)
        : ex.useToken;
  const syncedMaxAttempts =
    examCfg.maxAttempts !== undefined
      ? Math.max(1, Math.floor(Number(examCfg.maxAttempts) || 1))
      : Math.max(1, Math.floor(Number(ex.maxAttempts ?? 1) || 1));
  const syncedShowReview =
    examCfg.showReviewAfterSubmit !== undefined
      ? Boolean(examCfg.showReviewAfterSubmit)
      : examCfg.showExplanation !== undefined
        ? Boolean(examCfg.showExplanation)
        : ex.showReviewAfterSubmit ?? ex.showExplanation ?? true;
  const syncedShowResult =
    examCfg.showResultToStudent !== undefined
      ? Boolean(examCfg.showResultToStudent)
      : ex.showResultToStudent;

  const syncedTargetClasses =
    Array.isArray(examCfg.targetClasses) && examCfg.targetClasses.length > 0
      ? examCfg.targetClasses
      : ex.targetClasses && ex.targetClasses.length > 0
        ? ex.targetClasses
        : undefined;
  const syncedTargetClassIds =
    Array.isArray(examCfg.targetClassIds) && examCfg.targetClassIds.length > 0
      ? examCfg.targetClassIds
      : ex.targetClassIds && ex.targetClassIds.length > 0
        ? ex.targetClassIds
        : syncedTargetClasses ?? [];

  return {
    ...ex,
    token: examCfg.token ? normalizeExamToken(examCfg.token) : ex.token,
    entryPin: examCfg.pinMasukUjian || ex.entryPin,
    proctorPin: examCfg.pinPengawas || ex.proctorPin,
    exitApkPin: examCfg.pinKeluarApk || ex.exitApkPin,
    useToken: syncedUseToken,
    maxAttempts: syncedMaxAttempts,
    showResultToStudent: syncedShowResult,
    showExplanation: syncedShowReview,
    showReviewAfterSubmit: syncedShowReview,
    examCategory: examCfg.examCategory ?? ex.examCategory,
    category: examCfg.category ?? ex.category,
    targetClassIds: syncedTargetClassIds,
    ...(syncedTargetClasses ? { targetClasses: syncedTargetClasses } : {}),
    remedialTargetMode: examCfg.remedialTargetMode ?? ex.remedialTargetMode,
    remedialSourceExamId: examCfg.remedialSourceExamId ?? ex.remedialSourceExamId,
    allowedStudentIds: examCfg.allowedStudentIds ?? ex.allowedStudentIds,
    createdByTeacherId: examCfg.createdByTeacherId ?? ex.createdByTeacherId,
    createdByName: examCfg.createdByName ?? ex.createdByName,
  };
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  db,
  session,
  isAdminPreview = false,
  cloudConnected,
  onStartExam,
  onResultsSynced,
  onBackToAdmin,
  onLogout,
}) => {
  const [tokenPromptExam, setTokenPromptExam] = useState<Exam | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [entryPinInput, setEntryPinInput] = useState('');
  const [tokenError, setTokenError] = useState('');
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [startingExamId, setStartingExamId] = useState<string | null>(null);

  const { getBannerUrl, markBannerBroken } = useSubjectBanners({ readOnly: true });
  const [proctoringPermissionExam, setProctoringPermissionExam] = useState<{
    exam: Exam;
    tokenVerified: boolean;
  } | null>(null);
  const [proctoringPermissionError, setProctoringPermissionError] =
    useState<MediaPermissionCheckResult | null>(null);
  const [checkingProctoringPermission, setCheckingProctoringPermission] = useState(false);

  const [syncedProtectorConfig, setSyncedProtectorConfig] =
    useState<AbsmProtectorSyncedConfig | null>(null);
  const [cloudStudentResults, setCloudStudentResults] = useState<ExamResult[]>([]);
  const [nowTime, setNowTime] = useState<Date>(() => new Date());
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<StudentMenuKey>('home');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [reviewModal, setReviewModal] = useState<{
    exam: Exam;
    result: ExamResult;
    questions: Question[];
    loading: boolean;
    attemptCount: number;
    maxAttempts: number;
  } | null>(null);

  const resolvedStudent = useMemo(() => {
    if (!session.student) return null;
    const matched = db.students.find(
      (s) =>
        s.id === session.student?.id ||
        (session.student?.nisn && s.nisn === session.student.nisn)
    );
    return matched ? { ...session.student, ...matched } : session.student;
  }, [db.students, session.student]);

  const studentPhotoUrl = useMemo(
    () => resolveStudentAvatarUrl(resolvedStudent, session.avatarUrl),
    [resolvedStudent, session.avatarUrl]
  );

  useEffect(() => {
    setAvatarLoadError(false);
  }, [studentPhotoUrl]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowTime(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const isCloudOnline = cloudConnected ?? db.settings.cloudSyncEnabled !== false;
  const studentDisplayName = resolvedStudent?.name || session.name;
  const studentClassName =
    resolvedStudent?.className ||
    db.classes.find((c) => c.id === resolvedStudent?.classId)?.name ||
    session.subtitle ||
    (isAdminPreview ? 'Mode Pratinjau Admin' : 'Peserta Ujian');
  const studentNisn = resolvedStudent?.nisn || (isAdminPreview ? 'Pratinjau Admin' : '-');
  const studentInitials = getStudentInitials(studentDisplayName);

  const studentClassId = resolvedStudent?.classId ?? session.student?.classId;
  const studentId = resolvedStudent?.id ?? session.student?.id ?? 'preview-admin';

  // Semua ujian yang ditargetkan untuk kelas siswa (kecuali draft) untuk halaman Jadwal Ujian & Beranda
  const classTargetedExams = useMemo(() => {
    const allPersonalResults = [...cloudStudentResults, ...db.results].filter(
      (r) =>
        r.studentId === studentId ||
        (studentNisn !== '-' &&
          studentNisn !== 'Pratinjau Admin' &&
          r.studentNisn &&
          r.studentNisn === studentNisn)
    );

    return db.exams
      .map((ex) => mergeExamWithProtectorConfig(ex, syncedProtectorConfig))
      .filter((ex) => {
        if (ex.status === 'draft') return false;
        if (!isAdminPreview) {
          const examTargets = getCombinedExamTargets(ex);
          const resolvedStudentClassName =
            resolvedStudent?.className ||
            db.classes.find((c) => c.id === studentClassId)?.name ||
            session.student?.className;
          const matchesClass = doesExamTargetMatchStudent(
            examTargets,
            {
              classId: studentClassId,
              className: resolvedStudentClassName,
            },
            db.classes
          );
          if (!matchesClass) return false;
        }

        // Filter khusus Remedial Test untuk siswa di bawah KKM
        if (ex.remedialTargetMode === 'below_kkm') {
          if (Array.isArray(ex.allowedStudentIds) && ex.allowedStudentIds.length > 0) {
            return ex.allowedStudentIds.includes(studentId);
          }
          if (ex.remedialSourceExamId) {
            const sourceExam = db.exams.find((item) => item.id === ex.remedialSourceExamId);
            const sourceAttempts = allPersonalResults.filter(
              (r) => r.examId === ex.remedialSourceExamId
            );
            if (sourceAttempts.length === 0) return false;
            const threshold = sourceExam?.kkm ?? ex.kkm ?? 75;
            const bestScore = Math.max(...sourceAttempts.map((r) => Number(r.score) || 0));
            return bestScore < threshold;
          }
        }

        return true;
      });
  }, [
    cloudStudentResults,
    db.classes,
    db.exams,
    db.results,
    isAdminPreview,
    resolvedStudent?.className,
    session.student?.className,
    studentClassId,
    studentId,
    studentNisn,
    syncedProtectorConfig,
  ]);

  const availableExams = useMemo(
    () => classTargetedExams.filter((ex) => ex.status === 'active'),
    [classTargetedExams]
  );

  // Pastikan mode ujian = false saat berada di Portal Siswa & tarik konfigurasi ABSM Exam Protector + riwayat hasil terbaru dari Supabase
  useEffect(() => {
    syncExamModeToAndroidBridge(false);
    let cancelled = false;

    void syncAbsmExamProtectorFromSupabase().then((cfg) => {
      if (!cancelled) {
        setSyncedProtectorConfig(cfg);
      }
    });

    const syncAndFetchStudentCloudResults = async () => {
      // Sinkronkan ulang hasil ujian siswa yang masih tersimpan di localStorage ke Supabase saat online
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        try {
          const syncOutcome = await supabaseDb.syncPendingLocalExamResultsToSupabase();
          if (!cancelled && syncOutcome.syncedResults.length > 0) {
            setCloudStudentResults((prev) => {
              const byId = new Map(prev.map((r) => [r.id, r]));
              for (const r of syncOutcome.syncedResults) {
                byId.set(r.id, r);
              }
              return Array.from(byId.values());
            });
            onResultsSynced?.(syncOutcome.syncedResults);
          }
        } catch {
          // Abaikan bila perangkat masih offline
        }
      }

      if (!isAdminPreview && session.role === 'student' && session.student?.id) {
        const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
        const rows = await supabaseDb.fetchStudentExamResults(
          session.student.id,
          undefined,
          resolvedStudent?.nisn ?? session.student?.nisn
        );
        if (!cancelled) {
          if (isOnlineNow && isCloudOnline) {
            setCloudStudentResults(rows);
            reconcileSyncedLocalExamResultsForStudent(
              session.student.id,
              resolvedStudent?.nisn ?? session.student?.nisn,
              new Set(rows.map((r) => r.id))
            );
          } else if (rows.length > 0) {
            setCloudStudentResults(rows);
          }
          if (rows.length > 0) {
            onResultsSynced?.(rows);
          }
        }
      }
    };

    void syncAndFetchStudentCloudResults();

    const unsubscribeResultDeletes =
      !isAdminPreview && session.role === 'student'
        ? supabaseDb.subscribeExamResults({
            studentId: session.student?.id,
            studentNisn: resolvedStudent?.nisn ?? session.student?.nisn,
            onUpsert: (incoming) => {
              if (cancelled) return;
              const currentNisn = normalizeNisnStripLeadingZeros(
                resolvedStudent?.nisn ?? session.student?.nisn
              );
              const incomingNisn = normalizeNisnStripLeadingZeros(incoming.studentNisn);
              const matchesMe =
                incoming.studentId === session.student?.id ||
                (Boolean(currentNisn) && currentNisn === incomingNisn);
              if (!matchesMe) return;
              setCloudStudentResults((prev) => [
                incoming,
                ...prev.filter((r) => r.id !== incoming.id),
              ]);
            },
            onDelete: (deletedId) => {
              if (cancelled) return;
              removeLocalExamResultRecord(deletedId);
              setCloudStudentResults((prev) => prev.filter((r) => r.id !== deletedId));
              setReviewModal((prev) => (prev && prev.result.id === deletedId ? null : prev));
            },
          })
        : null;

    const handleOnline = () => {
      void syncAndFetchStudentCloudResults();
    };
    window.addEventListener('online', handleOnline);

    const handleSynced = (e: Event) => {
      const cfg = (e as CustomEvent<AbsmProtectorSyncedConfig>).detail;
      if (cfg && !cancelled) {
        setSyncedProtectorConfig(cfg);
      }
    };
    window.addEventListener('absm-protector-config-synced', handleSynced);

    return () => {
      cancelled = true;
      unsubscribeResultDeletes?.();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('absm-protector-config-synced', handleSynced);
    };
  }, [
    isAdminPreview,
    isCloudOnline,
    onResultsSynced,
    resolvedStudent?.nisn,
    session.role,
    session.student?.id,
    session.student?.nisn,
  ]);

  // Sinkronkan PIN Keluar APK Universal terbaru ke Native Android Bridge saat data ujian/pengaturan berubah
  useEffect(() => {
    const primaryExam = availableExams[0] ?? db.exams[0] ?? null;
    const effectivePin = resolveUniversalExitApkPin(db.settings, primaryExam);
    syncExitPinToAndroidBridge(String(effectivePin), {
      examId: primaryExam?.id,
      token: primaryExam?.token,
    });
  }, [availableExams, db.exams, db.settings]);

  useEffect(() => {
    if (isAdminPreview || session.role !== 'student' || !session.student?.id) {
      return;
    }
    const stu = session.student;
    const pingPortal = () => {
      void api.sendProctoringHeartbeat({
        sessionId: stu.id,
        studentId: stu.id,
        studentName: stu.name,
        studentNisn: stu.nisn,
        className: stu.className,
        photoUrl: stu.photoUrl,
        activityStatus: 'online_portal',
        answeredCount: 0,
        totalQuestions: 0,
        currentQuestionIndex: 0,
        tabSwitches: 0,
        violations: 0,
        durationSpentSeconds: 0,
        cameraActive: false,
        faceStatus: 'no_camera',
        role: session.role,
        isAdminPreview,
      });
      void supabaseDb.sendStudentProctoringHeartbeat({
        sessionId: stu.id,
        studentId: stu.id,
        studentName: stu.name,
        studentNisn: stu.nisn,
        className: stu.className,
        photoUrl: stu.photoUrl,
        status: 'online',
        answeredCount: 0,
        totalQuestions: 0,
        currentQuestionIndex: 0,
        tabSwitches: 0,
        violations: 0,
        durationSpentSeconds: 0,
        cameraActive: false,
        faceStatus: 'no_camera',
      });
    };

    pingPortal();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pingPortal();
    }, 25_000);
    const handleVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        pingPortal();
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [isAdminPreview, session.role, session.student]);

  const relevantAnnouncements = db.announcements.filter((ann) => {
    if (isSystemProtectorAnnouncement(ann)) return false;
    if (ann.targetClass === 'ALL') return true;
    if (!studentClassId) return true;
    return ann.targetClass === studentClassId;
  });

  // Gabungkan hasil ujian dari state lokal + localStorage + Supabase HANYA untuk siswa yang sedang login (privasi ketat per anak)
  const studentResults = useMemo(() => {
    const cleanCurrentNisnNoZero = normalizeNisnStripLeadingZeros(resolvedStudent?.nisn);
    const belongsToLoggedInStudent = (r: ExamResult): boolean => {
      if (r.studentId === studentId) return true;
      if (!isAdminPreview && cleanCurrentNisnNoZero) {
        const cleanRowNisnNoZero = normalizeNisnStripLeadingZeros(r.studentNisn);
        if (cleanRowNisnNoZero && cleanRowNisnNoZero === cleanCurrentNisnNoZero) return true;
      }
      return false;
    };

    const byId = new Map<string, ExamResult>();
    for (const r of db.results) {
      if (!belongsToLoggedInStudent(r)) continue;
      if (r.answers && (r.answers as Record<string, unknown>).__inProgress === true) continue;
      byId.set(r.id, r);
    }
    for (const r of cloudStudentResults) {
      if (!belongsToLoggedInStudent(r)) continue;
      if (r.answers && (r.answers as Record<string, unknown>).__inProgress === true) continue;
      byId.set(r.id, r);
    }
    for (const localRec of readLocalExamResultRecords()) {
      const r = localRec.result;
      if (!belongsToLoggedInStudent(r)) continue;
      if (!byId.has(r.id)) {
        byId.set(r.id, r);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
  }, [cloudStudentResults, db.results, isAdminPreview, resolvedStudent?.nisn, studentId]);

  const openResultReview = useCallback(
    async (exam: Exam, result: ExamResult, attemptCount: number, maxAttempts: number) => {
      const localMatched = exam.questionIds
        .map((id) => db.questions.find((q) => q.id === id))
        .filter((q): q is Question => Boolean(q));
      const needsFetch = exam.questionIds.length > 0 && localMatched.length < exam.questionIds.length;

      setReviewModal({
        exam,
        result,
        questions: localMatched,
        loading: needsFetch,
        attemptCount,
        maxAttempts,
      });

      if (needsFetch || localMatched.length === 0) {
        try {
          const loaded = await fetchAndCacheExamQuestions(exam, db.questions, true);
          setReviewModal((prev) =>
            prev && prev.result.id === result.id
              ? { ...prev, questions: loaded.length > 0 ? loaded : localMatched, loading: false }
              : prev
          );
        } catch {
          setReviewModal((prev) =>
            prev && prev.result.id === result.id ? { ...prev, loading: false } : prev
          );
        }
      }
    },
    [db.questions]
  );

  const launchExam = async (
    ex: Exam,
    tokenVerified = false,
    options?: { bypassCameraCheck?: boolean }
  ) => {
    unlockExamAlarmAudio();
    const pins = resolveExamSecurityPins(ex, db.settings);
    syncExitPinToAndroidBridge(pins.exitApkPin, {
      examId: ex.id,
      token: ex.token,
    });

    setStartingExamId(ex.id);
    const useCameraFallback = Boolean(options?.bypassCameraCheck);

    // Minta izin Kamera & Mikrofon HANYA saat siswa menekan Mulai Ujian pada ujian dengan AI Proctoring
    if (ex.enableAiProctoring && !useCameraFallback) {
      setCheckingProctoringPermission(true);
      try {
        const permResult = await requestCameraAndMicPermissionWarmup();
        if (!permResult.cameraGranted) {
          setProctoringPermissionExam({ exam: ex, tokenVerified });
          setProctoringPermissionError(permResult);
          setStartingExamId(null);
          return;
        }
        setProctoringPermissionExam(null);
        setProctoringPermissionError(null);
      } finally {
        setCheckingProctoringPermission(false);
      }
    } else if (useCameraFallback) {
      setProctoringPermissionExam(null);
      setProctoringPermissionError(null);
    }

    if (
      typeof document !== 'undefined' &&
      !isAndroidDeviceOrExambro() &&
      !document.fullscreenElement &&
      typeof document.documentElement?.requestFullscreen === 'function'
    ) {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
    try {
      await onStartExam(ex, {
        tokenVerified,
        cameraFallbackMode: useCameraFallback,
      });
    } catch (err) {
      if (
        typeof document !== 'undefined' &&
        document.fullscreenElement &&
        typeof document.exitFullscreen === 'function'
      ) {
        void document.exitFullscreen().catch(() => {});
      }
      throw err;
    } finally {
      setStartingExamId(null);
    }
  };

  const handleAttemptExam = async (ex: Exam, options?: { autoOpenQr?: boolean }) => {
    unlockExamAlarmAudio();
    setStartingExamId(ex.id);

    let freshExam = ex;
    let freshExamAttempts = studentResults.filter((r) => r.examId === ex.id);

    try {
      const [latestCfgResult, latestResultsResult] = await Promise.allSettled([
        syncAbsmExamProtectorFromSupabase(ex.id),
        !isAdminPreview && session.role === 'student' && session.student?.id
          ? supabaseDb.fetchStudentExamResults(session.student.id, ex.id)
          : Promise.resolve([] as ExamResult[]),
      ]);

      if (latestCfgResult.status === 'fulfilled' && latestCfgResult.value) {
        setSyncedProtectorConfig(latestCfgResult.value);
        freshExam = mergeExamWithProtectorConfig(ex, latestCfgResult.value);
      }

      if (
        latestResultsResult.status === 'fulfilled' &&
        !isAdminPreview &&
        session.role === 'student' &&
        session.student?.id
      ) {
        const fetched = latestResultsResult.value;
        const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
        if (isOnlineNow && isCloudOnline) {
          reconcileSyncedLocalExamResultsForStudent(
            session.student.id,
            resolvedStudent?.nisn ?? session.student?.nisn,
            new Set(fetched.map((r) => r.id)),
            ex.id
          );
          setCloudStudentResults((prev) => {
            const others = prev.filter((r) => r.examId !== ex.id);
            return [...fetched, ...others];
          });
          const pendingUnsyncedForExam = readLocalExamResultRecords()
            .filter((rec) => !rec.synced && rec.result.examId === ex.id)
            .map((rec) => rec.result);
          const mergedMap = new Map<string, ExamResult>();
          for (const r of pendingUnsyncedForExam) mergedMap.set(r.id, r);
          for (const r of fetched) mergedMap.set(r.id, r);
          freshExamAttempts = Array.from(mergedMap.values()).sort(
            (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
          );
        } else if (fetched.length > 0) {
          setCloudStudentResults((prev) => {
            const map = new Map(prev.map((r) => [r.id, r]));
            for (const row of fetched) {
              map.set(row.id, row);
            }
            return Array.from(map.values());
          });
          const mergedMap = new Map<string, ExamResult>();
          for (const r of freshExamAttempts) mergedMap.set(r.id, r);
          for (const r of fetched) mergedMap.set(r.id, r);
          freshExamAttempts = Array.from(mergedMap.values()).sort(
            (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
          );
        }
      }
    } finally {
      setStartingExamId(null);
    }

    const pins = resolveExamSecurityPins(freshExam, db.settings);
    syncExitPinToAndroidBridge(pins.exitApkPin, {
      examId: freshExam.id,
      token: freshExam.token,
    });

    const maxAttempts = Math.max(1, Math.floor(Number(freshExam.maxAttempts ?? 1) || 1));
    if (!isAdminPreview && freshExamAttempts.length >= maxAttempts && freshExamAttempts[0]) {
      void openResultReview(
        freshExam,
        freshExamAttempts[0],
        freshExamAttempts.length,
        maxAttempts
      );
      return;
    }

    const sched = getExamScheduleStatus(freshExam);
    if (!isAdminPreview && sched.state !== 'open') {
      return;
    }

    if (freshExam.useToken && !isAdminPreview) {
      setTokenPromptExam(freshExam);
      setTokenInput('');
      setEntryPinInput('');
      setTokenError('');
      setQrScannerOpen(Boolean(options?.autoOpenQr));
      return;
    }
    void launchExam(freshExam, false);
  };

  const verifyTokenAndEnterExam = (
    targetExam: Exam,
    rawToken: string,
    rawEntryPin: string,
    options?: { fromQrScan?: boolean }
  ): boolean => {
    unlockExamAlarmAudio();
    const pins = resolveExamSecurityPins(targetExam, db.settings);
    // Kirim PIN Keluar APK terbaru ke native Android saat siswa memasukkan token
    syncExitPinToAndroidBridge(pins.exitApkPin, {
      examId: targetExam.id,
      token: targetExam.token,
    });

    const expectedToken = normalizeExamToken(targetExam.token);
    const enteredToken = rawToken.trim().toUpperCase();
    const enteredPin = rawEntryPin.trim();

    if (enteredToken !== expectedToken) {
      setTokenError(
        'Token ujian 6 karakter tidak valid. Periksa kembali token / QR Code dari pengawas.'
      );
      return false;
    }

    if (pins.entryPin && enteredPin !== pins.entryPin) {
      setTokenError('PIN Masuk Ujian tidak cocok. Minta PIN Masuk terbaru dari pengawas ruang.');
      return false;
    }

    setTokenError('');
    setQrScannerOpen(false);
    setTokenPromptExam(null);

    // Jika berasal dari scan QR pada ujian ber-AI Proctoring, beri jeda singkat agar hardware kamera belakang benar-benar lepas sebelum kamera depan aktif
    if (options?.fromQrScan && targetExam.enableAiProctoring) {
      window.setTimeout(() => {
        void launchExam(targetExam, true);
      }, 180);
    } else {
      void launchExam(targetExam, true);
    }
    return true;
  };

  const handleConfirmToken = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenPromptExam) return;
    verifyTokenAndEnterExam(tokenPromptExam, tokenInput, entryPinInput);
  };

  const handleQrTokenDecoded = (rawText: string) => {
    setQrScannerOpen(false);
    if (!tokenPromptExam) return;

    const parsed = parseScannedExamQrPayload(rawText);
    if (!parsed || (!parsed.token && !parsed.entryPin)) {
      setTokenError(
        'QR Code tidak valid. Pastikan memindai QR Code Token Ujian dari pengawas ruang.'
      );
      return;
    }

    const nextToken = parsed.token ?? tokenInput;
    const nextPin = parsed.entryPin ?? entryPinInput;
    if (parsed.token) setTokenInput(parsed.token);
    if (parsed.entryPin) setEntryPinInput(parsed.entryPin);

    const pins = resolveExamSecurityPins(tokenPromptExam, db.settings);
    if (parsed.examId && parsed.examId !== tokenPromptExam.id) {
      const expectedToken = normalizeExamToken(tokenPromptExam.token);
      if (nextToken.trim().toUpperCase() !== expectedToken) {
        setTokenError(
          'QR Code ini untuk ujian yang berbeda. Pilih ujian yang sesuai atau pindai QR Code yang benar.'
        );
        return;
      }
    }

    if (nextToken && (nextPin || !pins.entryPin)) {
      verifyTokenAndEnterExam(tokenPromptExam, nextToken, nextPin, { fromQrScan: true });
    } else if (nextToken && !nextPin) {
      setTokenError('Token berhasil dipindai! Silakan masukkan PIN Masuk Ujian dari pengawas.');
    }
  };

  const averageStudentScore = useMemo(() => {
    if (studentResults.length === 0) return null;
    const sum = studentResults.reduce((acc, r) => acc + (Number(r.score) || 0), 0);
    return Math.round(sum / studentResults.length);
  }, [studentResults]);

  const passedResultsCount = useMemo(
    () => studentResults.filter((r) => r.passed).length,
    [studentResults]
  );

  const activeCategoryId: ExamCategory | null = activeMenu.startsWith('cat:')
    ? (activeMenu.slice(4) as ExamCategory)
    : null;

  const activeCategoryMeta = activeCategoryId
    ? EXAM_CATEGORIES.find((c) => c.id === activeCategoryId) ?? null
    : null;

  const categoryExamCounts = useMemo(() => {
    const counts: Record<ExamCategory, number> = {
      ulangan_harian: 0,
      asas: 0,
      pas: 0,
      uas: 0,
      asat: 0,
      remedial_test: 0,
    };
    for (const ex of availableExams) {
      const cat = detectExamCategory(ex);
      if (cat) counts[cat] += 1;
    }
    return counts;
  }, [availableExams]);

  const filteredCategoryExams = useMemo(() => {
    if (!activeCategoryId) return availableExams;
    return availableExams.filter((ex) => detectExamCategory(ex) === activeCategoryId);
  }, [activeCategoryId, availableExams]);

  const [selectedExamSubjectKey, setSelectedExamSubjectKey] = useState<string | null>(null);
  const [selectedResultSubjectKey, setSelectedResultSubjectKey] = useState<string | null>(null);

  // Reset folder pilihan saat siswa berpindah menu sidebar
  useEffect(() => {
    setSelectedExamSubjectKey(null);
    setSelectedResultSubjectKey(null);
  }, [activeMenu]);

  const studentExamIdToSubjectKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const ex of db.exams) {
      map.set(ex.id, normalizeSubjectKey(ex.subject));
    }
    return map;
  }, [db.exams]);

  const resolveResultSubjectKey = useCallback(
    (res: ExamResult): string => {
      const fromRes = normalizeSubjectKey(res.subject);
      if (fromRes) return fromRes;
      return studentExamIdToSubjectKey.get(res.examId) ?? '';
    },
    [studentExamIdToSubjectKey]
  );

  const studentAllSubjectNames = useMemo(
    () =>
      collectUniqueSubjects([
        ...DEFAULT_SMP_SUBJECTS,
        ...(db.settings.customSubjects ?? []),
        ...readLocalCustomSubjects(),
        ...availableExams.map((ex) => ex.subject),
        ...studentResults.map((r) => r.subject),
      ]),
    [db.settings.customSubjects, availableExams, studentResults]
  );

  const buildStudentExamFolders = useCallback(
    (examsSource: Exam[]) => {
      return studentAllSubjectNames.map((name) => {
        const key = normalizeSubjectKey(name);
        const exams = examsSource.filter((ex) => normalizeSubjectKey(ex.subject) === key);
        const examIdSet = new Set(exams.map((ex) => ex.id));
        const doneCount = exams.filter((ex) => {
          const attempts = studentResults.filter((r) => r.examId === ex.id);
          return attempts.length > 0;
        }).length;
        const resultCount = studentResults.filter((r) => {
          if (examIdSet.has(r.examId)) return true;
          return !activeCategoryId && resolveResultSubjectKey(r) === key;
        }).length;
        return {
          key,
          name,
          exams,
          examCount: exams.length,
          doneCount,
          resultCount,
        };
      });
    },
    [studentAllSubjectNames, studentResults, activeCategoryId, resolveResultSubjectKey]
  );

  const homeSubjectFolders = useMemo(
    () => buildStudentExamFolders(availableExams),
    [buildStudentExamFolders, availableExams]
  );

  const categorySubjectFolders = useMemo(
    () => buildStudentExamFolders(filteredCategoryExams),
    [buildStudentExamFolders, filteredCategoryExams]
  );

  const activeHomeFolder = useMemo(
    () =>
      selectedExamSubjectKey
        ? homeSubjectFolders.find((f) => f.key === selectedExamSubjectKey) ?? null
        : null,
    [homeSubjectFolders, selectedExamSubjectKey]
  );

  const activeCategoryFolder = useMemo(
    () =>
      selectedExamSubjectKey
        ? categorySubjectFolders.find((f) => f.key === selectedExamSubjectKey) ?? null
        : null,
    [categorySubjectFolders, selectedExamSubjectKey]
  );

  const resultSubjectFolders = useMemo(() => {
    return studentAllSubjectNames.map((name) => {
      const key = normalizeSubjectKey(name);
      const results = studentResults.filter((r) => resolveResultSubjectKey(r) === key);
      const passedCount = results.filter((r) => r.passed).length;
      const avgScore =
        results.length > 0
          ? Math.round(
              (results.reduce((sum, r) => sum + (Number(r.score) || 0), 0) / results.length) * 10
            ) / 10
          : null;
      return {
        key,
        name,
        results,
        resultCount: results.length,
        passedCount,
        avgScore,
      };
    });
  }, [studentAllSubjectNames, studentResults, resolveResultSubjectKey]);

  const activeResultFolder = useMemo(
    () =>
      selectedResultSubjectKey
        ? resultSubjectFolders.find((f) => f.key === selectedResultSubjectKey) ?? null
        : null,
    [resultSubjectFolders, selectedResultSubjectKey]
  );

  const scheduledExamRows = useMemo(() => {
    const rows = classTargetedExams.map((ex) => {
      const attempts = studentResults.filter((r) => r.examId === ex.id);
      const attemptCount = attempts.length;
      const latestAttempt = attempts[0] ?? null;
      const maxAttempts = Math.max(1, Math.floor(Number(ex.maxAttempts ?? 1) || 1));
      const sched = getExamScheduleStatus(ex);
      const isDone =
        (!isAdminPreview && attemptCount >= maxAttempts && Boolean(latestAttempt)) ||
        (attemptCount > 0 && (ex.status === 'closed' || sched.state === 'expired'));

      let scheduleBadge: 'done' | 'ongoing' | 'upcoming' | 'closed';
      let scheduleLabel: string;
      let sortOrder: number;

      if (isDone) {
        scheduleBadge = 'done';
        scheduleLabel = 'Sudah Dikerjakan';
        sortOrder = 2;
      } else if (ex.status === 'active' && sched.state === 'open') {
        scheduleBadge = 'ongoing';
        scheduleLabel = 'Sedang Berlangsung';
        sortOrder = 0;
      } else if (ex.status === 'active' && sched.state === 'upcoming') {
        scheduleBadge = 'upcoming';
        scheduleLabel = 'Akan Datang';
        sortOrder = 1;
      } else {
        scheduleBadge = 'closed';
        scheduleLabel = 'Ditutup';
        sortOrder = 3;
      }

      return {
        exam: ex,
        categoryLabel: getExamCategoryLabel(detectExamCategory(ex)),
        attemptCount,
        maxAttempts,
        latestAttempt,
        scheduleBadge,
        scheduleLabel,
        sortOrder,
      };
    });

    return rows.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      const aTime = a.exam.startDate ? new Date(a.exam.startDate).getTime() : 0;
      const bTime = b.exam.startDate ? new Date(b.exam.startDate).getTime() : 0;
      return aTime - bTime;
    });
  }, [classTargetedExams, isAdminPreview, studentResults]);

  const scheduleSummary = useMemo(() => {
    let ongoing = 0;
    let upcoming = 0;
    let done = 0;
    for (const row of scheduledExamRows) {
      if (row.scheduleBadge === 'ongoing') ongoing += 1;
      else if (row.scheduleBadge === 'upcoming') upcoming += 1;
      else if (row.scheduleBadge === 'done') done += 1;
    }
    return { total: scheduledExamRows.length, ongoing, upcoming, done };
  }, [scheduledExamRows]);

  const activePageTitle = useMemo(() => {
    if (activeMenu === 'home') return 'Beranda Ujian';
    if (activeMenu === 'schedule') return 'Jadwal Ujian';
    if (activeMenu === 'blueprints') return 'Kisi-Kisi Ujian';
    if (activeMenu === 'results') return 'Rekap Hasil Nilai';
    if (activeMenu === 'students') return 'Data Siswa';
    if (activeMenu === 'teachers') return 'Data Guru';
    if (activeMenu === 'exam_admin') return 'Administrasi Ujian';
    if (activeMenu === 'about') return 'Tentang Aplikasi';
    if (activeCategoryMeta) return `Kategori: ${activeCategoryMeta.label}`;
    return 'Portal Ujian Siswa';
  }, [activeCategoryMeta, activeMenu]);

  const displayAppName = db.settings.appName || 'Syahill CBT';

  const renderExamCard = (ex: Exam) => {
    const examAttempts = studentResults.filter((r) => r.examId === ex.id);
    const attemptCount = examAttempts.length;
    const latestAttempt = examAttempts[0] ?? null;
    const maxAttempts = Math.max(1, Math.floor(Number(ex.maxAttempts ?? 1) || 1));
    const attemptsExhausted =
      !isAdminPreview && attemptCount >= maxAttempts && Boolean(latestAttempt);
    const sched = getExamScheduleStatus(ex);
    const lockedBySchedule = !isAdminPreview && !attemptsExhausted && sched.state !== 'open';
    const canQuickScanQr =
      Boolean(ex.useToken) &&
      !isAdminPreview &&
      !attemptsExhausted &&
      !lockedBySchedule &&
      ex.questionIds.length > 0;
    const detectedCat = detectExamCategory(ex);

    return (
      <article
        key={ex.id}
        className="cbt-surface rounded-2xl p-5 flex flex-col justify-between gap-4"
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="font-semibold text-sky-700">{ex.subject}</span>
              {detectedCat && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-semibold text-pink-700">
                    {getExamCategoryLabel(detectedCat)}
                  </span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              {attemptsExhausted && (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    Selesai ({attemptCount}/{maxAttempts}x)
                  </span>
                </span>
              )}
              {(ex.startDate || ex.endDate) && (
                <span
                  className={
                    sched.state === 'open'
                      ? 'text-emerald-700'
                      : sched.state === 'upcoming'
                        ? 'text-amber-700'
                        : 'text-rose-600'
                  }
                >
                  {sched.label}
                </span>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900 font-display leading-snug">
              {ex.title}
            </h3>
            {ex.description && (
              <p className="text-xs text-slate-600 leading-relaxed mt-1">{ex.description}</p>
            )}
          </div>

          {/* Info Durasi, Jumlah Soal, KKM & Percobaan */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 tabular-nums">
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
              <div className="text-[11px] text-slate-500">Durasi</div>
              <div className="text-xs font-bold text-slate-900 inline-flex items-center gap-1 mt-0.5">
                <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>{ex.durationMinutes} menit</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
              <div className="text-[11px] text-slate-500">Jumlah Soal</div>
              <div className="text-xs font-bold text-slate-900 mt-0.5">
                {ex.questionIds.length} soal
              </div>
            </div>
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
              <div className="text-[11px] text-slate-500">KKM</div>
              <div className="text-xs font-bold text-slate-900 mt-0.5">{ex.kkm}</div>
            </div>
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
              <div className="text-[11px] text-slate-500">Percobaan</div>
              <div className="text-xs font-bold text-slate-900 mt-0.5">
                {attemptCount}/{maxAttempts}x
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-0.5">
            {ex.useToken && (
              <span className="inline-flex items-center gap-1 text-pink-700 font-semibold">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Token &amp; PIN Masuk</span>
              </span>
            )}
            {ex.enableAiProctoring && (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>AI Camera Pengawas</span>
              </span>
            )}
            {(ex.startDate || ex.endDate) && (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <CalendarClock className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                <span>
                  Buka:{' '}
                  <strong className="text-slate-700">
                    {ex.startDate ? formatIndonesianDateTime(ex.startDate) : 'Langsung'}
                  </strong>
                  {ex.endDate ? (
                    <>
                      {' '}
                      · Tutup:{' '}
                      <strong className="text-slate-700">
                        {formatIndonesianDateTime(ex.endDate)}
                      </strong>
                    </>
                  ) : null}
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="pt-3.5 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              {ex.enableAiProctoring
                ? 'ABSM Exam Protector & AI Camera'
                : 'ABSM Exam Protector Aktif'}
            </span>
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {attemptsExhausted && latestAttempt ? (
              <button
                type="button"
                onClick={() => void openResultReview(ex, latestAttempt, attemptCount, maxAttempts)}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-semibold shadow-md shadow-emerald-600/20 flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Lihat Pembahasan &amp; Hasil</span>
              </button>
            ) : (
              <>
                {latestAttempt && !isAdminPreview && (
                  <button
                    type="button"
                    onClick={() =>
                      void openResultReview(ex, latestAttempt, attemptCount, maxAttempts)
                    }
                    className="px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Pembahasan</span>
                  </button>
                )}
                {canQuickScanQr && (
                  <button
                    type="button"
                    disabled={startingExamId === ex.id}
                    onClick={() => void handleAttemptExam(ex, { autoOpenQr: true })}
                    className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-sky-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Scan QR Token</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    ex.questionIds.length === 0 || startingExamId === ex.id || lockedBySchedule
                  }
                  onClick={() => void handleAttemptExam(ex)}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-md shadow-pink-500/20 flex items-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <span>
                    {startingExamId === ex.id
                      ? checkingProctoringPermission
                        ? 'Memeriksa Kamera...'
                        : 'Memverifikasi...'
                      : lockedBySchedule
                        ? sched.label
                        : attemptCount > 0
                          ? `Kerjakan Ulang (${attemptCount}/${maxAttempts})`
                          : 'Mulai Ujian'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </article>
    );
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#F4FAFF]/95 via-[#FFF7FB]/95 to-[#EFF9FF]/95 backdrop-blur-xs border-r border-pink-200/60">
      {/* Brand & Identitas Sekolah */}
      <div className="px-4 py-4 flex items-center justify-between gap-2 border-b border-pink-100/80">
        <div className="flex items-center gap-3 min-w-0">
          <SchoolLogo
            src={db.settings.schoolLogoUrl}
            alt={displayAppName}
            className="w-10 h-10 rounded-xl shrink-0"
            iconClassName="w-5 h-5 text-white"
            paddingClassName="p-0.5"
          />
          {(!sidebarCollapsed || isMobile) && (
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-tight text-slate-900 font-display truncate">
                {displayAppName}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{db.settings.schoolName}</div>
            </div>
          )}
        </div>
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/60 cursor-pointer"
            aria-label="Tutup Menu"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Sections (3 Kelompok Rapi) */}
      <nav aria-label="Navigasi Portal Siswa" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {STUDENT_NAV_SECTIONS.map((section) => (
          <div key={section.title}>
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-3 mb-2 text-[11px] font-semibold text-slate-400 tracking-wider uppercase">
                — {section.title}
              </div>
            )}
            <div className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = activeMenu === item.id;
                const count =
                  item.categoryId !== undefined
                    ? categoryExamCounts[item.categoryId]
                    : item.id === 'schedule'
                      ? scheduleSummary.total
                      : item.id === 'results'
                        ? studentResults.length
                        : item.id === 'home'
                          ? availableExams.length
                          : item.id === 'students'
                            ? db.students.length
                            : item.id === 'teachers'
                              ? (db.teachers ?? []).length
                              : 0;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveMenu(item.id);
                      setMobileMenuOpen(false);
                    }}
                    title={item.label}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'cbt-sidebar-active-item text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-pink-50/80'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`}
                    />
                    {(!sidebarCollapsed || isMobile) && (
                      <>
                        <span className="truncate flex-1 text-left">{item.label}</span>
                        {count > 0 && (
                          <span
                            className={`text-[11px] font-bold tabular-nums shrink-0 ${
                              active ? 'text-white/95' : 'text-slate-400'
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Actions (Admin Preview Return & Logout) */}
      <div className="p-3 border-t border-pink-100/80 space-y-2">
        {isAdminPreview && onBackToAdmin && (!sidebarCollapsed || isMobile) && (
          <button
            type="button"
            onClick={onBackToAdmin}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200/80 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
            <span>Kembali ke Admin</span>
          </button>
        )}
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-rose-600 bg-white hover:bg-rose-50 border border-pink-200/70 shadow-xs transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {(!sidebarCollapsed || isMobile) && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-transparent relative z-10 flex">
      {/* Desktop & Tablet Persistent Sidebar */}
      <aside
        className={`hidden md:block shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[82vw] h-full z-10">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Floating Header Bar (senada dengan AdminLayout) */}
        <header className="px-4 sm:px-5 lg:px-6 pt-4 pb-2">
          <div className="cbt-surface rounded-2xl px-4 sm:px-5 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="md:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Buka Menu Sidebar"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed((v) => !v)}
                className="hidden md:inline-flex p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Perkecil atau Perluas Sidebar"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 font-display truncate">
                  {activePageTitle}
                </h1>
                <p className="hidden sm:block text-[11px] text-slate-500 truncate">
                  Tahun Ajaran {db.settings.academicYear} · Semester {db.settings.semester}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                  isCloudOnline ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isCloudOnline ? (
                  <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-amber-600" />
                )}
                <span>{isCloudOnline ? 'Cloud Terhubung' : 'Mode Lokal'}</span>
              </span>

              <div className="flex items-center gap-2.5 pl-2 sm:border-l border-slate-200/80">
                {studentPhotoUrl && !avatarLoadError ? (
                  <button
                    type="button"
                    onClick={() => setPhotoPreviewOpen(true)}
                    title={`Klik untuk perbesar foto ${studentDisplayName}`}
                    aria-label={`Perbesar foto profil ${studentDisplayName}`}
                    className="group relative w-8 h-8 rounded-full overflow-hidden shrink-0 bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center text-xs font-bold shadow-xs cursor-zoom-in ring-1 ring-slate-200 hover:ring-2 hover:ring-sky-400/70 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  >
                    <img
                      src={studentPhotoUrl}
                      alt={`Foto ${studentDisplayName}`}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarLoadError(true)}
                      className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                    />
                    <span className="pointer-events-none absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center">
                      <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                    </span>
                  </button>
                ) : (
                  <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center text-xs font-bold shadow-xs">
                    <span>{studentInitials}</span>
                  </div>
                )}
                <div className="hidden lg:block leading-tight max-w-[170px]">
                  <div className="text-xs font-bold text-slate-800 truncate">
                    {studentDisplayName}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Kelas {studentClassName}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-5 lg:px-6 py-4 space-y-5 lg:space-y-6">
          {/* VIEW 1: BERANDA UJIAN */}
          {activeMenu === 'home' && (
            <>
              {/* 1. Kartu Sambutan & Identitas Peserta */}
              <section
                aria-label="Sambutan dan Identitas Peserta"
                className="cbt-surface rounded-2xl overflow-hidden"
              >
                <div className="bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] px-5 sm:px-6 py-5 text-white">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">
                    {/* Foto Profil + Identitas Siswa */}
                    <div className="flex items-center gap-4 min-w-0">
                      {studentPhotoUrl && !avatarLoadError ? (
                        <button
                          type="button"
                          onClick={() => setPhotoPreviewOpen(true)}
                          title={`Klik untuk perbesar foto ${studentDisplayName}`}
                          aria-label={`Perbesar foto profil ${studentDisplayName}`}
                          className="group relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 ring-2 ring-white/40 hover:ring-white/90 bg-white/15 flex items-center justify-center shadow-md cursor-zoom-in transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          <img
                            src={studentPhotoUrl}
                            alt={`Foto ${studentDisplayName}`}
                            referrerPolicy="no-referrer"
                            onError={() => setAvatarLoadError(true)}
                            className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                          />
                          <span className="pointer-events-none absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/30 transition-colors flex items-center justify-center">
                            <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                          </span>
                        </button>
                      ) : (
                        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 ring-2 ring-white/40 bg-white/15 flex items-center justify-center shadow-md">
                          <span className="text-xl sm:text-2xl font-bold font-display tracking-tight text-white">
                            {studentInitials}
                          </span>
                        </div>
                      )}

                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-medium text-pink-100">
                          {getIndonesianGreeting(nowTime)}, Selamat Datang di Portal Ujian
                        </p>
                        <div className="flex items-center gap-2 min-w-0">
                          <h2 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-white leading-snug truncate">
                            {studentDisplayName}
                          </h2>
                          <span
                            aria-hidden="true"
                            title="Peserta Ujian Aktif"
                            className="inline-flex items-center justify-center shrink-0 select-none"
                          >
                            <svg
                              viewBox="0 0 36 36"
                              className="w-6 h-6 sm:w-7 sm:h-7 animate-[spin_6s_linear_infinite] drop-shadow-[0_2px_6px_rgba(250,204,21,0.85)]"
                            >
                              <defs>
                                <linearGradient
                                  id="studentWelcomeStarGold"
                                  x1="15%"
                                  y1="10%"
                                  x2="85%"
                                  y2="92%"
                                >
                                  <stop offset="0%" stopColor="#FEF08A" />
                                  <stop offset="40%" stopColor="#FDE047" />
                                  <stop offset="78%" stopColor="#FACC15" />
                                  <stop offset="100%" stopColor="#F59E0B" />
                                </linearGradient>
                                <linearGradient
                                  id="studentWelcomeStarHighlight"
                                  x1="30%"
                                  y1="12%"
                                  x2="65%"
                                  y2="68%"
                                >
                                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
                                  <stop offset="55%" stopColor="#FEF9C3" stopOpacity="0.45" />
                                  <stop offset="100%" stopColor="#FDE047" stopOpacity="0" />
                                </linearGradient>
                              </defs>
                              {/* Classic 5-point golden star with rounded tips */}
                              <path
                                d="M18 2.8 L22.45 12.15 L32.75 13.6 L25.25 20.85 L27.05 31.1 L18 26.2 L8.95 31.1 L10.75 20.85 L3.25 13.6 L13.55 12.15 Z"
                                fill="url(#studentWelcomeStarGold)"
                                stroke="#F59E0B"
                                strokeWidth="2.1"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                              {/* Inner glossy highlight sheen on upper star facets */}
                              <path
                                d="M18 5.4 L21.45 12.85 L29.4 14.0 L23.5 19.6 L18 17.5 L12.5 19.6 L6.6 14.0 L14.55 12.85 Z"
                                fill="url(#studentWelcomeStarHighlight)"
                              />
                              {/* Subtle bright top-left sparkle reflection */}
                              <ellipse
                                cx="16.1"
                                cy="10.8"
                                rx="1.35"
                                ry="2.4"
                                transform="rotate(-18 16.1 10.8)"
                                fill="#FFFFFF"
                                fillOpacity="0.85"
                              />
                            </svg>
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-[13px] text-white/95">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <IdCard className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                            <span>Kelas {studentClassName}</span>
                          </span>
                          <span aria-hidden="true" className="text-white/50">
                            ·
                          </span>
                          <span className="tabular-nums font-medium">NISN: {studentNisn}</span>
                        </div>
                      </div>
                    </div>

                    {/* Jam & Tanggal Real-Time */}
                    <div className="md:text-right shrink-0 border-t md:border-t-0 md:border-l border-white/20 pt-3.5 md:pt-0 md:pl-6">
                      <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight text-white leading-none">
                        {formatRealtimeClock(nowTime)}
                      </div>
                      <div className="text-xs sm:text-[13px] text-pink-50 mt-1.5 font-medium">
                        {formatRealtimeDate(nowTime)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bar Status Koneksi, Protector & Ringkasan Singkat */}
                <div className="px-5 sm:px-6 py-3 bg-white/80 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        isCloudOnline ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isCloudOnline ? (
                        <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <CloudOff className="w-4 h-4 text-amber-600 shrink-0" />
                      )}
                      <span>
                        {isCloudOnline ? 'Koneksi Cloud Terhubung' : 'Mode Sinkronisasi Lokal'}
                      </span>
                    </span>

                    <span aria-hidden="true" className="hidden sm:inline text-slate-300">
                      |
                    </span>

                    <span className="inline-flex items-center gap-1.5 font-semibold text-sky-700">
                      <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                      <span>ABSM Exam Protector Aktif</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 tabular-nums">
                    <span>
                      <strong className="text-slate-900">{availableExams.length}</strong> Ujian
                      Aktif
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      <strong className="text-slate-900">{studentResults.length}</strong> Selesai
                    </span>
                    {averageStudentScore !== null && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span>
                          Rata-rata{' '}
                          <strong className="text-slate-900">{averageStudentScore}</strong>
                        </span>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveMenu('blueprints')}
                      className="ml-1 px-3 py-1 rounded-lg bg-pink-50 hover:bg-pink-100 border border-pink-200 text-pink-700 font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>Kisi-Kisi Ujian</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* 2. Tata Letak 2 Kolom Responsif di Bawah Banner */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 lg:gap-6 items-start">
                {/* KOLOM UTAMA (Kiri — lebih lebar) */}
                <div className="xl:col-span-8 space-y-6 min-w-0">
                  {/* Bagian A: Daftar Ujian Aktif (Grid Folder per Mata Pelajaran) */}
                  <section aria-label="Daftar Ujian Aktif" className="space-y-3.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                      <div>
                        <h2 className="text-base sm:text-lg font-bold text-slate-900 font-display">
                          {activeHomeFolder
                            ? `Ujian Aktif — ${activeHomeFolder.name}`
                            : 'Daftar Ujian per Mata Pelajaran'}
                        </h2>
                        <p className="text-xs text-slate-500">
                          {activeHomeFolder
                            ? `Daftar paket ujian aktif mata pelajaran ${activeHomeFolder.name} untuk kelas ${studentClassName}.`
                            : 'Pilih folder mata pelajaran untuk membuka paket ujian aktif, input token, atau Scan QR.'}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-slate-600 tabular-nums">
                        {activeHomeFolder
                          ? `${activeHomeFolder.examCount} ujian di mapel ini`
                          : `${homeSubjectFolders.length} Mapel · ${availableExams.length} ujian tersedia`}
                      </span>
                    </div>

                    {!activeHomeFolder ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {homeSubjectFolders.map((folder, idx) => {
                          const palette =
                            STUDENT_FOLDER_PALETTES[idx % STUDENT_FOLDER_PALETTES.length];
                          const hasExams = folder.examCount > 0;
                          const bannerUrl = getBannerUrl(folder.name, folder.key);
                          return (
                            <SubjectFolderCard
                              key={folder.key}
                              folderName={folder.name}
                              paletteIndex={idx}
                              palette={palette}
                              bannerUrl={bannerUrl}
                              onBannerError={markBannerBroken}
                              compact
                              onClick={() => setSelectedExamSubjectKey(folder.key)}
                              borderClassName={
                                hasExams
                                  ? 'border-pink-200/90 ring-1 ring-pink-100/80'
                                  : 'border-slate-200/80'
                              }
                              topBadges={
                                hasExams ? (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                                    Aktif
                                  </span>
                                ) : undefined
                              }
                              bottomBadges={
                                <>
                                  <span
                                    className={`px-2 py-0.5 rounded-md border ${
                                      hasExams
                                        ? palette.badge
                                        : 'bg-slate-100 border-slate-200 text-slate-500'
                                    }`}
                                  >
                                    {folder.examCount} Ujian Tersedia
                                  </span>
                                  {folder.doneCount > 0 && (
                                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700">
                                      {folder.doneCount} Selesai
                                    </span>
                                  )}
                                </>
                              }
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="cbt-surface rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50/60 via-white to-sky-50/60">
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setSelectedExamSubjectKey(null)}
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
                                  {activeHomeFolder.name}
                                </div>
                                <div className="text-[11px] text-slate-500 tabular-nums">
                                  {activeHomeFolder.examCount} Ujian Tersedia ·{' '}
                                  {activeHomeFolder.doneCount} Selesai
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        {activeHomeFolder.exams.length === 0 ? (
                          <div className="cbt-surface rounded-2xl p-8 text-center space-y-2">
                            <ClipboardCheck className="w-8 h-8 text-slate-300 mx-auto" />
                            <div className="text-sm font-semibold text-slate-700">
                              Belum ada ujian aktif pada mapel {activeHomeFolder.name}
                            </div>
                            <p className="text-xs text-slate-500 max-w-md mx-auto">
                              Jadwal ujian {activeHomeFolder.name} untuk kelas {studentClassName}{' '}
                              akan tampil otomatis di sini segera setelah diaktifkan oleh Guru atau
                              Admin.
                            </p>
                          </div>
                        ) : (
                          <div
                            className={`grid grid-cols-1 ${
                              activeHomeFolder.exams.length > 1 ? 'md:grid-cols-2' : ''
                            } gap-4`}
                          >
                            {activeHomeFolder.exams.map((ex) => renderExamCard(ex))}
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {/* Bagian B: Riwayat Ujian & Hasil Nilai Ringkas */}
                  <section
                    aria-label="Riwayat Ujian dan Hasil Nilai"
                    className="cbt-surface rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/70">
                      <div className="flex items-center gap-2">
                        <Award className="w-4 h-4 text-emerald-600 shrink-0" />
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 font-display">
                          Riwayat Ujian &amp; Hasil Nilai
                        </h2>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-slate-500 tabular-nums">
                          {studentResults.length > 0
                            ? `${studentResults.length} riwayat tersimpan`
                            : 'Belum ada riwayat'}
                        </span>
                        {studentResults.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveMenu('results')}
                            className="text-xs font-semibold text-sky-700 hover:text-pink-600 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            Lihat Semua →
                          </button>
                        )}
                      </div>
                    </div>

                    {studentResults.length === 0 ? (
                      <div className="py-7 text-center space-y-1.5">
                        <FileCheck2 className="w-7 h-7 text-slate-300 mx-auto" />
                        <p className="text-xs font-semibold text-slate-700">
                          Anda belum menyelesaikan ujian apa pun.
                        </p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          Setelah menyelesaikan ujian di atas, nilai akhir, status kelulusan, dan
                          akses pembahasan jawaban akan muncul otomatis di sini.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200/70">
                        {studentResults.slice(0, 5).map((res) => {
                          const rawExam = db.exams.find((e) => e.id === res.examId);
                          const matchedExam = rawExam
                            ? mergeExamWithProtectorConfig(rawExam, syncedProtectorConfig)
                            : null;
                          const examAttemptCount = studentResults.filter(
                            (r) => r.examId === res.examId
                          ).length;
                          const examMaxAttempts = matchedExam
                            ? Math.max(1, Math.floor(Number(matchedExam.maxAttempts ?? 1) || 1))
                            : 1;

                          return (
                            <div
                              key={res.id}
                              className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-bold text-slate-900 text-[13px] truncate">
                                  {res.examTitle}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500">
                                  {res.subject && (
                                    <>
                                      <span className="font-medium text-slate-600">
                                        {res.subject}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span>
                                    Dikumpulkan: {formatIndonesianDateTime(res.submittedAt)}
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 sm:gap-4 tabular-nums shrink-0">
                                <div className="text-right">
                                  <div className="text-[11px] text-slate-500">
                                    Benar {res.correctCount}/{res.totalQuestions}
                                  </div>
                                  <div className="flex items-baseline justify-end gap-2">
                                    <span className="text-lg font-extrabold text-slate-900 leading-tight">
                                      {res.score}
                                    </span>
                                    <span
                                      className={`text-[11px] font-bold ${
                                        res.passed ? 'text-emerald-700' : 'text-rose-600'
                                      }`}
                                    >
                                      {res.passed ? 'LULUS' : 'REMEDIAL'}
                                    </span>
                                  </div>
                                </div>

                                {matchedExam && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void openResultReview(
                                        matchedExam,
                                        res,
                                        examAttemptCount,
                                        examMaxAttempts
                                      )
                                    }
                                    className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                                  >
                                    <BookOpen className="w-3.5 h-3.5" />
                                    <span>Lihat Pembahasan</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>

                {/* KOLOM PENDUKUNG (Kanan) */}
                <aside className="xl:col-span-4 space-y-6 min-w-0">
                  {/* Kartu 1: Pengumuman Sekolah / Panitia */}
                  <section
                    aria-label="Pengumuman Sekolah dan Panitia"
                    className="cbt-surface rounded-2xl p-5 space-y-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/70">
                      <div className="flex items-center gap-2">
                        <Megaphone className="w-4 h-4 text-pink-600 shrink-0" />
                        <h2 className="text-sm font-bold text-slate-900 font-display">
                          Pengumuman Sekolah / Panitia
                        </h2>
                      </div>
                      {relevantAnnouncements.length > 0 && (
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                          {relevantAnnouncements.length} info
                        </span>
                      )}
                    </div>

                    {relevantAnnouncements.length === 0 ? (
                      <div className="py-5 text-center space-y-1">
                        <p className="text-xs font-semibold text-slate-600">
                          Belum ada pengumuman terbaru
                        </p>
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          Informasi jadwal, token, dan arahan dari panitia ujian akan tampil
                          otomatis di sini.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200/70">
                        {relevantAnnouncements.slice(0, 5).map((ann) => (
                          <article key={ann.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                              <span className="font-semibold text-sky-700">{ann.author}</span>
                              <span>{formatIndonesianDateTime(ann.createdAt)}</span>
                            </div>
                            <div className="flex items-baseline gap-2">
                              <h3 className="text-xs font-bold text-slate-900 leading-snug">
                                {ann.title}
                              </h3>
                              {ann.priority === 'urgent' && (
                                <span className="text-[10px] font-bold text-rose-600 shrink-0">
                                  Penting
                                </span>
                              )}
                              {ann.priority === 'important' && (
                                <span className="text-[10px] font-bold text-amber-700 shrink-0">
                                  Perhatian
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                              {ann.content}
                            </p>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Kartu 2: Tata Tertib & Panduan Ujian */}
                  <section
                    aria-label="Tata Tertib dan Panduan Ujian"
                    className="cbt-surface rounded-2xl p-5 space-y-3.5"
                  >
                    <div className="flex items-center gap-2 pb-3 border-b border-slate-200/70">
                      <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                      <h2 className="text-sm font-bold text-slate-900 font-display">
                        Tata Tertib &amp; Panduan Ujian
                      </h2>
                    </div>

                    <ol className="divide-y divide-slate-200/70">
                      {EXAM_RULES_GUIDE.map((rule) => (
                        <li
                          key={rule.number}
                          className="py-3 first:pt-0 last:pb-0 flex items-start gap-3"
                        >
                          <span className="text-xs font-bold font-mono tabular-nums text-pink-600 pt-0.5 shrink-0">
                            {rule.number}
                          </span>
                          <div className="space-y-0.5 min-w-0">
                            <h3 className="text-xs font-bold text-slate-900 leading-snug">
                              {rule.title}
                            </h3>
                            <p className="text-[11.5px] text-slate-600 leading-relaxed">
                              {rule.detail}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </section>
                </aside>
              </div>
            </>
          )}

          {/* VIEW 2: FILTER KATEGORI UJIAN (Ulangan Harian, ASAS, PAS, UAS, ASAT, Remedial Test) */}
          {activeCategoryMeta && (
            <section aria-label={`Kategori ${activeCategoryMeta.label}`} className="space-y-5">
              <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-pink-700">
                    Kategori Ujian · Kelas {studentClassName}
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-display">
                    {activeCategoryFolder
                      ? `Ujian ${activeCategoryMeta.label} — ${activeCategoryFolder.name}`
                      : `Ujian ${activeCategoryMeta.label}`}
                  </h2>
                  <p className="text-xs text-slate-600">
                    {activeCategoryFolder
                      ? `Daftar paket ujian ${activeCategoryMeta.label} untuk mata pelajaran ${activeCategoryFolder.name}.`
                      : `${activeCategoryMeta.description} Pilih folder mata pelajaran di bawah untuk melihat paket ujian.`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-semibold text-slate-600 tabular-nums">
                    {activeCategoryFolder
                      ? `${activeCategoryFolder.examCount} ujian di mapel ini`
                      : `${categorySubjectFolders.length} Mapel · ${filteredCategoryExams.length} ujian aktif`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveMenu('home')}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    Beranda Ujian
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveMenu('schedule')}
                    className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    Lihat Jadwal Ujian
                  </button>
                </div>
              </div>

              {!activeCategoryFolder ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {categorySubjectFolders.map((folder, idx) => {
                    const palette =
                      STUDENT_FOLDER_PALETTES[idx % STUDENT_FOLDER_PALETTES.length];
                    const hasExams = folder.examCount > 0;
                    const bannerUrl = getBannerUrl(folder.name, folder.key);
                    return (
                      <SubjectFolderCard
                        key={folder.key}
                        folderName={folder.name}
                        paletteIndex={idx}
                        palette={palette}
                        bannerUrl={bannerUrl}
                        onBannerError={markBannerBroken}
                        onClick={() => setSelectedExamSubjectKey(folder.key)}
                        borderClassName={
                          hasExams
                            ? 'border-pink-200/90 ring-1 ring-pink-100/80'
                            : 'border-slate-200/80'
                        }
                        topBadges={
                          hasExams ? (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                              Aktif
                            </span>
                          ) : undefined
                        }
                        bottomBadges={
                          <>
                            <span
                              className={`px-2 py-0.5 rounded-md border ${
                                hasExams
                                  ? palette.badge
                                  : 'bg-slate-100 border-slate-200 text-slate-500'
                              }`}
                            >
                              {folder.examCount} Ujian Tersedia
                            </span>
                            {folder.doneCount > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700">
                                {folder.doneCount} Selesai
                              </span>
                            )}
                          </>
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="cbt-surface rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50/60 via-white to-sky-50/60">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedExamSubjectKey(null)}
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
                            {activeCategoryFolder.name} · {activeCategoryMeta.label}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {activeCategoryFolder.examCount} Ujian Tersedia ·{' '}
                            {activeCategoryFolder.doneCount} Selesai
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {activeCategoryFolder.exams.length === 0 ? (
                    <div className="cbt-surface rounded-2xl p-10 text-center space-y-3">
                      <ClipboardList className="w-9 h-9 text-slate-300 mx-auto" />
                      <div className="text-sm font-bold text-slate-800">
                        Belum ada ujian {activeCategoryMeta.label} pada mapel{' '}
                        {activeCategoryFolder.name}
                      </div>
                      <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                        Saat Admin atau Guru mengaktifkan ujian{' '}
                        <strong>{activeCategoryMeta.label}</strong> untuk mata pelajaran{' '}
                        <strong>{activeCategoryFolder.name}</strong> di kelas {studentClassName},
                        ujian tersebut akan langsung tampil otomatis di sini.
                      </p>
                    </div>
                  ) : (
                    <div
                      className={`grid grid-cols-1 ${
                        activeCategoryFolder.exams.length > 1 ? 'lg:grid-cols-2' : ''
                      } gap-5`}
                    >
                      {activeCategoryFolder.exams.map((ex) => renderExamCard(ex))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* VIEW 3: HALAMAN JADWAL UJIAN SISWA (KALENDER BULANAN INTERAKTIF + DAFTAR) */}
          {activeMenu === 'schedule' && (
            <StudentExamCalendarView
              studentClassName={studentClassName}
              scheduledExamRows={scheduledExamRows}
              scheduleSummary={scheduleSummary}
              startingExamId={startingExamId}
              formatIndonesianDateTime={formatIndonesianDateTime}
              onStartExam={handleAttemptExam}
              onOpenReview={openResultReview}
            />
          )}

          {/* VIEW 3B: HALAMAN KISI-KISI UJIAN (READ-ONLY FOLDER MAPEL) */}
          {activeMenu === 'blueprints' && (
            <ExamBlueprintsView
              db={db}
              session={session}
              readOnly={true}
              studentClassName={studentClassName}
            />
          )}

          {/* VIEW 4: HALAMAN REKAP HASIL NILAI PRIBADI SISWA (PRIVASI KETAT PER ANAK) */}
          {activeMenu === 'results' && (
            <section aria-label="Rekap Hasil Nilai Pribadi" className="space-y-5">
              {/* Privacy Header */}
              <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Laporan Nilai Pribadi</span>
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-display">
                    Rekap Hasil Nilai — {studentDisplayName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Kelas {studentClassName} · NISN {studentNisn}. Halaman ini hanya menampilkan
                    riwayat nilai milik Anda sendiri secara privat.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveMenu('home')}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                >
                  Kembali ke Beranda Ujian
                </button>
              </div>

              {/* 3 Kartu Ringkasan Pribadi */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
                <div className="cbt-surface rounded-2xl p-5 space-y-1">
                  <div className="text-xs font-medium text-slate-500">Rata-rata Nilai Pribadi</div>
                  <div className="text-3xl font-extrabold text-slate-900 font-display">
                    {averageStudentScore !== null ? averageStudentScore : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {studentResults.length > 0
                      ? `Dihitung dari ${studentResults.length} ujian selesai`
                      : 'Belum ada skor tercatat'}
                  </div>
                </div>

                <div className="cbt-surface rounded-2xl p-5 space-y-1">
                  <div className="text-xs font-medium text-slate-500">Jumlah Ujian Selesai</div>
                  <div className="text-3xl font-extrabold text-sky-700 font-display">
                    {studentResults.length}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Total pengerjaan ujian tersimpan
                  </div>
                </div>

                <div className="cbt-surface rounded-2xl p-5 space-y-1">
                  <div className="text-xs font-medium text-slate-500">Jumlah Lulus KKM</div>
                  <div className="text-3xl font-extrabold text-emerald-700 font-display">
                    {passedResultsCount}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {studentResults.length > 0
                      ? `${passedResultsCount} dari ${studentResults.length} ujian mencapai KKM`
                      : 'Target minimal sesuai KKM tiap ujian'}
                  </div>
                </div>
              </div>

              {/* Grid Folder Mata Pelajaran atau Detail Riwayat Nilai per Mapel */}
              {!activeResultFolder ? (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 font-display">
                        Folder Hasil Nilai per Mata Pelajaran
                      </h3>
                      <p className="text-xs text-slate-500">
                        Klik folder mata pelajaran untuk melihat rincian nilai, status KKM, dan pembahasan jawaban Anda.
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 tabular-nums">
                      {resultSubjectFolders.length} Mapel · {studentResults.length} hasil tersimpan
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {resultSubjectFolders.map((folder, idx) => {
                      const palette =
                        STUDENT_FOLDER_PALETTES[idx % STUDENT_FOLDER_PALETTES.length];
                      const hasResults = folder.resultCount > 0;
                      const bannerUrl = getBannerUrl(folder.name, folder.key);
                      return (
                        <SubjectFolderCard
                          key={folder.key}
                          folderName={folder.name}
                          paletteIndex={idx}
                          palette={palette}
                          bannerUrl={bannerUrl}
                          onBannerError={markBannerBroken}
                          onClick={() => setSelectedResultSubjectKey(folder.key)}
                          borderClassName={
                            hasResults
                              ? 'border-emerald-200/90 ring-1 ring-emerald-100/80'
                              : 'border-slate-200/80'
                          }
                          topBadges={
                            folder.avgScore !== null ? (
                              <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold tabular-nums">
                                Rata-rata {folder.avgScore}
                              </span>
                            ) : undefined
                          }
                          bottomBadges={
                            <>
                              <span
                                className={`px-2 py-0.5 rounded-md border ${
                                  hasResults
                                    ? palette.badge
                                    : 'bg-slate-100 border-slate-200 text-slate-500'
                                }`}
                              >
                                {folder.resultCount} Ujian Selesai
                              </span>
                              {folder.passedCount > 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700">
                                  {folder.passedCount} Lulus
                                </span>
                              )}
                            </>
                          }
                        />
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Breadcrumb Kembali ke Semua Mapel */}
                  <div className="cbt-surface rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-pink-50/60 via-white to-sky-50/60">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedResultSubjectKey(null)}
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
                            {activeResultFolder.name}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {activeResultFolder.resultCount} Ujian Selesai ·{' '}
                            {activeResultFolder.passedCount} Lulus KKM
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Tabel Riwayat Nilai Pribadi Khusus Mapel Terpilih */}
                  <div className="cbt-surface rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Award className="w-4 h-4 text-emerald-600 shrink-0" />
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 font-display">
                          Riwayat Nilai — {activeResultFolder.name}
                        </h3>
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {activeResultFolder.results.length} hasil pribadi
                      </span>
                    </div>

                    {activeResultFolder.results.length === 0 ? (
                      <div className="p-10 text-center space-y-2">
                        <FileCheck2 className="w-9 h-9 text-slate-300 mx-auto" />
                        <div className="text-sm font-bold text-slate-800">
                          Belum ada hasil ujian untuk {activeResultFolder.name}
                        </div>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          Nilai akhir, status kelulusan KKM, dan tombol Lihat Pembahasan untuk mapel{' '}
                          {activeResultFolder.name} akan muncul otomatis setelah Anda menyelesaikan ujian.
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* Tabel Desktop / Tablet */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                <th className="py-3.5 px-5">Mata Pelajaran</th>
                                <th className="py-3.5 px-4">Ujian</th>
                                <th className="py-3.5 px-4">Waktu Kumpul</th>
                                <th className="py-3.5 px-4 text-center">Benar</th>
                                <th className="py-3.5 px-4 text-center">Skor</th>
                                <th className="py-3.5 px-4">Status</th>
                                <th className="py-3.5 px-5 text-right">Pembahasan</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70 text-xs tabular-nums">
                              {activeResultFolder.results.map((res) => {
                                const rawExam = db.exams.find((e) => e.id === res.examId);
                                const matchedExam = rawExam
                                  ? mergeExamWithProtectorConfig(rawExam, syncedProtectorConfig)
                                  : null;
                                const examAttemptCount = studentResults.filter(
                                  (r) => r.examId === res.examId
                                ).length;
                                const examMaxAttempts = matchedExam
                                  ? Math.max(1, Math.floor(Number(matchedExam.maxAttempts ?? 1) || 1))
                                  : 1;
                                const catLabel = matchedExam
                                  ? getExamCategoryLabel(detectExamCategory(matchedExam))
                                  : null;

                                return (
                                  <tr
                                    key={res.id}
                                    className="hover:bg-sky-50/40 transition-colors align-middle"
                                  >
                                    <td className="py-3.5 px-5 font-semibold text-sky-800">
                                      {res.subject || matchedExam?.subject || activeResultFolder.name}
                                    </td>
                                    <td className="py-3.5 px-4">
                                      <div className="font-bold text-slate-900">{res.examTitle}</div>
                                      {catLabel && (
                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                          {catLabel}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                                      {formatIndonesianDateTime(res.submittedAt)}
                                    </td>
                                    <td className="py-3.5 px-4 text-center text-slate-700 font-semibold">
                                      {res.correctCount}/{res.totalQuestions}
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                                      <span className="text-base font-extrabold text-slate-900">
                                        {res.score}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 whitespace-nowrap">
                                      <span
                                        className={`inline-flex items-center gap-1 font-bold ${
                                          res.passed ? 'text-emerald-700' : 'text-rose-600'
                                        }`}
                                      >
                                        {res.passed ? (
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                        ) : (
                                          <Clock className="w-3.5 h-3.5" />
                                        )}
                                        <span>{res.passed ? 'LULUS' : 'REMEDIAL'}</span>
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                                      {matchedExam ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void openResultReview(
                                              matchedExam,
                                              res,
                                              examAttemptCount,
                                              examMaxAttempts
                                            )
                                          }
                                          className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                                        >
                                          <BookOpen className="w-3.5 h-3.5" />
                                          <span>Lihat Pembahasan</span>
                                        </button>
                                      ) : (
                                        <span className="text-[11px] text-slate-400">—</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Kartu Mobile */}
                        <div className="md:hidden divide-y divide-slate-200/70">
                          {activeResultFolder.results.map((res) => {
                            const rawExam = db.exams.find((e) => e.id === res.examId);
                            const matchedExam = rawExam
                              ? mergeExamWithProtectorConfig(rawExam, syncedProtectorConfig)
                              : null;
                            const examAttemptCount = studentResults.filter(
                              (r) => r.examId === res.examId
                            ).length;
                            const examMaxAttempts = matchedExam
                              ? Math.max(1, Math.floor(Number(matchedExam.maxAttempts ?? 1) || 1))
                              : 1;

                            return (
                              <div key={res.id} className="p-4 space-y-2.5 text-xs tabular-nums">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-sky-700">
                                      {res.subject || matchedExam?.subject || activeResultFolder.name}
                                    </div>
                                    <div className="font-bold text-slate-900 text-sm">
                                      {res.examTitle}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      {formatIndonesianDateTime(res.submittedAt)}
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="text-xl font-extrabold text-slate-900 leading-none">
                                      {res.score}
                                    </div>
                                    <div
                                      className={`text-[11px] font-bold mt-1 ${
                                        res.passed ? 'text-emerald-700' : 'text-rose-600'
                                      }`}
                                    >
                                      {res.passed ? 'LULUS' : 'REMEDIAL'}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                                  <span className="text-slate-600">
                                    Benar: <strong>{res.correctCount}/{res.totalQuestions}</strong>
                                  </span>
                                  {matchedExam && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void openResultReview(
                                          matchedExam,
                                          res,
                                          examAttemptCount,
                                          examMaxAttempts
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <BookOpen className="w-3.5 h-3.5" />
                                      <span>Lihat Pembahasan</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* VIEW 5: DATA SISWA (READ-ONLY STUDENT VIEW, TANPA BANNER & TANPA KREDENSIAL) */}
          {activeMenu === 'students' && (
            <DataSiswaView db={db} session={{ ...session, role: 'student' }} />
          )}

          {/* VIEW 6: DATA GURU (READ-ONLY STUDENT VIEW, TANPA BANNER & TANPA KREDENSIAL) */}
          {activeMenu === 'teachers' && (
            <TeacherManagementView db={db} session={{ ...session, role: 'student' }} />
          )}

          {/* VIEW 7: ADMINISTRASI UJIAN (READ-ONLY STUDENT VIEW, TANPA KREDENSIAL & PANEL KONFIGURASI) */}
          {activeMenu === 'exam_admin' && (
            <ExamAdministrationView db={db} readOnlyStudentView />
          )}

          {/* VIEW 8: TENTANG APLIKASI */}
          {activeMenu === 'about' && (
            <AboutAppView settings={db.settings} cloudConnected={isCloudOnline} />
          )}
        </main>
      </div>

      {/* Token & PIN Masuk Modal (ABSM Exam Protector) */}
      {tokenPromptExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <form
            onSubmit={handleConfirmToken}
            className="cbt-surface rounded-3xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden bg-white shadow-2xl"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white flex items-center justify-between shrink-0">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-pink-100">
                  ABSM Exam Protector
                </div>
                <h3 className="text-base font-bold font-display">
                  Verifikasi Token &amp; PIN Masuk
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQrScannerOpen(false);
                  setTokenPromptExam(null);
                }}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
              <p className="text-xs text-slate-600 leading-relaxed">
                Ujian <strong>{tokenPromptExam.title}</strong> dilindungi Token 6 karakter dan PIN
                Masuk dari pengawas ruang. Pindai QR Code untuk langsung masuk secara otomatis.
              </p>

              {/* Prominent Camera QR Scanner Trigger & Preview */}
              {qrScannerOpen ? (
                <ExamQrScannerBox
                  onDecoded={handleQrTokenDecoded}
                  onClose={() => setQrScannerOpen(false)}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTokenError('');
                    setQrScannerOpen(true);
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-sky-600 hover:from-emerald-700 hover:to-sky-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <Camera className="w-4 h-4" />
                  <QrCode className="w-4 h-4" />
                  <span>Scan QR Code Token &amp; PIN</span>
                </button>
              )}

              <div className="flex items-center gap-2.5 text-[11px] font-semibold text-slate-400">
                <span className="flex-1 h-px bg-slate-200" />
                <span>atau masukkan manual</span>
                <span className="flex-1 h-px bg-slate-200" />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-700 inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-pink-600" />
                  <span>Token Ujian (6 Karakter)</span>
                </label>
                <input
                  required
                  autoFocus={!qrScannerOpen}
                  maxLength={6}
                  value={tokenInput}
                  onChange={(e) => {
                    setTokenError('');
                    setTokenInput(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, '')
                        .slice(0, 6)
                    );
                  }}
                  placeholder="CONTOH: AB12CD"
                  className="w-full px-4 py-3 rounded-xl cbt-inset text-center font-mono text-lg font-extrabold tracking-[0.22em] uppercase"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-700 inline-flex items-center gap-1.5">
                  <LockKeyhole className="w-3.5 h-3.5 text-sky-600" />
                  <span>PIN Masuk Ujian</span>
                </label>
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  value={entryPinInput}
                  onChange={(e) => {
                    setTokenError('');
                    setEntryPinInput(e.target.value);
                  }}
                  placeholder="Masukkan PIN Masuk (contoh: 1234)"
                  className="w-full px-4 py-3 rounded-xl cbt-inset text-center font-mono text-base font-bold tracking-[0.2em]"
                />
              </div>

              {tokenError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
                  {tokenError}
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold shadow-md shadow-pink-500/20 cursor-pointer"
              >
                Verifikasi &amp; Mulai Ujian
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pembahasan & Evaluasi Hasil Ujian */}
      {reviewModal && (
        <StudentResultReviewModal
          exam={reviewModal.exam}
          result={reviewModal.result}
          questions={reviewModal.questions}
          loadingQuestions={reviewModal.loading}
          attemptCount={reviewModal.attemptCount}
          maxAttempts={reviewModal.maxAttempts}
          studentName={resolvedStudent?.name || session.name}
          studentClassName={resolvedStudent?.className || session.subtitle}
          studentPhotoUrl={studentPhotoUrl}
          onClose={() => setReviewModal(null)}
        />
      )}

      {/* Modal Izin Kamera & Mikrofon (khusus ujian dengan AI Proctoring saat Mulai Ujian ditekan) */}
      {proctoringPermissionExam && proctoringPermissionError && (() => {
        const isDeviceUnavailableFallback = isCameraDeviceUnavailableError(
          proctoringPermissionError.error
        );
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
            <div className="cbt-surface rounded-3xl w-full max-w-md overflow-hidden bg-white shadow-2xl">
              <div className="px-6 py-4 bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  {isDeviceUnavailableFallback ? (
                    <CameraOff className="w-5 h-5" />
                  ) : (
                    <Camera className="w-5 h-5" />
                  )}
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-pink-100">
                      AI Camera Proctoring
                    </div>
                    <h3 className="text-base font-bold font-display">
                      {isDeviceUnavailableFallback
                        ? 'Perangkat Kamera / Mikrofon Tidak Terdeteksi'
                        : 'Izin Kamera & Mikrofon Diperlukan'}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProctoringPermissionExam(null);
                    setProctoringPermissionError(null);
                  }}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs text-slate-700">
                <p className="leading-relaxed">
                  Ujian <strong>{proctoringPermissionExam.exam.title}</strong> mengaktifkan
                  pengawasan <strong>AI Camera Proctoring</strong>.{' '}
                  {isDeviceUnavailableFallback ? (
                    <>
                      Sistem mendeteksi bahwa perangkat <strong>kamera atau mikrofon</strong> Anda
                      tidak tersedia atau mengalami kendala perangkat keras.
                    </>
                  ) : (
                    <>
                      Berikan izin <strong>Kamera &amp; Mikrofon</strong> untuk melanjutkan masuk ke
                      ruang ujian.
                    </>
                  )}
                </p>

                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-amber-950 space-y-1.5">
                  <div className="font-bold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      {proctoringPermissionError.error?.title ||
                        'Izin Kamera & Mikrofon Belum Aktif'}
                    </span>
                  </div>
                  <p className="text-amber-800 leading-relaxed">
                    {proctoringPermissionError.error?.message ||
                      'Aktifkan izin Kamera & Mikrofon pada ikon gembok di bilah alamat browser atau melalui Pengaturan Perangkat > Aplikasi > Izin.'}
                  </p>
                  {isDeviceUnavailableFallback && (
                    <p className="text-[11px] font-semibold text-orange-800 pt-1 border-t border-amber-200/80 leading-relaxed">
                      Jika kamera/mikrofon pada perangkat Anda memang rusak atau tidak tersedia,
                      Anda tetap dapat melanjutkan ujian. Status{' '}
                      <strong>&ldquo;Masuk Tanpa Kamera (Perangkat Tidak Terdeteksi)&rdquo;</strong>{' '}
                      akan otomatis dilaporkan ke halaman Proctoring AI pengawas.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setProctoringPermissionExam(null);
                      setProctoringPermissionError(null);
                    }}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={checkingProctoringPermission}
                    onClick={() =>
                      void launchExam(
                        proctoringPermissionExam.exam,
                        proctoringPermissionExam.tokenVerified
                      )
                    }
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white font-semibold shadow-md shadow-pink-500/20 inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${checkingProctoringPermission ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {checkingProctoringPermission
                        ? 'Memeriksa Izin...'
                        : isDeviceUnavailableFallback
                          ? 'Coba Ulang'
                          : 'Izinkan Kamera & Mikrofon'}
                    </span>
                  </button>
                  {isDeviceUnavailableFallback && (
                    <button
                      type="button"
                      disabled={checkingProctoringPermission}
                      onClick={() =>
                        void launchExam(
                          proctoringPermissionExam.exam,
                          proctoringPermissionExam.tokenVerified,
                          { bypassCameraCheck: true }
                        )
                      }
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-orange-50 hover:bg-orange-100 border border-orange-300 text-orange-900 font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer transition-colors"
                    >
                      <CameraOff className="w-3.5 h-3.5 text-orange-700 shrink-0" />
                      <span>Masuk Tanpa Kamera (Perangkat Rusak)</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Modal Preview & Zoom Foto Profil Siswa */}
      <StudentPhotoLightboxModal
        student={
          photoPreviewOpen && studentPhotoUrl && !avatarLoadError
            ? {
                id: studentId,
                name: studentDisplayName,
                nisn: studentNisn,
                className: studentClassName,
                username: resolvedStudent?.username,
                photoUrl: studentPhotoUrl,
              }
            : null
        }
        hideUsername={!isAdminPreview}
        canReplacePhoto={false}
        onClose={() => setPhotoPreviewOpen(false)}
      />

      {/* StudentPortal Sync Version: v2026.11.22-sync */}
    </div>
  );
};

