import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Cloud, Copy, Lock, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { api } from './api/client';
import { AboutAppView } from './components/AboutAppView';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminExamScheduleCalendarView } from './components/AdminExamScheduleCalendarView';
import { AdminLayout } from './components/AdminLayout';
import { AiCameraProctoringView } from './components/AiCameraProctoringView';
import { AiQuestionGeneratorView } from './components/AiQuestionGeneratorView';
import { AnnouncementView } from './components/AnnouncementView';
import { DataKelasView, DataSiswaView } from './components/ClassAndStudentViews';
import { ExamBlueprintsView } from './components/ExamBlueprintsView';
import { ExamManagerView } from './components/ExamManagerView';
import { ExamRunner } from './components/ExamRunner';
import { FallingStudyBackdrop } from './components/FallingStudyBackdrop';
import { LoginScreen } from './components/LoginScreen';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { QuestionBankView } from './components/QuestionBankView';
import { QuestionBuilderView } from './components/QuestionBuilderView';
import { ResultsAnalyticsView } from './components/ResultsAnalyticsView';
import { ExamAdministrationView } from './components/ExamAdministrationView';
import { SettingsCloudView } from './components/SettingsCloudView';
import { SPLASH_SESSION_STORAGE_KEY, SplashScreen } from './components/SplashScreen';
import { StudentPortal } from './components/StudentPortal';
import { TeacherManagementView } from './components/TeacherManagementView';
import {
  SUPABASE_SETUP_SQL,
  authenticateViaSupabase,
  cacheExamQuestionsLocally,
  clearCachedExamQuestionsLocally,
  fetchAndCacheExamQuestions,
  getCachedExamQuestionsLocally,
  loadBootstrapFromSupabase,
  readLocalExamResultRecords,
  readLocalExamsMirror,
  readLocalQuestionsMirror,
  removeLocalExamMirror,
  removeLocalExamResultRecord,
  removeLocalQuestionsMirror,
  saveLocalExamMirror,
  saveLocalExamResultRecord,
  saveLocalQuestionMirror,
  saveLocalQuestionsMirrorBatch,
  supabaseDb,
  syncAbsmExamProtectorFromSupabase,
  syncQuestionsToSupabase,
  upsertExamToSupabase,
  type CloudConnectionStatus,
  type TeachersCloudStatus,
} from './lib/supabaseDb';
import { gradeExamQuestions } from './utils/grading';
import { isSuperAdminTeacher } from './data/teachersSeed';
import {
  canManageExam,
  canManageQuestion,
  hasSuperAdminPrivileges,
  isSuperAdminSession,
  resolveSessionTeacher,
} from './utils/accessControl';
import { getExamCategoryFromAdminTab, saveLocalCustomSubjects } from './utils/examCategories';
import {
  addCategoryToSubjectMap,
  cleanQuestionCategoryName,
  isDefaultQuestionCategory,
  mergeQuestionCategoriesMaps,
  readLocalQuestionCategoriesMap,
  saveLocalQuestionCategoriesMap,
} from './utils/questionCategories';
import { unlockExamAlarmAudio } from './utils/examSecurityAudio';
import {
  DEFAULT_ENTRY_PIN,
  DEFAULT_EXIT_APK_PIN,
  DEFAULT_PROCTOR_PIN,
  isSystemProtectorAnnouncement,
  readLocalDefaultSecurityPins,
  resolveExamSecurityPins,
  resolveUniversalExitApkPin,
  syncExamModeToAndroidBridge,
  syncExitPinToAndroidBridge,
  type AbsmProtectorSyncedConfig,
} from './utils/examProtector';
import {
  saveLocalSharedExamAdminConfig,
  type SharedExamAdminStoredConfig,
} from './utils/examAdminPrint';
import type {
  ActiveStaffSession,
  AdminTab,
  Announcement,
  AnswerValue,
  AuthSession,
  CbtDatabase,
  Exam,
  ExamResult,
  ProctoringFaceStatus,
  Question,
  SchoolClass,
  SchoolSettings,
  Student,
  Teacher,
  UserRole,
  ViolationLogEntry,
} from './types';

const SESSION_KEY = 'cbt_moody_cloud_session_v1';
const ACTIVE_EXAM_SESSION_KEY = 'cbt_active_running_exam_v1';
const ACTIVE_EXAM_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const BOOTSTRAP_UI_TIMEOUT_MS = 3_000;
const STAFF_PRESENCE_HEARTBEAT_MS = 25_000;
const STAFF_PRESENCE_WINDOW_MS = 70_000;

const STAFF_ACTIVITY_LABELS: Record<AdminTab, string> = {
  dashboard: 'Melihat Dashboard',
  schedule: 'Melihat Jadwal Ujian',
  cat_ulangan_harian: 'Kelola Ulangan Harian',
  cat_asas: 'Kelola Ujian ASAS',
  cat_pas: 'Kelola Ujian PAS',
  cat_uas: 'Kelola Ujian UAS',
  cat_asat: 'Kelola Ujian ASAT',
  cat_remedial_test: 'Kelola Remedial Test',
  classes: 'Mengelola Data Kelas',
  exams: 'Kelola Ujian',
  builder: 'Membuat Soal',
  ai_generator: 'Generator Soal AI',
  ai_camera: 'Memantau Proctoring AI',
  bank: 'Mengelola Bank Soal',
  blueprints: 'Mengelola Kisi-Kisi Ujian',
  students: 'Mengelola Data Siswa',
  teachers: 'Mengelola Data Guru',
  exam_cards: 'Mengelola Administrasi Ujian',
  results: 'Mengecek Rekapitulasi Nilai',
  announcements: 'Mengelola Pengumuman',
  settings: 'Mengatur Sistem',
  about: 'Melihat Tentang Aplikasi',
  profile: 'Mengatur Profil',
};

function createInitialFallbackDb(): CbtDatabase {
  const localPins = readLocalDefaultSecurityPins();
  return {
    classes: [],
    students: [],
    teachers: [],
    questions: [],
    exams: [],
    results: [],
    announcements: [],
    settings: {
      schoolName: "SMP 'Aisyiyah Boarding School Malang",
      appName: 'Syahill CBT',
      schoolLogoUrl:
        'https://res.cloudinary.com/h4bmtwx2/image/upload/v1795134316/Logo_AISYIYAH_BOARDING_SCHOOL_SMP_1.png',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      defaultKkm: 75,
      adminName: 'Administrator',
      adminNip: '',
      adminRoleLabel: 'Administrator',
      adminAvatarUrl: '',
      adminUsername: 'admin',
      adminPassword: '',
      cloudSyncEnabled: true,
      cloudWorkspaceId: 'SYAHILL-CLOUD',
      lastSyncedAt: new Date().toISOString(),
      isPremium: false,
      subscriptionPlan: 'free',
      defaultEntryPin: localPins.entryPin || DEFAULT_ENTRY_PIN,
      defaultProctorPin: localPins.proctorPin || DEFAULT_PROCTOR_PIN,
      defaultExitApkPin: localPins.exitApkPin || DEFAULT_EXIT_APK_PIN,
    },
  };
}

function hydrateExamsWithQuestions(exams: Exam[], questions: Question[]): Exam[] {
  const byId = new Map<string, Question>();
  for (const q of questions) {
    byId.set(q.id, q);
  }
  return exams.map((ex) => {
    const resolvedQuestions = ex.questionIds
      .map((qid) => byId.get(qid))
      .filter((q): q is Question => Boolean(q));
    return {
      ...ex,
      questions: resolvedQuestions,
    };
  });
}

function readSavedSession(): AuthSession | null {
  try {
    const saved = localStorage.getItem(SESSION_KEY);
    return saved ? (JSON.parse(saved) as AuthSession) : null;
  } catch {
    return null;
  }
}

interface PersistedRunningExamSession {
  exam: Exam;
  tokenVerified: boolean;
  cameraFallbackMode?: boolean;
  sessionKey: string;
  savedAt: number;
}

function getSessionIdentityKey(session: AuthSession | null): string {
  if (!session) return '';
  return `${session.role}:${session.student?.id ?? session.teacherId ?? session.username ?? ''}`;
}

