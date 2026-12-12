import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import {
  AlertTriangle,
  BarChart3,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Maximize2,
  MessageSquare,
  Monitor,
  PauseCircle,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  UserCheck,
  Users,
  UserX,
  Video,
  Volume2,
  X,
  ZoomIn,
} from 'lucide-react';
import { api } from '../api/client';
import { makeExtraTimeCompositeKey, supabaseDb } from '../lib/supabaseDb';
import type {
  ActiveProctoringSession,
  ActiveStaffSession,
  AiProctoringSensitivityMode,
  AuthSession,
  CbtDatabase,
  Exam,
  ExamResult,
  GlobalProctoringRuntimeConfig,
  ProctoringFaceStatus,
  ViolationLogEntry,
} from '../types';
import { ActiveStaffPresencePanel } from './ActiveStaffPresencePanel';
import {
  StudentPhotoLightboxModal,
  type StudentPhotoPreviewTarget,
} from './ClassAndStudentViews';
import { LiveExamMessagePanel } from './LiveExamMessagePanel';
import {
  AI_CAMERA_ACCESS_DENIED_MESSAGE,
  canUseAiCameraProctoring,
} from '../utils/accessControl';
import {
  createFaceLandmarkerSafe,
  evaluateFaceAndEyeStateFromLandmarks,
  formatGetUserMediaError,
  formatMediaPipeError,
  getProctoringThresholdsForMode,
  requestCameraAndMicPermissionWarmup,
  requestFrontCameraStream,
  type FormattedCameraError,
  type MediaPermissionCheckResult,
} from '../utils/aiCameraHelpers';
import { readLocalStudentPhotoOverrides } from '../utils/examAdminPrint';
import { formatIndonesianDateTime, formatTimeClock } from '../utils/mathAndText';

interface AiCameraProctoringViewProps {
  db: CbtDatabase;
  session: AuthSession;
  isStudentPreview?: boolean;
  cloudConnected?: boolean;
  activeStaff?: ActiveStaffSession[];
  currentStaffUserId?: string;
  onUpdateExam: (id: string, patch: Partial<Exam>) => Promise<void>;
  onPreviewExam: (exam: Exam) => void;
  onOpenResults: () => void;
}

const BLINK_SCORE_THRESHOLD = 0.56;
const SESSION_STALE_MS = 60_000;

function resolveAccountType(session: AuthSession): string {
  if (session.accountType) return session.accountType;
  if (session.role === 'student') return 'student';
  if (session.subtitle?.trim().toLowerCase().startsWith('guru')) return 'teacher';
  return 'admin';
}

function mergeProctoringSessions(
  serverSessions: ActiveProctoringSession[],
  cloudSessions: ActiveProctoringSession[]
): ActiveProctoringSession[] {
  const byStudent = new Map<string, ActiveProctoringSession>();
  const now = Date.now();

  const ingest = (item: ActiveProctoringSession) => {
    if (!item.studentId || item.studentId === 'preview-admin') return;
    const ts = Date.parse(item.lastActiveAt);
    if (!Number.isFinite(ts) || now - ts > SESSION_STALE_MS) return;

    const existing = byStudent.get(item.studentId);
    if (!existing) {
      byStudent.set(item.studentId, item);
      return;
    }

    const existingTs = Date.parse(existing.lastActiveAt);
    const incomingIsNewer =
      ts > existingTs ||
      (ts === existingTs && item.source === 'live_server' && existing.source !== 'live_server');

    const primary = incomingIsNewer ? item : existing;
    const secondary = incomingIsNewer ? existing : item;

    byStudent.set(item.studentId, {
      ...primary,
      photoUrl: primary.photoUrl || secondary.photoUrl,
      bathroomPermitStartedAt:
        primary.bathroomPermitStartedAt ?? secondary.bathroomPermitStartedAt ?? null,
      violationLogs:
        primary.violationLogs && primary.violationLogs.length > 0
          ? primary.violationLogs
          : secondary.violationLogs,
      snapshotDataUrl: primary.cameraActive
        ? primary.snapshotDataUrl || (secondary.cameraActive ? secondary.snapshotDataUrl : undefined)
        : undefined,
      snapshotUpdatedAt: primary.cameraActive
        ? primary.snapshotUpdatedAt || secondary.snapshotUpdatedAt
        : undefined,
    });
  };

  for (const s of serverSessions) ingest(s);
  for (const c of cloudSessions) ingest(c);

  return Array.from(byStudent.values()).sort((a, b) => {
    if (a.activityStatus !== b.activityStatus) {
      return a.activityStatus === 'in_exam' ? -1 : 1;
    }
    return b.lastActiveAt.localeCompare(a.lastActiveAt);
  });
}

function formatRelativeAgo(isoDate: string, nowMs: number): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'Baru saja';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const mins = Math.floor(diffSec / 60);
  return `${mins} mnt lalu`;
}