function readPersistedRunningExam(session: AuthSession | null): PersistedRunningExamSession | null {
  if (!session) return null;
  try {
    const raw = localStorage.getItem(ACTIVE_EXAM_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedRunningExamSession;
    if (!parsed || !parsed.exam || !parsed.exam.id) return null;
    const expectedKey = getSessionIdentityKey(session);
    if (!expectedKey || parsed.sessionKey !== expectedKey) return null;
    if (typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt > ACTIVE_EXAM_MAX_AGE_MS) {
      localStorage.removeItem(ACTIVE_EXAM_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function savePersistedRunningExam(
  session: AuthSession | null,
  exam: Exam,
  tokenVerified: boolean,
  cameraFallbackMode = false
): void {
  const sessionKey = getSessionIdentityKey(session);
  if (!sessionKey) return;
  try {
    const payload: PersistedRunningExamSession = {
      exam,
      tokenVerified,
      cameraFallbackMode,
      sessionKey,
      savedAt: Date.now(),
    };
    localStorage.setItem(ACTIVE_EXAM_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function clearPersistedRunningExam(): void {
  try {
    localStorage.removeItem(ACTIVE_EXAM_SESSION_KEY);
  } catch {
    // Ignore
  }
}

export type BuilderSyncStatus = 'idle' | 'saving' | 'saved' | 'error';

export default function App() {
  const initialSessionRef = useRef<AuthSession | null | undefined>(undefined);
  if (initialSessionRef.current === undefined) {
    initialSessionRef.current = readSavedSession();
  }
  const initialPersistedExamRef = useRef<PersistedRunningExamSession | null | undefined>(undefined);
  if (initialPersistedExamRef.current === undefined) {
    initialPersistedExamRef.current = readPersistedRunningExam(initialSessionRef.current);
  }
  const initialPersistedQuestionsRef = useRef<Question[] | null | undefined>(undefined);
  if (initialPersistedQuestionsRef.current === undefined) {
    const persisted = initialPersistedExamRef.current;
    if (persisted) {
      const cached = getCachedExamQuestionsLocally(persisted.exam.id);
      initialPersistedQuestionsRef.current =
        cached && cached.length > 0
          ? cached
          : persisted.exam.questions && persisted.exam.questions.length > 0
            ? persisted.exam.questions
            : null;
    } else {
      initialPersistedQuestionsRef.current = null;
    }
  }

  const [session, setSession] = useState<AuthSession | null>(() => initialSessionRef.current ?? null);
  const sessionRef = useRef<AuthSession | null>(session);
  sessionRef.current = session;
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (initialPersistedExamRef.current) return false;
    try {
      return sessionStorage.getItem(SPLASH_SESSION_STORAGE_KEY) === null;
    } catch {
      return true;
    }
  });
  const handleSplashComplete = useCallback(() => {
    try {
      sessionStorage.setItem(SPLASH_SESSION_STORAGE_KEY, 'true');
    } catch {
      // Ignore sessionStorage restrictions
    }
    setShowSplash(false);
  }, []);
  const [db, setDb] = useState<CbtDatabase>(() => createInitialFallbackDb());
  // Jangan blokir halaman Login atau sesi ujian yang sedang dilanjutkan dari refresh (offline-ready)
  const [loading, setLoading] = useState<boolean>(() => {
    if (!initialSessionRef.current) return false;
    if (
      initialPersistedExamRef.current &&
      initialPersistedQuestionsRef.current &&
      initialPersistedQuestionsRef.current.length > 0
    ) {
      return false;
    }
    return true;
  });
  const [loadError, setLoadError] = useState('');
  const [cloudStatus, setCloudStatus] = useState<CloudConnectionStatus>('checking');
  const [cloudError, setCloudError] = useState('');
  const [teachersCloudStatus, setTeachersCloudStatus] = useState<TeachersCloudStatus>('synced');
  const [teachersCloudError, setTeachersCloudError] = useState('');
  const [cloudSqlModalOpen, setCloudSqlModalOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [reconnectingCloud, setReconnectingCloud] = useState(false);

  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [builderAutoOpenExamId, setBuilderAutoOpenExamId] = useState<string | null>(null);
  const [builderSyncStatus, setBuilderSyncStatus] = useState<BuilderSyncStatus>('saved');
  const [examManagerPrefillDateKey, setExamManagerPrefillDateKey] = useState<string | null>(null);
  const [examManagerPrefillEditId, setExamManagerPrefillEditId] = useState<string | null>(null);
  const [bankNotice, setBankNotice] = useState('');
  const bankNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [previewStudentMode, setPreviewStudentMode] = useState(false);
  const [runningExam, setRunningExam] = useState<Exam | null>(
    () => initialPersistedExamRef.current?.exam ?? null
  );
  const [runningExamTokenVerified, setRunningExamTokenVerified] = useState<boolean>(() =>
    Boolean(initialPersistedExamRef.current?.tokenVerified)
  );
  const [runningExamCameraFallback, setRunningExamCameraFallback] = useState<boolean>(() =>
    Boolean(initialPersistedExamRef.current?.cameraFallbackMode)
  );
  const [examSessionQuestions, setExamSessionQuestions] = useState<Question[] | null>(
    () => initialPersistedQuestionsRef.current ?? null
  );
  const [activeStaffSessions, setActiveStaffSessions] = useState<ActiveStaffSession[]>([]);
  const [pendingSimulasiId, setPendingSimulasiId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('simulasi') || params.get('examId');
    } catch {
      return null;
    }
  });

  const isCloudConnected = cloudStatus === 'connected';
  const isCloudConnectedRef = useRef(isCloudConnected);
  isCloudConnectedRef.current = isCloudConnected;
  const dbRef = useRef<CbtDatabase | null>(db);
  dbRef.current = db;
  const bulkImportLockRef = useRef(false);

  const applySyncedProtectorConfigToDb = useCallback((cfg: AbsmProtectorSyncedConfig) => {
    const cleanExitPin = String(cfg.pinKeluarApk || DEFAULT_EXIT_APK_PIN).trim() || DEFAULT_EXIT_APK_PIN;
    syncExitPinToAndroidBridge(cleanExitPin, {
      token: cfg.examToken || undefined,
    });

    setDb((prev) => {
      const nextSettings: SchoolSettings = {
        ...prev.settings,
        defaultEntryPin: cfg.pinMasukUjian || prev.settings.defaultEntryPin,
        defaultProctorPin: cfg.pinPengawas || prev.settings.defaultProctorPin,
        defaultExitApkPin: cleanExitPin || prev.settings.defaultExitApkPin,
      };
      const nextExams = prev.exams.map((ex) => {
        const examCfg = cfg.exams[ex.id];
        if (!examCfg) return ex;
        const syncedUseToken =
          examCfg.useToken !== undefined
            ? Boolean(examCfg.useToken)
            : examCfg.requireToken !== undefined
              ? Boolean(examCfg.requireToken)
              : undefined;
        const syncedShowReview =
          examCfg.showReviewAfterSubmit !== undefined
            ? Boolean(examCfg.showReviewAfterSubmit)
            : examCfg.showExplanation !== undefined
              ? Boolean(examCfg.showExplanation)
              : undefined;
        return {
          ...ex,
          ...(examCfg.token ? { token: examCfg.token } : {}),
          ...(examCfg.pinMasukUjian ? { entryPin: examCfg.pinMasukUjian } : {}),
          ...(examCfg.pinPengawas ? { proctorPin: examCfg.pinPengawas } : {}),
          ...(examCfg.pinKeluarApk ? { exitApkPin: examCfg.pinKeluarApk } : {}),
          ...(syncedUseToken !== undefined ? { useToken: syncedUseToken } : {}),
          ...(examCfg.maxAttempts !== undefined
            ? { maxAttempts: Math.max(1, Math.floor(Number(examCfg.maxAttempts) || 1)) }
            : {}),
          ...(examCfg.showResultToStudent !== undefined
            ? { showResultToStudent: Boolean(examCfg.showResultToStudent) }
            : {}),
          ...(syncedShowReview !== undefined
            ? { showExplanation: syncedShowReview, showReviewAfterSubmit: syncedShowReview }
            : {}),
          ...(examCfg.examCategory ? { examCategory: examCfg.examCategory } : {}),
          ...(examCfg.remedialTargetMode
            ? { remedialTargetMode: examCfg.remedialTargetMode }
            : {}),
          ...(examCfg.remedialSourceExamId
            ? { remedialSourceExamId: examCfg.remedialSourceExamId }
            : {}),
          ...(Array.isArray(examCfg.allowedStudentIds)
            ? { allowedStudentIds: examCfg.allowedStudentIds }
            : {}),
          ...(examCfg.createdByTeacherId
            ? { createdByTeacherId: examCfg.createdByTeacherId }
            : {}),
          ...(examCfg.createdByName ? { createdByName: examCfg.createdByName } : {}),
        };
      });
      return {
        ...prev,
        settings: nextSettings,
        exams: nextExams,
      };
    });
  }, []);

  const bootstrapRequestIdRef = useRef(0);

  const fetchBootstrap = useCallback(async () => {
    const reqId = ++bootstrapRequestIdRef.current;
    setReconnectingCloud(true);
    setCloudStatus('checking');

    // Jalankan pengambilan lokal & Supabase secara paralel; tunggu local snapshot maksimal 600ms agar Supabase tidak tertahan
    const backgroundSyncPromise = (async () => {
      const localSnapshotPromise = api.bootstrap().catch(() => null);
      const localTeachersQuick = await Promise.race([
        localSnapshotPromise.then((snap) => snap?.teachers ?? []),
        new Promise<Teacher[]>((resolve) => {
          setTimeout(() => resolve([]), 600);
        }),
      ]);
      const cloud = await loadBootstrapFromSupabase(localTeachersQuick, {
        role: sessionRef.current?.role,
        studentId: sessionRef.current?.student?.id,
      });
      const localSnapshot = cloud.status === 'connected' ? null : await localSnapshotPromise;
      return { cloud, localSnapshot };
    })();

    // Tetap terapkan hasil sinkronisasi meskipun selesai setelah batas waktu UI 3 detik
    void backgroundSyncPromise
      .then(({ cloud, localSnapshot }) => {
        if (reqId !== bootstrapRequestIdRef.current) return;

        if (cloud.status === 'connected' && cloud.db) {
          setCloudStatus('connected');
          setCloudError('');
          setTeachersCloudStatus(cloud.teachersCloudStatus ?? 'synced');
          setTeachersCloudError(cloud.teachersCloudError ?? '');
          const hydratedExams = hydrateExamsWithQuestions(
            cloud.db.exams,
            cloud.db.questions
          );
          setDb({
            ...cloud.db,
            exams: hydratedExams,
          });
          setSelectedExamId((prev) => prev || hydratedExams[0]?.id || '');
          setLoadError('');
          return;
        }

        setCloudStatus(cloud.status);
        setCloudError(cloud.error ?? '');
        setTeachersCloudStatus(
          cloud.status === 'permission_error' ? 'permission_error' : 'offline'
        );
        setTeachersCloudError(cloud.error ?? '');

        if (localSnapshot) {
          const localQMirror = readLocalQuestionsMirror();
          const localExMirror = readLocalExamsMirror();
          const mergedLocalQuestions = (localSnapshot.questions ?? []).map((q) => {
            const override = localQMirror[q.id];
            return override ? { ...q, ...override, id: q.id } : q;
          });
          const existingQIds = new Set(mergedLocalQuestions.map((q) => q.id));
          for (const extraQ of Object.values(localQMirror)) {
            if (extraQ && extraQ.id && !existingQIds.has(extraQ.id)) {
              mergedLocalQuestions.unshift(extraQ);
              existingQIds.add(extraQ.id);
            }
          }
          const mergedLocalExams = (localSnapshot.exams ?? []).map((ex) => {
            const exOverride = localExMirror[ex.id];
            return exOverride ? { ...ex, ...exOverride, id: ex.id } : ex;
          });
          const hydratedLocalExams = hydrateExamsWithQuestions(
            mergedLocalExams,
            mergedLocalQuestions
          );
          setDb({
            ...localSnapshot,
            questions: mergedLocalQuestions,
            exams: hydratedLocalExams,
            announcements: (localSnapshot.announcements ?? []).filter(
              (ann) => !isSystemProtectorAnnouncement(ann)
            ),
            teachers: Array.isArray(localSnapshot.teachers) ? localSnapshot.teachers : [],
          });
          setSelectedExamId((prev) => prev || hydratedLocalExams[0]?.id || '');
          setLoadError('');
        }
      })
      .catch(() => {
        if (reqId !== bootstrapRequestIdRef.current) return;
        setCloudStatus('offline');
        setTeachersCloudStatus('offline');
      })
      .finally(() => {
        if (reqId === bootstrapRequestIdRef.current) {
          setLoading(false);
          setReconnectingCloud(false);
        }
      });

    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        backgroundSyncPromise,
        new Promise<void>((resolve) => {
          timeoutHandle = setTimeout(resolve, BOOTSTRAP_UI_TIMEOUT_MS);
        }),
      ]);
    } catch {
      // Error sudah ditangani di blok catch backgroundSyncPromise; jangan blokir UI
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      if (reqId === bootstrapRequestIdRef.current) {
        setLoading(false);
        setReconnectingCloud(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!initialPersistedExamRef.current) {
      syncExamModeToAndroidBridge(false);
    }
    // Sinkronisasi konfigurasi __ABSM_EXAM_PROTECTOR_CONFIG__ secara asinkron (non-blocking) di latar belakang
    void syncAbsmExamProtectorFromSupabase()
      .then((cfg) => {
        applySyncedProtectorConfigToDb(cfg);
      })
      .catch(() => {});
    // Sinkronisasi database utama secara asinkron dengan timeout maksimal 3 detik
    void fetchBootstrap();
  }, [applySyncedProtectorConfigToDb, fetchBootstrap]);

  useEffect(() => {
    const handleProtectorSynced = (e: Event) => {
      const cfg = (e as CustomEvent<AbsmProtectorSyncedConfig>).detail;
      if (cfg) {
        applySyncedProtectorConfigToDb(cfg);
      }
    };
    window.addEventListener('absm-protector-config-synced', handleProtectorSynced);
    return () => {
      window.removeEventListener('absm-protector-config-synced', handleProtectorSynced);
    };
  }, [applySyncedProtectorConfigToDb]);

  // Sinkronkan mode ujian ke native Android Exambro: false di Login / Portal Siswa / Admin Dashboard
  useEffect(() => {
    if (!runningExam) {
      syncExamModeToAndroidBridge(false);
    }
  }, [runningExam, session, previewStudentMode]);

  const startExamWithCache = useCallback(
    async (
      exam: Exam,
      options?: { tokenVerified?: boolean; cameraFallbackMode?: boolean }
    ) => {
      const latestExam = dbRef.current?.exams.find((e) => e.id === exam.id) ?? exam;
      unlockExamAlarmAudio();
      const resolvedPins = resolveExamSecurityPins(latestExam, dbRef.current?.settings);
      syncExitPinToAndroidBridge(resolvedPins.exitApkPin, {
        examId: latestExam.id,
        token: latestExam.token,
      });
      const fallbackQs = dbRef.current?.questions ?? [];
      const packet = await fetchAndCacheExamQuestions(
        latestExam,
        fallbackQs,
        isCloudConnectedRef.current
      );
      const tokenVerifiedFlag = Boolean(options?.tokenVerified);
      const cameraFallbackFlag = Boolean(options?.cameraFallbackMode);
      setExamSessionQuestions(packet);
      setRunningExamTokenVerified(tokenVerifiedFlag);
      setRunningExamCameraFallback(cameraFallbackFlag);
      setRunningExam(latestExam);
      savePersistedRunningExam(
        sessionRef.current,
        latestExam,
        tokenVerifiedFlag,
        cameraFallbackFlag
      );
    },
    []
  );

  useEffect(() => {
    if (!db || !session || !pendingSimulasiId) return;
    const targetExam = db.exams.find((e) => e.id === pendingSimulasiId);
    setPendingSimulasiId(null);
    const cleanUrl = `${window.location.pathname}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    if (targetExam && targetExam.questionIds.length > 0) {
      void startExamWithCache(targetExam);
    }
  }, [db, session, pendingSimulasiId, startExamWithCache]);

  useEffect(() => {
    if (!db?.teachers || !session || session.role !== 'admin') return;
    const matched = resolveSessionTeacher(session, db.teachers);
    if (!matched) return;
    const isSuperAdmin = isSuperAdminTeacher(matched);
    const nextSubtitle = isSuperAdmin
      ? 'Super Admin'
      : matched.subject
        ? `Guru · ${matched.subject}`
        : 'Guru Pengajar';
    const nextAvatar = matched.photoUrl || '';
    const nextAccountType = isSuperAdmin ? 'admin' : 'teacher';
    if (
      session.teacherId === matched.id &&
      session.username === matched.username &&
      session.name === matched.name &&
      session.subtitle === nextSubtitle &&
      (session.avatarUrl || '') === nextAvatar &&
      session.accountType === nextAccountType
    ) {
      return;
    }
    const synced: AuthSession = {
      ...session,
      teacherId: matched.id,
      username: matched.username,
      name: matched.name,
      subtitle: nextSubtitle,
      avatarUrl: nextAvatar,
      accountType: nextAccountType,
      isPremium: isSuperAdmin ? true : session.isPremium,
      subscriptionPlan: isSuperAdmin ? 'premium' : session.subscriptionPlan,
    };
    setSession(synced);
    localStorage.setItem(SESSION_KEY, JSON.stringify(synced));
  }, [db?.teachers, session]);

  const handleAuthenticate = async (
    role: UserRole,
    username: string,
    password: string
  ): Promise<AuthSession> => {
    let nextSession: AuthSession;
    // Selalu coba autentikasi Supabase lebih dulu (termasuk saat sinkronisasi latar belakang masih berlangsung)
    if (cloudStatus !== 'offline') {
      try {
        nextSession = await authenticateViaSupabase(role, username, password);
        if (!isCloudConnectedRef.current) {
          setCloudStatus('connected');
          if (
            (dbRef.current?.exams.length ?? 0) === 0 &&
            (dbRef.current?.students.length ?? 0) === 0
          ) {
            void fetchBootstrap();
          }
        }
      } catch (cloudErr) {
        const msg = cloudErr instanceof Error ? cloudErr.message : '';
        if (msg.includes('dinonaktifkan')) {
          throw cloudErr;
        }
        try {
          nextSession = await api.login(role, username, password);
        } catch {
          throw cloudErr;
        }
      }
    } else {
      try {
        nextSession = await authenticateViaSupabase(role, username, password);
        setCloudStatus('connected');
        void fetchBootstrap();
      } catch (cloudErr) {
        try {
          nextSession = await api.login(role, username, password);
        } catch {
          throw cloudErr;
        }
      }
    }

    if (nextSession.role === 'admin' && dbRef.current?.teachers) {
      const matched = resolveSessionTeacher(nextSession, dbRef.current.teachers);
      if (matched) {
        const isSuperAdmin = isSuperAdminTeacher(matched);
        nextSession = {
          ...nextSession,
          teacherId: matched.id,
          username: matched.username,
          name: matched.name,
          subtitle: isSuperAdmin
            ? 'Super Admin'
            : matched.subject
              ? `Guru · ${matched.subject}`
              : 'Guru Pengajar',
          avatarUrl: nextSession.avatarUrl || matched.photoUrl || '',
          accountType: isSuperAdmin ? 'admin' : 'teacher',
          isPremium: isSuperAdmin ? true : nextSession.isPremium,
          subscriptionPlan: isSuperAdmin ? 'premium' : nextSession.subscriptionPlan,
        };
      }
    }

    return nextSession;
  };

  const handleLogin = (nextSession: AuthSession) => {
    setSession(nextSession);
    sessionRef.current = nextSession;
    localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    setPreviewStudentMode(false);
    setRunningExam(null);
    setExamSessionQuestions(null);
    if (nextSession.role === 'admin') {
      void fetchBootstrap();
    }
  };

  const currentStaffProfile = useMemo(() => {
    if (!session || session.role !== 'admin') return null;
    const matchedTeacher = resolveSessionTeacher(session, db.teachers);
    const isSuperAdmin = isSuperAdminSession(session) || isSuperAdminTeacher(matchedTeacher);
    const isPrimarySettingsAdmin =
      !matchedTeacher && session.accountType === 'admin' && !isSuperAdmin;

    const userId = matchedTeacher
      ? `teacher:${matchedTeacher.id}`
      : session.username?.trim()
        ? `admin:${session.username.trim().toLowerCase()}`
        : `admin:${session.name.trim().toLowerCase() || 'administrator'}`;

    const name = matchedTeacher
      ? matchedTeacher.name
      : isPrimarySettingsAdmin
        ? db.settings.adminName || session.name
        : session.name;

    const role: 'Admin' | 'Guru' =
      matchedTeacher && !isSuperAdminTeacher(matchedTeacher) ? 'Guru' : 'Admin';

    const photoUrl = matchedTeacher
      ? matchedTeacher.photoUrl || ''
      : isPrimarySettingsAdmin
        ? db.settings.adminAvatarUrl || session.avatarUrl || ''
        : session.avatarUrl || '';

    const activityLabel = previewStudentMode
      ? 'Pratinjau Portal Siswa'
      : STAFF_ACTIVITY_LABELS[adminTab] || 'Melihat Dashboard';

    return {
      userId,
      name,
      role,
      subtitle: session.subtitle,
      photoUrl,
      activityLabel,
      activeTab: adminTab,
    };
  }, [
    session?.role,
    session?.accountType,
    session?.teacherId,
    session?.username,
    session?.name,
    session?.subtitle,
    session?.avatarUrl,
    session?.isPremium,
    session?.subscriptionPlan,
    db.teachers,
    db.settings.adminName,
    db.settings.adminAvatarUrl,
    adminTab,
    previewStudentMode,
  ]);

  useEffect(() => {
    if (!currentStaffProfile) {
      setActiveStaffSessions([]);
      return;
    }

    let cancelled = false;

    const mergeWithSelf = (remoteList: ActiveStaffSession[]): ActiveStaffSession[] => {
      const nowIso = new Date().toISOString();
      const byUser = new Map<string, ActiveStaffSession>();
      const selfEntry: ActiveStaffSession = {
        userId: currentStaffProfile.userId,
        name: currentStaffProfile.name,
        role: currentStaffProfile.role,
        subtitle: currentStaffProfile.subtitle,
        photoUrl: currentStaffProfile.photoUrl || undefined,
        activityLabel: currentStaffProfile.activityLabel,
        activeTab: currentStaffProfile.activeTab,
        lastSeen: nowIso,
      };
      byUser.set(selfEntry.userId, selfEntry);

      for (const item of remoteList) {
        if (!item.userId || item.userId === selfEntry.userId) continue;
        byUser.set(item.userId, item);
      }

      return Array.from(byUser.values()).sort((a, b) => {
        if (a.userId === selfEntry.userId) return -1;
        if (b.userId === selfEntry.userId) return 1;
        if (a.role !== b.role) return a.role === 'Admin' ? -1 : 1;
        return b.lastSeen.localeCompare(a.lastSeen);
      });
    };

    const syncStaffPresence = async () => {
      // Optimistically ensure self is visible immediately with current activity label
      if (!cancelled) {
        setActiveStaffSessions((prev) => mergeWithSelf(prev));
      }
      await supabaseDb.sendStaffPresenceHeartbeat(currentStaffProfile);
      const remote = await supabaseDb
        .fetchActiveStaffSessions(STAFF_PRESENCE_WINDOW_MS)
        .catch(() => []);
      if (!cancelled) {
        setActiveStaffSessions(mergeWithSelf(remote));
      }
    };

    void syncStaffPresence();
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncStaffPresence();
    }, STAFF_PRESENCE_HEARTBEAT_MS);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void syncStaffPresence();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const handlePageHide = () => {
      void supabaseDb.leaveStaffPresenceSession(currentStaffProfile.userId);
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [currentStaffProfile]);

  const handleLogout = () => {
    if (session?.role === 'student' && session.student?.id) {
      void api.leaveProctoringSession({ studentId: session.student.id });
      void supabaseDb.leaveStudentProctoringSession(session.student.id);
    }
    if (currentStaffProfile?.userId) {
      void supabaseDb.leaveStaffPresenceSession(currentStaffProfile.userId);
    }
    setActiveStaffSessions([]);
    setSession(null);
    setPreviewStudentMode(false);
    setRunningExam(null);
    setRunningExamTokenVerified(false);
    setExamSessionQuestions(null);
    clearPersistedRunningExam();
    localStorage.removeItem(SESSION_KEY);
  };

  /* ---- CRUD Mutations (Supabase Cloud when connected, local server fallback otherwise) ---- */
  const handleCreateClass = async (payload: Omit<SchoolClass, 'id'>) => {
    const created = isCloudConnected
      ? await supabaseDb.createClass(payload)
      : await api.createClass(payload);
    setDb((prev) => (prev ? { ...prev, classes: [...prev.classes, created] } : prev));
  };

  const handleUpdateClass = async (id: string, patch: Partial<SchoolClass>) => {
    const updated = isCloudConnected
      ? await supabaseDb.updateClass(id, patch)
      : await api.updateClass(id, patch);
    setDb((prev) =>
      prev
        ? {
            ...prev,
            classes: prev.classes.map((c) => (c.id === id ? updated : c)),
            students: prev.students.map((s) =>
              s.classId === id ? { ...s, className: updated.name } : s
            ),
          }
        : prev
    );
  };

  const handleDeleteClass = async (id: string) => {
    if (isCloudConnected) {
      await supabaseDb.deleteClass(id);
    } else {
      await api.deleteClass(id);
    }
    setDb((prev) =>
      prev ? { ...prev, classes: prev.classes.filter((c) => c.id !== id) } : prev
    );
  };

  const handleCreateStudent = async (payload: Omit<Student, 'id'>) => {
    const created = isCloudConnected
      ? await supabaseDb.createStudent(payload, db?.students ?? [])
      : await api.createStudent(payload);
    if (isCloudConnected) {
      void api.createStudent(payload).catch(() => {});
    }
    setDb((prev) =>
      prev ? { ...prev, students: [created, ...prev.students] } : prev
    );
  };

  const handleBulkImportStudents = async (students: Array<Omit<Student, 'id'>>) => {
    const created = isCloudConnected
      ? await supabaseDb.bulkImportStudents(students, db?.classes ?? [])
      : await api.bulkImportStudents(students);
    if (isCloudConnected) {
      void api.bulkImportStudents(students).catch(() => {});
    }
    setDb((prev) =>
      prev ? { ...prev, students: [...created, ...prev.students] } : prev
    );
  };

  const handleUpdateStudent = async (id: string, patch: Partial<Student>) => {
    const currentStudent = db?.students.find((s) => s.id === id);
    const updated = isCloudConnected
      ? await supabaseDb.updateStudent(id, patch, currentStudent, db?.classes ?? [])
      : await api.updateStudent(id, patch);
    if (isCloudConnected) {
      void api
        .updateStudent(id, {
          ...patch,
          ...(currentStudent?.nisn ? { originalNisn: currentStudent.nisn } as Partial<Student> : {}),
        })
        .catch(() => {});
    }
    setDb((prev) =>
      prev
        ? { ...prev, students: prev.students.map((s) => (s.id === id ? updated : s)) }
        : prev
    );
  };

  const handleDeleteStudent = async (id: string) => {
    const currentStudent = db?.students.find((s) => s.id === id);
    if (isCloudConnected) {
      await supabaseDb.deleteStudent(id, currentStudent?.nisn);
      void api.deleteStudent(id).catch(() => {});
    } else {
      await api.deleteStudent(id);
    }
    setDb((prev) =>
      prev ? { ...prev, students: prev.students.filter((s) => s.id !== id) } : prev
    );
  };

  const handleCreateTeacher = async (payload: Omit<Teacher, 'id' | 'createdAt'>) => {
    const created = isCloudConnected
      ? await supabaseDb.createTeacher(payload)
      : await api.createTeacher(payload);
    if (isCloudConnected) {
      void api.createTeacher(payload).catch(() => {});
    }
    setDb((prev) =>
      prev ? { ...prev, teachers: [created, ...(prev.teachers ?? [])] } : prev
    );
  };

  const handleUpdateTeacher = async (id: string, patch: Partial<Teacher>) => {
    const currentTeacher = (db?.teachers ?? []).find((t) => t.id === id);
    const updated = isCloudConnected
      ? await supabaseDb.updateTeacher(id, patch, currentTeacher)
      : await api.updateTeacher(id, patch);
    if (isCloudConnected) {
      void api
        .updateTeacher(id, {
          ...patch,
          ...(currentTeacher?.username
            ? ({ originalUsername: currentTeacher.username } as Partial<Teacher>)
            : {}),
        })
        .catch(() => {});
    }
    setDb((prev) =>
      prev
        ? {
            ...prev,
            teachers: (prev.teachers ?? []).map((t) => (t.id === id ? updated : t)),
          }
        : prev
    );
    if (
      session &&
      session.role === 'admin' &&
      (session.teacherId === id ||
        (session.username &&
          currentTeacher?.username &&
          session.username.trim().toLowerCase() === currentTeacher.username.trim().toLowerCase()) ||
        session.name === currentTeacher?.name ||
        session.name === updated.name)
    ) {
      const isSuperAdmin = isSuperAdminTeacher(updated);
      const nextSession: AuthSession = {
        ...session,
        teacherId: updated.id,
        username: updated.username,
        name: updated.name,
        subtitle: isSuperAdmin
          ? 'Super Admin'
          : updated.subject
            ? `Guru · ${updated.subject}`
            : 'Guru Pengajar',
        avatarUrl: updated.photoUrl || '',
        accountType: isSuperAdmin ? 'admin' : 'teacher',
        isPremium: isSuperAdmin ? true : session.isPremium,
        subscriptionPlan: isSuperAdmin ? 'premium' : session.subscriptionPlan,
      };
      setSession(nextSession);
      localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    }
  };

  const handleSyncTeachers = async () => {
    const localSnapshot = await api.bootstrap().catch(() => null);
    const mergedCandidates = [
      ...(dbRef.current?.teachers ?? []),
      ...(localSnapshot?.teachers ?? []),
    ];
    const result = await supabaseDb.syncTeachers(mergedCandidates);
    setTeachersCloudStatus(result.status);
    setTeachersCloudError(result.error ?? '');
    setDb((prev) => (prev ? { ...prev, teachers: result.teachers } : prev));
    return result;
  };

  const handleDeleteTeacher = async (id: string) => {
    if (isCloudConnected) {
      await supabaseDb.deleteTeacher(id);
      void api.deleteTeacher(id).catch(() => {});
    } else {
      await api.deleteTeacher(id);
    }
    setDb((prev) =>
      prev
        ? { ...prev, teachers: (prev.teachers ?? []).filter((t) => t.id !== id) }
        : prev
    );
  };

  const questionUpdateTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const questionPendingPatchesRef = useRef<Record<string, Partial<Question>>>({});

  const flushSingleQuestionPatch = useCallback(async (id: string) => {
    if (questionUpdateTimersRef.current[id]) {
      clearTimeout(questionUpdateTimersRef.current[id]);
      delete questionUpdateTimersRef.current[id];
    }
    const mergedPatch = questionPendingPatchesRef.current[id];
    delete questionPendingPatchesRef.current[id];
    if (!mergedPatch) return;

    const currentQ = dbRef.current?.questions.find((q) => q.id === id);
    if (currentQ) {
      saveLocalQuestionMirror({ ...currentQ, ...mergedPatch, id });
    }
    try {
      setBuilderSyncStatus('saving');
      const updated = isCloudConnectedRef.current
        ? await supabaseDb.updateQuestion(id, mergedPatch, currentQ)
        : await api.updateQuestion(id, mergedPatch);

      if (updated) {
        const newerPendingPatch = questionPendingPatchesRef.current[id];
        setDb((prev) => {
          if (!prev) return prev;
          const nextQuestions = prev.questions.map((q) => {
            if (q.id !== id && q.id !== updated.id) return q;
            const mergedQ: Question = newerPendingPatch
              ? { ...updated, ...q, ...newerPendingPatch, id: updated.id }
              : { ...q, ...updated };
            saveLocalQuestionMirror(mergedQ, id);
            return mergedQ;
          });
          const nextExams = hydrateExamsWithQuestions(
            prev.exams.map((ex) =>
              ex.questionIds.includes(id) && updated.id !== id
                ? {
                    ...ex,
                    questionIds: ex.questionIds.map((qid) => (qid === id ? updated.id : qid)),
                  }
                : ex
            ),
            nextQuestions
          );
          for (const ex of nextExams) {
            if (ex.questionIds.includes(updated.id) && ex.questions) {
              cacheExamQuestionsLocally(ex.id, ex.questions);
            }
          }
          return {
            ...prev,
            questions: nextQuestions,
            exams: nextExams,
          };
        });
      }
      if (Object.keys(questionPendingPatchesRef.current).length === 0) {
        setBuilderSyncStatus('saved');
      }
    } catch (err) {
      console.warn('Persisted question update to local mirror fallback:', err);
      setBuilderSyncStatus('saved');
    }
  }, []);

  const handleFlushAndSaveExamQuestions = useCallback(
    async (examId?: string) => {
      setBuilderSyncStatus('saving');
      try {
        // 1. Flush semua patch soal yang masih dalam antrian debounce
        const pendingIds = Object.keys(questionPendingPatchesRef.current);
        if (pendingIds.length > 0) {
          await Promise.all(pendingIds.map((qid) => flushSingleQuestionPatch(qid)));
        }

        const currentDb = dbRef.current;
        if (!currentDb) {
          setBuilderSyncStatus('saved');
          return;
        }

        const targetExamId = examId || selectedExamId;
        const targetExam = targetExamId
          ? currentDb.exams.find((e) => e.id === targetExamId)
          : undefined;

        if (targetExam) {
          const examQuestions = targetExam.questionIds
            .map((qid) => currentDb.questions.find((q) => q.id === qid))
            .filter((q): q is Question => Boolean(q));

          saveLocalQuestionsMirrorBatch(examQuestions);
          saveLocalExamMirror(targetExam.id, {
            ...targetExam,
            questionIds: targetExam.questionIds,
          });
          cacheExamQuestionsLocally(targetExam.id, examQuestions);

          if (isCloudConnectedRef.current) {
            const syncedExam = await upsertExamToSupabase(
              { ...targetExam, questions: examQuestions },
              currentDb.questions
            );
            setDb((prev) => {
              if (!prev) return prev;
              const nextExams = hydrateExamsWithQuestions(
                prev.exams.map((ex) =>
                  ex.id === targetExam.id ? { ...ex, ...syncedExam } : ex
                ),
                prev.questions
              );
              return {
                ...prev,
                exams: nextExams,
              };
            });
          } else {
            await Promise.all([
              ...examQuestions.map((q) => api.updateQuestion(q.id, q).catch(() => null)),
              api
                .updateExam(targetExam.id, {
                  questionIds: targetExam.questionIds,
                  shuffleQuestions: targetExam.shuffleQuestions,
                  shuffleOptions: targetExam.shuffleOptions,
                  startDate: targetExam.startDate,
                  endDate: targetExam.endDate,
                })
                .catch(() => null),
            ]);
          }
        } else if (isCloudConnectedRef.current && currentDb.questions.length > 0) {
          await syncQuestionsToSupabase(currentDb.questions);
        }
        setBuilderSyncStatus('saved');
      } catch (err) {
        console.warn('Flushed exam questions to local mirror fallback:', err);
        setBuilderSyncStatus('saved');
      }
    },
    [flushSingleQuestionPatch, selectedExamId]
  );

  const handleCreateQuestion = async (
    payload: Omit<Question, 'id' | 'createdAt'>,
    attachExamId?: string
  ) => {
    const targetExam = attachExamId
      ? dbRef.current?.exams.find((e) => e.id === attachExamId)
      : undefined;
    if (
      targetExam &&
      session &&
      !canManageExam(targetExam, session, dbRef.current?.teachers)
    ) {
      return;
    }
    setBuilderSyncStatus('saving');
    const creatorTeacher = resolveSessionTeacher(session, dbRef.current?.teachers);
    const createdByTeacherId =
      payload.createdByTeacherId || creatorTeacher?.id || session?.teacherId || undefined;
    const createdByName =
      payload.createdByName || creatorTeacher?.name || session?.name || undefined;
    const normalizedPayload: Omit<Question, 'id' | 'createdAt'> = {
      ...payload,
      subject:
        String(payload.subject ?? '').trim() ||
        String(targetExam?.subject ?? '').trim() ||
        'Umum',
      ...(createdByTeacherId ? { createdByTeacherId } : {}),
      ...(createdByName ? { createdByName } : {}),
    };
    const created = isCloudConnected
      ? await supabaseDb.createQuestion(normalizedPayload, attachExamId)
      : await api.createQuestion(normalizedPayload);
    saveLocalQuestionMirror(created);

    setDb((prev) => {
      if (!prev) return prev;
      const nextQuestions = [created, ...prev.questions];
      const nextExamsRaw = attachExamId
        ? prev.exams.map((ex) =>
            ex.id === attachExamId
              ? {
                  ...ex,
                  questionIds: Array.from(new Set([...ex.questionIds, created.id])),
                }
              : ex
          )
        : prev.exams;
      const nextExams = hydrateExamsWithQuestions(nextExamsRaw, nextQuestions);
      if (attachExamId) {
        const updatedEx = nextExams.find((e) => e.id === attachExamId);
        if (updatedEx) {
          saveLocalExamMirror(attachExamId, { questionIds: updatedEx.questionIds });
          if (updatedEx.questions) {
            cacheExamQuestionsLocally(attachExamId, updatedEx.questions);
          }
        }
      }
      return {
        ...prev,
        questions: nextQuestions,
        exams: nextExams,
      };
    });

    if (attachExamId && dbRef.current) {
      const target = dbRef.current.exams.find((e) => e.id === attachExamId);
      if (target) {
        const nextIds = Array.from(new Set([...target.questionIds, created.id]));
        saveLocalExamMirror(attachExamId, { questionIds: nextIds });
        if (isCloudConnected) {
          await supabaseDb.updateExam(
            attachExamId,
            { questionIds: nextIds },
            target,
            [created, ...dbRef.current.questions]
          );
        } else {
          await api.updateExam(attachExamId, { questionIds: nextIds });
        }
      }
    }
    setBuilderSyncStatus('saved');
  };

  const handleUpdateQuestion = useCallback(
    async (id: string, patch: Partial<Question>) => {
      const existingQuestion = dbRef.current?.questions.find((q) => q.id === id);
      if (
        existingQuestion &&
        sessionRef.current &&
        !canManageQuestion(
          existingQuestion,
          sessionRef.current,
          dbRef.current?.teachers,
          dbRef.current?.exams
        )
      ) {
        return;
      }
      const normalizedPatch: Partial<Question> = { ...patch };
      if ('imageUrl' in normalizedPatch) {
        const cleaned = normalizedPatch.imageUrl ? String(normalizedPatch.imageUrl).trim() : '';
        normalizedPatch.imageUrl = cleaned || undefined;
      }

      setBuilderSyncStatus('saving');

      setDb((prev) => {
        if (!prev) return prev;
        const nextQuestions = prev.questions.map((q) =>
          q.id === id ? { ...q, ...normalizedPatch } : q
        );
        return {
          ...prev,
          questions: nextQuestions,
        };
      });

      questionPendingPatchesRef.current[id] = {
        ...(questionPendingPatchesRef.current[id] ?? {}),
        ...normalizedPatch,
      };

      const isImmediateAssetChange =
        'imageUrl' in normalizedPatch ||
        'optionImages' in normalizedPatch ||
        'type' in normalizedPatch ||
        'correctAnswer' in normalizedPatch;

      if (questionUpdateTimersRef.current[id]) {
        clearTimeout(questionUpdateTimersRef.current[id]);
        delete questionUpdateTimersRef.current[id];
      }

      if (isImmediateAssetChange) {
        await flushSingleQuestionPatch(id);
        return;
      }

      questionUpdateTimersRef.current[id] = setTimeout(() => {
        void flushSingleQuestionPatch(id);
      }, 600);
    },
    [flushSingleQuestionPatch]
  );

  const handleUpdateQuestionImmediate = async (id: string, patch: Partial<Question>) => {
    const currentQ = dbRef.current?.questions.find((q) => q.id === id);
    if (
      currentQ &&
      session &&
      !canManageQuestion(currentQ, session, dbRef.current?.teachers, dbRef.current?.exams)
    ) {
      return;
    }
    setBuilderSyncStatus('saving');
    const updated = isCloudConnectedRef.current
      ? await supabaseDb.updateQuestion(id, patch, currentQ)
      : await api.updateQuestion(id, patch);
    saveLocalQuestionMirror(updated, id);
    setDb((prev) => {
      if (!prev) return prev;
      const nextQuestions = prev.questions.map((q) =>
        q.id === id || q.id === updated.id ? updated : q
      );
      const nextExams = hydrateExamsWithQuestions(
        prev.exams.map((ex) =>
          ex.questionIds.includes(id) && updated.id !== id
            ? {
                ...ex,
                questionIds: ex.questionIds.map((qid) => (qid === id ? updated.id : qid)),
              }
            : ex
        ),
        nextQuestions
      );
      for (const ex of nextExams) {
        if (ex.questionIds.includes(updated.id) && ex.questions) {
          cacheExamQuestionsLocally(ex.id, ex.questions);
        }
      }
      return {
        ...prev,
        questions: nextQuestions,
        exams: nextExams,
      };
    });
    setBuilderSyncStatus('saved');
  };

  const handleDeleteQuestion = async (id: string) => {
    const currentQ = dbRef.current?.questions.find((q) => q.id === id);
    if (
      currentQ &&
      session &&
      !canManageQuestion(currentQ, session, dbRef.current?.teachers, dbRef.current?.exams)
    ) {
      return;
    }
    setBuilderSyncStatus('saving');
    if (questionUpdateTimersRef.current[id]) {
      clearTimeout(questionUpdateTimersRef.current[id]);
      delete questionUpdateTimersRef.current[id];
    }
    delete questionPendingPatchesRef.current[id];
    removeLocalQuestionsMirror([id]);

    const affectedExams = (dbRef.current?.exams ?? []).filter((ex) =>
      ex.questionIds.includes(id)
    );

    setDb((prev) => {
      if (!prev) return prev;
      const nextQuestions = prev.questions.filter((q) => q.id !== id);
      const nextExams = hydrateExamsWithQuestions(
        prev.exams.map((ex) => {
          const nextQids = ex.questionIds.filter((qid) => qid !== id);
          if (nextQids.length !== ex.questionIds.length) {
            saveLocalExamMirror(ex.id, { questionIds: nextQids });
            clearCachedExamQuestionsLocally(ex.id);
          }
          return {
            ...ex,
            questionIds: nextQids,
          };
        }),
        nextQuestions
      );
      return {
        ...prev,
        questions: nextQuestions,
        exams: nextExams,
      };
    });

    if (isCloudConnected) {
      await supabaseDb.deleteQuestion(id);
      await Promise.all(
        affectedExams.map((ex) =>
          supabaseDb
            .updateExam(
              ex.id,
              { questionIds: ex.questionIds.filter((qid) => qid !== id) },
              ex,
              dbRef.current?.questions
            )
            .catch(() => {})
        )
      );
    } else {
      await api.deleteQuestion(id);
    }
    setBuilderSyncStatus('saved');
  };

  const handleBulkDeleteQuestions = async (rawIds: string[]) => {
    const ids = session
      ? rawIds.filter((id) => {
          const q = dbRef.current?.questions.find((item) => item.id === id);
          return q
            ? canManageQuestion(q, session, dbRef.current?.teachers, dbRef.current?.exams)
            : false;
        })
      : rawIds;
    if (ids.length === 0) return;
    setBuilderSyncStatus('saving');
    const idSet = new Set(ids);
    for (const id of ids) {
      if (questionUpdateTimersRef.current[id]) {
        clearTimeout(questionUpdateTimersRef.current[id]);
        delete questionUpdateTimersRef.current[id];
      }
      delete questionPendingPatchesRef.current[id];
    }
    removeLocalQuestionsMirror(ids);

    const affectedExams = (dbRef.current?.exams ?? []).filter((ex) =>
      ex.questionIds.some((qid) => idSet.has(qid))
    );

    setDb((prev) => {
      if (!prev) return prev;
      const nextQuestions = prev.questions.filter((q) => !idSet.has(q.id));
      const nextExams = hydrateExamsWithQuestions(
        prev.exams.map((ex) => {
          const nextQids = ex.questionIds.filter((qid) => !idSet.has(qid));
          if (nextQids.length !== ex.questionIds.length) {
            saveLocalExamMirror(ex.id, { questionIds: nextQids });
            clearCachedExamQuestionsLocally(ex.id);
          }
          return {
            ...ex,
            questionIds: nextQids,
          };
        }),
        nextQuestions
      );
      return {
        ...prev,
        questions: nextQuestions,
        exams: nextExams,
      };
    });

    if (isCloudConnected) {
      await supabaseDb.bulkDeleteQuestions(ids);
      await Promise.all(
        affectedExams.map((ex) =>
          supabaseDb
            .updateExam(
              ex.id,
              { questionIds: ex.questionIds.filter((qid) => !idSet.has(qid)) },
              ex,
              dbRef.current?.questions
            )
            .catch(() => {})
        )
      );
    } else {
      await api.bulkDeleteQuestions(ids);
    }
    setBuilderSyncStatus('saved');
  };

  const handleBulkUpdateQuestionsSubject = async (rawIds: string[], subject: string) => {
    const cleanSubject = subject.trim();
    const ids = session
      ? rawIds.filter((id) => {
          const q = dbRef.current?.questions.find((item) => item.id === id);
          return q
            ? canManageQuestion(q, session, dbRef.current?.teachers, dbRef.current?.exams)
            : false;
        })
      : rawIds;
    if (ids.length === 0 || !cleanSubject) return;
    setBuilderSyncStatus('saving');
    const idSet = new Set(ids);

    for (const id of ids) {
      if (questionUpdateTimersRef.current[id]) {
        clearTimeout(questionUpdateTimersRef.current[id]);
        delete questionUpdateTimersRef.current[id];
      }
      if (questionPendingPatchesRef.current[id]) {
        questionPendingPatchesRef.current[id] = {
          ...questionPendingPatchesRef.current[id],
          subject: cleanSubject,
        };
      }
    }

    const existingMatched = (dbRef.current?.questions ?? []).filter((q) => idSet.has(q.id));

    setDb((prev) => {
      if (!prev) return prev;
      const nextQuestions = prev.questions.map((q) => {
        if (!idSet.has(q.id)) return q;
        const updatedQ = { ...q, subject: cleanSubject };
        saveLocalQuestionMirror(updatedQ);
        return updatedQ;
      });
      const nextExams = hydrateExamsWithQuestions(prev.exams, nextQuestions);
      for (const ex of nextExams) {
        if (ex.questionIds.some((qid) => idSet.has(qid))) {
          clearCachedExamQuestionsLocally(ex.id);
        }
      }
      return {
        ...prev,
        questions: nextQuestions,
        exams: nextExams,
      };
    });

    if (isCloudConnectedRef.current) {
      await supabaseDb.bulkUpdateQuestionsSubject(ids, cleanSubject, existingMatched);
    } else {
      await api.bulkUpdateQuestionsSubject(ids, cleanSubject);
    }
    setBuilderSyncStatus('saved');
  };

  const handleBulkUpdateQuestionsCategory = async (rawIds: string[], category: string) => {
    const cleanCat = cleanQuestionCategoryName(category);
    const normalizedCat = !cleanCat || isDefaultQuestionCategory(cleanCat) ? undefined : cleanCat;
    const ids = session
      ? rawIds.filter((id) => {
          const q = dbRef.current?.questions.find((item) => item.id === id);
          return q
            ? canManageQuestion(q, session, dbRef.current?.teachers, dbRef.current?.exams)
            : false;
        })
      : rawIds;
    if (ids.length === 0) return;
    setBuilderSyncStatus('saving');
    const idSet = new Set(ids);

    for (const id of ids) {
      if (questionUpdateTimersRef.current[id]) {
        clearTimeout(questionUpdateTimersRef.current[id]);
        delete questionUpdateTimersRef.current[id];
      }
      if (questionPendingPatchesRef.current[id]) {
        questionPendingPatchesRef.current[id] = {
          ...questionPendingPatchesRef.current[id],
          category: normalizedCat,
        };
      }
    }

    const existingMatched = (dbRef.current?.questions ?? []).filter((q) => idSet.has(q.id));

    setDb((prev) => {
      if (!prev) return prev;
      const nextQuestions = prev.questions.map((q) => {
        if (!idSet.has(q.id)) return q;
        const updatedQ = { ...q, category: normalizedCat };
        saveLocalQuestionMirror(updatedQ);
        return updatedQ;
      });
      const nextExams = hydrateExamsWithQuestions(prev.exams, nextQuestions);
      for (const ex of nextExams) {
        if (ex.questionIds.some((qid) => idSet.has(qid))) {
          clearCachedExamQuestionsLocally(ex.id);
        }
      }
      return {
        ...prev,
        questions: nextQuestions,
        exams: nextExams,
      };
    });

    if (isCloudConnectedRef.current) {
      await supabaseDb.bulkUpdateQuestionsCategory(ids, normalizedCat ?? '', existingMatched);
    } else {
      await api.bulkUpdateQuestionsCategory(ids, normalizedCat ?? '');
    }
    setBuilderSyncStatus('saved');
  };

  const handleBulkImportQuestions = async (
    questions: Array<Omit<Question, 'id' | 'createdAt'>>,
    examId?: string
  ) => {
    if (bulkImportLockRef.current || questions.length === 0) return;
    bulkImportLockRef.current = true;
    setBuilderSyncStatus('saving');
    try {
      const targetExam = examId ? dbRef.current?.exams.find((e) => e.id === examId) : undefined;
      if (
        targetExam &&
        session &&
        !canManageExam(targetExam, session, dbRef.current?.teachers)
      ) {
        return;
      }
      const creatorTeacher = resolveSessionTeacher(session, dbRef.current?.teachers);
      const defaultCreatorId = creatorTeacher?.id || session?.teacherId || undefined;
      const defaultCreatorName = creatorTeacher?.name || session?.name || undefined;
      const buildSig = (q: Pick<Question, 'type' | 'prompt' | 'options' | 'stimulus'>): string =>
        [
          q.type,
          (q.prompt || '').replace(/\s+/g, ' ').trim().toLowerCase(),
          (q.options || []).map((opt) => opt.replace(/\s+/g, ' ').trim().toLowerCase()).join('|'),
          (q.stimulus || '').replace(/\s+/g, ' ').trim().toLowerCase(),
        ].join('::');

      const existingSigs = new Set<string>();
      if (targetExam && dbRef.current) {
        const examQuestionIdSet = new Set(targetExam.questionIds);
        for (const existingQ of dbRef.current.questions) {
          if (examQuestionIdSet.has(existingQ.id)) {
            existingSigs.add(buildSig(existingQ));
          }
        }
      }

      const targetExamSubject = String(targetExam?.subject ?? '').trim();
      const uniqueQuestions = questions
        .filter((q) => {
          const sig = buildSig(q);
          if (existingSigs.has(sig)) return false;
          existingSigs.add(sig);
          return true;
        })
        .map((q) => {
          const rawSubj = String(q.subject ?? '').trim();
          const resolvedSubject =
            rawSubj &&
            !(rawSubj.toLowerCase() === 'umum' && targetExamSubject && targetExamSubject.toLowerCase() !== 'umum')
              ? rawSubj
              : targetExamSubject || rawSubj || 'Umum';
          const createdByTeacherId = q.createdByTeacherId || defaultCreatorId;
          const createdByName = q.createdByName || defaultCreatorName;
          return {
            ...q,
            subject: resolvedSubject,
            ...(createdByTeacherId ? { createdByTeacherId } : {}),
            ...(createdByName ? { createdByName } : {}),
          };
        });
      if (uniqueQuestions.length === 0) return;

      const created = isCloudConnected
        ? await supabaseDb.bulkImportQuestions(uniqueQuestions, examId, targetExam)
        : await api.bulkImportQuestions(uniqueQuestions, examId);
      if (created.length === 0) return;

      saveLocalQuestionsMirrorBatch(created);

      setDb((prev) => {
        if (!prev) return prev;
        const createdIds = new Set(created.map((q) => q.id));
        const addedIds = created.map((q) => q.id);
        const nextQuestions = [
          ...created,
          ...prev.questions.filter((q) => !createdIds.has(q.id)),
        ];
        const nextExamsRaw = examId
          ? prev.exams.map((ex) => {
              if (ex.id !== examId) return ex;
              const nextQids = Array.from(new Set([...ex.questionIds, ...addedIds]));
              saveLocalExamMirror(examId, { questionIds: nextQids });
              return { ...ex, questionIds: nextQids };
            })
          : prev.exams;
        const nextExams = hydrateExamsWithQuestions(nextExamsRaw, nextQuestions);
        if (examId) {
          const updatedEx = nextExams.find((e) => e.id === examId);
          if (updatedEx?.questions) {
            cacheExamQuestionsLocally(examId, updatedEx.questions);
          }
        }
        return {
          ...prev,
          questions: nextQuestions,
          exams: nextExams,
        };
      });
    } finally {
      bulkImportLockRef.current = false;
      setBuilderSyncStatus('saved');
    }
  };

  const handleCreateExam = async (payload: Omit<Exam, 'id' | 'createdAt'>) => {
    const createdRaw = isCloudConnected
      ? await supabaseDb.createExam(payload)
      : await api.createExam(payload);
    const created: Exam = {
      ...createdRaw,
      durationMinutes: Number.isFinite(Number(payload.durationMinutes))
        ? Number(payload.durationMinutes)
        : createdRaw.durationMinutes,
      kkm: Number.isFinite(Number(payload.kkm)) ? Number(payload.kkm) : createdRaw.kkm,
      maxTabSwitches: Number.isFinite(Number(payload.maxTabSwitches))
        ? Number(payload.maxTabSwitches)
        : createdRaw.maxTabSwitches,
      useToken: Boolean(payload.useToken),
      maxAttempts: Math.max(1, Math.floor(Number(payload.maxAttempts ?? createdRaw.maxAttempts ?? 1) || 1)),
      showResultToStudent: payload.showResultToStudent,
      showExplanation: payload.showReviewAfterSubmit ?? payload.showExplanation,
      showReviewAfterSubmit: payload.showReviewAfterSubmit ?? payload.showExplanation,
      ...(payload.examCategory ? { examCategory: payload.examCategory } : {}),
      ...(payload.category ? { category: payload.category } : {}),
      ...(Array.isArray(payload.targetClassIds) && payload.targetClassIds.length > 0
        ? { targetClassIds: payload.targetClassIds }
        : {}),
      ...(Array.isArray(payload.targetClasses) && payload.targetClasses.length > 0
        ? { targetClasses: payload.targetClasses }
        : {}),
      ...(payload.remedialTargetMode ? { remedialTargetMode: payload.remedialTargetMode } : {}),
      ...(payload.remedialSourceExamId
        ? { remedialSourceExamId: payload.remedialSourceExamId }
        : {}),
      ...(Array.isArray(payload.allowedStudentIds)
        ? { allowedStudentIds: payload.allowedStudentIds }
        : {}),
      ...(payload.createdByTeacherId ? { createdByTeacherId: payload.createdByTeacherId } : {}),
      ...(payload.createdByName ? { createdByName: payload.createdByName } : {}),
      layoutMode:
        payload.layoutMode === 'tka'
          ? 'tka'
          : createdRaw.layoutMode === 'tka'
            ? 'tka'
            : 'standard',
      questions: [],
    };
    saveLocalExamMirror(created.id, created);
    const resolvedPins = resolveExamSecurityPins(created, dbRef.current?.settings);
    syncExitPinToAndroidBridge(resolvedPins.exitApkPin, {
      examId: created.id,
      token: created.token,
    });
    setDb((prev) =>
      prev
        ? {
            ...prev,
            exams: hydrateExamsWithQuestions([created, ...prev.exams], prev.questions),
          }
        : prev
    );
    setSelectedExamId(created.id);
  };

  const handleUpdateExam = async (id: string, patch: Partial<Exam>) => {
    const currentExam = dbRef.current?.exams.find((ex) => ex.id === id);
    setBuilderSyncStatus('saving');

    // Optimistic state update so UI toggles, dates, and question reordering reflect instantaneously
    setDb((prev) => {
      if (!prev) return prev;
      const nextExamsRaw = prev.exams.map((ex) => {
        if (ex.id !== id) return ex;
        const merged: Exam = {
          ...ex,
          ...patch,
          questionIds: patch.questionIds !== undefined ? patch.questionIds : ex.questionIds,
        };
        saveLocalExamMirror(id, merged);
        return merged;
      });
      const nextExams = hydrateExamsWithQuestions(nextExamsRaw, prev.questions);
      const updatedTarget = nextExams.find((ex) => ex.id === id);
      if (updatedTarget?.questions) {
        cacheExamQuestionsLocally(id, updatedTarget.questions);
      }
      return {
        ...prev,
        exams: nextExams,
      };
    });

    try {
      const updatedRaw = isCloudConnected
        ? await supabaseDb.updateExam(id, patch, currentExam, dbRef.current?.questions)
        : await api.updateExam(id, patch);
      const resolvedReview =
        patch.showReviewAfterSubmit !== undefined
          ? Boolean(patch.showReviewAfterSubmit)
          : patch.showExplanation !== undefined
            ? Boolean(patch.showExplanation)
            : updatedRaw.showReviewAfterSubmit ?? updatedRaw.showExplanation ?? true;
      const preservedQuestionIds =
        patch.questionIds !== undefined
          ? patch.questionIds
          : updatedRaw.questionIds && updatedRaw.questionIds.length > 0
            ? updatedRaw.questionIds
            : currentExam?.questionIds ?? [];
      const updated: Exam = {
        ...(currentExam ?? {}),
        ...updatedRaw,
        ...patch,
        questionIds: preservedQuestionIds,
        ...(patch.durationMinutes !== undefined && Number.isFinite(Number(patch.durationMinutes))
          ? { durationMinutes: Number(patch.durationMinutes) }
          : {}),
        ...(patch.kkm !== undefined && Number.isFinite(Number(patch.kkm))
          ? { kkm: Number(patch.kkm) }
          : {}),
        ...(patch.maxTabSwitches !== undefined && Number.isFinite(Number(patch.maxTabSwitches))
          ? { maxTabSwitches: Number(patch.maxTabSwitches) }
          : {}),
        ...(patch.useToken !== undefined ? { useToken: Boolean(patch.useToken) } : {}),
        ...(patch.maxAttempts !== undefined
          ? { maxAttempts: Math.max(1, Math.floor(Number(patch.maxAttempts) || 1)) }
          : {}),
        ...(patch.showResultToStudent !== undefined
          ? { showResultToStudent: Boolean(patch.showResultToStudent) }
          : {}),
        ...(patch.showReviewAfterSubmit !== undefined || patch.showExplanation !== undefined
          ? { showExplanation: resolvedReview, showReviewAfterSubmit: resolvedReview }
          : {}),
        ...('examCategory' in patch ? { examCategory: patch.examCategory } : {}),
        ...('category' in patch ? { category: patch.category } : {}),
        ...(Array.isArray(patch.targetClassIds) && patch.targetClassIds.length > 0
          ? { targetClassIds: patch.targetClassIds }
          : {}),
        ...(Array.isArray(patch.targetClasses) && patch.targetClasses.length > 0
          ? { targetClasses: patch.targetClasses }
          : {}),
        ...('remedialTargetMode' in patch ? { remedialTargetMode: patch.remedialTargetMode } : {}),
        ...('remedialSourceExamId' in patch
          ? { remedialSourceExamId: patch.remedialSourceExamId }
          : {}),
        ...('allowedStudentIds' in patch ? { allowedStudentIds: patch.allowedStudentIds } : {}),
        ...('createdByTeacherId' in patch ? { createdByTeacherId: patch.createdByTeacherId } : {}),
        ...('createdByName' in patch ? { createdByName: patch.createdByName } : {}),
        ...(patch.layoutMode !== undefined
          ? { layoutMode: patch.layoutMode === 'tka' ? 'tka' : 'standard' }
          : {}),
      };
      saveLocalExamMirror(updated.id, updated);
      if (patch.exitApkPin !== undefined) {
        const resolvedPins = resolveExamSecurityPins(updated, dbRef.current?.settings);
        syncExitPinToAndroidBridge(resolvedPins.exitApkPin, {
          examId: updated.id,
          token: updated.token,
        });
      }
      setDb((prev) => {
        if (!prev) return prev;
        const nextExams = hydrateExamsWithQuestions(
          prev.exams.map((ex) => (ex.id === id ? updated : ex)),
          prev.questions
        );
        const updatedTarget = nextExams.find((ex) => ex.id === updated.id);
        if (updatedTarget?.questions) {
          cacheExamQuestionsLocally(updated.id, updatedTarget.questions);
        }
        return {
          ...prev,
          exams: nextExams,
        };
      });
      if (updated.id !== id && selectedExamId === id) {
        setSelectedExamId(updated.id);
      }
    } finally {
      setBuilderSyncStatus('saved');
    }
  };

  const handleDeleteExam = async (id: string) => {
    const currentExam = dbRef.current?.exams.find((ex) => ex.id === id);
    if (
      currentExam &&
      session &&
      !canManageExam(currentExam, session, dbRef.current?.teachers)
    ) {
      return;
    }
    removeLocalExamMirror(id);
    clearCachedExamQuestionsLocally(id);
    if (isCloudConnected) {
      await supabaseDb.deleteExam(id);
    } else {
      await api.deleteExam(id);
    }
    setDb((prev) =>
      prev ? { ...prev, exams: prev.exams.filter((ex) => ex.id !== id) } : prev
    );
  };

  const handleSyncExamProgress = useCallback(
    async (payload: {
      attemptId: string;
      examId: string;
      examTitle: string;
      subject: string;
      studentId: string;
      studentName: string;
      studentNisn: string;
      className: string;
      answers: Record<string, AnswerValue>;
      tabSwitches: number;
      violations?: number;
      violationLogs?: ViolationLogEntry[];
      durationSpentSeconds: number;
      answeredCount?: number;
      totalQuestions?: number;
      currentQuestionIndex?: number;
      cameraActive?: boolean;
      faceStatus?: ProctoringFaceStatus;
      snapshotDataUrl?: string;
      photoUrl?: string;
    }) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Perangkat sedang offline');
      }
      await supabaseDb.syncExamProgress(payload);
      if (!isCloudConnectedRef.current) {
        setCloudStatus('connected');
      }
    },
    []
  );

  const handleStudentResultsSynced = useCallback((synced: ExamResult[]) => {
    if (synced.length === 0) return;
    setDb((prev) => {
      if (!prev) return prev;
      const byId = new Map(prev.results.map((r) => [r.id, r]));
      for (const r of synced) {
        byId.set(r.id, r);
      }
      return {
        ...prev,
        results: Array.from(byId.values()).sort((a, b) =>
          b.submittedAt.localeCompare(a.submittedAt)
        ),
      };
    });
  }, []);

  const handleRefreshResults = useCallback(async (examId?: string) => {
    try {
      const scopedExamId = examId && examId !== 'ALL' ? examId : undefined;
      const freshCloudResults = await supabaseDb.fetchExamResults(
        scopedExamId ? { examId: scopedExamId } : undefined
      );
      const pendingLocal = readLocalExamResultRecords()
        .filter((rec) => !rec.synced)
        .map((rec) => rec.result)
        .filter((res) => !scopedExamId || res.examId === scopedExamId);

      setDb((prev) => {
        if (!prev) return prev;
        const mergedById = new Map<string, ExamResult>();
        if (scopedExamId) {
          for (const existing of prev.results) {
            if (existing.examId !== scopedExamId) {
              mergedById.set(existing.id, existing);
            }
          }
        }
        for (const r of freshCloudResults) {
          mergedById.set(r.id, r);
        }
        for (const localRes of pendingLocal) {
          if (!mergedById.has(localRes.id)) {
            mergedById.set(localRes.id, localRes);
          }
        }
        const nextResults = Array.from(mergedById.values()).sort((a, b) =>
          b.submittedAt.localeCompare(a.submittedAt)
        );
        return { ...prev, results: nextResults };
      });
      if (freshCloudResults.length > 0 && !isCloudConnectedRef.current) {
        setCloudStatus('connected');
      }
    } catch {
      // Retain existing results state if offline
    }
  }, []);

  const isAdminResultsScope =
    session?.role === 'admin' && (adminTab === 'results' || adminTab === 'dashboard');
  const isStudentResultsScope = session?.role === 'student';
  const studentResultsScopeId = session?.student?.id ?? '';
  const studentResultsScopeNisn = session?.student?.nisn ?? '';

  // Langganan real-time untuk tabel hasil ujian agar Rekapitulasi Nilai & Portal Siswa langsung terbarui (stabil tanpa subscribe/unsubscribe ulang)
  useEffect(() => {
    if (!isAdminResultsScope && !isStudentResultsScope) return;

    const unsubscribe = supabaseDb.subscribeExamResults({
      ...(isStudentResultsScope
        ? {
            studentId: studentResultsScopeId || undefined,
            studentNisn: studentResultsScopeNisn || undefined,
          }
        : {}),
      onUpsert: (incoming) => {
        setDb((prev) => {
          if (!prev) return prev;
          const nextResults = [
            incoming,
            ...prev.results.filter((r) => r.id !== incoming.id),
          ].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
          return { ...prev, results: nextResults };
        });
      },
      onDelete: (deletedId) => {
        removeLocalExamResultRecord(deletedId);
        setDb((prev) =>
          prev
            ? { ...prev, results: prev.results.filter((r) => r.id !== deletedId) }
            : prev
        );
      },
    });

    return () => {
      unsubscribe();
    };
  }, [
    isAdminResultsScope,
    isStudentResultsScope,
    studentResultsScopeId,
    studentResultsScopeNisn,
  ]);

  const handleSubmitExam = async (payload: {
    attemptId?: string;
    examId: string;
    studentId: string;
    studentName: string;
    studentNisn: string;
    className: string;
    answers: Record<string, AnswerValue>;
    tabSwitches: number;
    violations?: number;
    violationLogs?: ViolationLogEntry[];
    durationSpentSeconds: number;
  }) => {
    const targetExam =
      runningExam?.id === payload.examId
        ? runningExam
        : dbRef.current?.exams.find((e) => e.id === payload.examId) ??
          db?.exams.find((e) => e.id === payload.examId);
    const sourceQuestions = examSessionQuestions ?? dbRef.current?.questions ?? db?.questions ?? [];
    const examQuestions = targetExam
      ? targetExam.questionIds
          .map((qid) => sourceQuestions.find((q) => q.id === qid))
          .filter((q): q is Question => Boolean(q))
      : [];
    const finalQuestions = examQuestions.length > 0 ? examQuestions : sourceQuestions;

    // Selalu coba simpan langsung ke Supabase terlebih dahulu (tidak bergantung pada status cloud lama)
    if (targetExam) {
      try {
        const result = await supabaseDb.submitExamResult(payload, targetExam, finalQuestions);
        if (!isCloudConnectedRef.current) {
          setCloudStatus('connected');
        }
        setDb((prev) =>
          prev
            ? {
                ...prev,
                results: [result, ...prev.results.filter((r) => r.id !== result.id)],
              }
            : prev
        );
        clearPersistedRunningExam();
        return result;
      } catch (cloudErr) {
        console.warn('Supabase submitExamResult gagal sementara, menyimpan cadangan lokal:', cloudErr);
        // Fallback ke API lokal atau penilaian lokal agar nilai siswa tidak pernah hilang
        try {
          const apiResult = await api.submitExamResult(payload);
          saveLocalExamResultRecord(
            apiResult,
            false,
            cloudErr instanceof Error ? cloudErr.message : 'Menunggu sinkronisasi cloud'
          );
          setDb((prev) =>
            prev
              ? {
                  ...prev,
                  results: [apiResult, ...prev.results.filter((r) => r.id !== apiResult.id)],
                }
              : prev
          );
          clearPersistedRunningExam();
          return apiResult;
        } catch {
          const graded = gradeExamQuestions(finalQuestions, payload.answers);
          const offlineResult: ExamResult = {
            id: payload.attemptId || `res-local-${Date.now()}`,
            examId: targetExam.id,
            examTitle: targetExam.title,
            subject: targetExam.subject,
            studentId: payload.studentId,
            studentName: payload.studentName,
            studentNisn: payload.studentNisn,
            className: payload.className,
            answers: { ...payload.answers },
            essayScores: graded.essayScores,
            score: graded.score,
            correctCount: graded.correctCount,
            totalQuestions: graded.totalQuestions,
            passed: graded.score >= targetExam.kkm,
            tabSwitches: Number(payload.tabSwitches || 0),
            violations: Number(payload.violations || 0),
            violationLogs: payload.violationLogs,
            durationSpentSeconds: Number(payload.durationSpentSeconds || 0),
            needsManualGrading: graded.needsManualGrading,
            submittedAt: new Date().toISOString(),
          };
          saveLocalExamResultRecord(
            offlineResult,
            false,
            cloudErr instanceof Error ? cloudErr.message : 'Menunggu sinkronisasi cloud'
          );
          setDb((prev) =>
            prev
              ? {
                  ...prev,
                  results: [
                    offlineResult,
                    ...prev.results.filter((r) => r.id !== offlineResult.id),
                  ],
                }
              : prev
          );
          clearPersistedRunningExam();
          return offlineResult;
        }
      }
    }

    const result = await api.submitExamResult(payload);
    saveLocalExamResultRecord(result, false);
    setDb((prev) =>
      prev
        ? { ...prev, results: [result, ...prev.results.filter((r) => r.id !== result.id)] }
        : prev
    );
    clearPersistedRunningExam();
    return result;
  };

  const handleGradeEssay = async (
    resultId: string,
    essayScores: Record<string, number>,
    essayNotes: Record<string, string>
  ) => {
    if (isCloudConnected) {
      const targetResult = db?.results.find((r) => r.id === resultId);
      if (!targetResult) throw new Error('Data hasil ujian tidak ditemukan.');
      const targetExam = db?.exams.find((e) => e.id === targetResult.examId);
      const allQs = db?.questions ?? [];
      const examQuestions = targetExam
        ? targetExam.questionIds
            .map((qid) => allQs.find((q) => q.id === qid))
            .filter((q): q is Question => Boolean(q))
        : [];
      const updated = await supabaseDb.gradeEssayResult(
        targetResult,
        targetExam,
        examQuestions,
        essayScores,
        essayNotes
      );
      setDb((prev) =>
        prev
          ? {
              ...prev,
              results: prev.results.map((r) => (r.id === resultId ? updated : r)),
            }
          : prev
      );
      return;
    }

    const updated = await api.gradeEssayResult(resultId, essayScores, essayNotes);
    setDb((prev) =>
      prev
        ? {
            ...prev,
            results: prev.results.map((r) => (r.id === resultId ? updated : r)),
          }
        : prev
    );
  };

  const handleDeleteResult = async (resultId: string) => {
    const targetResult =
      dbRef.current?.results.find((r) => r.id === resultId) ??
      db?.results.find((r) => r.id === resultId);
    if (isCloudConnected) {
      await supabaseDb.deleteExamResult({
        resultId,
        examId: targetResult?.examId,
        studentId: targetResult?.studentId,
        studentNisn: targetResult?.studentNisn,
        studentName: targetResult?.studentName,
        examTitle: targetResult?.examTitle,
      });
    } else {
      await api.deleteResult(resultId);
      removeLocalExamResultRecord(resultId, targetResult?.examId, targetResult?.studentId);
      if (targetResult?.examId && targetResult?.studentId) {
        void supabaseDb.resetStudentExtraTime(targetResult.examId, targetResult.studentId, {
          studentNisn: targetResult.studentNisn,
          studentName: targetResult.studentName,
          examTitle: targetResult.examTitle,
        });
      }
    }
    setDb((prev) =>
      prev ? { ...prev, results: prev.results.filter((r) => r.id !== resultId) } : prev
    );
  };

  const handleCreateAnnouncement = async (
    payload: Omit<Announcement, 'id' | 'createdAt'>
  ) => {
    const created = isCloudConnected
      ? await supabaseDb.createAnnouncement(payload)
      : await api.createAnnouncement(payload);
    setDb((prev) =>
      prev ? { ...prev, announcements: [created, ...prev.announcements] } : prev
    );
  };

  const handleDeleteAnnouncement = async (id: string) => {
    if (isCloudConnected) {
      await supabaseDb.deleteAnnouncement(id);
    } else {
      await api.deleteAnnouncement(id);
    }
    setDb((prev) =>
      prev
        ? { ...prev, announcements: prev.announcements.filter((a) => a.id !== id) }
        : prev
    );
  };

  useEffect(() => {
    if (!db?.settings) return;
    const appTitle = db.settings.appName || 'Syahill CBT';
    document.title = `${appTitle} — ${db.settings.schoolName}`;
  }, [db?.settings?.appName, db?.settings?.schoolName]);

  useEffect(() => {
    if (!db) return;
    const activeExam = db.exams.find((e) => e.status === 'active') ?? db.exams[0] ?? null;
    const effectiveExitPin = resolveUniversalExitApkPin(db.settings, activeExam);
    syncExitPinToAndroidBridge(String(effectiveExitPin), {
      examId: activeExam?.id,
      token: activeExam?.token,
    });
  }, [db?.exams, db?.settings]);

  const handleUpdateSettings = async (patch: Partial<SchoolSettings>) => {
    if (patch.customSubjects !== undefined) {
      saveLocalCustomSubjects(patch.customSubjects);
    }
    if (patch.questionCategoriesBySubject !== undefined) {
      saveLocalQuestionCategoriesMap(patch.questionCategoriesBySubject);
    }
    const adminConfigPatch: SharedExamAdminStoredConfig = {
      ...(patch.examAdminTitle !== undefined ? { examTitle: patch.examAdminTitle } : {}),
      ...(patch.examAdminAcademicYear !== undefined
        ? { academicYearLabel: patch.examAdminAcademicYear }
        : {}),
      ...(patch.examAdminSignerTitle !== undefined
        ? { signerTitle: patch.examAdminSignerTitle }
        : {}),
      ...(patch.examAdminSignerName !== undefined ? { signerName: patch.examAdminSignerName } : {}),
      ...(patch.examAdminSignerNip !== undefined ? { signerNip: patch.examAdminSignerNip } : {}),
      ...(patch.examAdminSignerSignatureUrl !== undefined
        ? { signerSignatureUrl: patch.examAdminSignerSignatureUrl }
        : {}),
      ...(patch.examAdminPrintCity !== undefined ? { printCity: patch.examAdminPrintCity } : {}),
    };
    if (Object.keys(adminConfigPatch).length > 0) {
      saveLocalSharedExamAdminConfig(adminConfigPatch);
    }
    const updated =
      isCloudConnected && db?.settings
        ? await supabaseDb.updateSettings(patch, db.settings)
        : await api.updateSettings(patch);
    const finalSettings: SchoolSettings = {
      ...updated,
      ...(patch.customSubjects !== undefined && updated.customSubjects === undefined
        ? { customSubjects: patch.customSubjects }
        : {}),
      ...(patch.questionCategoriesBySubject !== undefined &&
      updated.questionCategoriesBySubject === undefined
        ? { questionCategoriesBySubject: patch.questionCategoriesBySubject }
        : {}),
      ...(patch.examAdminTitle !== undefined ? { examAdminTitle: patch.examAdminTitle } : {}),
      ...(patch.examAdminAcademicYear !== undefined
        ? { examAdminAcademicYear: patch.examAdminAcademicYear }
        : {}),
      ...(patch.examAdminSignerTitle !== undefined
        ? { examAdminSignerTitle: patch.examAdminSignerTitle }
        : {}),
      ...(patch.examAdminSignerName !== undefined
        ? { examAdminSignerName: patch.examAdminSignerName }
        : {}),
      ...(patch.examAdminSignerNip !== undefined
        ? { examAdminSignerNip: patch.examAdminSignerNip }
        : {}),
      ...(patch.examAdminSignerSignatureUrl !== undefined
        ? { examAdminSignerSignatureUrl: patch.examAdminSignerSignatureUrl }
        : {}),
      ...(patch.examAdminPrintCity !== undefined
        ? { examAdminPrintCity: patch.examAdminPrintCity }
        : {}),
    };
    const universalExitPin =
      String(finalSettings.defaultExitApkPin || DEFAULT_EXIT_APK_PIN).trim() ||
      DEFAULT_EXIT_APK_PIN;
    syncExitPinToAndroidBridge(universalExitPin);
    setDb((prev) => {
      if (!prev) return prev;
      const nextExams =
        patch.defaultExitApkPin !== undefined
          ? prev.exams.map((ex) => ({ ...ex, exitApkPin: universalExitPin }))
          : prev.exams;
      return { ...prev, settings: finalSettings, exams: nextExams };
    });
    setSession((prev) => {
      if (!prev || prev.role !== 'admin') return prev;
      if (
        prev.accountType === 'teacher' ||
        isSuperAdminSession(prev) ||
        Boolean(resolveSessionTeacher(prev, dbRef.current?.teachers))
      ) {
        return prev;
      }
      const nextSession: AuthSession = {
        ...prev,
        name: updated.adminName,
        subtitle: updated.adminRoleLabel || 'Administrator',
        avatarUrl: updated.adminAvatarUrl || '',
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      return nextSession;
    });
  };

  const handleRegisterQuestionCategory = async (subject: string, categoryName: string) => {
    const cleanCat = cleanQuestionCategoryName(categoryName);
    if (!cleanCat || isDefaultQuestionCategory(cleanCat)) return;
    const baseMap = mergeQuestionCategoriesMaps(
      readLocalQuestionCategoriesMap(),
      dbRef.current?.settings?.questionCategoriesBySubject
    );
    const nextMap = addCategoryToSubjectMap(baseMap, subject, cleanCat);
    saveLocalQuestionCategoriesMap(nextMap);
    await handleUpdateSettings({ questionCategoriesBySubject: nextMap });
  };

  const handleRestoreSnapshot = async (database: CbtDatabase) => {
    const normalizedIncomingSettings = database.settings
      ? {
          ...(dbRef.current?.settings ?? createInitialFallbackDb().settings),
          ...database.settings,
        }
      : (dbRef.current?.settings ?? createInitialFallbackDb().settings);
    const payloadToRestore: CbtDatabase = {
      ...database,
      settings: normalizedIncomingSettings,
    };
    const restored = await api.restoreCloudSnapshot(payloadToRestore);
    if (restored.settings) {
      const restoredAdminPatch: SharedExamAdminStoredConfig = {
        ...(typeof restored.settings.examAdminTitle === 'string'
          ? { examTitle: restored.settings.examAdminTitle }
          : {}),
        ...(typeof restored.settings.examAdminAcademicYear === 'string'
          ? { academicYearLabel: restored.settings.examAdminAcademicYear }
          : {}),
        ...(typeof restored.settings.examAdminSignerTitle === 'string'
          ? { signerTitle: restored.settings.examAdminSignerTitle }
          : {}),
        ...(typeof restored.settings.examAdminSignerName === 'string'
          ? { signerName: restored.settings.examAdminSignerName }
          : {}),
        ...(typeof restored.settings.examAdminSignerNip === 'string'
          ? { signerNip: restored.settings.examAdminSignerNip }
          : {}),
        ...(typeof restored.settings.examAdminSignerSignatureUrl === 'string'
          ? { signerSignatureUrl: restored.settings.examAdminSignerSignatureUrl }
          : {}),
        ...(typeof restored.settings.examAdminPrintCity === 'string'
          ? { printCity: restored.settings.examAdminPrintCity }
          : {}),
      };
      if (Object.keys(restoredAdminPatch).length > 0) {
        saveLocalSharedExamAdminConfig(restoredAdminPatch);
      }
    }
    if (isCloudConnected) {
      if (restored.settings) {
        await supabaseDb.updateSettings(restored.settings, restored.settings).catch(() => {});
      }
      const synced = await supabaseDb.syncTeachers(restored.teachers ?? []);
      setTeachersCloudStatus(synced.status);
      setTeachersCloudError(synced.error ?? '');
      restored.teachers = synced.teachers;
    }
    setDb({
      ...restored,
      announcements: (restored.announcements ?? []).filter(
        (ann) => !isSystemProtectorAnnouncement(ann)
      ),
    });
  };

  const handleResetDemo = async () => {
    const reset = await api.resetDemoDatabase();
    setDb(reset);
    setSelectedExamId(reset.exams[0]?.id || '');
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  /* ---- Render States ---- */
  const splashOverlay = showSplash ? (
    <SplashScreen
      appName={db.settings.appName}
      schoolName={db.settings.schoolName}
      schoolLogoUrl={db.settings.schoolLogoUrl}
      durationMs={3000}
      onComplete={handleSplashComplete}
    />
  ) : null;

  // Halaman Login SELALU langsung tampil (non-blocking) meskipun sinkronisasi Supabase berjalan di latar belakang
  if (!session) {
    return (
      <>
        {splashOverlay}
        <FallingStudyBackdrop />
        <LoginScreen
          schoolName={db.settings.schoolName}
          appName={db.settings.appName}
          schoolLogoUrl={db.settings.schoolLogoUrl}
          onAuthenticate={handleAuthenticate}
          onSuccess={handleLogin}
        />
      </>
    );
  }

  if (loading) {
    return (
      <>
        {splashOverlay}
        <div className="min-h-screen bg-transparent relative z-10 flex items-center justify-center p-6">
          <div className="cbt-surface rounded-2xl px-8 py-6 text-sm font-semibold text-slate-600 flex flex-col items-center gap-3 text-center">
            <div className="flex items-center gap-3">
              <Cloud className="w-4 h-4 text-pink-500 animate-pulse" />
              <span>Menyiapkan data ujian dari Server Cloud...</span>
            </div>
            <button
              type="button"
              onClick={() => setLoading(false)}
              className="text-xs font-semibold text-sky-600 hover:text-pink-600 underline cursor-pointer"
            >
              Lanjutkan sekarang
            </button>
          </div>
        </div>
      </>
    );
  }

  if (loadError && db.exams.length === 0 && db.students.length === 0 && db.classes.length === 0) {
    return (
      <>
        {splashOverlay}
        <div className="min-h-screen bg-transparent relative z-10 flex items-center justify-center p-6">
          <div className="cbt-surface rounded-2xl p-8 max-w-md text-center space-y-4">
            <h2 className="text-base font-bold text-slate-900">Koneksi Cloud Terputus</h2>
            <p className="text-xs text-slate-600">{loadError}</p>
            <button
              type="button"
              onClick={fetchBootstrap}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold cursor-pointer"
            >
              Muat Ulang
            </button>
          </div>
        </div>
      </>
    );
  }

  // Active Exam Runner (for Student OR Admin Preview)
  if (runningExam) {
    const freshStudent =
      session.role === 'student'
        ? db.students.find(
            (s) =>
              (session.student?.id && s.id === session.student.id) ||
              (session.student?.nisn &&
                s.nisn.trim() === session.student.nisn.trim()) ||
              (session.username &&
                s.username.trim().toLowerCase() === session.username.trim().toLowerCase())
          ) ?? session.student
        : undefined;
    const activeRunningExam =
      db.exams.find((e) => e.id === runningExam.id) ?? runningExam;
    return (
      <div className="relative z-10">
        <ExamRunner
          exam={activeRunningExam}
          allQuestions={examSessionQuestions ?? db.questions}
          session={session}
          studentProfile={freshStudent}
          settings={db.settings}
          isPreview={session.role !== 'student'}
          tokenVerified={runningExamTokenVerified}
          cameraFallbackMode={runningExamCameraFallback}
          onSyncProgress={handleSyncExamProgress}
          onSubmitExam={handleSubmitExam}
          onExit={() => {
            clearPersistedRunningExam();
            setRunningExam(null);
            setRunningExamTokenVerified(false);
            setRunningExamCameraFallback(false);
            setExamSessionQuestions(null);
          }}
        />
      </div>
    );
  }

  // Student Portal (for Student role OR Admin Preview)
  if (session.role === 'student' || previewStudentMode) {
    return (
      <>
        {splashOverlay}
        <StudentPortal
          db={db}
          session={session}
          isAdminPreview={session.role === 'admin' && previewStudentMode}
          cloudConnected={isCloudConnected}
          onStartExam={startExamWithCache}
          onResultsSynced={handleStudentResultsSynced}
          onBackToAdmin={() => setPreviewStudentMode(false)}
          onLogout={handleLogout}
        />
      </>
    );
  }

  // Admin Console Workspace
  const activeAdminCategory = getExamCategoryFromAdminTab(adminTab);
  const isSuperAdminAccount = hasSuperAdminPrivileges(session, db.teachers);

  return (
    <>
      {splashOverlay}
      <AdminLayout
        activeTab={adminTab}
        onSelectTab={(nextTab) => {
          if (adminTab === 'builder' && nextTab !== 'builder') {
            void handleFlushAndSaveExamQuestions();
          }
          if (nextTab === 'builder') {
            setBuilderAutoOpenExamId(null);
          }
          setAdminTab(nextTab);
        }}
        session={session}
        settings={db.settings}
        teachers={db.teachers}
        exams={db.exams}
        cloudStatus={cloudStatus}
        teachersCloudStatus={teachersCloudStatus}
        onOpenCloudStatus={() => setCloudSqlModalOpen(true)}
        onLogout={handleLogout}
        onPreviewStudentPortal={() => {
          if (adminTab === 'builder') {
            void handleFlushAndSaveExamQuestions();
          }
          setPreviewStudentMode(true);
        }}
      >
        {adminTab === 'dashboard' && (
          <AdminDashboard
            db={db}
            session={session}
            activeStaff={activeStaffSessions}
            currentStaffUserId={currentStaffProfile?.userId}
            onNavigate={setAdminTab}
          />
        )}

        {adminTab === 'schedule' && (
          <AdminExamScheduleCalendarView
            db={db}
            session={session}
            onCreateExamForDate={(dateKey) => {
              setExamManagerPrefillEditId(null);
              setExamManagerPrefillDateKey(dateKey);
              setAdminTab('exams');
            }}
            onEditExam={(examId) => {
              setExamManagerPrefillDateKey(null);
              setExamManagerPrefillEditId(examId);
              setAdminTab('exams');
            }}
            onOpenBuilderForExam={(examId) => {
              setSelectedExamId(examId);
              setBuilderAutoOpenExamId(examId);
              setAdminTab('builder');
            }}
            onOpenResults={() => setAdminTab('results')}
            onUpdateExam={handleUpdateExam}
          />
        )}

        {adminTab === 'classes' && (
          <DataKelasView
            db={db}
            onCreateClass={handleCreateClass}
            onUpdateClass={handleUpdateClass}
            onDeleteClass={handleDeleteClass}
          />
        )}

        {(adminTab === 'exams' || activeAdminCategory !== null) && (
          <ExamManagerView
            db={db}
            session={session}
            activeCategoryFilter={activeAdminCategory}
            prefillCreateDateKey={examManagerPrefillDateKey}
            prefillEditExamId={examManagerPrefillEditId}
            onConsumePrefill={() => {
              setExamManagerPrefillDateKey(null);
              setExamManagerPrefillEditId(null);
            }}
            onClearCategoryFilter={() => setAdminTab('exams')}
            onOpenResults={() => setAdminTab('results')}
            onCreateExam={handleCreateExam}
            onUpdateExam={handleUpdateExam}
            onUpdateSettings={handleUpdateSettings}
            onDeleteExam={handleDeleteExam}
            onOpenBuilderForExam={(examId) => {
              setSelectedExamId(examId);
              setBuilderAutoOpenExamId(examId);
              setAdminTab('builder');
            }}
            onPreviewExam={(exam) => {
              void (async () => {
                await handleFlushAndSaveExamQuestions(exam.id);
                const latestExam =
                  dbRef.current?.exams.find((e) => e.id === exam.id) ?? exam;
                await startExamWithCache(latestExam);
              })();
            }}
          />
        )}

        {adminTab === 'builder' && (
          <QuestionBuilderView
            db={db}
            session={session}
            selectedExamId={selectedExamId}
            autoOpenExamId={builderAutoOpenExamId}
            syncStatus={builderSyncStatus}
            onSaveAllChanges={handleFlushAndSaveExamQuestions}
            onConsumeAutoOpenExam={() => setBuilderAutoOpenExamId(null)}
            onSelectExamId={setSelectedExamId}
            onCreateExam={handleCreateExam}
            onUpdateExam={handleUpdateExam}
            onCreateQuestion={handleCreateQuestion}
            onUpdateQuestion={handleUpdateQuestion}
            onDeleteQuestion={handleDeleteQuestion}
            onBulkDeleteQuestions={handleBulkDeleteQuestions}
            onBulkImport={handleBulkImportQuestions}
            onRegisterCategory={handleRegisterQuestionCategory}
            onOpenBank={() => {
              void handleFlushAndSaveExamQuestions();
              setAdminTab('bank');
            }}
            onPreviewExam={(exam) => {
              void (async () => {
                await handleFlushAndSaveExamQuestions(exam.id);
                const latestExam =
                  dbRef.current?.exams.find((e) => e.id === exam.id) ?? exam;
                await startExamWithCache(latestExam);
              })();
            }}
          />
        )}

        {adminTab === 'ai_generator' && (
          <AiQuestionGeneratorView
            db={db}
            session={session}
            onExportToBank={handleBulkImportQuestions}
            onRegisterCategory={handleRegisterQuestionCategory}
            onNavigateToBank={(msg) => {
              if (msg) {
                setBankNotice(msg);
                if (bankNoticeTimerRef.current) {
                  clearTimeout(bankNoticeTimerRef.current);
                }
                bankNoticeTimerRef.current = setTimeout(() => {
                  setBankNotice('');
                }, 6000);
              }
              setAdminTab('bank');
            }}
          />
        )}

        {adminTab === 'ai_camera' && (
          <AiCameraProctoringView
            db={db}
            session={session}
            isStudentPreview={previewStudentMode}
            cloudConnected={isCloudConnected}
            activeStaff={activeStaffSessions}
            currentStaffUserId={currentStaffProfile?.userId}
            onUpdateExam={handleUpdateExam}
            onPreviewExam={(exam) => {
              void startExamWithCache(exam);
            }}
            onOpenResults={() => setAdminTab('results')}
          />
        )}

        {adminTab === 'bank' && (
          <QuestionBankView
            db={db}
            session={session}
            externalNotice={bankNotice}
            onBulkImport={(qs) => handleBulkImportQuestions(qs)}
            onUpdateQuestion={handleUpdateQuestionImmediate}
            onBulkUpdateSubject={handleBulkUpdateQuestionsSubject}
            onBulkUpdateCategory={handleBulkUpdateQuestionsCategory}
            onRegisterCategory={handleRegisterQuestionCategory}
            onDeleteQuestion={handleDeleteQuestion}
            onBulkDeleteQuestions={handleBulkDeleteQuestions}
            onAttachToExam={(examId, questionIds) =>
              handleUpdateExam(examId, { questionIds })
            }
          />
        )}

        {adminTab === 'blueprints' && (
          <ExamBlueprintsView db={db} session={session} />
        )}

        {adminTab === 'students' && (
          <DataSiswaView
            db={db}
            session={session}
            onCreateStudent={handleCreateStudent}
            onBulkImportStudents={handleBulkImportStudents}
            onUpdateStudent={handleUpdateStudent}
            onDeleteStudent={handleDeleteStudent}
          />
        )}

        {adminTab === 'teachers' && (
          <TeacherManagementView
            db={db}
            session={session}
            teachersCloudStatus={teachersCloudStatus}
            teachersCloudError={teachersCloudError}
            onSyncTeachers={handleSyncTeachers}
            onOpenCloudSetup={() => setCloudSqlModalOpen(true)}
            onCreateTeacher={handleCreateTeacher}
            onUpdateTeacher={handleUpdateTeacher}
            onDeleteTeacher={handleDeleteTeacher}
          />
        )}

        {adminTab === 'exam_cards' && (
          <ExamAdministrationView
            db={db}
            session={session}
            isSuperAdmin={isSuperAdminAccount}
            onUpdateSettings={handleUpdateSettings}
          />
        )}

        {adminTab === 'announcements' && (
          <AnnouncementView
            db={db}
            authorName={session.name}
            onCreateAnnouncement={handleCreateAnnouncement}
            onDeleteAnnouncement={handleDeleteAnnouncement}
          />
        )}

        {adminTab === 'results' && (
          <ResultsAnalyticsView
            db={db}
            session={session}
            cloudConnected={isCloudConnected}
            onRefreshResults={handleRefreshResults}
            onGradeEssay={handleGradeEssay}
            onDeleteResult={handleDeleteResult}
          />
        )}

        {adminTab === 'settings' &&
          (isSuperAdminAccount ? (
            <SettingsCloudView
              db={db}
              onUpdateSettings={handleUpdateSettings}
              onRestoreCloudSnapshot={handleRestoreSnapshot}
              onResetDemoData={handleResetDemo}
            />
          ) : (
            <div className="max-w-xl mx-auto py-10">
              <div className="cbt-surface rounded-3xl p-8 text-center space-y-4 bg-white">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                  <Lock className="w-7 h-7" />
                </div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Pengaturan Sistem Khusus Super Admin
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Konfigurasi sistem dan sinkronisasi cloud hanya dapat diakses oleh akun Super Admin.
                </p>
                <button
                  type="button"
                  onClick={() => setAdminTab('dashboard')}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            </div>
          ))}

        {adminTab === 'about' && (
          <AboutAppView
            settings={db.settings}
            cloudConnected={cloudStatus === 'connected'}
          />
        )}

        {adminTab === 'profile' && (
          <ProfileSettingsView
            db={db}
            session={session}
            onUpdateSettings={handleUpdateSettings}
            onUpdateTeacher={handleUpdateTeacher}
          />
        )}
      </AdminLayout>

      {/* Supabase Cloud Connection / Permission Status Modal */}
      {cloudSqlModalOpen && (() => {
        const needsSetup =
          cloudStatus !== 'connected' ||
          teachersCloudStatus === 'permission_error' ||
          teachersCloudStatus === 'missing_table';
        const displayError =
          cloudStatus !== 'connected' ? cloudError : teachersCloudError;
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-3xl w-full max-w-2xl p-6 space-y-4 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    !needsSetup
                      ? 'bg-emerald-50 text-emerald-600'
                      : 'bg-amber-50 text-amber-600'
                  }`}
                >
                  {!needsSetup ? (
                    <Cloud className="w-5 h-5" />
                  ) : (
                    <ShieldAlert className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-display">
                    {!needsSetup
                      ? 'Status Koneksi Server Cloud: Terhubung'
                      : cloudStatus === 'connected'
                        ? 'Aktifkan Sinkronisasi Data Guru di Server Cloud'
                        : 'Konfigurasi Koneksi Server Cloud'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {!needsSetup
                      ? 'Seluruh data CBT (Kelas, Siswa, Guru, Ujian, Soal, Hasil, Pengumuman, Pengaturan) tersinkronisasi online.'
                      : cloudStatus === 'connected'
                        ? 'Server Cloud utama terhubung, namun sinkronisasi data guru membutuhkan izin akses atau pembaruan konfigurasi di Server Cloud.'
                        : 'Saat ini berjalan pada mode cadangan lokal karena koneksi ke Server Cloud belum diizinkan.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCloudSqlModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {displayError && needsSetup && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800">
                <strong>Detail Server Cloud:</strong> {displayError}
              </div>
            )}

            {needsSetup && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Salin &amp; jalankan skrip konfigurasi berikut pada panel admin Server Cloud:
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {copiedSql ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin Skrip</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-100 text-[11px] leading-relaxed overflow-x-auto font-mono">
                  {SUPABASE_SETUP_SQL}
                </pre>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCloudSqlModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={reconnectingCloud}
                onClick={async () => {
                  await fetchBootstrap();
                }}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${reconnectingCloud ? 'animate-spin' : ''}`}
                />
                <span>
                  {reconnectingCloud ? 'Menghubungkan...' : 'Hubungkan Ulang ke Server Cloud'}
                </span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </>
  );
}