function formatClockWib(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getFaceBadgeInfo(
  faceStatus: ProctoringFaceStatus,
  cameraActive: boolean
): { label: string; className: string } {
  if (faceStatus === 'camera_unavailable') {
    return {
      label: 'Masuk Tanpa Kamera (Perangkat Tidak Terdeteksi)',
      className: 'bg-orange-50 text-orange-800 border-orange-300',
    };
  }
  if (!cameraActive || faceStatus === 'no_camera') {
    return {
      label: 'Kamera Nonaktif',
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }
  switch (faceStatus) {
    case 'facing':
      return {
        label: 'Menghadap Layar',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'away':
      return {
        label: 'Tidak Menghadap',
        className: 'bg-amber-50 text-amber-700 border-amber-200',
      };
    case 'drowsy':
      return {
        label: 'Terindikasi Mengantuk',
        className: 'bg-rose-50 text-rose-700 border-rose-200',
      };
    default:
      return {
        label: 'Menunggu Kamera',
        className: 'bg-sky-50 text-sky-700 border-sky-200',
      };
  }
}

interface ViolationSummaryBadge {
  key: string;
  label: string;
  count?: number;
  tone: 'rose' | 'amber' | 'orange' | 'emerald';
}

function buildViolationSummaryBadges(
  res: ExamResult,
  isAiExam: boolean
): ViolationSummaryBadge[] {
  const logs: ViolationLogEntry[] = Array.isArray(res.violationLogs) ? res.violationLogs : [];
  const vCount = Number(res.violations ?? 0);
  const tabCount = Number(res.tabSwitches ?? 0);

  if (logs.length > 0) {
    let awayCount = 0;
    let drowsyCount = 0;
    let tabFocusCount = 0;
    const customMap = new Map<string, number>();

    for (const entry of logs) {
      if (
        entry.type === 'ai_drowsy' ||
        /terpejam|tertidur|kantuk|mengantuk/i.test(entry.description)
      ) {
        drowsyCount += 1;
      } else if (entry.type === 'ai_away' || /wajah|menoleh/i.test(entry.description)) {
        awayCount += 1;
      } else if (
        entry.type === 'tab_switch' ||
        entry.type === 'fullscreen_exit' ||
        entry.type === 'window_resize' ||
        /pindah tab|fokus|layar penuh|split-screen/i.test(entry.description)
      ) {
        tabFocusCount += 1;
      } else {
        const desc = entry.description.trim() || 'Pelanggaran Proctoring';
        customMap.set(desc, (customMap.get(desc) ?? 0) + 1);
      }
    }

    const badges: ViolationSummaryBadge[] = [];
    if (awayCount > 0) {
      badges.push({
        key: 'ai_away',
        label: 'Wajah Tidak Menghadap Layar / Menoleh',
        count: awayCount,
        tone: 'rose',
      });
    }
    if (drowsyCount > 0) {
      badges.push({
        key: 'ai_drowsy',
        label: 'Mata Terpejam / Tertidur',
        count: drowsyCount,
        tone: 'rose',
      });
    }
    if (tabFocusCount > 0) {
      badges.push({
        key: 'tab_switch',
        label: 'Pindah Tab / Keluar Fokus Layar',
        count: tabFocusCount,
        tone: 'amber',
      });
    }
    for (const [desc, count] of customMap.entries()) {
      badges.push({
        key: `custom_${desc}`,
        label: desc,
        count,
        tone: 'orange',
      });
    }
    if (tabCount > 0 && tabFocusCount === 0) {
      badges.push({
        key: 'legacy_tab',
        label: 'Pindah Tab / Keluar Fokus Layar',
        count: tabCount,
        tone: 'amber',
      });
    }
    if (vCount > tabCount && awayCount === 0 && drowsyCount === 0) {
      badges.push({
        key: 'legacy_ai',
        label: 'Peringatan Kamera AI (Wajah / Orientasi)',
        count: Math.max(1, vCount - tabCount),
        tone: 'rose',
      });
    }
    if (badges.length > 0) return badges;
  }

  // Fallback otomatis untuk data hasil ujian lama yang hanya menyimpan angka agregat
  if (vCount <= 0 && tabCount <= 0) {
    return [
      {
        key: 'clean',
        label: 'Tidak Ada Pelanggaran',
        tone: 'emerald',
      },
    ];
  }

  const fallbackBadges: ViolationSummaryBadge[] = [];
  if (vCount > 0 && tabCount === 0) {
    fallbackBadges.push({
      key: 'legacy_ai_only',
      label: 'Peringatan Kamera AI (Wajah / Orientasi)',
      count: vCount,
      tone: 'rose',
    });
    fallbackBadges.push({
      key: 'legacy_ai_detail',
      label: 'Wajah Tidak Menghadap Layar / Menoleh',
      tone: 'amber',
    });
  } else if (tabCount > 0 && vCount > tabCount) {
    fallbackBadges.push({
      key: 'legacy_ai_cam',
      label: 'Peringatan Kamera AI (Wajah / Orientasi)',
      count: vCount - tabCount,
      tone: 'rose',
    });
    fallbackBadges.push({
      key: 'legacy_tab_focus',
      label: 'Keluar Fokus / Pindah Tab',
      count: tabCount,
      tone: 'amber',
    });
  } else if (tabCount > 0) {
    if (isAiExam && vCount > 0) {
      fallbackBadges.push({
        key: 'legacy_tab_focus',
        label: 'Keluar Fokus / Pindah Tab',
        count: tabCount,
        tone: 'amber',
      });
    } else {
      fallbackBadges.push({
        key: 'legacy_tab_only',
        label: 'Keluar Fokus / Pindah Tab',
        count: tabCount,
        tone: 'amber',
      });
    }
  }

  return fallbackBadges;
}

function buildChronologicalViolationEntries(
  res: ExamResult
): Array<{ timeLabel: string; description: string; badgeTone: 'rose' | 'amber' }> {
  const logs: ViolationLogEntry[] = Array.isArray(res.violationLogs) ? res.violationLogs : [];
  if (logs.length > 0) {
    return logs.map((item) => ({
      timeLabel: formatClockWib(item.timestamp),
      description:
        item.type === 'ai_drowsy'
          ? 'Mata terpejam / terindikasi mengantuk atau tertidur'
          : item.type === 'ai_away'
            ? 'Wajah tidak menghadap layar / menoleh dari kamera'
            : item.type === 'fullscreen_exit'
              ? 'Keluar dari mode layar penuh (fullscreen)'
              : item.type === 'window_resize'
                ? 'Pindah tab / jendela mengambang (split-screen)'
                : item.type === 'tab_switch'
                  ? 'Pindah tab / fokus layar ujian hilang'
                  : item.description,
      badgeTone: item.type === 'ai_away' || item.type === 'ai_drowsy' ? 'rose' : 'amber',
    }));
  }

  const vCount = Number(res.violations ?? 0);
  const tabCount = Number(res.tabSwitches ?? 0);
  const baseTs = Date.parse(res.submittedAt);
  const durationMs = Math.max(0, Number(res.durationSpentSeconds || 0) * 1000);
  const entries: Array<{ timeLabel: string; description: string; badgeTone: 'rose' | 'amber' }> = [];

  const totalEvents = Math.max(vCount, tabCount);
  const aiCount = tabCount === 0 ? vCount : Math.max(0, vCount - tabCount);

  if (aiCount > 0) {
    const maxItems = Math.min(aiCount, 8);
    for (let i = 0; i < maxItems; i++) {
      const approxTs = Number.isFinite(baseTs)
        ? new Date(
            baseTs - Math.max(15_000, Math.round(((maxItems - i) / (maxItems + 1)) * durationMs))
          ).toISOString()
        : res.submittedAt;
      entries.push({
        timeLabel: formatClockWib(approxTs),
        description:
          aiCount > maxItems && i === maxItems - 1
            ? `Wajah tidak menghadap layar / peringatan kamera AI (+${aiCount - maxItems + 1} kejadian tercatat)`
            : 'Wajah tidak menghadap layar / menoleh dari area kamera AI',
        badgeTone: 'rose',
      });
    }
  }

  if (tabCount > 0) {
    const maxTabItems = Math.min(tabCount, 8);
    for (let i = 0; i < maxTabItems; i++) {
      const approxTs = Number.isFinite(baseTs)
        ? new Date(
            baseTs - Math.max(10_000, Math.round(((maxTabItems - i) / (maxTabItems + 2)) * durationMs))
          ).toISOString()
        : res.submittedAt;
      entries.push({
        timeLabel: formatClockWib(approxTs),
        description:
          tabCount > maxTabItems && i === maxTabItems - 1
            ? `Pindah tab / fokus layar hilang (+${tabCount - maxTabItems + 1} kejadian tercatat)`
            : 'Pindah tab / keluar fokus layar ujian',
        badgeTone: 'amber',
      });
    }
  }

  if (entries.length === 0 && totalEvents > 0) {
    entries.push({
      timeLabel: formatClockWib(res.submittedAt),
      description: `Tercatat ${totalEvents}x peringatan proctoring selama sesi ujian`,
      badgeTone: 'rose',
    });
  }

  return entries;
}

export const AiCameraProctoringView: React.FC<AiCameraProctoringViewProps> = ({
  db,
  session,
  isStudentPreview = false,
  cloudConnected = false,
  activeStaff = [],
  currentStaffUserId,
  onUpdateExam,
  onPreviewExam,
  onOpenResults,
}) => {
  const hasAccess = canUseAiCameraProctoring(session, db.settings, isStudentPreview);
  const [mainTab, setMainTab] = useState<'live' | 'logs' | 'system_test'>('live');

  // Live Active Students & Face Monitoring state (Admin-only)
  const [serverSessions, setServerSessions] = useState<ActiveProctoringSession[]>([]);
  const [cloudSessions, setCloudSessions] = useState<ActiveProctoringSession[]>([]);
  const [streamConnected, setStreamConnected] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionFilter, setSessionFilter] = useState<'all' | 'in_exam' | 'camera'>('all');
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedMonitorStudentId, setSelectedMonitorStudentId] = useState<string | null>(null);
  const selectedMonitorStudentIdRef = useRef<string | null>(null);
  selectedMonitorStudentIdRef.current = selectedMonitorStudentId;
  const [liveBroadcastFrame, setLiveBroadcastFrame] = useState<{
    studentId: string;
    snapshotDataUrl: string;
    snapshotUpdatedAt: string;
    faceStatus?: ProctoringFaceStatus;
    cameraActive?: boolean;
  } | null>(null);
  const [zoomPhotoTarget, setZoomPhotoTarget] = useState<StudentPhotoPreviewTarget | null>(null);
  const [brokenAvatarUrls, setBrokenAvatarUrls] = useState<Record<string, boolean>>({});
  const [preselectedMessageStudentId, setPreselectedMessageStudentId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const faceSectionRef = useRef<HTMLElement | null>(null);
  const messagePanelRef = useRef<HTMLDivElement | null>(null);

  // Exam toggle & search state
  const [examSearch, setExamSearch] = useState('');
  const [updatingExamId, setUpdatingExamId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Global Proctoring Runtime Config dibaca langsung dari tabel app_settings Supabase
  const [runtimeConfig, setRuntimeConfig] = useState<GlobalProctoringRuntimeConfig>(() => {
    const breakList = Array.isArray(db.settings?.bathroomBreakStudents)
      ? db.settings.bathroomBreakStudents
      : [];
    const initialPermits: Record<string, string> = {};
    const nowIso = new Date().toISOString();
    for (const sid of breakList) {
      if (sid) initialPermits[sid] = nowIso;
    }
    return {
      masterAiCameraEnabled:
        typeof db.settings?.aiCameraMasterEnabled === 'boolean'
          ? db.settings.aiCameraMasterEnabled
          : true,
      sensitivityMode:
        db.settings?.aiSensitivityMode === 'strict' ||
        db.settings?.aiSensitivityMode === 'normal' ||
        db.settings?.aiSensitivityMode === 'relaxed'
          ? db.settings.aiSensitivityMode
          : 'normal',
      bathroomBreakStudents: breakList,
      bathroomPermits: initialPermits,
      updatedAt: db.settings?.lastSyncedAt || nowIso,
    };
  });
  const runtimeConfigRef = useRef<GlobalProctoringRuntimeConfig>(runtimeConfig);
  runtimeConfigRef.current = runtimeConfig;
  const [updatingGlobalConfig, setUpdatingGlobalConfig] = useState(false);

  const activeThresholds = useMemo(
    () => getProctoringThresholdsForMode(runtimeConfig.sensitivityMode),
    [runtimeConfig.sensitivityMode]
  );

  // Violation log filters (deteksi AI latar belakang selalu aktif pada semua ujian)
  const [selectedLogExamId, setSelectedLogExamId] = useState<string>('ALL');
  const [onlyViolators, setOnlyViolators] = useState(false);
  const [expandedLogIds, setExpandedLogIds] = useState<Record<string, boolean>>({});

  // Tambahan Waktu Darurat per Siswa (Extra Time)
  const [extraTimesByKey, setExtraTimesByKey] = useState<Record<string, number>>({});
  const [openExtraTimeMenuKey, setOpenExtraTimeMenuKey] = useState<string | null>(null);
  const [addingExtraTimeKey, setAddingExtraTimeKey] = useState<string | null>(null);

  const toggleExpandedLogRow = useCallback((rowId: string) => {
    setExpandedLogIds((prev) => ({
      ...prev,
      [rowId]: !prev[rowId],
    }));
  }, []);

  // Live Camera & MediaPipe FaceLandmarker Tester state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const loopIntervalRef = useRef<number | null>(null);
  const lastTimestampRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [testStatus, setTestStatus] = useState<'idle' | 'starting' | 'running' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<FormattedCameraError | null>(null);
  const [modelError, setModelError] = useState<FormattedCameraError | null>(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [detectorReady, setDetectorReady] = useState(false);
  const [usedFallbackConstraint, setUsedFallbackConstraint] = useState(false);

  const [faceState, setFaceState] = useState<'waiting' | 'facing' | 'away'>('waiting');
  const [eyeState, setEyeState] = useState<'waiting' | 'open' | 'closed'>('waiting');
  const [blinkScores, setBlinkScores] = useState<{ left: number; right: number }>({
    left: 0,
    right: 0,
  });
  const [awaySeconds, setAwaySeconds] = useState(0);
  const [sleepSeconds, setSleepSeconds] = useState(0);
  const [mediaPermission, setMediaPermission] = useState<MediaPermissionCheckResult | null>(null);
  const [checkingMediaPermission, setCheckingMediaPermission] = useState(false);

  const awayCounterRef = useRef(0);
  const sleepCounterRef = useRef(0);

  const checkProctoringPermissions = useCallback(async () => {
    if (!hasAccess) return;
    setCheckingMediaPermission(true);
    try {
      const res = await requestCameraAndMicPermissionWarmup();
      setMediaPermission(res);
    } finally {
      setCheckingMediaPermission(false);
    }
  }, [hasAccess]);

  useEffect(() => {
    if (!hasAccess) return;
    void checkProctoringPermissions();
  }, [hasAccess, checkProctoringPermissions]);

  const refreshActiveSessions = useCallback(
    async (showLoader = false) => {
      if (!hasAccess) return;
      if (showLoader) setLoadingSessions(true);
      try {
        const [serverRes, cloudRes, cloudCfg, extraTimeRows] = await Promise.all([
          api
            .getActiveProctoringSessions(session, isStudentPreview)
            .catch(() => ({ sessions: [], runtimeConfig: undefined })),
          supabaseDb.fetchActiveProctoringSessions(SESSION_STALE_MS).catch(() => []),
          supabaseDb.getProctoringRuntimeConfig().catch(() => null),
          supabaseDb.fetchExamExtraTimes().catch(() => []),
        ]);
        setServerSessions(Array.isArray(serverRes.sessions) ? serverRes.sessions : []);
        setCloudSessions(Array.isArray(cloudRes) ? cloudRes : []);
        if (Array.isArray(extraTimeRows)) {
          const nextMap: Record<string, number> = {};
          for (const rec of extraTimeRows) {
            if (rec.extraMinutes > 0) {
              nextMap[makeExtraTimeCompositeKey(rec.examId, rec.studentId)] = rec.extraMinutes;
            }
          }
          setExtraTimesByKey(nextMap);
        }
        // Selalu gunakan nilai dari pengaturan cloud sebagai sumber kebenaran utama
        if (cloudCfg) {
          setRuntimeConfig(cloudCfg);
          void api.updateProctoringRuntimeConfig({
            masterAiCameraEnabled: cloudCfg.masterAiCameraEnabled,
            sensitivityMode: cloudCfg.sensitivityMode,
            bathroomPermits: cloudCfg.bathroomPermits,
          });
        } else if (serverRes.runtimeConfig) {
          setRuntimeConfig(serverRes.runtimeConfig);
        }
        setNowTick(Date.now());
      } finally {
        if (showLoader) setLoadingSessions(false);
      }
    },
    [hasAccess, session, isStudentPreview]
  );

  useEffect(() => {
    if (!hasAccess) {
      setServerSessions([]);
      setCloudSessions([]);
      setStreamConnected(false);
      return;
    }

    void refreshActiveSessions(true);
    const unsubRuntimeCfg = supabaseDb.subscribeProctoringRuntimeConfig((cfg) => {
      setRuntimeConfig(cfg);
      setNowTick(Date.now());
    });
    const unsubExtraTimes = supabaseDb.subscribeExamExtraTimes({
      onChange: (record) => {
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

    const accountType = resolveAccountType(session);
    const streamUrl = `/api/proctoring/stream?role=${encodeURIComponent(
      session.role
    )}&accountType=${encodeURIComponent(accountType)}&preview=${
      isStudentPreview ? 'true' : 'false'
    }`;

    let es: EventSource | null = null;
    try {
      es = new EventSource(streamUrl);
      es.onopen = () => {
        setStreamConnected(true);
      };
      es.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as {
            sessions?: ActiveProctoringSession[];
          };
          if (Array.isArray(parsed.sessions)) {
            setServerSessions(parsed.sessions);
            setNowTick(Date.now());
          }
        } catch {
          // Ignore malformed SSE payload
        }
      };
      es.onerror = () => {
        setStreamConnected(false);
      };
    } catch {
      setStreamConnected(false);
    }

    const pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshActiveSessions(false);
    }, 15_000);

    const tickTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNowTick(Date.now());
    }, 1000);

    return () => {
      unsubRuntimeCfg();
      unsubExtraTimes();
      if (es) es.close();
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
    };
  }, [hasAccess, session, isStudentPreview, refreshActiveSessions]);

  const localPhotoOverrides = useMemo(() => readLocalStudentPhotoOverrides(), [db.students]);

  const studentPhotoMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of db.students) {
      const resolved =
        (s.photoUrl || '').trim() ||
        (localPhotoOverrides[s.id]?.photoUrl || '').trim() ||
        (s.nisn ? (localPhotoOverrides[s.nisn.trim()]?.photoUrl || '').trim() : '');
      if (resolved) {
        map.set(s.id, resolved);
        if (s.nisn?.trim()) map.set(`nisn:${s.nisn.trim()}`, resolved);
        if (s.name?.trim()) map.set(`name:${s.name.trim().toLowerCase()}`, resolved);
      }
    }
    return map;
  }, [db.students, localPhotoOverrides]);

  const getStudentInitials = (name?: string): string => {
    const parts = String(name ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return 'S';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  };

  const openStudentPhotoZoom = (info: {
    id: string;
    name: string;
    className?: string;
    nisn?: string;
    photoUrl: string;
  }) => {
    setZoomPhotoTarget({
      id: info.id,
      name: info.name,
      className: info.className && info.className !== '-' ? info.className : undefined,
      nisn: info.nisn && info.nisn !== '-' ? info.nisn : undefined,
      photoUrl: info.photoUrl,
    });
  };

  const activeSessions = useMemo(() => {
    const merged = mergeProctoringSessions(serverSessions, cloudSessions);
    return merged.map((item) => ({
      ...item,
      photoUrl:
        item.photoUrl ||
        studentPhotoMap.get(item.studentId) ||
        (item.studentNisn ? studentPhotoMap.get(`nisn:${item.studentNisn.trim()}`) : undefined) ||
        studentPhotoMap.get(`name:${item.studentName.trim().toLowerCase()}`),
    }));
  }, [serverSessions, cloudSessions, studentPhotoMap]);

  const inExamSessions = useMemo(
    () => activeSessions.filter((s) => s.activityStatus === 'in_exam'),
    [activeSessions]
  );

  const cameraActiveSessions = useMemo(
    () => activeSessions.filter((s) => s.cameraActive),
    [activeSessions]
  );

  const filteredActiveSessions = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return activeSessions.filter((s) => {
      if (sessionFilter === 'in_exam' && s.activityStatus !== 'in_exam') return false;
      if (sessionFilter === 'camera' && !s.cameraActive) return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.studentNisn.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        (s.examTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeSessions, sessionFilter, studentSearch]);

  const faceMonitoringSessions = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return inExamSessions.filter((s) => {
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.studentNisn.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        (s.examTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [inExamSessions, studentSearch]);

  const selectedMonitorSession = useMemo(
    () => activeSessions.find((s) => s.studentId === selectedMonitorStudentId) ?? null,
    [activeSessions, selectedMonitorStudentId]
  );

  // Berlangganan frame kamera live secara real-time HANYA selama 1 siswa sedang dipantau
  useEffect(() => {
    if (!hasAccess || !selectedMonitorStudentId) {
      setLiveBroadcastFrame(null);
      return;
    }

    const unsubLiveFrames = supabaseDb.subscribeLiveCameraFrames(
      selectedMonitorStudentId,
      (frame) => {
        setLiveBroadcastFrame(frame);
        setNowTick(Date.now());
      }
    );

    const fastPollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshActiveSessions(false);
    }, 12_000);

    return () => {
      unsubLiveFrames();
      window.clearInterval(fastPollTimer);
    };
  }, [hasAccess, refreshActiveSessions, selectedMonitorStudentId]);

  // Hentikan permintaan video live otomatis jika halaman Proctoring AI ditutup agar kuota 0 KB
  useEffect(() => {
    return () => {
      if (selectedMonitorStudentIdRef.current) {
        void api.setProctoringWatchStudent(null);
        void supabaseDb.setProctoringWatchTarget(null);
      }
    };
  }, []);

  const handleStartLiveCameraWatch = useCallback(
    (studentId: string, examId?: string) => {
      const cleanId = studentId.trim();
      if (!cleanId) return;
      if (selectedMonitorStudentIdRef.current !== cleanId) {
        setLiveBroadcastFrame(null);
      }
      setSelectedMonitorStudentId(cleanId);
      void api.setProctoringWatchStudent(cleanId);
      void supabaseDb.setProctoringWatchTarget(cleanId);

      // Pastikan kolom exams.video_live_enabled bernilai true untuk ujian siswa ini agar gambar langsung muncul
      const resolvedExamId =
        examId || activeSessions.find((s) => s.studentId === cleanId)?.examId;
      if (resolvedExamId) {
        const targetExam = db.exams.find((e) => e.id === resolvedExamId);
        if (targetExam && !targetExam.enableAiProctoring) {
          void onUpdateExam(targetExam.id, { enableAiProctoring: true }).catch(() => {});
        }
      }

      void refreshActiveSessions(false);
    },
    [activeSessions, db.exams, onUpdateExam, refreshActiveSessions]
  );

  const handleStopLiveCameraWatch = useCallback(() => {
    setSelectedMonitorStudentId(null);
    setLiveBroadcastFrame(null);
    void api.setProctoringWatchStudent(null);
    void supabaseDb.setProctoringWatchTarget(null);
  }, []);

  const handleToggleMasterAiCamera = useCallback(
    async (nextEnabled: boolean) => {
      setUpdatingGlobalConfig(true);
      setStatusNotice(null);
      const optimistic: GlobalProctoringRuntimeConfig = {
        ...runtimeConfigRef.current,
        masterAiCameraEnabled: nextEnabled,
        updatedAt: new Date().toISOString(),
      };
      setRuntimeConfig(optimistic);
      if (!nextEnabled) {
        handleStopLiveCameraWatch();
      }
      try {
        const [cloudCfg, srvRes] = await Promise.all([
          supabaseDb.updateProctoringRuntimeConfig({ masterAiCameraEnabled: nextEnabled }),
          api.updateProctoringRuntimeConfig({ masterAiCameraEnabled: nextEnabled }),
        ]);
        setRuntimeConfig(cloudCfg ?? srvRes?.runtimeConfig ?? optimistic);
        setStatusNotice({
          type: 'success',
          message: nextEnabled
            ? 'Saklar Master Kamera Deteksi AI Siswa diaktifkan (ON) — Kamera deteksi AI otomatis berjalan di seluruh perangkat siswa.'
            : 'Saklar Master Kamera Deteksi AI Siswa dimatikan (OFF) — Kamera deteksi AI di semua perangkat siswa dihentikan untuk menghemat baterai tablet.',
        });
      } finally {
        setUpdatingGlobalConfig(false);
      }
    },
    [handleStopLiveCameraWatch]
  );

  const handleChangeSensitivityMode = useCallback(
    async (nextMode: AiProctoringSensitivityMode) => {
      if (runtimeConfigRef.current.sensitivityMode === nextMode) return;
      setUpdatingGlobalConfig(true);
      setStatusNotice(null);
      const modeInfo = getProctoringThresholdsForMode(nextMode);
      const optimistic: GlobalProctoringRuntimeConfig = {
        ...runtimeConfigRef.current,
        sensitivityMode: nextMode,
        updatedAt: new Date().toISOString(),
      };
      setRuntimeConfig(optimistic);
      try {
        const [cloudCfg, srvRes] = await Promise.all([
          supabaseDb.updateProctoringRuntimeConfig({ sensitivityMode: nextMode }),
          api.updateProctoringRuntimeConfig({ sensitivityMode: nextMode }),
        ]);
        setRuntimeConfig(cloudCfg ?? srvRes?.runtimeConfig ?? optimistic);
        setStatusNotice({
          type: 'success',
          message: `Mode Sensitivitas AI diubah ke "${modeInfo.label}" (Menoleh: ${modeInfo.awayThresholdSeconds} detik · Mata terpejam/mengantuk: ${modeInfo.sleepThresholdSeconds} detik) dan tersinkron ke seluruh perangkat siswa.`,
        });
      } finally {
        setUpdatingGlobalConfig(false);
      }
    },
    []
  );

  const handleToggleBathroomPermit = useCallback(
    async (studentId: string, studentName: string, granted: boolean) => {
      const cleanId = studentId.trim();
      if (!cleanId) return;
      const startedAt = granted ? new Date().toISOString() : undefined;
      const nextPermits = { ...runtimeConfigRef.current.bathroomPermits };
      if (granted && startedAt) {
        nextPermits[cleanId] = startedAt;
      } else {
        delete nextPermits[cleanId];
      }
      const optimistic: GlobalProctoringRuntimeConfig = {
        ...runtimeConfigRef.current,
        bathroomBreakStudents: Object.keys(nextPermits),
        bathroomPermits: nextPermits,
        updatedAt: new Date().toISOString(),
      };
      setRuntimeConfig(optimistic);
      setNowTick(Date.now());

      const [cloudCfg, srvRes] = await Promise.all([
        supabaseDb.updateProctoringRuntimeConfig({
          bathroomPermit: { studentId: cleanId, granted, startedAt },
        }),
        api.updateProctoringRuntimeConfig({
          bathroomPermit: { studentId: cleanId, granted, startedAt },
        }),
      ]);
      setRuntimeConfig(cloudCfg ?? srvRes?.runtimeConfig ?? optimistic);
      setStatusNotice({
        type: 'success',
        message: granted
          ? `Izin Kamar Mandi diaktifkan untuk ${studentName} — Deteksi pelanggaran wajah AI dijeda sementara.`
          : `Izin Kamar Mandi selesai untuk ${studentName} — Pemantauan deteksi AI dilanjutkan kembali.`,
      });
    },
    []
  );

  const resolveCanonicalExtraTimeIds = useCallback(
    (examId: string, studentId: string, studentName?: string, studentNisn?: string) => {
      const cleanExamId = examId.trim();
      const cleanStudentId = studentId.trim();
      const cleanNisn = String(studentNisn ?? '').trim();
      const strippedNisn = cleanNisn.replace(/\D+/g, '').replace(/^0+/, '');
      const cleanName = String(studentName ?? '').trim().toLowerCase();

      const matchedStudent =
        db.students.find((s) => s.id === cleanStudentId) ??
        (cleanNisn
          ? db.students.find((s) => {
              const sNisn = s.nisn.trim();
              if (!sNisn) return false;
              if (sNisn === cleanNisn) return true;
              const sStripped = sNisn.replace(/\D+/g, '').replace(/^0+/, '');
              return Boolean(strippedNisn && sStripped && sStripped === strippedNisn);
            })
          : undefined) ??
        (cleanName
          ? db.students.find((s) => s.name.trim().toLowerCase() === cleanName)
          : undefined);

      const matchedExam = db.exams.find((e) => e.id === cleanExamId);

      return {
        canonicalExamId: matchedExam?.id ?? cleanExamId,
        canonicalStudentId: matchedStudent?.id ?? cleanStudentId,
      };
    },
    [db.exams, db.students]
  );

  const handleAddStudentExtraTime = useCallback(
    async (
      examId: string,
      studentId: string,
      studentName: string,
      addMinutes: number,
      studentNisn?: string
    ) => {
      const cleanExamId = examId.trim();
      const cleanStudentId = studentId.trim();
      if (!cleanExamId || !cleanStudentId) return;
      const { canonicalExamId, canonicalStudentId } = resolveCanonicalExtraTimeIds(
        cleanExamId,
        cleanStudentId,
        studentName,
        studentNisn
      );
      const rawCompositeKey = makeExtraTimeCompositeKey(cleanExamId, cleanStudentId);
      const canonicalCompositeKey = makeExtraTimeCompositeKey(canonicalExamId, canonicalStudentId);
      setAddingExtraTimeKey(rawCompositeKey);
      try {
        const res = await supabaseDb.addStudentExtraTime(
          canonicalExamId,
          canonicalStudentId,
          addMinutes
        );
        setExtraTimesByKey((prev) => ({
          ...prev,
          [rawCompositeKey]: res.extraMinutes,
          [canonicalCompositeKey]: res.extraMinutes,
        }));
        setOpenExtraTimeMenuKey(null);
        setStatusNotice({
          type: 'success',
          message: `Tambahan waktu +${addMinutes} menit diberikan kepada ${studentName} (Total tambahan: +${res.extraMinutes} menit).`,
        });
      } catch (err) {
        setStatusNotice({
          type: 'error',
          message:
            err instanceof Error
              ? err.message
              : `Gagal menambahkan waktu untuk ${studentName}. Silakan coba lagi.`,
        });
      } finally {
        setAddingExtraTimeKey(null);
      }
    },
    [resolveCanonicalExtraTimeIds]
  );

  // Keep on-demand local server watch lease alive while Admin has 1 student's live camera open
  useEffect(() => {
    if (!selectedMonitorStudentId) return;
    const keepWatchTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void api.setProctoringWatchStudent(selectedMonitorStudentId);
    }, 45_000);
    return () => {
      window.clearInterval(keepWatchTimer);
    };
  }, [selectedMonitorStudentId]);

  useEffect(() => {
    if (mainTab !== 'live' && selectedMonitorStudentId) {
      handleStopLiveCameraWatch();
    }
  }, [handleStopLiveCameraWatch, mainTab, selectedMonitorStudentId]);

  const playTestBeep = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } catch {
      // Ignore audio errors
    }
  }, []);

  const stopCameraTest = useCallback(() => {
    if (loopIntervalRef.current !== null) {
      window.clearInterval(loopIntervalRef.current);
      loopIntervalRef.current = null;
    }
    if (landmarkerRef.current) {
      try {
        landmarkerRef.current.close();
      } catch {
        // Ignore close errors
      }
      landmarkerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    awayCounterRef.current = 0;
    sleepCounterRef.current = 0;
    setAwaySeconds(0);
    setSleepSeconds(0);
    setFaceState('waiting');
    setEyeState('waiting');
    setBlinkScores({ left: 0, right: 0 });
    setDetectorReady(false);
    setModelLoading(false);
    setModelError(null);
    setCameraError(null);
    setUsedFallbackConstraint(false);
    setTestStatus('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopCameraTest();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopCameraTest]);

  useEffect(() => {
    if (testStatus === 'running' && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      videoRef.current.play().catch(() => {});
    }
  }, [testStatus]);

  const startDetectionLoop = useCallback(() => {
    if (loopIntervalRef.current !== null) {
      window.clearInterval(loopIntervalRef.current);
      loopIntervalRef.current = null;
    }

    loopIntervalRef.current = window.setInterval(() => {
      const video = videoRef.current;
      const lm = landmarkerRef.current;
      if (!video || !lm) return;
      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;

      const nowMs = Math.max(performance.now(), lastTimestampRef.current + 1);
      lastTimestampRef.current = nowMs;

      let result;
      try {
        result = lm.detectForVideo(video, nowMs);
      } catch {
        return;
      }

      const activeMode = runtimeConfigRef.current.sensitivityMode;
      const thresholds = getProctoringThresholdsForMode(activeMode);
      const evaluation = evaluateFaceAndEyeStateFromLandmarks(result, activeMode, {
        width: video.videoWidth,
        height: video.videoHeight,
      });
      const { isLookingAway, isEyesClosed, effectiveBlinkLeft, effectiveBlinkRight } = evaluation;

      setBlinkScores({ left: effectiveBlinkLeft, right: effectiveBlinkRight });
      setFaceState(isLookingAway ? 'away' : 'facing');
      setEyeState(isLookingAway && !isEyesClosed ? 'waiting' : isEyesClosed ? 'closed' : 'open');

      const prevAway = awayCounterRef.current;
      const prevSleep = sleepCounterRef.current;

      if (isEyesClosed && !isLookingAway) {
        sleepCounterRef.current = Number((sleepCounterRef.current + 0.5).toFixed(2));
        awayCounterRef.current = 0;
      } else if (isLookingAway) {
        awayCounterRef.current = Number((awayCounterRef.current + 0.5).toFixed(2));
        sleepCounterRef.current = 0;
      } else {
        awayCounterRef.current = 0;
        sleepCounterRef.current = 0;
      }

      setAwaySeconds(awayCounterRef.current);
      setSleepSeconds(sleepCounterRef.current);

      const awayJustCrossed =
        prevAway < thresholds.awayThresholdSeconds &&
        awayCounterRef.current >= thresholds.awayThresholdSeconds;
      const sleepJustCrossed =
        prevSleep < thresholds.sleepThresholdSeconds &&
        sleepCounterRef.current >= thresholds.sleepThresholdSeconds;

      if (awayJustCrossed || sleepJustCrossed) {
        playTestBeep();
      }
    }, 500);
  }, [playTestBeep]);

  const initFaceLandmarker = useCallback(async () => {
    if (!streamRef.current) return;
    setModelError(null);
    setModelLoading(true);
    setDetectorReady(false);

    if (landmarkerRef.current) {
      try {
        landmarkerRef.current.close();
      } catch {
        // Ignore close errors
      }
      landmarkerRef.current = null;
    }

    try {
      const { landmarker } = await createFaceLandmarkerSafe();
      if (!streamRef.current) {
        landmarker.close();
        return;
      }
      landmarkerRef.current = landmarker;
      setDetectorReady(true);
      startDetectionLoop();
    } catch (err) {
      console.warn('[Proctoring AI Test] MediaPipe initialization error:', err);
      setModelError(formatMediaPipeError(err));
      setDetectorReady(false);
    } finally {
      setModelLoading(false);
    }
  }, [startDetectionLoop]);

  const startCameraTest = async () => {
    stopCameraTest();
    setTestStatus('starting');
    setCameraError(null);
    setModelError(null);

    let stream: MediaStream;
    let usedFallback = false;
    try {
      const res = await requestFrontCameraStream({
        idealWidth: 480,
        idealHeight: 360,
        includeAudio: true,
      });
      stream = res.stream;
      usedFallback = res.usedFallback;
      setMediaPermission({
        status: res.audioGranted ? 'granted' : 'partial',
        cameraGranted: true,
        micGranted: res.audioGranted,
      });
    } catch (err) {
      console.warn('[Proctoring AI Test] getUserMedia error:', err);
      setTestStatus('error');
      const formatted = formatGetUserMediaError(err, 'camera_mic');
      setCameraError(formatted);
      setMediaPermission({
        status: 'denied',
        cameraGranted: false,
        micGranted: false,
        error: formatted,
      });
      return;
    }

    streamRef.current = stream;
    setUsedFallbackConstraint(usedFallback);

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => {
        if (streamRef.current === stream) {
          stopCameraTest();
          setTestStatus('error');
          setCameraError({
            code: 'TrackEnded',
            title: 'Aliran Kamera Terputus',
            message:
              'Kamera terputus atau izin kamera dicabut saat pengujian berlangsung. Klik Mulai Uji Proctoring AI untuk mencoba lagi.',
            technicalDetail: '[TrackEnded] Video track berakhir secara tak terduga.',
          });
        }
      };
    }

    setTestStatus('running');
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});
    }

    await initFaceLandmarker();
  };

  const handleToggleExamAiCamera = async (exam: Exam) => {
    const nextValue = !exam.enableAiProctoring;
    setUpdatingExamId(exam.id);
    setStatusNotice(null);
    try {
      await onUpdateExam(exam.id, { enableAiProctoring: nextValue });

      if (!nextValue) {
        // Jika Video Live dimatikan untuk ujian yang sedang dipantau, hentikan segera (0 KB)
        if (selectedMonitorSession?.examId === exam.id) {
          handleStopLiveCameraWatch();
        }
      } else {
        // Jika Video Live dinyalakan dan sudah ada siswa pada ujian ini yang dipilih, kirim ulang target watch
        if (selectedMonitorSession?.examId === exam.id) {
          void api.setProctoringWatchStudent(selectedMonitorSession.studentId);
          void supabaseDb.setProctoringWatchTarget(selectedMonitorSession.studentId);
        } else if (
          !selectedMonitorStudentIdRef.current &&
          runtimeConfigRef.current.masterAiCameraEnabled
        ) {
          // Jika belum ada siswa dipilih namun ada peserta aktif pada ujian ini, langsung tampilkan preview 1 peserta pertama
          const firstActiveInExam = inExamSessions.find((s) => s.examId === exam.id);
          if (firstActiveInExam) {
            handleStartLiveCameraWatch(firstActiveInExam.studentId, exam.id);
          }
        }
      }

      setStatusNotice({
        type: 'success',
        message: nextValue
          ? `Video Live ON diaktifkan untuk "${exam.title}" (tersimpan ke server cloud).`
          : `Video Live OFF untuk "${exam.title}" — Siaran kamera dihentikan (0 KB), deteksi AI latar belakang tetap aktif.`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal memperbarui pengaturan Video Live Proctoring AI ujian.',
      });
    } finally {
      setUpdatingExamId(null);
    }
  };

  const aiEnabledExams = useMemo(
    () => db.exams.filter((e) => Boolean(e.enableAiProctoring)),
    [db.exams]
  );

  const aiEnabledExamIds = useMemo(
    () => new Set(aiEnabledExams.map((e) => e.id)),
    [aiEnabledExams]
  );

  const filteredExams = useMemo(() => {
    const q = examSearch.trim().toLowerCase();
    if (!q) return db.exams;
    return db.exams.filter(
      (ex) =>
        ex.title.toLowerCase().includes(q) ||
        ex.subject.toLowerCase().includes(q)
    );
  }, [db.exams, examSearch]);

  const totalViolations = useMemo(
    () => db.results.reduce((sum, r) => sum + (r.violations ?? 0), 0),
    [db.results]
  );

  const studentByIdMap = useMemo(
    () => new Map(db.students.map((s) => [s.id, s])),
    [db.students]
  );

  const studentByNisnMap = useMemo(
    () =>
      new Map(
        db.students
          .filter((s) => Boolean(s.nisn && s.nisn.trim()))
          .map((s) => [s.nisn.trim(), s])
      ),
    [db.students]
  );

  const studentByNameMap = useMemo(
    () =>
      new Map(
        db.students
          .filter((s) => Boolean(s.name && s.name.trim()))
          .map((s) => [s.name.trim().toLowerCase(), s])
      ),
    [db.students]
  );

  const examByIdMap = useMemo(
    () => new Map(db.exams.map((ex) => [ex.id, ex])),
    [db.exams]
  );

  const enrichedResultsWithLiveSessions = useMemo(() => {
    const liveByKey = new Map<string, ActiveProctoringSession>();
    for (const s of activeSessions) {
      if (s.examId && s.studentId) {
        liveByKey.set(`${s.examId}__${s.studentId}`, s);
      }
    }

    const mapped = db.results.map((res) => {
      const live = liveByKey.get(`${res.examId}__${res.studentId}`);
      if (!live) return res;
      const mergedLogs =
        res.violationLogs && res.violationLogs.length > 0
          ? res.violationLogs
          : live.violationLogs;
      return {
        ...res,
        violations: Math.max(res.violations ?? 0, live.violations ?? 0),
        tabSwitches: Math.max(res.tabSwitches ?? 0, live.tabSwitches ?? 0),
        violationLogs: mergedLogs,
      };
    });

    // Tambahkan juga sesi ujian aktif yang sedang berlangsung jika belum masuk ke db.results
    const existingKeys = new Set(db.results.map((r) => `${r.examId}__${r.studentId}`));
    for (const s of activeSessions) {
      if (
        s.activityStatus === 'in_exam' &&
        s.examId &&
        !existingKeys.has(`${s.examId}__${s.studentId}`)
      ) {
        mapped.unshift({
          id: s.sessionId || `live-${s.examId}-${s.studentId}`,
          examId: s.examId,
          examTitle: s.examTitle || examByIdMap.get(s.examId)?.title || 'Ujian Berlangsung',
          subject: s.subject || examByIdMap.get(s.examId)?.subject || '-',
          studentId: s.studentId,
          studentName: s.studentName,
          studentNisn: s.studentNisn,
          className: s.className,
          answers: {},
          essayScores: {},
          score: 0,
          correctCount: 0,
          totalQuestions: s.totalQuestions || 0,
          passed: false,
          tabSwitches: s.tabSwitches ?? 0,
          violations: s.violations ?? 0,
          violationLogs: s.violationLogs,
          durationSpentSeconds: s.durationSpentSeconds ?? 0,
          needsManualGrading: false,
          submittedAt: s.lastActiveAt,
        });
      }
    }

    return mapped;
  }, [db.results, activeSessions, examByIdMap]);

  const filteredViolationResults = useMemo(() => {
    return enrichedResultsWithLiveSessions.filter((res) => {
      const totalV = (res.violations ?? 0) + (res.tabSwitches ?? 0) + (res.violationLogs?.length ?? 0);
      if (selectedLogExamId === 'ALL_AI') {
        if (!aiEnabledExamIds.has(res.examId) && totalV === 0) {
          return false;
        }
      } else if (selectedLogExamId !== 'ALL') {
        if (res.examId !== selectedLogExamId) return false;
      }
      if (onlyViolators && totalV === 0) return false;
      return true;
    });
  }, [enrichedResultsWithLiveSessions, selectedLogExamId, aiEnabledExamIds, onlyViolators]);

  if (!hasAccess) {
    return (
      <div className="cbt-surface rounded-2xl p-8 max-w-2xl mx-auto text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-pink-50 border border-pink-200 text-pink-600 flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>
        <div className="space-y-1.5">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-pink-100 text-pink-800 text-[11px] font-bold uppercase tracking-wide">
            Khusus Admin
          </span>
          <h2 className="text-lg font-bold text-slate-900 font-display">
            Akses Proctoring AI Dibatasi
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-md mx-auto">
            {AI_CAMERA_ACCESS_DENIED_MESSAGE}
          </p>
        </div>
      </div>
    );
  }

  const isTestAlert =
    awaySeconds >= activeThresholds.awayThresholdSeconds ||
    sleepSeconds >= activeThresholds.sleepThresholdSeconds;

  return (
    <div className="space-y-4">
      {/* Compact Header Surface + Online Staff Presence */}
      <div className="cbt-surface rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 font-display">
                Proctoring AI
              </h2>
              <span className="text-xs text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-semibold text-pink-700">Khusus Admin</span>
              <span className="text-xs text-slate-400" aria-hidden="true">
                ·
              </span>
              <span
                className={`text-xs font-semibold inline-flex items-center gap-1.5 ${
                  streamConnected ? 'text-emerald-700' : 'text-sky-700'
                }`}
              >
                <Radio className={`w-3.5 h-3.5 ${streamConnected ? 'animate-pulse' : ''}`} />
                <span>{streamConnected ? 'Pantauan Live Aktif' : 'Sinkronisasi Berkala'}</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Awasi peserta ujian real-time, pantauan kamera wajah, pengaturan Proctoring AI per
              ujian, serta log pelanggaran dalam satu layar ringkas.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshActiveSessions(true)}
            disabled={loadingSessions}
            className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingSessions ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>

        {/* Real-Time Online Admin & Guru Presence Strip */}
        <ActiveStaffPresencePanel
          staff={activeStaff}
          currentUserId={currentStaffUserId}
          variant="embedded"
        />
      </div>

      {/* 4 Primary KPI Stat Cards in Clean 1-Row 4-Column Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 tabular-nums">
        <div className="cbt-surface rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Siswa Online</div>
            <div className="text-xl font-extrabold text-sky-900 font-display mt-0.5">
              {activeSessions.length}{' '}
              <span className="text-xs font-semibold text-sky-700">Aktif</span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200/80 text-sky-600 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
        </div>

        <div className="cbt-surface rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Sedang Ujian</div>
            <div className="text-xl font-extrabold text-pink-900 font-display mt-0.5">
              {inExamSessions.length}{' '}
              <span className="text-xs font-semibold text-pink-700">Peserta</span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-pink-50 border border-pink-200/80 text-pink-600 flex items-center justify-center shrink-0">
            <Monitor className="w-4 h-4" />
          </div>
        </div>

        <div className="cbt-surface rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Ujian Proctoring AI</div>
            <div className="text-xl font-extrabold text-emerald-900 font-display mt-0.5">
              {aiEnabledExams.length}{' '}
              <span className="text-xs font-semibold text-slate-400">/ {db.exams.length}</span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-600 flex items-center justify-center shrink-0">
            <Camera className="w-4 h-4" />
          </div>
        </div>

        <div className="cbt-surface rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Total Pelanggaran</div>
            <div className="text-xl font-extrabold text-rose-900 font-display mt-0.5">
              {totalViolations}x
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200/80 text-rose-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Main 3-Tab Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Navigasi Proctoring AI"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'live'}
            onClick={() => setMainTab('live')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
              mainTab === 'live'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Video className="w-3.5 h-3.5 text-pink-600" />
            <span>Pantauan Live &amp; Pengaturan</span>
            {inExamSessions.length > 0 && (
              <span className="text-[11px] font-bold text-pink-700 tabular-nums">
                ({inExamSessions.length})
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'logs'}
            onClick={() => setMainTab('logs')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
              mainTab === 'logs'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
            <span>Log Pelanggaran</span>
            {totalViolations > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-bold tabular-nums">
                {totalViolations}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'system_test'}
            onClick={() => setMainTab('system_test')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
              mainTab === 'system_test'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Camera className="w-3.5 h-3.5 text-sky-600" />
            <span>Uji Sistem</span>
            {mediaPermission &&
              (mediaPermission.status === 'denied' || mediaPermission.status === 'partial') && (
                <span
                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                  title="Izin kamera/mikrofon perlu diperiksa"
                />
              )}
          </button>
        </div>

        <div className="text-[11px] text-slate-500 hidden sm:block">
          {mainTab === 'live'
            ? 'Auto-refresh sesi siswa setiap 8 detik secara real-time'
            : mainTab === 'logs'
              ? 'Riwayat & rincian pelanggaran Proctoring AI (tampilan lebar penuh)'
              : 'Pemeriksaan izin kamera/mikrofon & uji deteksi wajah lokal'}
        </div>
      </div>

      {statusNotice && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 border ${
            statusNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{statusNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-[11px] underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* TAB 1: PANTAUAN LIVE & PENGATURAN */}
      {mainTab === 'live' && (
        <div className="space-y-5">
          {/* Panel Kontrol Global Pengawas: Saklar Master Kamera Deteksi AI Siswa & Mode Sensitivitas AI */}
          <section className="cbt-surface rounded-2xl p-4 sm:p-5 border border-pink-200/80 bg-gradient-to-r from-white via-pink-50/30 to-sky-50/30 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>Kontrol Global Pengawas — Deteksi Kamera AI &amp; Sensitivitas</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      runtimeConfig.masterAiCameraEnabled
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    {runtimeConfig.masterAiCameraEnabled
                      ? `Aktif Global · Mode ${activeThresholds.label}`
                      : 'Kamera AI Siswa OFF (Hemat Baterai)'}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tersinkron real-time ke seluruh perangkat tablet/laptop siswa yang sedang mengerjakan ujian.
                </p>
              </div>
              {updatingGlobalConfig && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-pink-700 bg-pink-50 border border-pink-200 px-2.5 py-1 rounded-lg">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>Menyinkronkan ke perangkat siswa...</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
              {/* 1. Saklar Master Kamera Deteksi AI Siswa (ON / OFF) */}
              <div
                className={`lg:col-span-5 rounded-xl border p-3.5 flex items-center justify-between gap-3 transition-colors ${
                  runtimeConfig.masterAiCameraEnabled
                    ? 'bg-emerald-50/60 border-emerald-200'
                    : 'bg-slate-100/80 border-slate-200'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Power
                      className={`w-3.5 h-3.5 shrink-0 ${
                        runtimeConfig.masterAiCameraEnabled ? 'text-emerald-600' : 'text-slate-500'
                      }`}
                    />
                    <span>Kamera Deteksi AI Siswa (ON / OFF)</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {runtimeConfig.masterAiCameraEnabled
                      ? 'Deteksi AI otomatis sedang berjalan di perangkat siswa.'
                      : 'Kamera deteksi AI di semua perangkat siswa dimatikan sepenuhnya (hemat baterai tablet).'}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={runtimeConfig.masterAiCameraEnabled}
                  disabled={updatingGlobalConfig}
                  onClick={() =>
                    handleToggleMasterAiCamera(!runtimeConfig.masterAiCameraEnabled)
                  }
                  className={`px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all shadow-xs disabled:opacity-60 ${
                    runtimeConfig.masterAiCameraEnabled
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-800 hover:bg-slate-900 text-white'
                  }`}
                >
                  {runtimeConfig.masterAiCameraEnabled ? (
                    <>
                      <Camera className="w-3.5 h-3.5" />
                      <span>ON (Aktif)</span>
                    </>
                  ) : (
                    <>
                      <CameraOff className="w-3.5 h-3.5" />
                      <span>OFF (Mati)</span>
                    </>
                  )}
                </button>
              </div>

              {/* 2. Mode Tingkat Sensitivitas AI (Ketat | Normal | Longgar) */}
              <div className="lg:col-span-7 rounded-xl border border-slate-200/90 bg-white p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                    <span>Mode Tingkat Sensitivitas AI</span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                    Aktif: Menoleh {activeThresholds.awayThresholdSeconds} dtk · Mata Terpejam{' '}
                    {activeThresholds.sleepThresholdSeconds} dtk
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        mode: 'strict' as AiProctoringSensitivityMode,
                        title: 'Ketat',
                        desc: 'Menoleh 3 dtk · Pejam 4 dtk',
                      },
                      {
                        mode: 'normal' as AiProctoringSensitivityMode,
                        title: 'Normal (Default)',
                        desc: 'Menoleh 5 dtk · Pejam 4.5 dtk',
                      },
                      {
                        mode: 'relaxed' as AiProctoringSensitivityMode,
                        title: 'Longgar',
                        desc: 'Menoleh 10 dtk · Pejam 5 dtk',
                      },
                    ] as const
                  ).map((opt) => {
                    const isSelected = runtimeConfig.sensitivityMode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        disabled={updatingGlobalConfig}
                        onClick={() => handleChangeSensitivityMode(opt.mode)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer disabled:opacity-60 ${
                          isSelected
                            ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white border-transparent shadow-xs'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                        }`}
                      >
                        <div className="text-xs font-extrabold flex items-center justify-between gap-1">
                          <span>{opt.title}</span>
                          {isSelected && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                        <div
                          className={`text-[10px] mt-0.5 tabular-nums ${
                            isSelected ? 'text-white/90 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Compact Strip: Saklar Streaming Video Live Wajah Siswa per Ujian (On-Demand) */}
          <section className="cbt-surface rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                  <Video className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Saklar Streaming Video Live Wajah per Ujian (On-Demand)</span>
                  <span className="text-xs font-medium text-slate-400 tabular-nums">
                    ({aiEnabledExams.length}/{db.exams.length} video live diizinkan)
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Saklar ini khusus mengontrol tampilan <strong>streaming video live wajah siswa</strong>{' '}
                  di layar pengawas. Saat dimatikan, streaming video terputus total (hemat bandwidth &amp;
                  CPU), sedangkan <strong>Deteksi AI lokal di perangkat siswa tetap aktif otomatis</strong>{' '}
                  mengirim log pelanggaran ke server pengawas.
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="Cari ujian / mapel..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs focus:outline-none focus:border-pink-400"
                />
              </div>
            </div>

            {filteredExams.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                Belum ada jadwal ujian yang cocok dengan pencarian.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[210px] overflow-y-auto pr-1">
                {filteredExams.map((ex) => {
                  const enabled = Boolean(ex.enableAiProctoring);
                  const isUpdating = updatingExamId === ex.id;
                  return (
                    <div
                      key={ex.id}
                      className={`rounded-xl border px-3 py-2.5 transition-colors flex items-center justify-between gap-2.5 ${
                        enabled
                          ? 'bg-emerald-50/50 border-emerald-200/90'
                          : 'bg-white border-slate-200/80'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 truncate" title={ex.title}>
                          {ex.title}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {ex.subject} · {ex.questionIds.length} Soal · AI Lokal Aktif Otomatis
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={ex.questionIds.length === 0}
                          onClick={() => onPreviewExam(ex)}
                          title="Simulasikan ujian sebagai siswa"
                          className="p-1.5 rounded-lg bg-white hover:bg-sky-50 border border-slate-200 text-slate-600 hover:text-sky-700 disabled:opacity-40 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          disabled={isUpdating}
                          onClick={() => handleToggleExamAiCamera(ex)}
                          title={
                            enabled
                              ? 'Streaming Video Live Wajah Aktif (Klik untuk putuskan streaming video; Deteksi AI lokal tetap aktif)'
                              : 'Streaming Video Live Wajah Mati (Deteksi AI lokal tetap aktif di latar belakang)'
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60 ${
                            enabled
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                          }`}
                        >
                          {isUpdating ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : enabled ? (
                            <Video className="w-3 h-3" />
                          ) : (
                            <CameraOff className="w-3 h-3" />
                          )}
                          <span>{enabled ? 'Video Live ON' : 'Video Live OFF'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Panel Kirim Pesan Pengawas Real-Time ke Top Bar Ujian Siswa */}
          <div ref={messagePanelRef}>
            <LiveExamMessagePanel
              session={session}
              students={db.students}
              activeSessions={activeSessions}
              preselectedStudentId={preselectedMessageStudentId}
              onConsumePreselected={() => setPreselectedMessageStudentId(null)}
              variant="proctoring"
            />
          </div>

          {/* 2-Column Live Monitoring Grid: Left = On-Demand Face Monitoring, Right = Active Students Table */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left Column: Pantauan Wajah Siswa (Deteksi AI Latar Belakang + Video Live On-Demand) */}
            <section ref={faceSectionRef} className="xl:col-span-6 cbt-surface rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                    <Camera className="w-4 h-4 text-sky-600 shrink-0" />
                    <span>Pantauan Peserta Ujian (AI Otomatis &amp; Video On-Demand)</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {faceMonitoringSessions.length} peserta sedang ujian · Deteksi AI aktif otomatis
                    di latar belakang · Streaming video live hanya aktif saat dinyalakan (maks. 1
                    siswa)
                  </p>
                </div>
                {selectedMonitorSession && (
                  <button
                    type="button"
                    onClick={handleStopLiveCameraWatch}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                  >
                    <CameraOff className="w-3.5 h-3.5" />
                    <span>Tutup Kamera</span>
                  </button>
                )}
              </div>

              {/* Active On-Demand Live Camera Panel (Only 1 Selected Student) */}
              {selectedMonitorSession && (() => {
                const activeBroadcastFrame =
                  liveBroadcastFrame &&
                  liveBroadcastFrame.studentId === selectedMonitorSession.studentId
                    ? liveBroadcastFrame
                    : null;
                const liveSnapshotSrc =
                  activeBroadcastFrame?.snapshotDataUrl ||
                  selectedMonitorSession.snapshotDataUrl ||
                  undefined;
                const liveSnapshotUpdatedAt =
                  activeBroadcastFrame?.snapshotUpdatedAt ||
                  selectedMonitorSession.snapshotUpdatedAt;
                const effectiveLiveFaceStatus =
                  activeBroadcastFrame?.faceStatus || selectedMonitorSession.faceStatus;
                const effectiveLiveCameraActive = Boolean(
                  activeBroadcastFrame?.cameraActive ||
                    selectedMonitorSession.cameraActive ||
                    liveSnapshotSrc
                );
                const liveFaceBadge = getFaceBadgeInfo(
                  effectiveLiveFaceStatus,
                  effectiveLiveCameraActive
                );

                return (
                  <div className="rounded-2xl border-2 border-pink-400 bg-slate-950 text-white overflow-hidden shadow-md">
                    <div className="px-3.5 py-2.5 bg-gradient-to-r from-pink-600 via-fuchsia-600 to-sky-600 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-white animate-ping shrink-0" />
                        <span className="text-xs font-extrabold truncate">
                          VIDEO LIVE ON-DEMAND: {selectedMonitorSession.studentName} (
                          {selectedMonitorSession.className || 'Tanpa Kelas'})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleStopLiveCameraWatch}
                        className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Tutup Kamera</span>
                      </button>
                    </div>

                    <div className="relative aspect-[4/3] bg-slate-950 flex items-center justify-center">
                      {liveSnapshotSrc ? (
                        <img
                          src={liveSnapshotSrc}
                          alt={`Kamera Live ${selectedMonitorSession.studentName}`}
                          className="w-full h-full object-cover scale-x-[-1]"
                        />
                      ) : (
                        <div className="p-6 text-center space-y-2 text-slate-300">
                          <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto">
                            {effectiveLiveCameraActive && runtimeConfig.masterAiCameraEnabled ? (
                              <Camera className="w-5 h-5 text-sky-400 animate-pulse" />
                            ) : (
                              <CameraOff className="w-5 h-5 text-slate-400" />
                            )}
                          </div>
                          <div className="text-xs font-semibold text-white">
                            {!runtimeConfig.masterAiCameraEnabled
                              ? 'Saklar Master Kamera Deteksi AI sedang OFF'
                              : effectiveLiveCameraActive
                                ? 'Menghubungkan streaming video live dari perangkat siswa...'
                                : 'Menunggu akses kamera perangkat siswa...'}
                          </div>
                          <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                            {!runtimeConfig.masterAiCameraEnabled
                              ? 'Aktifkan Saklar Master Kamera Deteksi AI Siswa (ON) di atas agar kamera siswa dapat mengirimkan preview video live.'
                              : 'Preview frame kamera (240×180) diperbarui otomatis setiap 2 detik secara on-demand selama panel ini dibuka.'}
                          </p>
                        </div>
                      )}

                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-md border text-[10px] font-bold shadow-xs ${liveFaceBadge.className}`}
                        >
                          {liveFaceBadge.label}
                        </span>
                      </div>

                      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
                        <span className="px-2 py-0.5 rounded-md bg-slate-950/80 text-white text-[10px] font-medium tabular-nums">
                          {liveSnapshotUpdatedAt
                            ? `Frame Live ${formatClockWib(liveSnapshotUpdatedAt)}`
                            : `Deteksi AI ${formatRelativeAgo(selectedMonitorSession.lastActiveAt, nowTick)}`}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-950/80 text-white text-[10px] font-bold tabular-nums">
                          Soal {selectedMonitorSession.answeredCount}/
                          {selectedMonitorSession.totalQuestions} · AI{' '}
                          {selectedMonitorSession.violations}x · Tab{' '}
                          {selectedMonitorSession.tabSwitches}x
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {faceMonitoringSessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 p-8 text-center space-y-2">
                  <Camera className="w-7 h-7 text-sky-400 mx-auto" />
                  <div className="text-xs font-bold text-slate-700">
                    Belum ada peserta yang sedang mengerjakan ujian saat ini
                  </div>
                  <p className="text-[11px] text-slate-500 max-w-sm mx-auto leading-relaxed">
                    Saat siswa membuka ujian, deteksi AI otomatis aktif di latar belakang dan kartu
                    status ringan tampil di sini. Klik <strong>Pantau Kamera Live</strong> untuk
                    membuka streaming video wajah secara on-demand.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {faceMonitoringSessions.map((item) => {
                    const isBathroomPermitActive = Boolean(
                      runtimeConfig.bathroomPermits[item.studentId] ||
                        runtimeConfig.bathroomBreakStudents?.includes(item.studentId)
                    );
                    const permitStartedAt = isBathroomPermitActive
                      ? runtimeConfig.bathroomPermits[item.studentId] ||
                        item.bathroomPermitStartedAt ||
                        runtimeConfig.updatedAt
                      : null;
                    const permitElapsedSec = permitStartedAt
                      ? Math.max(0, Math.floor((nowTick - Date.parse(permitStartedAt)) / 1000))
                      : 0;
                    const faceBadge = getFaceBadgeInfo(item.faceStatus, item.cameraActive);
                    const isCameraUnavailable = item.faceStatus === 'camera_unavailable';
                    const isAlert =
                      !isBathroomPermitActive &&
                      (item.faceStatus === 'away' ||
                        item.faceStatus === 'drowsy' ||
                        item.violations > 0);
                    const isCurrentlyWatched = selectedMonitorStudentId === item.studentId;
                    const totalViolationsCount = (item.violations ?? 0) + (item.tabSwitches ?? 0);

                    return (
                      <div
                        key={item.studentId}
                        className={`rounded-xl border p-3.5 bg-white transition-all flex flex-col justify-between gap-3 ${
                          isCurrentlyWatched
                            ? 'border-pink-500 ring-2 ring-pink-200/80 bg-pink-50/20'
                            : isBathroomPermitActive
                              ? 'border-amber-300 bg-amber-50/20'
                              : isAlert
                                ? 'border-rose-300 shadow-xs shadow-rose-100'
                                : isCameraUnavailable
                                  ? 'border-orange-300 bg-orange-50/20'
                                  : 'border-slate-200/90 hover:border-pink-300'
                        }`}
                      >
                        {/* Top Row: Static Profile Photo + Name + Class + Exam */}
                        <div className="flex items-start gap-3 min-w-0">
                          {item.photoUrl && !brokenAvatarUrls[item.photoUrl] ? (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                openStudentPhotoZoom({
                                  id: item.studentId,
                                  name: item.studentName,
                                  className: item.className,
                                  nisn: item.studentNisn,
                                  photoUrl: item.photoUrl!,
                                });
                              }}
                              title={`Klik untuk perbesar foto profil ${item.studentName}`}
                              className="group/avatar relative w-11 h-11 rounded-full overflow-hidden border border-slate-200 hover:border-pink-400 hover:ring-2 hover:ring-pink-300/60 shrink-0 bg-slate-100 cursor-zoom-in transition-all"
                            >
                              <img
                                src={item.photoUrl}
                                alt={item.studentName}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenAvatarUrls((prev) => ({
                                    ...prev,
                                    [item.photoUrl!]: true,
                                  }))
                                }
                                className="w-full h-full object-cover object-top"
                              />
                              <span className="pointer-events-none absolute inset-0 bg-slate-950/0 group-hover/avatar:bg-slate-950/35 transition-colors flex items-center justify-center">
                                <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                              </span>
                            </button>
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-pink-100 to-sky-100 border border-pink-200/80 text-pink-700 font-bold text-xs flex items-center justify-center shrink-0">
                              {getStudentInitials(item.studentName)}
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <div
                                className="text-xs font-bold text-slate-900 truncate"
                                title={item.studentName}
                              >
                                {item.studentName}
                              </div>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold shrink-0">
                                {item.className || 'Tanpa Kelas'}
                              </span>
                            </div>
                            <div
                              className="text-[11px] font-medium text-slate-600 truncate"
                              title={item.examTitle || 'Ujian Aktif'}
                            >
                              {item.examTitle || 'Ujian Aktif'}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {isBathroomPermitActive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-100 border-amber-300 text-amber-900 text-[10px] font-extrabold tabular-nums">
                                  <PauseCircle className="w-3 h-3 text-amber-700" />
                                  <span>
                                    Izin Kamar Mandi (AI Dijeda) · {formatTimeClock(permitElapsedSec)}
                                  </span>
                                </span>
                              ) : isCameraUnavailable ? (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${faceBadge.className}`}
                                >
                                  <CameraOff className="w-3 h-3 shrink-0 text-orange-700" />
                                  <span>{faceBadge.label}</span>
                                </span>
                              ) : !runtimeConfig.masterAiCameraEnabled ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-slate-100 border-slate-300 text-slate-700 text-[10px] font-bold">
                                  <CameraOff className="w-3 h-3" />
                                  <span>Kamera AI Dimatikan (Master OFF)</span>
                                </span>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${faceBadge.className}`}
                                >
                                  {item.cameraActive ? (
                                    <Video className="w-3 h-3" />
                                  ) : (
                                    <CameraOff className="w-3 h-3" />
                                  )}
                                  <span>{faceBadge.label}</span>
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold tabular-nums ${
                                  totalViolationsCount > 0
                                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                                    : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                }`}
                              >
                                Pelanggaran: {totalViolationsCount}x (AI {item.violations}x · Tab{' '}
                                {item.tabSwitches}x)
                              </span>
                              {item.activityStatus === 'in_exam' &&
                                item.examId &&
                                (() => {
                                  const { canonicalExamId, canonicalStudentId } =
                                    resolveCanonicalExtraTimeIds(
                                      item.examId,
                                      item.studentId,
                                      item.studentName,
                                      item.studentNisn
                                    );
                                  const extraMins = Math.max(
                                    extraTimesByKey[
                                      makeExtraTimeCompositeKey(item.examId, item.studentId)
                                    ] ?? 0,
                                    extraTimesByKey[
                                      makeExtraTimeCompositeKey(canonicalExamId, canonicalStudentId)
                                    ] ?? 0
                                  );
                                  if (extraMins <= 0) return null;
                                  return (
                                    <span
                                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-extrabold tabular-nums"
                                      title={`Total tambahan waktu darurat: +${extraMins} menit`}
                                    >
                                      <Clock className="w-3 h-3 text-emerald-700" />
                                      <span>+{extraMins}m</span>
                                    </span>
                                  );
                                })()}
                            </div>
                          </div>
                        </div>

                        {/* Middle Row: Exam Progress & Duration */}
                        <div className="flex items-center justify-between text-[11px] text-slate-500 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100 tabular-nums">
                          <span className="font-semibold text-slate-700">
                            Soal {item.answeredCount}/{item.totalQuestions}
                          </span>
                          <span>Durasi {formatTimeClock(item.durationSpentSeconds)}</span>
                          <span>{formatRelativeAgo(item.lastActiveAt, nowTick)}</span>
                        </div>

                        {/* Action Buttons: Izin Kamar Mandi, Tambah Waktu & Pantau Kamera Live (On-Demand 1 Student) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={updatingGlobalConfig}
                            onClick={() =>
                              handleToggleBathroomPermit(
                                item.studentId,
                                item.studentName,
                                !isBathroomPermitActive
                              )
                            }
                            className={`py-2 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors border disabled:opacity-60 ${
                              isBathroomPermitActive
                                ? 'bg-amber-600 hover:bg-amber-700 text-white border-amber-700 shadow-xs'
                                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                            }`}
                          >
                            {isBathroomPermitActive ? (
                              <>
                                <Play className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Selesai Izin / Lanjutkan AI</span>
                              </>
                            ) : (
                              <>
                                <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Izin Kamar Mandi</span>
                              </>
                            )}
                          </button>

                          {isCurrentlyWatched ? (
                            <button
                              type="button"
                              onClick={handleStopLiveCameraWatch}
                              className="py-2 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
                            >
                              <CameraOff className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">Tutup Kamera</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStartLiveCameraWatch(item.studentId, item.examId)}
                              className="py-2 px-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:opacity-95 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-opacity shadow-xs"
                            >
                              <Video className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">Pantau Kamera Live</span>
                            </button>
                          )}
                        </div>

                        {item.examId && (() => {
                          const cardMenuKey = `card-${item.studentId}`;
                          const compositeKey = makeExtraTimeCompositeKey(
                            item.examId,
                            item.studentId
                          );
                          const isBusy = addingExtraTimeKey === compositeKey;
                          const isMenuOpen = openExtraTimeMenuKey === cardMenuKey;
                          return isMenuOpen ? (
                            <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-2.5 py-1.5">
                              <span className="text-[10px] font-bold text-emerald-800">
                                Tambah Waktu:
                              </span>
                              <div className="flex items-center gap-1">
                                {[5, 10, 15].map((mins) => (
                                  <button
                                    key={mins}
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleAddStudentExtraTime(
                                        item.examId!,
                                        item.studentId,
                                        item.studentName,
                                        mins,
                                        item.studentNisn
                                      )
                                    }
                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    +{mins} Menit
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setOpenExtraTimeMenuKey(null)}
                                  className="p-1 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-slate-700 cursor-pointer"
                                  aria-label="Tutup pilihan tambah waktu"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setOpenExtraTimeMenuKey(cardMenuKey)}
                              className="w-full py-1.5 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                            >
                              <Clock className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                              <span>{isBusy ? 'Menambahkan...' : '+ Waktu (+5 / +10 / +15 Menit)'}</span>
                            </button>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right Column: Daftar Siswa Online & Sedang Mengerjakan Soal */}
            <section className="xl:col-span-6 cbt-surface rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-200/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                      <Users className="w-4 h-4 text-pink-600 shrink-0" />
                      <span>Daftar Siswa Online &amp; Sedang Mengerjakan Soal</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Status siswa aktif di portal maupun ruang ujian secara real-time.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setSessionFilter('all')}
                      className={`px-2.5 py-1 rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                        sessionFilter === 'all'
                          ? 'bg-white text-pink-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Semua ({activeSessions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionFilter('in_exam')}
                      className={`px-2.5 py-1 rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                        sessionFilter === 'in_exam'
                          ? 'bg-white text-pink-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Sedang Ujian ({inExamSessions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionFilter('camera')}
                      className={`px-2.5 py-1 rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                        sessionFilter === 'camera'
                          ? 'bg-white text-sky-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Kamera ({cameraActiveSessions.length})
                    </button>
                  </div>

                  <div className="relative flex-1 min-w-[160px] max-w-[230px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Cari nama / kelas..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs focus:outline-none focus:border-pink-400"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3.5 font-semibold">Siswa</th>
                      <th className="py-2.5 px-3 font-semibold">Aktivitas &amp; Progres</th>
                      <th className="py-2.5 px-3 font-semibold">Kamera / AI</th>
                      <th className="py-2.5 px-3.5 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {filteredActiveSessions.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-slate-500 px-4">
                          <div className="inline-flex flex-col items-center gap-2 max-w-sm">
                            <Monitor className="w-6 h-6 text-sky-400" />
                            <div className="font-semibold text-slate-700">
                              Belum ada siswa yang terdeteksi online atau sedang ujian.
                            </div>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              Siswa yang login ke Portal atau memulai ujian otomatis muncul di sini.
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredActiveSessions.map((item) => {
                        const isBathroomPermitActive = Boolean(
                          runtimeConfig.bathroomPermits[item.studentId] ||
                            runtimeConfig.bathroomBreakStudents?.includes(item.studentId)
                        );
                        const permitStartedAt = isBathroomPermitActive
                          ? runtimeConfig.bathroomPermits[item.studentId] ||
                            item.bathroomPermitStartedAt ||
                            runtimeConfig.updatedAt
                          : null;
                        const permitElapsedSec = permitStartedAt
                          ? Math.max(0, Math.floor((nowTick - Date.parse(permitStartedAt)) / 1000))
                          : 0;
                        const faceBadge = getFaceBadgeInfo(item.faceStatus, item.cameraActive);
                        const isCurrentlyWatched = selectedMonitorStudentId === item.studentId;
                        const initials = item.studentName
                          .split(' ')
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((w) => w[0]?.toUpperCase() ?? '')
                          .join('');

                        return (
                          <tr
                            key={item.studentId}
                            className="hover:bg-pink-50/30 transition-colors align-middle"
                          >
                            <td className="py-2.5 px-3.5">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {item.photoUrl && !brokenAvatarUrls[item.photoUrl] ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openStudentPhotoZoom({
                                        id: item.studentId,
                                        name: item.studentName,
                                        className: item.className,
                                        nisn: item.studentNisn,
                                        photoUrl: item.photoUrl!,
                                      })
                                    }
                                    title={`Klik untuk perbesar foto profil ${item.studentName}`}
                                    className="group/avatar relative w-9 h-9 rounded-full overflow-hidden border border-slate-200 hover:border-pink-400 hover:ring-2 hover:ring-pink-300/60 shrink-0 bg-slate-100 cursor-zoom-in transition-all"
                                  >
                                    <img
                                      src={item.photoUrl}
                                      alt={item.studentName}
                                      referrerPolicy="no-referrer"
                                      onError={() =>
                                        setBrokenAvatarUrls((prev) => ({
                                          ...prev,
                                          [item.photoUrl!]: true,
                                        }))
                                      }
                                      className="w-full h-full object-cover object-top"
                                    />
                                    <span className="pointer-events-none absolute inset-0 bg-slate-950/0 group-hover/avatar:bg-slate-950/35 transition-colors flex items-center justify-center">
                                      <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                                    </span>
                                  </button>
                                ) : (
                                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-pink-100 to-sky-100 border border-pink-200/80 text-pink-700 font-bold text-[11px] flex items-center justify-center shrink-0">
                                    {initials || 'S'}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-800 truncate max-w-[155px]">
                                    {item.studentName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {item.className || 'Tanpa Kelas'}
                                    <span className="text-slate-300 mx-1">·</span>
                                    <span className="tabular-nums">
                                      {formatRelativeAgo(item.lastActiveAt, nowTick)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="py-2.5 px-3">
                              {item.activityStatus === 'in_exam' ? (
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="w-1.5 h-1.5 rounded-full bg-pink-600 animate-pulse shrink-0" />
                                    <span
                                      className="font-semibold text-slate-800 truncate max-w-[165px]"
                                      title={item.examTitle || 'Ujian Berlangsung'}
                                    >
                                      {item.examTitle || 'Ujian Berlangsung'}
                                    </span>
                                    {item.examId &&
                                      (() => {
                                        const { canonicalExamId, canonicalStudentId } =
                                          resolveCanonicalExtraTimeIds(
                                            item.examId,
                                            item.studentId,
                                            item.studentName,
                                            item.studentNisn
                                          );
                                        const extraMins = Math.max(
                                          extraTimesByKey[
                                            makeExtraTimeCompositeKey(item.examId, item.studentId)
                                          ] ?? 0,
                                          extraTimesByKey[
                                            makeExtraTimeCompositeKey(
                                              canonicalExamId,
                                              canonicalStudentId
                                            )
                                          ] ?? 0
                                        );
                                        if (extraMins <= 0) return null;
                                        return (
                                          <span
                                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-extrabold tabular-nums whitespace-nowrap"
                                            title={`Tambahan waktu darurat: +${extraMins} menit`}
                                          >
                                            +{extraMins}m
                                          </span>
                                        );
                                      })()}
                                  </div>
                                  <div className="text-[11px] text-slate-500 tabular-nums">
                                    Soal {item.answeredCount}/{item.totalQuestions} ·{' '}
                                    {formatTimeClock(item.durationSpentSeconds)}
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-sky-700 text-[11px]">
                                    Online di Portal
                                  </div>
                                  <div className="text-[11px] text-slate-400 tabular-nums">
                                    {formatClockWib(item.lastActiveAt)}
                                  </div>
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3">
                              <div className="space-y-1">
                                {isBathroomPermitActive ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-100 border-amber-300 text-amber-900 text-[10px] font-bold whitespace-nowrap tabular-nums">
                                    <PauseCircle className="w-3 h-3 text-amber-700" />
                                    <span>
                                      Izin Kamar Mandi (AI Dijeda) ·{' '}
                                      {formatTimeClock(permitElapsedSec)}
                                    </span>
                                  </span>
                                ) : item.faceStatus === 'camera_unavailable' ? (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${faceBadge.className}`}
                                  >
                                    <CameraOff className="w-3 h-3 shrink-0 text-orange-700" />
                                    <span>{faceBadge.label}</span>
                                  </span>
                                ) : !runtimeConfig.masterAiCameraEnabled ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-slate-100 border-slate-300 text-slate-700 text-[10px] font-semibold whitespace-nowrap">
                                    <CameraOff className="w-3 h-3" />
                                    <span>Kamera AI OFF</span>
                                  </span>
                                ) : (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold whitespace-nowrap ${faceBadge.className}`}
                                  >
                                    {item.cameraActive ? (
                                      <Video className="w-3 h-3" />
                                    ) : (
                                      <CameraOff className="w-3 h-3" />
                                    )}
                                    <span>{faceBadge.label}</span>
                                  </span>
                                )}
                                {item.activityStatus === 'in_exam' && (
                                  <div className="text-[10px] text-slate-500 tabular-nums flex items-center gap-1.5">
                                    <span>Tab {item.tabSwitches}x</span>
                                    <span className="text-slate-300">·</span>
                                    <span
                                      className={
                                        item.violations > 0
                                          ? 'font-bold text-rose-700'
                                          : 'text-emerald-700 font-medium'
                                      }
                                    >
                                      AI {item.violations}x
                                    </span>
                                  </div>
                                )}
                              </div>
                            </td>

                            <td className="py-2.5 px-3.5 text-right">
                              {item.activityStatus === 'in_exam' ? (
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    disabled={updatingGlobalConfig}
                                    onClick={() =>
                                      handleToggleBathroomPermit(
                                        item.studentId,
                                        item.studentName,
                                        !isBathroomPermitActive
                                      )
                                    }
                                    title={
                                      isBathroomPermitActive
                                        ? `Selesaikan izin kamar mandi & lanjutkan deteksi AI untuk ${item.studentName}`
                                        : `Berikan izin kamar mandi (jeda sementara deteksi AI) untuk ${item.studentName}`
                                    }
                                    className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                                      isBathroomPermitActive
                                        ? 'bg-amber-600 hover:bg-amber-700 border-amber-700 text-white shadow-xs'
                                        : 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800'
                                    }`}
                                  >
                                    {isBathroomPermitActive ? (
                                      <>
                                        <Play className="w-3.5 h-3.5" />
                                        <span>Selesai Izin / Lanjutkan AI</span>
                                      </>
                                    ) : (
                                      <>
                                        <PauseCircle className="w-3.5 h-3.5" />
                                        <span>Izin Kamar Mandi</span>
                                      </>
                                    )}
                                  </button>
                                  {item.examId && (() => {
                                    const rowMenuKey = `table-${item.studentId}`;
                                    const compositeKey = makeExtraTimeCompositeKey(
                                      item.examId,
                                      item.studentId
                                    );
                                    const isBusy = addingExtraTimeKey === compositeKey;
                                    const isMenuOpen = openExtraTimeMenuKey === rowMenuKey;
                                    return isMenuOpen ? (
                                      <div className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-200 rounded-lg px-1.5 py-1">
                                        {[5, 10, 15].map((mins) => (
                                          <button
                                            key={mins}
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() =>
                                              void handleAddStudentExtraTime(
                                                item.examId!,
                                                item.studentId,
                                                item.studentName,
                                                mins,
                                                item.studentNisn
                                              )
                                            }
                                            className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                                          >
                                            +{mins} Menit
                                          </button>
                                        ))}
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => setOpenExtraTimeMenuKey(null)}
                                          className="p-0.5 rounded bg-white border border-slate-200 text-slate-500 hover:text-slate-700 cursor-pointer"
                                          aria-label="Tutup pilihan tambah waktu"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setOpenExtraTimeMenuKey(rowMenuKey)}
                                        title={`Tambah waktu darurat untuk ${item.studentName}`}
                                        className="px-2 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-60"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>{isBusy ? 'Menyimpan...' : 'Waktu'}</span>
                                      </button>
                                    );
                                  })()}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPreselectedMessageStudentId(item.studentId);
                                      messagePanelRef.current?.scrollIntoView({
                                        behavior: 'smooth',
                                        block: 'nearest',
                                      });
                                    }}
                                    title={`Kirim pesan pribadi ke ${item.studentName}`}
                                    className="px-2 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                    <span>Pesan</span>
                                  </button>
                                  {isCurrentlyWatched ? (
                                    <button
                                      type="button"
                                      onClick={handleStopLiveCameraWatch}
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shadow-xs"
                                    >
                                      <CameraOff className="w-3.5 h-3.5" />
                                      <span>Tutup Kamera</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleStartLiveCameraWatch(item.studentId, item.examId);
                                        faceSectionRef.current?.scrollIntoView({
                                          behavior: 'smooth',
                                          block: 'nearest',
                                        });
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:opacity-95 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shadow-xs"
                                    >
                                      <Video className="w-3.5 h-3.5" />
                                      <span>Pantau Kamera Live</span>
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400 whitespace-nowrap">
                                  Portal
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: LOG PELANGGARAN (Full Width 1 Kolom Penuh) */}
      {mainTab === 'logs' && (
        <div className="w-full space-y-5">
          <section className="w-full cbt-surface rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600" />
                    <span>Log Pelanggaran Proctoring AI (Violations)</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Catatan peringatan wajah tidak menghadap layar / tertidur dan pindah tab dari
                    sesi ujian siswa.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onOpenResults}
                  className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Rekap Nilai</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={selectedLogExamId}
                  onChange={(e) => setSelectedLogExamId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 max-w-full sm:max-w-[280px]"
                >
                  <option value="ALL">Semua Ujian — Deteksi AI Otomatis ({db.exams.length})</option>
                  <option value="ALL_AI">
                    Ujian dengan Saklar Video Live ON ({aiEnabledExams.length})
                  </option>
                  {db.exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} {ex.enableAiProctoring ? '• Video Live ON' : '• AI Latar Belakang'}
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyViolators}
                    onChange={(e) => setOnlyViolators(e.target.checked)}
                    className="w-3.5 h-3.5 accent-rose-600"
                  />
                  <span>Hanya yang Melanggar</span>
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500">
                    <th className="py-3 px-4 font-semibold min-w-[230px]">Siswa</th>
                    <th className="py-3 px-3 font-semibold whitespace-nowrap">Kelas</th>
                    <th className="py-3 px-3 font-semibold min-w-[170px]">Ujian</th>
                    <th className="py-3 px-3.5 font-semibold min-w-[260px]">
                      Deskripsi Pelanggaran
                    </th>
                    <th className="py-3 px-2.5 font-semibold text-right">AI</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Tab</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Nilai</th>
                    <th className="py-3 px-4 font-semibold whitespace-nowrap">Waktu Submit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {filteredViolationResults.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-500">
                        <div className="inline-flex flex-col items-center gap-1.5">
                          <ShieldCheck className="w-6 h-6 text-emerald-500" />
                          <span>
                            Belum ada catatan hasil / pelanggaran Proctoring AI untuk filter yang
                            dipilih.
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredViolationResults.map((res) => {
                      const vCount = res.violations ?? 0;
                      const tabCount = res.tabSwitches ?? 0;
                      const hasAnyViolation =
                        vCount > 0 || tabCount > 0 || (res.violationLogs?.length ?? 0) > 0;
                      const isExpanded = Boolean(expandedLogIds[res.id]);
                      const matchedStudent =
                        studentByIdMap.get(res.studentId) ||
                        (res.studentNisn ? studentByNisnMap.get(res.studentNisn.trim()) : undefined) ||
                        studentByNameMap.get(res.studentName.trim().toLowerCase());
                      const resolvedClassName =
                        res.className?.trim() || matchedStudent?.className?.trim() || '-';
                      const resolvedNisn =
                        res.studentNisn?.trim() ||
                        matchedStudent?.nisn?.trim() ||
                        matchedStudent?.username?.trim() ||
                        '-';
                      const resolvedPhotoUrl =
                        (matchedStudent?.photoUrl || '').trim() ||
                        studentPhotoMap.get(res.studentId) ||
                        (res.studentNisn ? studentPhotoMap.get(`nisn:${res.studentNisn.trim()}`) : '') ||
                        studentPhotoMap.get(`name:${res.studentName.trim().toLowerCase()}`) ||
                        '';
                      const canShowPhoto = Boolean(
                        resolvedPhotoUrl && !brokenAvatarUrls[resolvedPhotoUrl]
                      );
                      const resolvedExamTitle =
                        res.examTitle?.trim() || examByIdMap.get(res.examId)?.title?.trim() || '-';
                      const summaryBadges = buildViolationSummaryBadges(res, true);
                      const chronologyEntries = hasAnyViolation
                        ? buildChronologicalViolationEntries(res)
                        : [];

                      return (
                        <React.Fragment key={res.id}>
                          <tr className="hover:bg-slate-50/70 align-middle">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3 min-w-0">
                                {canShowPhoto ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openStudentPhotoZoom({
                                        id: matchedStudent?.id || res.studentId,
                                        name: res.studentName,
                                        className: resolvedClassName,
                                        nisn: resolvedNisn,
                                        photoUrl: resolvedPhotoUrl,
                                      })
                                    }
                                    title={`Klik untuk perbesar foto profil ${res.studentName}`}
                                    aria-label={`Perbesar foto profil ${res.studentName}`}
                                    className="group/avatar relative w-10 h-10 rounded-full overflow-hidden border border-slate-200 hover:border-pink-400 hover:ring-2 hover:ring-pink-300/60 shrink-0 bg-slate-100 cursor-zoom-in transition-all"
                                  >
                                    <img
                                      src={resolvedPhotoUrl}
                                      alt={res.studentName}
                                      referrerPolicy="no-referrer"
                                      onError={() =>
                                        setBrokenAvatarUrls((prev) => ({
                                          ...prev,
                                          [resolvedPhotoUrl]: true,
                                        }))
                                      }
                                      className="w-full h-full object-cover object-top"
                                    />
                                    <span className="pointer-events-none absolute inset-0 bg-slate-950/0 group-hover/avatar:bg-slate-950/35 transition-colors flex items-center justify-center">
                                      <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                                    </span>
                                  </button>
                                ) : (
                                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-pink-100 to-sky-100 border border-pink-200/80 text-pink-700 font-bold text-xs flex items-center justify-center shrink-0">
                                    {getStudentInitials(res.studentName)}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-800 leading-snug">
                                    {res.studentName}
                                  </div>
                                  <div className="text-[11px] text-slate-400 font-mono">
                                    {resolvedNisn}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                              {resolvedClassName}
                            </td>
                            <td
                              className="py-3 px-3 font-medium text-slate-700 max-w-[230px] truncate"
                              title={resolvedExamTitle}
                            >
                              {resolvedExamTitle}
                            </td>
                            <td className="py-2.5 px-3.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {summaryBadges.map((b) => {
                                  const badgeStyle =
                                    b.tone === 'rose'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : b.tone === 'amber'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : b.tone === 'orange'
                                          ? 'bg-orange-50 text-orange-800 border-orange-200'
                                          : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                                  return (
                                    <span
                                      key={b.key}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-tight ${badgeStyle}`}
                                    >
                                      {b.tone === 'emerald' ? (
                                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                                      ) : (
                                        <AlertTriangle className="w-3 h-3 shrink-0" />
                                      )}
                                      <span>{b.label}</span>
                                      {typeof b.count === 'number' && b.count > 0 && (
                                        <span className="px-1 py-0.2 rounded bg-white/80 text-[10px] font-bold tabular-nums">
                                          {b.count}x
                                        </span>
                                      )}
                                    </span>
                                  );
                                })}

                                {hasAnyViolation && (
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandedLogRow(res.id)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                                    title="Lihat rincian kronologi waktu pelanggaran"
                                  >
                                    <Clock className="w-3 h-3 text-slate-500" />
                                    <span>Detail Waktu</span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3 h-3" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums">
                              {hasAnyViolation ? (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandedLogRow(res.id)}
                                  title="Klik untuk membuka Detail Waktu pelanggaran"
                                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md font-bold cursor-pointer transition-colors ${
                                    vCount > 0
                                      ? 'bg-rose-100 hover:bg-rose-200 text-rose-700'
                                      : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  <span>{vCount}x</span>
                                </button>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md font-bold bg-emerald-50 text-emerald-700">
                                  0x
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums text-slate-600">
                              {tabCount > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandedLogRow(res.id)}
                                  title="Klik untuk membuka Detail Waktu perpindahan tab"
                                  className="inline-flex items-center px-2 py-0.5 rounded-md font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 cursor-pointer transition-colors"
                                >
                                  {tabCount}x
                                </button>
                              ) : (
                                <span>0x</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums font-bold text-slate-900">
                              {res.score}
                            </td>
                            <td className="py-2.5 px-3.5 text-slate-500 tabular-nums whitespace-nowrap">
                              <div>{formatIndonesianDateTime(res.submittedAt)}</div>
                              <div className="text-[11px]">
                                Durasi {formatTimeClock(res.durationSpentSeconds)}
                              </div>
                            </td>
                          </tr>
                          {hasAnyViolation && isExpanded && (
                            <tr className="bg-rose-50/40 border-b border-rose-100/80">
                              <td colSpan={8} className="py-2.5 px-4">
                                <div className="rounded-xl bg-white border border-rose-200/80 p-3 space-y-2 shadow-2xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                                      <Clock className="w-3.5 h-3.5 text-rose-600" />
                                      <span>
                                        Kronologi & Detail Waktu Pelanggaran — {res.studentName} (
                                        {resolvedClassName})
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => toggleExpandedLogRow(res.id)}
                                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                                    >
                                      Tutup Detail
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {chronologyEntries.map((entry, idx) => (
                                      <div
                                        key={`${res.id}-chron-${idx}`}
                                        className={`flex items-start gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                                          entry.badgeTone === 'rose'
                                            ? 'bg-rose-50/70 border-rose-200/70 text-rose-900'
                                            : 'bg-amber-50/70 border-amber-200/70 text-amber-900'
                                        }`}
                                      >
                                        <span className="font-mono font-bold shrink-0">
                                          {entry.timeLabel}
                                        </span>
                                        <span className="text-slate-400">—</span>
                                        <span className="font-medium leading-snug">
                                          {entry.description}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: UJI SISTEM (Perangkat Kamera & Mikrofon + Uji Proctoring AI Langsung di Browser) */}
      {mainTab === 'system_test' && (
        <div className="max-w-3xl mx-auto space-y-4">
          {mediaPermission &&
          (mediaPermission.status === 'denied' || mediaPermission.status === 'partial') ? (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 sm:p-5 space-y-3 text-xs text-amber-950">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <CameraOff className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="font-bold text-amber-900">
                    {mediaPermission.error?.title || 'Izin Kamera & Mikrofon Diperlukan'}
                  </div>
                  <p className="text-amber-800 leading-relaxed">
                    {mediaPermission.error?.message ||
                      'Izinkan akses Kamera & Mikrofon pada browser ini agar fitur uji coba kamera Proctoring AI lokal berjalan optimal.'}
                  </p>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={checkingMediaPermission}
                  onClick={() => void checkProctoringPermissions()}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingMediaPermission ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {checkingMediaPermission ? 'Memeriksa...' : 'Izinkan Kamera & Mikrofon'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-2xs">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    mediaPermission?.status === 'granted'
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-600'
                      : 'bg-sky-50 border border-sky-200 text-sky-600'
                  }`}
                >
                  {mediaPermission?.status === 'granted' ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : (
                    <Camera className="w-5 h-5" />
                  )}
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900">
                    Perangkat Kamera &amp; Mikrofon
                  </div>
                  <p className="text-slate-500 leading-relaxed">
                    {mediaPermission?.status === 'granted'
                      ? 'Izin kamera & mikrofon telah aktif pada browser ini dan siap digunakan untuk pengujian Proctoring AI.'
                      : 'Periksa dan izinkan akses kamera & mikrofon browser sebelum memulai uji deteksi Proctoring AI.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={checkingMediaPermission}
                onClick={() => void checkProctoringPermissions()}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checkingMediaPermission ? 'animate-spin' : ''}`}
                />
                <span>
                  {checkingMediaPermission ? 'Memeriksa...' : 'Izinkan Kamera & Mikrofon'}
                </span>
              </button>
            </div>
          )}

          <section className="cbt-surface rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 font-display">
                    Uji Proctoring AI Langsung di Browser
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cek kamera depan, deteksi orientasi wajah, kedipan mata, dan suara alarm sebelum
                    ujian berlangsung.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={playTestBeep}
                  title="Uji bunyi peringatan Web Audio API"
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-pink-600" />
                  <span>Tes Suara</span>
                </button>
              </div>

              {/* Live Video Preview Container */}
              <div
                className={`relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] border-2 flex items-center justify-center ${
                  isTestAlert
                    ? 'border-rose-500'
                    : testStatus === 'running'
                      ? 'border-emerald-400'
                      : 'border-slate-200'
                }`}
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] ${
                    testStatus === 'running' ? 'block' : 'hidden'
                  }`}
                />

                {testStatus !== 'running' && (
                  <div className="p-5 text-center space-y-2.5 text-slate-300">
                    <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto">
                      {testStatus === 'error' ? (
                        <CameraOff className="w-6 h-6 text-rose-400" />
                      ) : (
                        <Camera className="w-6 h-6 text-emerald-400" />
                      )}
                    </div>
                    {testStatus === 'error' && cameraError ? (
                      <div className="space-y-1.5 max-w-sm mx-auto">
                        <div className="text-xs font-bold text-rose-300">{cameraError.title}</div>
                        <p className="text-[11px] text-slate-200 leading-relaxed">
                          {cameraError.message}
                        </p>
                        <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-rose-500/40 text-[10px] font-mono text-rose-200 break-words text-left">
                          {cameraError.technicalDetail}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs font-medium text-slate-300 max-w-xs mx-auto leading-relaxed">
                        {testStatus === 'starting'
                          ? 'Meminta izin akses kamera depan pada browser...'
                          : 'Klik tombol di bawah untuk menguji deteksi wajah & kantuk secara lokal di browser.'}
                      </div>
                    )}
                  </div>
                )}

                {testStatus === 'running' && (
                  <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
                    <span className="px-2.5 py-1 rounded-lg bg-slate-950/80 text-white text-[11px] font-semibold inline-flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isTestAlert
                            ? 'bg-rose-400 animate-ping'
                            : modelError
                              ? 'bg-rose-400'
                              : detectorReady
                                ? 'bg-emerald-400'
                                : 'bg-amber-400 animate-pulse'
                        }`}
                      />
                      <span>
                        {isTestAlert
                          ? 'Peringatan Aktif!'
                          : modelError
                            ? 'Kamera Aktif (Model AI Gagal)'
                            : detectorReady
                              ? 'Proctoring AI Aktif'
                              : 'Memuat Model MediaPipe...'}
                      </span>
                    </span>
                    {usedFallbackConstraint && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/80 text-slate-200 text-[10px] font-medium">
                        Mode Standar
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* MediaPipe Model Initialization Error Banner */}
              {testStatus === 'running' && modelError && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 space-y-2 text-xs text-amber-950">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="font-bold text-amber-900">{modelError.title}</div>
                      <p className="text-[11px] leading-relaxed text-amber-800">
                        {modelError.message}
                      </p>
                      <div className="px-2 py-1 rounded-md bg-white/80 border border-amber-200 font-mono text-[10px] text-amber-900 break-words">
                        {modelError.technicalDetail}
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={modelLoading}
                      onClick={() => void initFaceLandmarker()}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${modelLoading ? 'animate-spin' : ''}`} />
                      <span>{modelLoading ? 'Memuat Ulang...' : 'Muat Ulang Model AI'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Control Buttons */}
              <div className="flex items-center gap-2.5">
                {testStatus === 'running' || testStatus === 'starting' ? (
                  <button
                    type="button"
                    onClick={stopCameraTest}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Hentikan Uji Kamera</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startCameraTest}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:opacity-95 text-white text-xs font-semibold shadow-md shadow-pink-500/20 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>
                      {testStatus === 'error'
                        ? 'Coba Aktifkan Kamera Lagi'
                        : 'Mulai Uji Proctoring AI'}
                    </span>
                  </button>
                )}
              </div>

              {/* Real-time Face & Eye Status Cards */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div
                  className={`rounded-xl border p-3 space-y-1 ${
                    faceState === 'facing'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : faceState === 'away'
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {faceState === 'away' ? (
                      <UserX className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span>Arah Wajah</span>
                  </div>
                  <div className="font-bold">
                    {faceState === 'facing'
                      ? 'Menghadap Layar'
                      : faceState === 'away'
                        ? 'Tidak Menghadap'
                        : 'Menunggu Kamera'}
                  </div>
                  <div className="text-[11px] opacity-80 tabular-nums">
                    Menoleh: {awaySeconds} / {activeThresholds.awayThresholdSeconds} dtk
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3 space-y-1 ${
                    eyeState === 'open'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : eyeState === 'closed'
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {eyeState === 'closed' ? (
                      <EyeOff className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <Eye className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span>Deteksi Kantuk</span>
                  </div>
                  <div className="font-bold">
                    {eyeState === 'open'
                      ? 'Mata Terbuka'
                      : eyeState === 'closed'
                        ? 'Mata Terpejam'
                        : 'Menunggu Kamera'}
                  </div>
                  <div className="text-[11px] opacity-80 tabular-nums">
                    Terpejam: {sleepSeconds} / {activeThresholds.sleepThresholdSeconds} dtk
                  </div>
                </div>
              </div>

              {/* Eye Blink Score Indicator */}
              {testStatus === 'running' && detectorReady && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between text-slate-600 font-semibold">
                    <span>Skor Pejam Mata (Ambang Tidur: &gt; 70%)</span>
                    <span className="tabular-nums text-slate-500">
                      Kiri {Math.round(blinkScores.left * 100)}% · Kanan{' '}
                      {Math.round(blinkScores.right * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          blinkScores.left > BLINK_SCORE_THRESHOLD
                            ? 'bg-rose-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.round(blinkScores.left * 100))}%` }}
                      />
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          blinkScores.right > BLINK_SCORE_THRESHOLD
                            ? 'bg-rose-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.round(blinkScores.right * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}
          </section>
        </div>
      )}

      <StudentPhotoLightboxModal
        student={zoomPhotoTarget}
        canReplacePhoto={false}
        onClose={() => setZoomPhotoTarget(null)}
      />
    </div>
  );
};
