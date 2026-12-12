import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Contrast,
  Crown,
  Eye,
  EyeOff,
  GripVertical,
  Info,
  KeyRound,
  LayoutGrid,
  Lock,
  LockKeyhole,
  Megaphone,
  PauseCircle,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AiProctoringSensitivityMode,
  AnswerValue,
  AuthSession,
  Exam,
  ExamLayoutMode,
  ExamResult,
  GlobalProctoringRuntimeConfig,
  ProctoringFaceStatus,
  Question,
  SchoolSettings,
  Student,
  ViolationLogEntry,
  ViolationLogType,
} from '../types';
import { isAdminAccountSession } from '../utils/accessControl';
import {
  getExamMotivationFeedback,
  resolveStudentDisplayMeta,
  summarizeExamViolationCard,
} from '../utils/examMotivation';
import {
  cacheExamQuestionsLocally,
  clearCachedExamQuestionsLocally,
  getCachedExamQuestionsLocally,
  getStudentExtraTime,
  isExamResultSyncedLocally,
  resetStudentExtraTime,
  resolveCanonicalExamUuid,
  resolveCanonicalStudentUuid,
  subscribeToStudentExtraTime,
  supabaseDb,
  syncAbsmExamProtectorFromSupabase,
} from '../lib/supabaseDb';
import {
  formatTimeClock,
  isAudioMedia,
  isPurelyArabic,
  isVideoMedia,
  optimizeCloudinaryMediaUrl,
  shuffleIndices,
  shuffleOptionIndices,
} from '../utils/mathAndText';
import { isQuestionAnswerCorrect } from '../utils/grading';
import {
  formatGetUserMediaError,
  getProctoringThresholdsForMode,
  requestFrontCameraStream,
  type FormattedCameraError,
} from '../utils/aiCameraHelpers';
import {
  playExamSecurityAlarm,
  setNativeExamLockState,
  unlockExamAlarmAudio,
} from '../utils/examSecurityAudio';
import {
  clearBannerMessageOnAndroidBridge,
  installAndroidExitDialogBridgeListeners,
  isAndroidBannerMessageBridgeAvailable,
  isAndroidDeviceOrExambro,
  isAndroidExitDialogCurrentlyOpen,
  normalizeExamToken,
  parseScannedExamQrPayload,
  readLocalExamOptionsMap,
  resolveExamSecurityPins,
  sendBannerMessageToAndroidBridge,
  syncExamModeToAndroidBridge,
  syncExitPinToAndroidBridge,
  type AbsmProtectorSyncedConfig,
  type ExamSecurityPins,
  type LiveExamBannerMessage,
} from '../utils/examProtector';
import { AiProctoringOverlay } from './AiProctoringOverlay';
import { AiQuestionAuditModal } from './AiQuestionAuditModal';
import {
  ClozeInlineText,
  DragDropInlineText,
  DragDropWordBank,
  buildDragDropWordPool,
  extractInlineBlankNumbers,
  hasInlineBlankMarkers,
  isValidDragDropWord,
  resolveClozeAllowedParenIndices,
  resolveDragDropAllowedParenIndices,
} from './DragDropTextInteractive';
import { ExamQrScannerBox } from './ExamQrScannerBox';
import { MathText } from './MathText';
import { MatchingQuestionBoard } from './MatchingQuestionBoard';

interface ExamRunnerProps {
  exam: Exam;
  allQuestions: Question[];
  session: AuthSession;
  studentProfile?: Student | null;
  settings?: SchoolSettings;
  isPreview?: boolean;
  tokenVerified?: boolean;
  cameraFallbackMode?: boolean;
  onSyncProgress?: (payload: {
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
  }) => Promise<void>;
  onSubmitExam: (payload: {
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
  }) => Promise<ExamResult>;
  onExit: () => void;
}

interface PreparedQuestion {
  question: Question;
  /** Maps displayed option index -> original option index in Question.options */
  optionOrder: number[];
  /** Shuffled right-side choices for matching */
  matchingChoices: string[];
  /** Shuffled initial indices for ordering */
  initialOrdering: number[];
  /** Shuffled choice indices per cloze blank index */
  clozeOptionOrders: Record<number, number[]>;
  /** Shuffled word pill pool for drag_drop_text */
  dragDropPool: string[];
}

type FontScale = 'sm' | 'base' | 'lg' | 'xl';
type MapFilter = 'all' | 'unanswered' | 'flagged';

function formatTimerHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

function formatQuestionTypeBadge(type: Question['type']): string {
  switch (type) {
    case 'multiple_choice':
      return 'PILIHAN GANDA';
    case 'multiple_select':
      return 'PILIHAN GANDA KOMPLEKS';
    case 'true_false':
      return 'BENAR / SALAH';
    case 'short_answer':
      return 'ISIAN SINGKAT';
    case 'essay':
      return 'ESAI / URAIAN';
    case 'matching':
      return 'MENCOCOKKAN';
    case 'ordering':
      return 'MENGURUTKAN';
    case 'cloze_select':
      return 'RUMPANG (PILIH KATA)';
    case 'drag_drop_text':
      return 'SERET & LEPAS KE TEKS';
    case 'numerical':
      return 'NUMERIK EKSAK';
    case 'description':
      return 'INFORMASI / WACANA';
    default:
      return 'PILIHAN GANDA';
  }
}

function resolveMultipleChoiceKeyIndex(q: Question): number | null {
  if (typeof q.correctAnswer === 'number' && Number.isFinite(q.correctAnswer)) {
    return q.correctAnswer;
  }
  const raw = String(q.correctAnswer ?? '').trim();
  if (!raw) return null;
  const asNum = Number(raw);
  if (Number.isFinite(asNum)) return asNum;
  if (/^[A-Za-z]$/.test(raw)) {
    return raw.toUpperCase().charCodeAt(0) - 65;
  }
  return null;
}

function buildAutoAnswerForQuestion(q: Question): AnswerValue | undefined {
  if (q.type === 'description') return undefined;

  if (q.type === 'multiple_choice') {
    const idx = resolveMultipleChoiceKeyIndex(q);
    if (idx !== null && idx >= 0 && idx < q.options.length) return idx;
    return q.options.length > 0 ? 0 : undefined;
  }

  if (q.type === 'multiple_select') {
    const expected = Array.isArray(q.correctAnswer)
      ? Array.from(
          new Set(
            q.correctAnswer
              .map(Number)
              .filter((n) => Number.isFinite(n) && n >= 0 && n < q.options.length)
          )
        ).sort((a, b) => a - b)
      : [];
    return expected.length > 0 ? expected : undefined;
  }

  if (q.type === 'true_false') {
    const expectedArr = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(Number)
      : [Number(q.correctAnswer) || 0];
    const count = Math.max(1, q.options.length);
    const map: Record<string, number> = {};
    for (let i = 0; i < count; i++) {
      map[String(i)] = expectedArr[i] === 1 ? 1 : 0;
    }
    return map;
  }

  if (q.type === 'matching') {
    const pairs = q.matchingPairs ?? [];
    if (pairs.length === 0) return undefined;
    const map: Record<string, string> = {};
    pairs.forEach((pair, idx) => {
      map[String(idx)] = pair.right;
    });
    return map;
  }

  if (q.type === 'ordering') {
    if (q.options.length === 0) return undefined;
    return q.options.map((_, idx) => idx);
  }

  if (q.type === 'cloze_select') {
    const blanks = q.clozeBlanks ?? [];
    if (blanks.length === 0) return undefined;
    const map: Record<string, number> = {};
    blanks.forEach((blank) => {
      map[String(blank.index)] = blank.correctIndex;
    });
    return map;
  }

  if (q.type === 'drag_drop_text') {
    const expectedAnswers = q.dragDropItems?.answers ?? [];
    if (expectedAnswers.length === 0) return undefined;
    const map: Record<string, string> = {};
    expectedAnswers.forEach((item) => {
      map[String(item.index)] = item.text;
    });
    return map;
  }

  if (q.type === 'numerical') {
    const val = q.numericalConfig?.answer ?? q.correctAnswer;
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val);
    }
    return undefined;
  }

  if (q.type === 'short_answer') {
    const text = String(q.correctAnswer ?? '').trim();
    return text || undefined;
  }

  if (q.type === 'essay') {
    const text =
      String(q.correctAnswer ?? '').trim() ||
      String(q.explanation ?? '').trim() ||
      'Jawaban simulasi sesuai kunci & rubrik penilaian.';
    return text;
  }

  return undefined;
}

function resolveExamLayoutModeSetting(exam: Exam): ExamLayoutMode {
  const rawProp =
    exam.layoutMode ?? (exam as Exam & { layout_mode?: string }).layout_mode;
  if (rawProp === 'tka') return 'tka';
  if (rawProp === 'standard') return 'standard';
  const localOpt = readLocalExamOptionsMap()[exam.id]?.layoutMode;
  return localOpt === 'tka' ? 'tka' : 'standard';
}

export const ExamRunner: React.FC<ExamRunnerProps> = ({
  exam,
  allQuestions,
  session,
  studentProfile,
  settings,
  isPreview: isPreviewProp,
  tokenVerified = false,
  cameraFallbackMode = false,
  onSyncProgress,
  onSubmitExam,
  onExit,
}) => {
  const [resultAvatarLoadError, setResultAvatarLoadError] = useState(false);
  const [resultCloudSynced, setResultCloudSynced] = useState<boolean | null>(null);
  const [retryingCloudSync, setRetryingCloudSync] = useState(false);
  const studentId = studentProfile?.id ?? session.student?.id ?? 'preview-admin';
  const autosaveKey = `cbt_exam_autosave_v1_${exam.id}_${studentId}`;
  const savedAttemptSnapshot = useMemo(() => {
    try {
      const raw = localStorage.getItem(autosaveKey);
      if (!raw) return null;
      return JSON.parse(raw) as {
        attemptId?: string;
        answers?: Record<string, AnswerValue>;
        flagged?: Record<string, boolean>;
        tabSwitches?: number;
        violations?: number;
        violationLogs?: ViolationLogEntry[];
        secondsLeft?: number;
        appliedExtraMinutes?: number;
        startedAt?: number;
        currentIndex?: number;
        questionOrderIds?: string[];
        gateVerified?: boolean;
        cameraFallbackMode?: boolean;
        pendingSync?: boolean;
        lastSyncedAt?: number;
        updatedAt?: number;
      };
    } catch {
      return null;
    }
  }, [autosaveKey]);
  const [liveProtectorPins, setLiveProtectorPins] = useState<Partial<ExamSecurityPins> | null>(
    null
  );
  const [liveExamToken, setLiveExamToken] = useState<string>(() => normalizeExamToken(exam.token));
  const [liveUseToken, setLiveUseToken] = useState<boolean>(() => Boolean(exam.useToken));
  const [gateVerified, setGateVerified] = useState<boolean>(
    () =>
      session.role !== 'student' ||
      Boolean(tokenVerified) ||
      Boolean(savedAttemptSnapshot?.gateVerified) ||
      !exam.useToken
  );
  const gateVerifiedRef = useRef<boolean>(gateVerified);
  gateVerifiedRef.current = gateVerified;
  const [checkingCloudTokenGate, setCheckingCloudTokenGate] = useState<boolean>(
    () =>
      session.role === 'student' &&
      !tokenVerified &&
      !savedAttemptSnapshot?.gateVerified
  );
  const [gateTokenInput, setGateTokenInput] = useState('');
  const [gatePinInput, setGatePinInput] = useState('');
  const [gateError, setGateError] = useState('');
  const [gateQrScannerOpen, setGateQrScannerOpen] = useState(false);

  const securityPins = useMemo<ExamSecurityPins>(() => {
    const resolved = resolveExamSecurityPins(exam, settings);
    return {
      entryPin: liveProtectorPins?.entryPin?.trim() || resolved.entryPin,
      proctorPin: liveProtectorPins?.proctorPin?.trim() || resolved.proctorPin,
      exitApkPin: liveProtectorPins?.exitApkPin?.trim() || resolved.exitApkPin,
    };
  }, [exam, liveProtectorPins, settings]);

  const [syncedCloudLayoutMode, setSyncedCloudLayoutMode] = useState<ExamLayoutMode | null>(null);

  // Tarik konfigurasi terbaru __ABSM_EXAM_PROTECTOR_CONFIG__ dari Supabase saat ExamRunner masuk
  const refreshProtectorPinsFromCloud = useCallback(() => {
    void syncAbsmExamProtectorFromSupabase(exam.id)
      .then((cfg) => {
        const examCfg = cfg.exams?.[exam.id];
        if (cfg.fromCloud || examCfg) {
          setLiveProtectorPins({
            entryPin: examCfg?.pinMasukUjian || cfg.pinMasukUjian,
            proctorPin: examCfg?.pinPengawas || cfg.pinPengawas,
            exitApkPin: cfg.pinKeluarApk || examCfg?.pinKeluarApk,
          });
          if (examCfg?.token || cfg.examToken) {
            setLiveExamToken(normalizeExamToken(examCfg?.token || cfg.examToken));
          }
          if (
            cfg.fromCloud &&
            (examCfg?.layoutMode === 'tka' || examCfg?.layoutMode === 'standard')
          ) {
            setSyncedCloudLayoutMode(examCfg.layoutMode);
          }
          const cloudUseToken =
            examCfg?.useToken !== undefined
              ? Boolean(examCfg.useToken)
              : examCfg?.requireToken !== undefined
                ? Boolean(examCfg.requireToken)
                : undefined;
          if (cloudUseToken !== undefined) {
            setLiveUseToken(cloudUseToken);
            if (
              cloudUseToken &&
              session.role === 'student' &&
              !tokenVerified &&
              !gateVerifiedRef.current
            ) {
              setGateVerified(false);
            }
          }
        }
      })
      .finally(() => {
        setCheckingCloudTokenGate(false);
      });
  }, [exam.id, session.role, tokenVerified]);

  useEffect(() => {
    refreshProtectorPinsFromCloud();
    const handleSynced = (e: Event) => {
      const cfg = (e as CustomEvent<AbsmProtectorSyncedConfig>).detail;
      if (!cfg) return;
      const examCfg = cfg.exams?.[exam.id];
      setLiveProtectorPins({
        entryPin: examCfg?.pinMasukUjian || cfg.pinMasukUjian,
        proctorPin: examCfg?.pinPengawas || cfg.pinPengawas,
        exitApkPin: cfg.pinKeluarApk || examCfg?.pinKeluarApk,
      });
      if (examCfg?.token || cfg.examToken) {
        setLiveExamToken(normalizeExamToken(examCfg?.token || cfg.examToken));
      }
      if (
        cfg.fromCloud &&
        (examCfg?.layoutMode === 'tka' || examCfg?.layoutMode === 'standard')
      ) {
        setSyncedCloudLayoutMode(examCfg.layoutMode);
      }
      const cloudUseToken =
        examCfg?.useToken !== undefined
          ? Boolean(examCfg.useToken)
          : examCfg?.requireToken !== undefined
            ? Boolean(examCfg.requireToken)
            : undefined;
      if (cloudUseToken !== undefined) {
        setLiveUseToken(cloudUseToken);
      }
    };
    window.addEventListener('absm-protector-config-synced', handleSynced);
    return () => {
      window.removeEventListener('absm-protector-config-synced', handleSynced);
    };
  }, [exam.id, refreshProtectorPinsFromCloud]);

  // Sinkronkan PIN Keluar APK terbaru ke Native Android Bridge (Exambro) saat ujian dibuka / PIN berubah
  useEffect(() => {
    syncExitPinToAndroidBridge(securityPins.exitApkPin, {
      examId: exam.id,
      token: liveExamToken,
    });
  }, [exam.id, liveExamToken, securityPins.exitApkPin]);

  // Latch question packet in session memory once loaded so navigating questions or parent updates never re-fetches or re-shuffles
  const latchedQuestionsRef = useRef<{ examId: string; questions: Question[] }>({
    examId: '',
    questions: [],
  });

  const examQuestionPacket = useMemo<Question[]>(() => {
    if (
      latchedQuestionsRef.current.examId === exam.id &&
      latchedQuestionsRef.current.questions.length > 0
    ) {
      return latchedQuestionsRef.current.questions;
    }
    const cachedPacket = getCachedExamQuestionsLocally(exam.id);
    const sourceQuestions = allQuestions.length > 0 ? allQuestions : (cachedPacket ?? []);
    const base = exam.questionIds
      .map((id) => sourceQuestions.find((q) => q.id === id))
      .filter((q): q is Question => Boolean(q));
    const effectiveBase = base.length > 0 ? base : sourceQuestions;

    if (effectiveBase.length > 0) {
      latchedQuestionsRef.current = { examId: exam.id, questions: effectiveBase };
      cacheExamQuestionsLocally(exam.id, effectiveBase);
    }
    return effectiveBase;
  }, [exam.id, exam.questionIds, allQuestions]);

  // Prepare question & option order once at exam start (using latched packet)
  const preparedQuestions = useMemo<PreparedQuestion[]>(() => {
    const effectiveBase = examQuestionPacket;

    const orderedQuestions = (() => {
      const savedOrder = savedAttemptSnapshot?.questionOrderIds;
      if (Array.isArray(savedOrder) && savedOrder.length > 0) {
        const byId = new Map(effectiveBase.map((item) => [item.id, item]));
        const restored: Question[] = [];
        const seen = new Set<string>();
        for (const qid of savedOrder) {
          const found = byId.get(qid);
          if (found && !seen.has(found.id)) {
            restored.push(found);
            seen.add(found.id);
          }
        }
        for (const item of effectiveBase) {
          if (!seen.has(item.id)) {
            restored.push(item);
            seen.add(item.id);
          }
        }
        if (restored.length > 0) {
          return restored;
        }
      }
      return exam.shuffleQuestions
        ? shuffleIndices(effectiveBase.length).map((i) => effectiveBase[i])
        : effectiveBase;
    })();

    return orderedQuestions.map((q) => {
      const matchingRights = Array.from(
        new Set((q.matchingPairs ?? []).map((p) => p.right).filter(Boolean))
      );
      const matchingOrder = shuffleIndices(matchingRights.length);
      if (
        q.type === 'matching' &&
        matchingOrder.length >= 2 &&
        matchingOrder.every((v, i) => v === i)
      ) {
        [matchingOrder[0], matchingOrder[1]] = [matchingOrder[1], matchingOrder[0]];
      }
      const matchingChoices = matchingOrder.map((i) => matchingRights[i]);

      let initialOrdering = shuffleIndices(q.options.length);
      if (
        q.type === 'ordering' &&
        initialOrdering.length >= 2 &&
        initialOrdering.every((v, i) => v === i)
      ) {
        [initialOrdering[0], initialOrdering[1]] = [initialOrdering[1], initialOrdering[0]];
      }

      const clozeOptionOrders: Record<number, number[]> = {};
      (q.clozeBlanks ?? []).forEach((blank) => {
        clozeOptionOrders[blank.index] = exam.shuffleOptions
          ? shuffleIndices(blank.choices.length)
          : blank.choices.map((_, idx) => idx);
      });

      const rawPool = buildDragDropWordPool(q.dragDropItems);
      const dragDropPool = shuffleIndices(rawPool.length).map((i) => rawPool[i]);

      return {
        question: q,
        optionOrder:
          exam.shuffleOptions && (q.type === 'multiple_choice' || q.type === 'multiple_select')
            ? shuffleOptionIndices(q.options)
            : q.options.map((_, idx) => idx),
        matchingChoices,
        initialOrdering,
        clozeOptionOrders,
        dragDropPool,
      };
    });
  }, [
    exam.shuffleQuestions,
    exam.shuffleOptions,
    examQuestionPacket,
    savedAttemptSnapshot?.questionOrderIds,
  ]);

  const preparedQuestionIdsRef = useRef<string[]>(preparedQuestions.map((p) => p.question.id));
  preparedQuestionIdsRef.current = preparedQuestions.map((p) => p.question.id);

  const attemptIdRef = useRef<string>(
    savedAttemptSnapshot?.attemptId ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `attempt-${Date.now()}`)
  );

  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    const savedIdx = savedAttemptSnapshot?.currentIndex;
    if (typeof savedIdx === 'number' && Number.isFinite(savedIdx) && savedIdx >= 0) {
      return Math.min(Math.floor(savedIdx), Math.max(0, preparedQuestions.length - 1));
    }
    return 0;
  });

  useEffect(() => {
    if (preparedQuestions.length > 0 && currentIndex >= preparedQuestions.length) {
      setCurrentIndex(preparedQuestions.length - 1);
    }
  }, [preparedQuestions.length, currentIndex]);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(
    () => savedAttemptSnapshot?.answers ?? {}
  );
  const [flagged, setFlagged] = useState<Record<string, boolean>>(
    () => savedAttemptSnapshot?.flagged ?? {}
  );
  const hasRestoredSavedTimer = Boolean(
    savedAttemptSnapshot?.secondsLeft && savedAttemptSnapshot.secondsLeft > 0
  );
  const initialAppliedExtraMinutes =
    hasRestoredSavedTimer &&
    typeof savedAttemptSnapshot?.appliedExtraMinutes === 'number' &&
    Number.isFinite(savedAttemptSnapshot.appliedExtraMinutes) &&
    savedAttemptSnapshot.appliedExtraMinutes > 0
      ? Math.floor(savedAttemptSnapshot.appliedExtraMinutes)
      : 0;
  const [secondsLeft, setSecondsLeft] = useState(() =>
    hasRestoredSavedTimer
      ? (savedAttemptSnapshot!.secondsLeft as number)
      : exam.durationMinutes * 60
  );
  // Nilai menit tambahan yang sudah diterapkan pada sesi ujian ini (awal 0 jika timer baru, atau dipulihkan bersama secondsLeft)
  const needsFreshExtraTimeResetRef = useRef<boolean>(!hasRestoredSavedTimer);
  const appliedExtraMinutesRef = useRef<number>(initialAppliedExtraMinutes);
  const [appliedExtraMinutes, setAppliedExtraMinutes] = useState<number>(
    initialAppliedExtraMinutes
  );
  const [extraTimeToast, setExtraTimeToast] = useState<string>('');
  const extraTimeToastTimerRef = useRef<number | null>(null);
  const [tabSwitches, setTabSwitches] = useState(() => savedAttemptSnapshot?.tabSwitches ?? 0);
  const [violations, setViolations] = useState(() => savedAttemptSnapshot?.violations ?? 0);
  const [violationLogs, setViolationLogs] = useState<ViolationLogEntry[]>(() =>
    Array.isArray(savedAttemptSnapshot?.violationLogs) ? savedAttemptSnapshot.violationLogs : []
  );
  const [tabWarning, setTabWarning] = useState(false);
  const [tabWarningReason, setTabWarningReason] = useState('Perpindahan tab / keluar fokus terdeteksi');
  const [securityNotice, setSecurityNotice] = useState('');
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [securityModalReason, setSecurityModalReason] = useState('');
  const [fullscreenSupported] = useState(
    () =>
      typeof document !== 'undefined' &&
      !isAndroidDeviceOrExambro() &&
      typeof document.documentElement?.requestFullscreen === 'function'
  );
  const [fullscreenBlockedByPolicy, setFullscreenBlockedByPolicy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [proctorPinInput, setProctorPinInput] = useState('');
  const [proctorPinError, setProctorPinError] = useState('');
  const [exitPinInput, setExitPinInput] = useState('');
  const [exitPinError, setExitPinError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<ExamResult | null>(null);
  const [completedDurationSeconds, setCompletedDurationSeconds] = useState<number>(0);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [activeDropBlank, setActiveDropBlank] = useState<number | null>(null);
  const [draggedOrderIdx, setDraggedOrderIdx] = useState<number | null>(null);

  const allowingExitRef = useRef(false);
  const lastViolationAtRef = useRef(0);
  const lastFullscreenAttemptAtRef = useRef(0);
  const nativeExitDialogActiveRef = useRef(false);
  const exitDialogGraceUntilRef = useRef(0);
  const unlockGraceUntilRef = useRef(0);
  const pendingVisibilityViolationTimerRef = useRef<number | null>(null);
  const wasFullscreenRef = useRef(
    typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );
  const historyGuardPushedRef = useRef(false);
  const baselineViewportRef = useRef<{ width: number; height: number } | null>(null);
  const securityNoticeTimerRef = useRef<number | null>(null);

  // Deteksi AI Lokal dikontrol oleh kolom app_settings.ai_camera_master_enabled (ON = default aktif, OFF = kamera mati hemat baterai),
  // sedangkan saklar per ujian khusus mengontrol izin streaming video live wajah siswa (On-Demand).
  const [aiProctoringEnabled, setAiProctoringEnabled] = useState<boolean>(() =>
    typeof settings?.aiCameraMasterEnabled === 'boolean' ? settings.aiCameraMasterEnabled : true
  );
  const aiProctoringEnabledRef = useRef<boolean>(aiProctoringEnabled);
  aiProctoringEnabledRef.current = aiProctoringEnabled;
  const [aiSensitivityMode, setAiSensitivityMode] = useState<AiProctoringSensitivityMode>(() =>
    settings?.aiSensitivityMode === 'strict' ||
    settings?.aiSensitivityMode === 'normal' ||
    settings?.aiSensitivityMode === 'relaxed'
      ? settings.aiSensitivityMode
      : 'normal'
  );
  const aiSensitivityModeRef = useRef<AiProctoringSensitivityMode>(aiSensitivityMode);
  aiSensitivityModeRef.current = aiSensitivityMode;
  const [bathroomPermitStartedAt, setBathroomPermitStartedAt] = useState<string | null>(() =>
    studentId &&
    Array.isArray(settings?.bathroomBreakStudents) &&
    settings.bathroomBreakStudents.includes(studentId)
      ? new Date().toISOString()
      : null
  );
  const bathroomPermitStartedAtRef = useRef<string | null>(bathroomPermitStartedAt);
  bathroomPermitStartedAtRef.current = bathroomPermitStartedAt;
  const [bathroomPermitElapsedSeconds, setBathroomPermitElapsedSeconds] = useState<number>(0);

  useEffect(() => {
    if (!bathroomPermitStartedAt) {
      setBathroomPermitElapsedSeconds(0);
      return;
    }
    const updateElapsed = () => {
      const startMs = Date.parse(bathroomPermitStartedAt);
      if (Number.isFinite(startMs)) {
        setBathroomPermitElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
      }
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [bathroomPermitStartedAt]);

  const [examLiveVideoToggleEnabled, setExamLiveVideoToggleEnabled] = useState<boolean>(() =>
    Boolean(exam.enableAiProctoring)
  );
  const examLiveVideoToggleEnabledRef = useRef<boolean>(Boolean(exam.enableAiProctoring));
  examLiveVideoToggleEnabledRef.current = examLiveVideoToggleEnabled;
  const [cameraUnavailableFallback] = useState<boolean>(() =>
    Boolean(cameraFallbackMode || savedAttemptSnapshot?.cameraFallbackMode)
  );
  const cameraUnavailableFallbackRef = useRef<boolean>(cameraUnavailableFallback);
  cameraUnavailableFallbackRef.current = cameraUnavailableFallback;
  const activatedSilentlyMidExamRef = useRef<boolean>(true);
  const requiresAiCamera = aiProctoringEnabled && !cameraUnavailableFallback;

  useEffect(() => {
    const nextPropEnabled = Boolean(exam.enableAiProctoring);
    if (nextPropEnabled !== examLiveVideoToggleEnabledRef.current) {
      examLiveVideoToggleEnabledRef.current = nextPropEnabled;
      setExamLiveVideoToggleEnabled(nextPropEnabled);
      if (!nextPropEnabled) {
        latestSnapshotRef.current = undefined;
      }
    }
  }, [exam.enableAiProctoring]);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'requesting' | 'granted' | 'denied'>(
    () => (cameraUnavailableFallback ? 'idle' : 'requesting')
  );
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<FormattedCameraError | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const stopCameraStream = useCallback(() => {
    const stream = cameraStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
      cameraStreamRef.current = null;
    }
    setCameraStream(null);
  }, []);

  const requestCameraAccess = useCallback(async () => {
    if (!aiProctoringEnabledRef.current) return;
    stopCameraStream();
    setCameraStatus('requesting');
    setCameraError(null);

    try {
      const { stream } = await requestFrontCameraStream({
        idealWidth: 320,
        idealHeight: 240,
        includeAudio: false,
      });

      if (!aiProctoringEnabledRef.current || submittedRef.current) {
        stream.getTracks().forEach((track) => {
          try {
            track.onended = null;
            track.stop();
          } catch {
            // Ignore
          }
        });
        setCameraStatus('idle');
        return;
      }

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          if (!submittedRef.current && aiProctoringEnabledRef.current) {
            cameraStreamRef.current = null;
            setCameraStream(null);
            setCameraStatus('denied');
            setCameraError({
              code: 'TrackEnded',
              title: 'Koneksi Kamera Terputus',
              message:
                'Koneksi kamera terputus atau izin kamera dicabut saat ujian berlangsung.',
              technicalDetail: '[TrackEnded] Video track berakhir secara tak terduga.',
            });
          }
        };
      }

      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setCameraStatus('granted');
    } catch (err) {
      if (!aiProctoringEnabledRef.current) {
        setCameraStatus('idle');
        setCameraError(null);
        return;
      }
      console.warn('[ExamRunner AI Camera] getUserMedia error:', err);
      setCameraStatus('denied');
      setCameraError(formatGetUserMediaError(err, 'camera'));
    }
  }, [stopCameraStream]);

  useEffect(() => {
    if (!requiresAiCamera || submittedResult) {
      stopCameraStream();
      setCameraStatus('idle');
      setCameraError(null);
      return;
    }
    void requestCameraAccess();
    return () => {
      stopCameraStream();
    };
  }, [requiresAiCamera, submittedResult, requestCameraAccess, stopCameraStream]);

  // Kamera deteksi AI selalu berjalan diam-diam di latar belakang tanpa memblokir layar soal siswa
  const isCameraBlocked = false;

  // Accessibility & Navigation Map States
  const [fontScale, setFontScale] = useState<FontScale>('base');
  const [highContrast, setHighContrast] = useState(false);
  const [mapFilter, setMapFilter] = useState<MapFilter>('all');
  const [lastSavedTime, setLastSavedTime] = useState<string>(() => {
    const ts = savedAttemptSnapshot?.updatedAt;
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
      const d = new Date(ts);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    }
    return '';
  });
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'synced' | 'syncing' | 'offline_pending'
  >(() => {
    const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offlineNow || savedAttemptSnapshot?.pendingSync) {
      return 'offline_pending';
    }
    return 'synced';
  });

  const initialStartTime = useMemo(() => {
    const now = Date.now();
    if (
      typeof savedAttemptSnapshot?.startedAt === 'number' &&
      Number.isFinite(savedAttemptSnapshot.startedAt) &&
      savedAttemptSnapshot.startedAt > 0 &&
      savedAttemptSnapshot.startedAt <= now
    ) {
      return savedAttemptSnapshot.startedAt;
    }
    if (
      typeof savedAttemptSnapshot?.secondsLeft === 'number' &&
      savedAttemptSnapshot.secondsLeft > 0
    ) {
      const elapsedFromTimer = Math.max(
        0,
        exam.durationMinutes * 60 - savedAttemptSnapshot.secondsLeft
      );
      if (elapsedFromTimer > 0) {
        return now - elapsedFromTimer * 1000;
      }
    }
    return now;
  }, [exam.durationMinutes, savedAttemptSnapshot]);

  const startedAtRef = useRef<number>(initialStartTime);
  const submittedRef = useRef(false);
  const dirtyRef = useRef(Boolean(savedAttemptSnapshot?.pendingSync));
  const pendingSyncRef = useRef(Boolean(savedAttemptSnapshot?.pendingSync));
  const lastSyncedAtRef = useRef<number | undefined>(savedAttemptSnapshot?.lastSyncedAt);
  const syncInFlightRef = useRef(false);
  const debouncedSyncTimerRef = useRef<number | null>(null);
  const latestProgressRef = useRef({
    answers,
    flagged,
    tabSwitches,
    violations,
    violationLogs,
    secondsLeft,
    currentIndex,
  });

  const writeLocalAutosaveSnapshot = useCallback(
    (overrides?: {
      answers?: Record<string, AnswerValue>;
      flagged?: Record<string, boolean>;
      tabSwitches?: number;
      violations?: number;
      violationLogs?: ViolationLogEntry[];
      secondsLeft?: number;
      currentIndex?: number;
      gateVerified?: boolean;
      pendingSync?: boolean;
      lastSyncedAt?: number;
    }) => {
      if (submittedRef.current) return;
      const base = latestProgressRef.current;
      const nextAnswers = overrides?.answers ?? base.answers;
      const nextFlagged = overrides?.flagged ?? base.flagged;
      const nextTabSwitches = overrides?.tabSwitches ?? base.tabSwitches;
      const nextViolations = overrides?.violations ?? base.violations;
      const nextViolationLogs = overrides?.violationLogs ?? base.violationLogs;
      const nextSecondsLeft = overrides?.secondsLeft ?? base.secondsLeft;
      const nextCurrentIndex = overrides?.currentIndex ?? base.currentIndex;
      const nextGateVerified = overrides?.gateVerified ?? gateVerifiedRef.current;
      const nextPendingSync = overrides?.pendingSync ?? pendingSyncRef.current;
      const nextLastSyncedAt = overrides?.lastSyncedAt ?? lastSyncedAtRef.current;

      latestProgressRef.current = {
        answers: nextAnswers,
        flagged: nextFlagged,
        tabSwitches: nextTabSwitches,
        violations: nextViolations,
        violationLogs: nextViolationLogs,
        secondsLeft: nextSecondsLeft,
        currentIndex: nextCurrentIndex,
      };
      pendingSyncRef.current = nextPendingSync;
      if (nextLastSyncedAt !== undefined) {
        lastSyncedAtRef.current = nextLastSyncedAt;
      }

      try {
        localStorage.setItem(
          autosaveKey,
          JSON.stringify({
            attemptId: attemptIdRef.current,
            answers: nextAnswers,
            flagged: nextFlagged,
            tabSwitches: nextTabSwitches,
            violations: nextViolations,
            violationLogs: nextViolationLogs,
            secondsLeft: nextSecondsLeft,
            appliedExtraMinutes: appliedExtraMinutesRef.current,
            startedAt: startedAtRef.current,
            currentIndex: nextCurrentIndex,
            questionOrderIds: preparedQuestionIdsRef.current,
            gateVerified: nextGateVerified,
            cameraFallbackMode: cameraUnavailableFallbackRef.current,
            pendingSync: nextPendingSync,
            lastSyncedAt: nextLastSyncedAt,
            updatedAt: Date.now(),
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    [autosaveKey]
  );

  useEffect(() => {
    latestProgressRef.current = {
      answers,
      flagged,
      tabSwitches,
      violations,
      violationLogs,
      secondsLeft,
      currentIndex,
    };
    if (submittedResult || submittedRef.current) return;
    writeLocalAutosaveSnapshot();
  }, [
    answers,
    flagged,
    tabSwitches,
    violations,
    violationLogs,
    secondsLeft,
    appliedExtraMinutes,
    currentIndex,
    gateVerified,
    submittedResult,
    writeLocalAutosaveSnapshot,
  ]);

  useEffect(() => {
    const persistBeforeUnload = () => {
      if (!submittedRef.current) {
        writeLocalAutosaveSnapshot();
      }
    };
    window.addEventListener('pagehide', persistBeforeUnload);
    window.addEventListener('beforeunload', persistBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', persistBeforeUnload);
      window.removeEventListener('beforeunload', persistBeforeUnload);
    };
  }, [writeLocalAutosaveSnapshot]);

  const isRealStudentSession =
    session.role === 'student' && Boolean(session.student?.id) && studentId !== 'preview-admin';
  const isPreview =
    session.role !== 'student' &&
    !isRealStudentSession &&
    !session.student &&
    (isPreviewProp ?? true);
  const [showAnswerKey, setShowAnswerKey] = useState(false);
  const [autoAnswerDone, setAutoAnswerDone] = useState(false);
  const [bypassLockdownWarning, setBypassLockdownWarning] = useState<boolean>(() => isPreview);
  const [aiAuditOpen, setAiAuditOpen] = useState(false);
  const [premiumAuditorModalOpen, setPremiumAuditorModalOpen] = useState(false);
  const [tkaDaftarSoalOpen, setTkaDaftarSoalOpen] = useState(false);
  const [tkaInfoSoalOpen, setTkaInfoSoalOpen] = useState(false);

  const canUseAiAuditor = isAdminAccountSession(session);
  const auditQuestions = useMemo(
    () => preparedQuestions.map((p) => p.question),
    [preparedQuestions]
  );

  const handleOpenAiAuditor = () => {
    if (!canUseAiAuditor) {
      setPremiumAuditorModalOpen(true);
      return;
    }
    setAiAuditOpen(true);
  };

  // Format tampilan layar ujian sepenuhnya mengikuti pengaturan guru pada paket ujian (tidak bisa diubah siswa)
  const activeLayoutMode: ExamLayoutMode = useMemo(() => {
    if (syncedCloudLayoutMode === 'tka' || syncedCloudLayoutMode === 'standard') {
      return syncedCloudLayoutMode;
    }
    return resolveExamLayoutModeSetting(exam);
  }, [exam, syncedCloudLayoutMode]);

  const autoAnswerFeedbackTimerRef = useRef<number | null>(null);
  const showPreviewAnswerKey = isPreview && showAnswerKey;
  const effectiveBypassLockdownWarning = isPreview && bypassLockdownWarning;
  const bypassLockdownWarningRef = useRef<boolean>(effectiveBypassLockdownWarning);
  bypassLockdownWarningRef.current = effectiveBypassLockdownWarning;

  useEffect(() => {
    if (effectiveBypassLockdownWarning) {
      if (pendingVisibilityViolationTimerRef.current) {
        window.clearTimeout(pendingVisibilityViolationTimerRef.current);
        pendingVisibilityViolationTimerRef.current = null;
      }
    }
  }, [effectiveBypassLockdownWarning]);

  useEffect(() => {
    return () => {
      if (autoAnswerFeedbackTimerRef.current) {
        window.clearTimeout(autoAnswerFeedbackTimerRef.current);
      }
    };
  }, []);

  const cameraActiveNow = Boolean(requiresAiCamera && cameraStatus === 'granted' && cameraStream);

  const [faceStatus, setFaceStatus] = useState<ProctoringFaceStatus>(() =>
    cameraUnavailableFallback ? 'camera_unavailable' : requiresAiCamera ? 'waiting' : 'no_camera'
  );
  const latestSnapshotRef = useRef<string | undefined>(undefined);
  const faceStatusRef = useRef<ProctoringFaceStatus>(faceStatus);
  faceStatusRef.current = cameraUnavailableFallback
    ? 'camera_unavailable'
    : cameraActiveNow
      ? faceStatus
      : requiresAiCamera
        ? 'waiting'
        : 'no_camera';
  const cameraActiveRef = useRef<boolean>(cameraActiveNow);
  cameraActiveRef.current = cameraActiveNow;
  const currentIndexRef = useRef<number>(currentIndex);
  currentIndexRef.current = currentIndex;
  const answeredCountRef = useRef<number>(0);
  const totalQuestionsRef = useRef<number>(preparedQuestions.length);
  totalQuestionsRef.current = preparedQuestions.length;

  const lastCloudHeartbeatAtRef = useRef<number>(0);
  const [isLiveWatchedByAdmin, setIsLiveWatchedByAdmin] = useState(false);
  const isLiveWatchedByAdminRef = useRef(false);
  const liveMonitoredStudentIdRef = useRef<string | null>(
    typeof settings?.liveMonitoredStudentId === 'string' &&
      settings.liveMonitoredStudentId.trim()
      ? settings.liveMonitoredStudentId.trim()
      : null
  );

  const applyLiveWatchedState = useCallback((watched: boolean) => {
    if (isLiveWatchedByAdminRef.current === watched) return;
    isLiveWatchedByAdminRef.current = watched;
    setIsLiveWatchedByAdmin(watched);
    if (!watched) {
      latestSnapshotRef.current = undefined;
      supabaseDb.stopLiveCameraFrameBroadcast();
    }
  }, []);

  const recomputeLiveWatchedState = useCallback(() => {
    const shouldStream = Boolean(
      isRealStudentSession &&
        !cameraUnavailableFallbackRef.current &&
        aiProctoringEnabledRef.current &&
        examLiveVideoToggleEnabledRef.current &&
        liveMonitoredStudentIdRef.current === studentId
    );
    applyLiveWatchedState(shouldStream);
  }, [applyLiveWatchedState, isRealStudentSession, studentId]);

  useEffect(() => {
    recomputeLiveWatchedState();
  }, [aiProctoringEnabled, examLiveVideoToggleEnabled, recomputeLiveWatchedState]);

  const applyProctoringRuntimeConfig = useCallback(
    (cfg?: GlobalProctoringRuntimeConfig | null) => {
      if (!cfg) return;
      const nextMaster =
        typeof cfg.masterAiCameraEnabled === 'boolean' ? cfg.masterAiCameraEnabled : true;
      if (!nextMaster) {
        // Begitu ai_camera_master_enabled bernilai false, langsung hentikan seluruh trek kamera
        stopCameraStream();
        setCameraStatus('idle');
        setCameraError(null);
        latestSnapshotRef.current = undefined;
        applyLiveWatchedState(false);
      }
      if (nextMaster !== aiProctoringEnabledRef.current) {
        aiProctoringEnabledRef.current = nextMaster;
        setAiProctoringEnabled(nextMaster);
      }
      if (
        cfg.sensitivityMode === 'strict' ||
        cfg.sensitivityMode === 'normal' ||
        cfg.sensitivityMode === 'relaxed'
      ) {
        if (cfg.sensitivityMode !== aiSensitivityModeRef.current) {
          aiSensitivityModeRef.current = cfg.sensitivityMode;
          setAiSensitivityMode(cfg.sensitivityMode);
        }
      }
      if ('liveMonitoredStudentId' in cfg) {
        liveMonitoredStudentIdRef.current =
          typeof cfg.liveMonitoredStudentId === 'string' && cfg.liveMonitoredStudentId.trim()
            ? cfg.liveMonitoredStudentId.trim()
            : null;
      }
      const inBathroomBreakList = Boolean(
        studentId &&
          ((Array.isArray(cfg.bathroomBreakStudents) &&
            cfg.bathroomBreakStudents.includes(studentId)) ||
            (cfg.bathroomPermits && typeof cfg.bathroomPermits[studentId] === 'string'))
      );
      const nextPermit = inBathroomBreakList
        ? (cfg.bathroomPermits && typeof cfg.bathroomPermits[studentId] === 'string'
            ? cfg.bathroomPermits[studentId]
            : null) ||
          bathroomPermitStartedAtRef.current ||
          new Date().toISOString()
        : null;
      if (nextPermit !== bathroomPermitStartedAtRef.current) {
        bathroomPermitStartedAtRef.current = nextPermit;
        setBathroomPermitStartedAt(nextPermit);
      }
      recomputeLiveWatchedState();
    },
    [applyLiveWatchedState, recomputeLiveWatchedState, stopCameraStream, studentId]
  );

  const sendLiveProctoringPing = useCallback(
    (includeSnapshot = false, forceCloud = false) => {
      if (!isRealStudentSession || submittedRef.current || !session.student) return;
      const latest = latestProgressRef.current;
      const spent = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const effectiveCameraActive = Boolean(
        !cameraUnavailableFallbackRef.current &&
          aiProctoringEnabledRef.current &&
          cameraActiveRef.current
      );
      const effectiveFaceStatus: ProctoringFaceStatus = cameraUnavailableFallbackRef.current
        ? 'camera_unavailable'
        : effectiveCameraActive
          ? faceStatusRef.current
          : aiProctoringEnabledRef.current
            ? 'waiting'
            : 'no_camera';
      const allowOnDemandSnapshot =
        includeSnapshot &&
        effectiveCameraActive &&
        examLiveVideoToggleEnabledRef.current &&
        isLiveWatchedByAdminRef.current;
      const snapshotPayload = allowOnDemandSnapshot ? latestSnapshotRef.current : undefined;

      void api.sendProctoringHeartbeat({
        sessionId: attemptIdRef.current,
        studentId,
        studentName: session.name,
        studentNisn: session.student.nisn,
        className: session.student.className,
        photoUrl: session.student.photoUrl,
        examId: exam.id,
        examTitle: exam.title,
        subject: exam.subject,
        activityStatus: 'in_exam',
        answeredCount: answeredCountRef.current,
        totalQuestions: totalQuestionsRef.current,
        currentQuestionIndex: currentIndexRef.current,
        tabSwitches: latest.tabSwitches,
        violations: latest.violations,
        violationLogs: latest.violationLogs,
        durationSpentSeconds: spent,
        cameraActive: effectiveCameraActive,
        faceStatus: effectiveFaceStatus,
        bathroomPermitStartedAt: bathroomPermitStartedAtRef.current,
        snapshotDataUrl: snapshotPayload,
        role: session.role,
        isAdminPreview: false,
      });

      const now = Date.now();
      if (forceCloud || includeSnapshot || now - lastCloudHeartbeatAtRef.current >= 2500) {
        lastCloudHeartbeatAtRef.current = now;
        void supabaseDb.sendStudentProctoringHeartbeat({
          sessionId: attemptIdRef.current,
          studentId,
          studentName: session.name,
          studentNisn: session.student.nisn,
          className: session.student.className,
          photoUrl: session.student.photoUrl,
          examId: exam.id,
          examTitle: exam.title,
          subject: exam.subject,
          status: 'in_exam',
          answeredCount: answeredCountRef.current,
          totalQuestions: totalQuestionsRef.current,
          currentQuestionIndex: currentIndexRef.current,
          tabSwitches: latest.tabSwitches,
          violations: latest.violations,
          violationLogs: latest.violationLogs,
          durationSpentSeconds: spent,
          cameraActive: effectiveCameraActive,
          faceStatus: effectiveFaceStatus,
          bathroomPermitStartedAt: bathroomPermitStartedAtRef.current,
          snapshotDataUrl: snapshotPayload,
        });
      }
    },
    [
      exam.id,
      exam.subject,
      exam.title,
      isRealStudentSession,
      session,
      studentId,
    ]
  );

  // Sinkronisasi real-time Saklar Master AI, Sensitivitas AI, Izin Kamar Mandi, exams.video_live_enabled, dan app_settings.live_monitored_student_id dari Supabase:
  const syncRemoteProctoringStatus = useCallback(async () => {
    if (submittedRef.current) return;
    const [remoteLiveVideoEnabled, cloudWatchTarget, cloudRuntimeCfg] = await Promise.all([
      supabaseDb.fetchExamProctoringEnabled(exam.id),
      isRealStudentSession ? supabaseDb.fetchProctoringWatchTarget() : Promise.resolve(null),
      supabaseDb.getProctoringRuntimeConfig(),
    ]);
    if (submittedRef.current) return;

    if (remoteLiveVideoEnabled !== null) {
      examLiveVideoToggleEnabledRef.current = remoteLiveVideoEnabled;
      setExamLiveVideoToggleEnabled(remoteLiveVideoEnabled);
      if (!remoteLiveVideoEnabled) {
        latestSnapshotRef.current = undefined;
      }
    }

    // Prioritaskan pengaturan global Proctoring AI dari tabel app_settings Supabase
    applyProctoringRuntimeConfig(cloudRuntimeCfg);

    if (isRealStudentSession) {
      const resolvedWatchId =
        cloudRuntimeCfg && 'liveMonitoredStudentId' in cloudRuntimeCfg
          ? (cloudRuntimeCfg.liveMonitoredStudentId ?? cloudWatchTarget ?? null)
          : (cloudWatchTarget ?? null);
      liveMonitoredStudentIdRef.current = resolvedWatchId;
      recomputeLiveWatchedState();
    }
  }, [applyProctoringRuntimeConfig, exam.id, isRealStudentSession, recomputeLiveWatchedState]);

  const applyProctoringRuntimeConfigRef = useRef(applyProctoringRuntimeConfig);
  applyProctoringRuntimeConfigRef.current = applyProctoringRuntimeConfig;
  const recomputeLiveWatchedStateRef = useRef(recomputeLiveWatchedState);
  recomputeLiveWatchedStateRef.current = recomputeLiveWatchedState;
  const sendLiveProctoringPingRef = useRef(sendLiveProctoringPing);
  sendLiveProctoringPingRef.current = sendLiveProctoringPing;
  const syncRemoteProctoringStatusRef = useRef(syncRemoteProctoringStatus);
  syncRemoteProctoringStatusRef.current = syncRemoteProctoringStatus;

  // Berlangganan perubahan app_settings & exams.video_live_enabled secara real-time via Supabase Realtime (stabil per sesi ujian)
  useEffect(() => {
    if (submittedResult) return;
    void syncRemoteProctoringStatusRef.current();

    const unsubRuntime = supabaseDb.subscribeProctoringRuntimeConfig((cfg) => {
      applyProctoringRuntimeConfigRef.current(cfg);
      if (isRealStudentSession) {
        sendLiveProctoringPingRef.current(false, true);
      }
    });

    const unsubExamVideoLive = supabaseDb.subscribeExamVideoLive(exam.id, (enabled) => {
      examLiveVideoToggleEnabledRef.current = enabled;
      setExamLiveVideoToggleEnabled(enabled);
      if (!enabled) {
        latestSnapshotRef.current = undefined;
      }
      recomputeLiveWatchedStateRef.current();
    });

    const unsubWatchTarget = isRealStudentSession
      ? supabaseDb.subscribeWatchTarget((targetStudentId) => {
          liveMonitoredStudentIdRef.current = targetStudentId;
          recomputeLiveWatchedStateRef.current();
        })
      : () => {};

    return () => {
      unsubRuntime();
      unsubExamVideoLive();
      unsubWatchTarget();
    };
  }, [exam.id, isRealStudentSession, submittedResult]);

  // Cadangan safety-check jarang (45 detik saat tab aktif) + heartbeat pengawas ter-throttle (15 detik) + resinkronisasi saat kembali online/visible
  useEffect(() => {
    if (submittedResult) return;
    if (isRealStudentSession) {
      sendLiveProctoringPingRef.current(false, true);
    }

    const handleResumeSync = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncRemoteProctoringStatusRef.current();
      if (isRealStudentSession) {
        sendLiveProctoringPingRef.current(
          aiProctoringEnabledRef.current &&
            examLiveVideoToggleEnabledRef.current &&
            isLiveWatchedByAdminRef.current,
          false
        );
      }
    };

    window.addEventListener('online', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);

    const statusSafetyTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncRemoteProctoringStatusRef.current();
    }, 45_000);

    const heartbeatTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isRealStudentSession) {
        sendLiveProctoringPingRef.current(
          aiProctoringEnabledRef.current &&
            examLiveVideoToggleEnabledRef.current &&
            isLiveWatchedByAdminRef.current,
          true
        );
      }
    }, 15_000);

    return () => {
      window.removeEventListener('online', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.clearInterval(statusSafetyTimer);
      window.clearInterval(heartbeatTimer);
    };
  }, [isRealStudentSession, submittedResult]);

  // Catat log informatif & kirim status langsung ke Proctoring AI pengawas jika siswa masuk tanpa kamera (perangkat rusak/tidak terdeteksi)
  const fallbackLoggedRef = useRef<boolean>(false);
  useEffect(() => {
    if (!cameraUnavailableFallback || !isRealStudentSession || submittedResult) return;
    if (!fallbackLoggedRef.current) {
      fallbackLoggedRef.current = true;
      const fallbackDesc = 'Masuk Tanpa Kamera (Perangkat Tidak Terdeteksi)';
      setViolationLogs((prev) => {
        if (prev.some((entry) => entry.description === fallbackDesc)) {
          return prev;
        }
        const nextLogs: ViolationLogEntry[] = [
          ...prev,
          {
            type: 'other',
            description: fallbackDesc,
            timestamp: new Date().toISOString(),
          },
        ];
        latestProgressRef.current = {
          ...latestProgressRef.current,
          violationLogs: nextLogs,
        };
        writeLocalAutosaveSnapshot({ violationLogs: nextLogs });
        return nextLogs;
      });
    }
    const timer = window.setTimeout(() => {
      sendLiveProctoringPing(false, true);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    cameraUnavailableFallback,
    isRealStudentSession,
    sendLiveProctoringPing,
    submittedResult,
    writeLocalAutosaveSnapshot,
  ]);

  // Clean up server presence & live broadcast channel when leaving exam runner
  useEffect(() => {
    if (!isRealStudentSession) return;
    return () => {
      supabaseDb.stopLiveCameraFrameBroadcast();
      void api.leaveProctoringSession({ studentId, examId: exam.id });
    };
  }, [exam.id, isRealStudentSession, studentId]);

  // Tambahan Waktu Darurat per Siswa (reset ke 0 saat ujian baru, cek saat muat + listener real-time + polling tiap 5 detik tanpa reload & tanpa reset jawaban)
  const applyRemoteExtraMinutes = useCallback(
    (latestExtraMinutes: number) => {
      if (submittedRef.current) return;
      const cleanLatest = Math.max(0, Math.floor(Number(latestExtraMinutes) || 0));
      if (cleanLatest < appliedExtraMinutesRef.current) {
        // Sinkronkan ulang ke bawah jika catatan tambahan waktu direset pengawas
        const removedSeconds = (appliedExtraMinutesRef.current - cleanLatest) * 60;
        const maxAllowedSeconds = Math.max(60, (exam.durationMinutes + cleanLatest) * 60);
        appliedExtraMinutesRef.current = cleanLatest;
        setAppliedExtraMinutes(cleanLatest);
        setSecondsLeft((prev) => {
          const nextSeconds = Math.max(1, Math.min(maxAllowedSeconds, prev - removedSeconds));
          latestProgressRef.current = {
            ...latestProgressRef.current,
            secondsLeft: nextSeconds,
          };
          writeLocalAutosaveSnapshot({ secondsLeft: nextSeconds });
          return nextSeconds;
        });
        return;
      }
      if (cleanLatest <= appliedExtraMinutesRef.current) return;

      const deltaMinutes = cleanLatest - appliedExtraMinutesRef.current;
      const deltaSeconds = deltaMinutes * 60;
      appliedExtraMinutesRef.current = cleanLatest;
      setAppliedExtraMinutes(cleanLatest);

      setSecondsLeft((prev) => {
        const nextSeconds = prev + deltaSeconds;
        latestProgressRef.current = {
          ...latestProgressRef.current,
          secondsLeft: nextSeconds,
        };
        writeLocalAutosaveSnapshot({ secondsLeft: nextSeconds });
        return nextSeconds;
      });

      setExtraTimeToast(`Pengawas memberikan tambahan waktu +${deltaMinutes} menit`);
      if (extraTimeToastTimerRef.current) {
        window.clearTimeout(extraTimeToastTimerRef.current);
      }
      extraTimeToastTimerRef.current = window.setTimeout(() => {
        setExtraTimeToast('');
      }, 7000);
    },
    [exam.durationMinutes, writeLocalAutosaveSnapshot]
  );

  useEffect(() => {
    return () => {
      if (extraTimeToastTimerRef.current) {
        window.clearTimeout(extraTimeToastTimerRef.current);
        extraTimeToastTimerRef.current = null;
      }
    };
  }, []);

  const applyRemoteExtraMinutesRef = useRef(applyRemoteExtraMinutes);
  applyRemoteExtraMinutesRef.current = applyRemoteExtraMinutes;

  useEffect(() => {
    if (submittedResult || !studentId || studentId === 'preview-admin') return;
    let active = true;
    const studentNisn = String(studentProfile?.nisn ?? session.student?.nisn ?? '').trim();
    const studentName = String(studentProfile?.name ?? session.student?.name ?? session.name ?? '').trim();
    const candidateStudentIds = Array.from(
      new Set(
        [studentId, session.student?.id]
          .map((id) => String(id ?? '').trim())
          .filter((id) => Boolean(id) && id !== 'preview-admin')
      )
    );
    const candidateExamIds = [exam.id];
    let unsubRealtime: (() => void) | null = null;
    let pollTimer: number | null = null;
    let listenersAttached = false;

    const pullExtraTime = async () => {
      try {
        const latestMinutes = await getStudentExtraTime(exam.id, studentId, {
          studentNisn,
          studentName,
          examTitle: exam.title,
          extraCandidateStudentIds: candidateStudentIds,
          extraCandidateExamIds: candidateExamIds,
        });
        if (active) {
          applyRemoteExtraMinutesRef.current(latestMinutes);
        }
      } catch {
        // Abaikan galat jaringan sementara; polling berikutnya akan mencoba lagi
      }
    };

    const bindRealtimeSubscription = (examIds: string[], studentIds: string[]) => {
      if (unsubRealtime) {
        try {
          unsubRealtime();
        } catch {
          // Ignore cleanup errors
        }
        unsubRealtime = null;
      }
      if (!active) return;
      try {
        unsubRealtime = subscribeToStudentExtraTime(
          examIds[0] ?? exam.id,
          studentIds[0] ?? studentId,
          (record) => {
            if (!active) return;
            applyRemoteExtraMinutesRef.current(record.extraMinutes);
          },
          {
            candidateExamIds: examIds,
            candidateStudentIds: studentIds,
          }
        );
      } catch {
        unsubRealtime = null;
      }
    };

    const handleOnlineOrVisible = () => {
      if (document.visibilityState !== 'hidden') {
        void pullExtraTime();
      }
    };

    const startLiveSync = () => {
      if (!active) return;
      // 1. Daftarkan safety-check 30 detik (pause saat hidden) & event jaringan
      pollTimer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        void pullExtraTime();
      }, 30_000);
      window.addEventListener('online', handleOnlineOrVisible);
      document.addEventListener('visibilitychange', handleOnlineOrVisible);
      listenersAttached = true;

      // 2. Cek langsung saat ujian dimuat & langganan real-time awal
      void pullExtraTime();
      bindRealtimeSubscription(candidateExamIds, candidateStudentIds);

      // 3. Cocokkan UUID kanonik siswa & ujian dari database jika berbeda dengan ID lokal/NISN
      void Promise.all([
        resolveCanonicalExamUuid(exam.id, exam.title),
        resolveCanonicalStudentUuid(studentId, studentNisn, studentName),
      ])
        .then(([canonicalExamUuid, canonicalStudentUuid]) => {
          if (!active) return;
          let expanded = false;
          if (canonicalExamUuid && !candidateExamIds.includes(canonicalExamUuid)) {
            candidateExamIds.push(canonicalExamUuid);
            expanded = true;
          }
          if (canonicalStudentUuid && !candidateStudentIds.includes(canonicalStudentUuid)) {
            candidateStudentIds.push(canonicalStudentUuid);
            expanded = true;
          }
          if (expanded) {
            bindRealtimeSubscription(candidateExamIds, candidateStudentIds);
            void pullExtraTime();
          }
        })
        .catch(() => {
          // Fallback sudah ditangani oleh safety-check reguler
        });
    };

    // Jika ini sesi ujian baru (bukan melanjutkan autosave yang sedang berjalan),
    // pastikan sisa tambahan waktu dari sesi/percobaan sebelumnya di-reset ke 0 terlebih dahulu
    if (needsFreshExtraTimeResetRef.current) {
      needsFreshExtraTimeResetRef.current = false;
      appliedExtraMinutesRef.current = 0;
      setAppliedExtraMinutes(0);
      void resetStudentExtraTime(exam.id, studentId, {
        studentNisn,
        studentName,
        examTitle: exam.title,
        extraCandidateExamIds: candidateExamIds,
        extraCandidateStudentIds: candidateStudentIds,
      })
        .catch(() => undefined)
        .finally(() => {
          if (active) {
            startLiveSync();
          }
        });
    } else {
      startLiveSync();
    }

    return () => {
      active = false;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (listenersAttached) {
        window.removeEventListener('online', handleOnlineOrVisible);
        document.removeEventListener('visibilitychange', handleOnlineOrVisible);
      }
      if (unsubRealtime) {
        try {
          unsubRealtime();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [
    exam.id,
    exam.title,
    session.name,
    session.student?.id,
    session.student?.name,
    session.student?.nisn,
    studentId,
    studentProfile?.name,
    studentProfile?.nisn,
    submittedResult,
  ]);

  const handleProctoringTelemetry = useCallback(
    (data: { faceStatus: 'facing' | 'away' | 'drowsy' | 'waiting'; snapshotDataUrl?: string }) => {
      if (!aiProctoringEnabledRef.current) return;
      const prevStatus = faceStatusRef.current;
      setFaceStatus(data.faceStatus);
      faceStatusRef.current = data.faceStatus;
      const hasOnDemandFrame = Boolean(
        examLiveVideoToggleEnabledRef.current &&
          isLiveWatchedByAdminRef.current &&
          data.snapshotDataUrl
      );
      if (hasOnDemandFrame && data.snapshotDataUrl) {
        latestSnapshotRef.current = data.snapshotDataUrl;
        if (isRealStudentSession) {
          supabaseDb.broadcastLiveCameraFrame({
            studentId,
            examId: exam.id,
            snapshotDataUrl: data.snapshotDataUrl,
            faceStatus: data.faceStatus,
            cameraActive: true,
          });
        }
      } else if (!isLiveWatchedByAdminRef.current || !examLiveVideoToggleEnabledRef.current) {
        latestSnapshotRef.current = undefined;
      }
      if (isRealStudentSession && (prevStatus !== data.faceStatus || hasOnDemandFrame)) {
        sendLiveProctoringPing(hasOnDemandFrame, prevStatus !== data.faceStatus || hasOnDemandFrame);
      }
    },
    [exam.id, isRealStudentSession, sendLiveProctoringPing, studentId]
  );

  const isTokenGateBlocked =
    session.role === 'student' &&
    !submittedResult &&
    (checkingCloudTokenGate || (liveUseToken && !gateVerified));

  const lastSyncedProgressSigRef = useRef<string>('');

  const flushCloudProgressSync = useCallback(
    async (options?: { force?: boolean }) => {
      if (submittedRef.current || !onSyncProgress) return;
      if (!options?.force && !dirtyRef.current && !pendingSyncRef.current) return;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        dirtyRef.current = true;
        writeLocalAutosaveSnapshot({ pendingSync: true });
        setCloudSyncStatus('offline_pending');
        return;
      }

      if (syncInFlightRef.current) {
        dirtyRef.current = true;
        return;
      }

      const latest = latestProgressRef.current;
      const syncSignature = JSON.stringify({
        answers: latest.answers,
        tabSwitches: latest.tabSwitches,
        violations: latest.violations,
        violationLogsLen: latest.violationLogs.length,
        answeredCount: answeredCountRef.current,
        totalQuestions: totalQuestionsRef.current,
        cameraActive: cameraActiveRef.current,
        faceStatus: faceStatusRef.current,
      });

      if (!options?.force && syncSignature === lastSyncedProgressSigRef.current) {
        dirtyRef.current = false;
        const syncedAt = Date.now();
        writeLocalAutosaveSnapshot({ pendingSync: false, lastSyncedAt: syncedAt });
        setCloudSyncStatus(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline_pending'
            : 'synced'
        );
        return;
      }

      syncInFlightRef.current = true;
      setCloudSyncStatus('syncing');
      const spent = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      dirtyRef.current = false;

      try {
        await onSyncProgress({
          attemptId: attemptIdRef.current,
          examId: exam.id,
          examTitle: exam.title,
          subject: exam.subject,
          studentId,
          studentName: session.name,
          studentNisn: session.student?.nisn ?? 'ADMIN-SIM',
          className: session.student?.className ?? 'Simulasi',
          answers: latest.answers,
          tabSwitches: latest.tabSwitches,
          violations: latest.violations,
          violationLogs: latest.violationLogs,
          durationSpentSeconds: spent,
          answeredCount: answeredCountRef.current,
          totalQuestions: totalQuestionsRef.current,
          currentQuestionIndex: currentIndexRef.current,
          cameraActive: cameraActiveRef.current,
          faceStatus: faceStatusRef.current,
          photoUrl: session.student?.photoUrl,
        });

        lastSyncedProgressSigRef.current = syncSignature;

        if (dirtyRef.current) {
          // Ada perubahan jawaban baru saat pengiriman sebelumnya sedang berlangsung
          writeLocalAutosaveSnapshot({ pendingSync: true });
          syncInFlightRef.current = false;
          void flushCloudProgressSync({ force: true });
          return;
        }

        const syncedAt = Date.now();
        writeLocalAutosaveSnapshot({ pendingSync: false, lastSyncedAt: syncedAt });
        setCloudSyncStatus(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline_pending'
            : 'synced'
        );
      } catch {
        dirtyRef.current = true;
        writeLocalAutosaveSnapshot({ pendingSync: true });
        setCloudSyncStatus('offline_pending');
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [
      exam.id,
      exam.subject,
      exam.title,
      onSyncProgress,
      session,
      studentId,
      writeLocalAutosaveSnapshot,
    ]
  );

  const scheduleDebouncedCloudSync = useCallback(() => {
    if (submittedRef.current || !onSyncProgress) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setCloudSyncStatus('offline_pending');
      return;
    }
    if (debouncedSyncTimerRef.current) {
      window.clearTimeout(debouncedSyncTimerRef.current);
    }
    debouncedSyncTimerRef.current = window.setTimeout(() => {
      debouncedSyncTimerRef.current = null;
      void flushCloudProgressSync();
    }, 3000);
  }, [flushCloudProgressSync, onSyncProgress]);

  useEffect(() => {
    return () => {
      if (debouncedSyncTimerRef.current) {
        window.clearTimeout(debouncedSyncTimerRef.current);
      }
    };
  }, []);

  // Auto-sync antrean jawaban lokal ke Supabase begitu koneksi kembali online + retry berkala
  useEffect(() => {
    if (!onSyncProgress || submittedResult || isCameraBlocked || isTokenGateBlocked) return;

    const handleOnline = () => {
      if (submittedRef.current) return;
      if (pendingSyncRef.current || dirtyRef.current) {
        void flushCloudProgressSync({ force: true });
      } else {
        setCloudSyncStatus('synced');
      }
    };

    const handleOffline = () => {
      if (submittedRef.current) return;
      if (dirtyRef.current || pendingSyncRef.current) {
        writeLocalAutosaveSnapshot({ pendingSync: true });
      }
      setCloudSyncStatus('offline_pending');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Jika sebelumnya ada antrean pendingSync di localStorage saat reload, langsung kirim saat online
    if (pendingSyncRef.current || dirtyRef.current) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setCloudSyncStatus('offline_pending');
      } else {
        void flushCloudProgressSync({ force: true });
      }
    }

    const syncTimer = window.setInterval(() => {
      if (submittedRef.current) return;
      if (pendingSyncRef.current || dirtyRef.current) {
        void flushCloudProgressSync();
      }
    }, 20000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(syncTimer);
    };
  }, [
    flushCloudProgressSync,
    isCameraBlocked,
    isTokenGateBlocked,
    onSyncProgress,
    submittedResult,
    writeLocalAutosaveSnapshot,
  ]);

  const isActiveExam =
    !submittedResult && !isCameraBlocked && !isTokenGateBlocked && preparedQuestions.length > 0;
  const isActiveExamRef = useRef(isActiveExam);
  isActiveExamRef.current = isActiveExam;

  const ensureAlarmAudioContext = useCallback((): AudioContext | null => {
    return unlockExamAlarmAudio();
  }, []);

  const playSecurityAlarm = useCallback(() => {
    playExamSecurityAlarm();
  }, []);

  useEffect(() => {
    // Unlock Web Audio immediately on exam runner mount and on first user gestures
    unlockExamAlarmAudio();
    const unlock = () => {
      unlockExamAlarmAudio();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('mousedown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('mousedown', unlock);
    };
  }, []);

  // Aktifkan banner atas / mode ujian di APK Android segera saat ExamRunner aktif, dan matikan saat ditutup/selesai
  useEffect(() => {
    const active = !submittedResult;
    const win = window as Window & {
      AndroidExamLock?: { setExamMode?: (v: boolean) => void };
    };
    try {
      win.AndroidExamLock?.setExamMode?.(active);
    } catch {
      // Ignore native bridge errors
    }
    syncExamModeToAndroidBridge(active, exam.id);
    setNativeExamLockState(active, exam.id);
    return () => {
      try {
        win.AndroidExamLock?.setExamMode?.(false);
      } catch {
        // Ignore native bridge errors
      }
      syncExamModeToAndroidBridge(false, exam.id);
      setNativeExamLockState(false, exam.id);
    };
  }, [exam.id, submittedResult]);

  // Penerima Pesan Pengawas Real-Time (Supabase Realtime + fallback polling setiap 5 detik)
  // Teruskan ke APK Exambro Top Bar melalui window.AndroidExamLock.setBannerMessage / clearBannerMessage
  // sekaligus tampilkan pita notifikasi ringkas di browser laptop/desktop.
  const [liveProctorBanner, setLiveProctorBanner] = useState<{
    message: string;
    senderName: string;
    isPersonal: boolean;
    updatedAt: string;
  } | null>(null);
  const [hasNativeBannerBridge] = useState<boolean>(() =>
    isAndroidBannerMessageBridgeAvailable()
  );
  const lastAppliedLiveBannerRef = useRef<{ updatedAtMs: number; signature: string }>({
    updatedAtMs: 0,
    signature: '',
  });

  useEffect(() => {
    if (submittedResult) {
      setLiveProctorBanner(null);
      clearBannerMessageOnAndroidBridge();
      return;
    }

    let active = true;

    const applyIncomingBanner = (msg: LiveExamBannerMessage | null) => {
      if (!active || !msg) return;
      const incomingTs = Date.parse(msg.updated_at);
      const safeTs = Number.isFinite(incomingTs) ? incomingTs : Date.now();
      const cleanText = msg.is_cleared ? '' : String(msg.message ?? '').trim();
      const signature = `${msg.target_student_id}|${cleanText}|${msg.updated_at}`;

      // Abaikan pesan yang lebih lama atau identik dengan pesan terakhir yang sudah diterapkan
      if (safeTs < lastAppliedLiveBannerRef.current.updatedAtMs) return;
      if (signature === lastAppliedLiveBannerRef.current.signature) return;

      lastAppliedLiveBannerRef.current = { updatedAtMs: safeTs, signature };

      if (!cleanText) {
        clearBannerMessageOnAndroidBridge();
        setLiveProctorBanner(null);
        return;
      }

      sendBannerMessageToAndroidBridge(cleanText);
      setLiveProctorBanner({
        message: cleanText,
        senderName: msg.sender_name || 'Pengawas Ujian',
        isPersonal: msg.target_student_id !== 'ALL',
        updatedAt: msg.updated_at,
      });
    };

    const pollLatestBanner = async () => {
      try {
        const latest = await supabaseDb.fetchEffectiveLiveExamMessageForStudent(studentId);
        applyIncomingBanner(latest);
      } catch {
        // Ignore transient network errors
      }
    };

    const handleResumeBanner = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void pollLatestBanner();
    };

    void pollLatestBanner();

    const unsubscribe = supabaseDb.subscribeLiveExamMessages(studentId, (incoming) => {
      applyIncomingBanner(incoming);
    });

    window.addEventListener('online', handleResumeBanner);
    document.addEventListener('visibilitychange', handleResumeBanner);

    const pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void pollLatestBanner();
    }, 45_000);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', handleResumeBanner);
      document.removeEventListener('visibilitychange', handleResumeBanner);
      window.clearInterval(pollTimer);
      clearBannerMessageOnAndroidBridge();
    };
  }, [studentId, submittedResult]);

  // Tarik ulang PIN Pengawas terbaru dari Supabase setiap kali modal buka kunci atau keluar dibuka
  useEffect(() => {
    if (securityModalOpen || exitConfirmOpen) {
      refreshProtectorPinsFromCloud();
    }
  }, [exitConfirmOpen, refreshProtectorPinsFromCloud, securityModalOpen]);

  // Jeda anti-kecurangan sementara saat dialog PIN Keluar APK Android aktif/dibuka
  // atau selama masa tenang 3 detik tepat setelah pengawas membuka kunci layar
  const isExitDialogSuppressed = useCallback((): boolean => {
    const now = Date.now();
    return (
      nativeExitDialogActiveRef.current ||
      isAndroidExitDialogCurrentlyOpen() ||
      now < exitDialogGraceUntilRef.current ||
      now < unlockGraceUntilRef.current
    );
  }, []);

  useEffect(() => {
    const uninstall = installAndroidExitDialogBridgeListeners((isOpen) => {
      nativeExitDialogActiveRef.current = isOpen;
      if (isOpen) {
        if (pendingVisibilityViolationTimerRef.current) {
          window.clearTimeout(pendingVisibilityViolationTimerRef.current);
          pendingVisibilityViolationTimerRef.current = null;
        }
      } else {
        // Beri jeda 2.5 detik setelah dialog ditutup agar pemulihan fokus/keyboard tidak dianggap pelanggaran
        exitDialogGraceUntilRef.current = Date.now() + 2500;
      }
    });
    return () => {
      uninstall();
      nativeExitDialogActiveRef.current = false;
    };
  }, []);

  const showSecurityNotice = useCallback((message: string) => {
    setSecurityNotice(message);
    if (securityNoticeTimerRef.current) {
      window.clearTimeout(securityNoticeTimerRef.current);
    }
    securityNoticeTimerRef.current = window.setTimeout(() => {
      setSecurityNotice('');
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (securityNoticeTimerRef.current) {
        window.clearTimeout(securityNoticeTimerRef.current);
      }
    };
  }, []);

  const lastViolationByTypeAtRef = useRef<Record<ViolationLogType, number>>({
    tab_switch: 0,
    fullscreen_exit: 0,
    window_resize: 0,
    ai_away: 0,
    ai_drowsy: 0,
    other: 0,
  });

  const syncProgressNow = useCallback(() => {
    if (submittedRef.current) return;
    if (isRealStudentSession) {
      sendLiveProctoringPing(false, true);
    }
    void flushCloudProgressSync({ force: true });
  }, [flushCloudProgressSync, isRealStudentSession, sendLiveProctoringPing]);

  const recordSecurityViolation = useCallback(
    (
      reason: string,
      options?: { countAsTabSwitch?: boolean; openModal?: boolean; playAlarm?: boolean }
    ) => {
      if (
        !isActiveExamRef.current ||
        submittedRef.current ||
        allowingExitRef.current ||
        isExitDialogSuppressed()
      ) {
        return;
      }
      const logType: ViolationLogType = /layar penuh|fullscreen/i.test(reason)
        ? 'fullscreen_exit'
        : /ukuran jendela|split-screen|floating/i.test(reason)
          ? 'window_resize'
          : 'tab_switch';

      const now = Date.now();
      if (now - (lastViolationByTypeAtRef.current[logType] ?? 0) < 5000) return;
      lastViolationByTypeAtRef.current[logType] = now;
      lastViolationAtRef.current = now;
      dirtyRef.current = true;

      if (options?.playAlarm !== false) {
        playSecurityAlarm();
      }

      const countTab = options?.countAsTabSwitch !== false;
      const nextTabSwitches = countTab
        ? latestProgressRef.current.tabSwitches + 1
        : latestProgressRef.current.tabSwitches;
      const nextViolations = latestProgressRef.current.violations + 1;

      const logDescription =
        logType === 'fullscreen_exit'
          ? 'Keluar Mode Layar Penuh / Fokus Layar'
          : logType === 'window_resize'
            ? 'Pindah Tab / Keluar Fokus Layar (Mode Mengambang / Split-Screen)'
            : 'Pindah Tab / Keluar Fokus Layar';
      const nextLogEntry: ViolationLogEntry = {
        type: logType,
        description: logDescription,
        timestamp: new Date().toISOString(),
      };
      const nextViolationLogs = [...(latestProgressRef.current.violationLogs ?? []), nextLogEntry];

      latestProgressRef.current = {
        ...latestProgressRef.current,
        tabSwitches: nextTabSwitches,
        violations: nextViolations,
        violationLogs: nextViolationLogs,
      };
      if (countTab) {
        setTabSwitches(nextTabSwitches);
      }
      setViolations(nextViolations);
      setViolationLogs(nextViolationLogs);
      writeLocalAutosaveSnapshot({
        tabSwitches: nextTabSwitches,
        violations: nextViolations,
        violationLogs: nextViolationLogs,
        pendingSync: true,
      });
      setTabWarningReason(reason);
      setTabWarning(true);
      if (options?.openModal !== false) {
        setSecurityModalReason(reason);
        setProctorPinInput('');
        setProctorPinError('');
        setSecurityModalOpen(true);
      }
      syncProgressNow();
    },
    [isExitDialogSuppressed, playSecurityAlarm, syncProgressNow, writeLocalAutosaveSnapshot]
  );

  const requestExamFullscreen = useCallback(async (): Promise<boolean> => {
    if (typeof document === 'undefined' || isAndroidDeviceOrExambro()) return false;
    if (document.fullscreenElement) {
      wasFullscreenRef.current = true;
      setFullscreenBlockedByPolicy(false);
      return true;
    }
    const el = document.documentElement;
    if (!el || typeof el.requestFullscreen !== 'function') {
      setFullscreenBlockedByPolicy(true);
      return false;
    }
    try {
      lastFullscreenAttemptAtRef.current = Date.now();
      await el.requestFullscreen();
      wasFullscreenRef.current = true;
      setFullscreenBlockedByPolicy(false);
      return true;
    } catch {
      setFullscreenBlockedByPolicy(true);
      return false;
    }
  }, []);

  const exitExamFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    wasFullscreenRef.current = false;
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  const handleAiViolation = useCallback(
    (reason?: 'away' | 'drowsy') => {
      if (
        submittedRef.current ||
        !aiProctoringEnabledRef.current ||
        Boolean(bathroomPermitStartedAtRef.current)
      ) {
        return;
      }
      const aiLogType: ViolationLogType = reason === 'drowsy' ? 'ai_drowsy' : 'ai_away';
      const now = Date.now();
      if (now - (lastViolationByTypeAtRef.current[aiLogType] ?? 0) < 5000) return;
      lastViolationByTypeAtRef.current[aiLogType] = now;

      const modeThresholds = getProctoringThresholdsForMode(aiSensitivityModeRef.current);
      dirtyRef.current = true;
      const next = latestProgressRef.current.violations + 1;
      const aiEntry: ViolationLogEntry = {
        type: aiLogType,
        description:
          reason === 'drowsy'
            ? 'Terdeteksi Mengantuk / Mata Terpejam'
            : 'Wajah Tidak Menghadap Layar / Menoleh',
        timestamp: new Date().toISOString(),
      };
      const nextViolationLogs = [...(latestProgressRef.current.violationLogs ?? []), aiEntry];
      latestProgressRef.current = {
        ...latestProgressRef.current,
        violations: next,
        violationLogs: nextViolationLogs,
      };
      setViolations(next);
      setViolationLogs(nextViolationLogs);
      writeLocalAutosaveSnapshot({
        violations: next,
        violationLogs: nextViolationLogs,
        pendingSync: true,
      });
      showSecurityNotice(
        reason === 'drowsy'
          ? `Peringatan AI Pengawas: Terdeteksi Mengantuk / Mata Terpejam (>${modeThresholds.sleepThresholdSeconds} detik). Segera buka mata dan fokus kembali ke layar ujian.`
          : `Peringatan AI Pengawas: Wajah terdeteksi menoleh / tidak menghadap layar (>${modeThresholds.awayThresholdSeconds} detik).`
      );
      syncProgressNow();
    },
    [showSecurityNotice, syncProgressNow, writeLocalAutosaveSnapshot]
  );

  const doFinish = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    allowingExitRef.current = true;
    setSubmitting(true);
    setConfirmOpen(false);
    setSecurityModalOpen(false);
    setExitConfirmOpen(false);
    try {
      const latest = latestProgressRef.current;
      const elapsedByClock = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const elapsedByTimer = Math.max(
        0,
        (exam.durationMinutes + appliedExtraMinutesRef.current) * 60 - latest.secondsLeft
      );
      const spent = Math.max(elapsedByClock, elapsedByTimer, 1);
      const res = await onSubmitExam({
        attemptId: attemptIdRef.current,
        examId: exam.id,
        studentId,
        studentName: studentProfile?.name ?? session.name,
        studentNisn: studentProfile?.nisn ?? session.student?.nisn ?? 'ADMIN-SIM',
        className: studentProfile?.className ?? session.student?.className ?? 'Simulasi',
        answers: latest.answers,
        tabSwitches: latest.tabSwitches,
        violations: latest.violations,
        violationLogs: latest.violationLogs,
        durationSpentSeconds: spent,
      });
      exitExamFullscreen();
      stopCameraStream();
      if (isRealStudentSession) {
        void api.leaveProctoringSession({ studentId, examId: exam.id });
        void supabaseDb.leaveStudentProctoringSession(studentId);
        void resetStudentExtraTime(exam.id, studentId, {
          studentNisn: studentProfile?.nisn ?? session.student?.nisn,
          studentName: studentProfile?.name ?? session.name,
          examTitle: exam.title,
        });
      }
      appliedExtraMinutesRef.current = 0;
      setAppliedExtraMinutes(0);
      try {
        localStorage.removeItem(autosaveKey);
      } catch {
        // Ignore
      }
      clearCachedExamQuestionsLocally(exam.id);
      const finalDurationSeconds =
        res.durationSpentSeconds && res.durationSpentSeconds > 0
          ? res.durationSpentSeconds
          : spent;
      setCompletedDurationSeconds(finalDurationSeconds);
      const syncedFlag = isExamResultSyncedLocally(res.id);
      setResultCloudSynced(syncedFlag === null ? true : syncedFlag);
      setSubmittedResult({
        ...res,
        durationSpentSeconds: finalDurationSeconds,
        tabSwitches: Math.max(Number(res.tabSwitches ?? 0), latest.tabSwitches),
        violations: Math.max(Number(res.violations ?? 0), latest.violations),
        violationLogs:
          res.violationLogs && res.violationLogs.length > 0
            ? res.violationLogs
            : latest.violationLogs,
      });
    } catch (err) {
      submittedRef.current = false;
      allowingExitRef.current = false;
      throw err;
    } finally {
      setSubmitting(false);
    }
  }, [
    autosaveKey,
    exam.durationMinutes,
    exam.id,
    exitExamFullscreen,
    isRealStudentSession,
    onSubmitExam,
    session,
    stopCameraStream,
    studentId,
    studentProfile,
  ]);

  // Countdown Timer (paused while waiting for Token/PIN or AI Camera permission)
  useEffect(() => {
    if (submittedResult || isCameraBlocked || isTokenGateBlocked) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          doFinish();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [doFinish, isCameraBlocked, isTokenGateBlocked, submittedResult]);

  // Fullscreen management during active exam
  useEffect(() => {
    if (!isActiveExam) return;
    baselineViewportRef.current = {
      width: window.innerWidth,
      height: window.innerHeight,
    };

    if (
      fullscreenSupported &&
      !document.fullscreenElement &&
      !fullscreenBlockedByPolicy &&
      !bypassLockdownWarningRef.current
    ) {
      void requestExamFullscreen();
    }

    const handleFirstGestureFullscreen = () => {
      if (
        !isActiveExamRef.current ||
        submittedRef.current ||
        allowingExitRef.current ||
        bypassLockdownWarningRef.current
      ) {
        return;
      }
      if (!document.fullscreenElement && fullscreenSupported && !fullscreenBlockedByPolicy) {
        void requestExamFullscreen();
      }
    };

    const handleFullscreenChange = () => {
      const nowFs = Boolean(document.fullscreenElement);
      if (nowFs) {
        wasFullscreenRef.current = true;
        setFullscreenBlockedByPolicy(false);
        baselineViewportRef.current = {
          width: window.innerWidth,
          height: window.innerHeight,
        };
      } else if (
        wasFullscreenRef.current &&
        !bypassLockdownWarningRef.current &&
        !isAndroidDeviceOrExambro() &&
        !isExitDialogSuppressed() &&
        isActiveExamRef.current &&
        !submittedRef.current &&
        !allowingExitRef.current
      ) {
        wasFullscreenRef.current = false;
        recordSecurityViolation('Keluar dari mode layar penuh (fullscreen) saat ujian berlangsung', {
          countAsTabSwitch: true,
        });
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('pointerdown', handleFirstGestureFullscreen, { once: true });
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('pointerdown', handleFirstGestureFullscreen);
    };
  }, [
    fullscreenBlockedByPolicy,
    fullscreenSupported,
    isActiveExam,
    isExitDialogSuppressed,
    recordSecurityViolation,
    requestExamFullscreen,
  ]);

  // Exit fullscreen when exam has been submitted
  useEffect(() => {
    if (submittedResult) {
      exitExamFullscreen();
    }
  }, [exitExamFullscreen, submittedResult]);

  // Prevent Back Button (popstate) and accidental page close/refresh (beforeunload)
  useEffect(() => {
    if (submittedResult) return;

    if (!historyGuardPushedRef.current) {
      try {
        window.history.pushState(
          { cbtExamGuard: true, examId: exam.id },
          '',
          window.location.href
        );
        historyGuardPushedRef.current = true;
      } catch {
        // Ignore history push errors
      }
    }

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (
        submittedRef.current ||
        allowingExitRef.current ||
        isExitDialogSuppressed() ||
        isAndroidDeviceOrExambro()
      ) {
        return;
      }
      playSecurityAlarm();
      recordSecurityViolation('Percobaan menutup atau keluar halaman sebelum submit ujian', {
        countAsTabSwitch: true,
        openModal: true,
        playAlarm: true,
      });
      e.preventDefault();
      e.returnValue = '';
    };

    const handlePopState = () => {
      if (submittedRef.current || allowingExitRef.current || isExitDialogSuppressed()) return;
      try {
        window.history.pushState(
          { cbtExamGuard: true, examId: exam.id },
          '',
          window.location.href
        );
      } catch {
        // Ignore history push errors
      }
      playSecurityAlarm();
      recordSecurityViolation('Percobaan menekan tombol Kembali (Back) sebelum submit ujian', {
        countAsTabSwitch: true,
        openModal: false,
        playAlarm: false,
      });
      setExitConfirmOpen(true);
      showSecurityNotice(
        'Tombol kembali (Back) ditahan selama sesi ujian aktif! Selesaikan dan submit ujian terlebih dahulu.'
      );
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [
    exam.id,
    isExitDialogSuppressed,
    playSecurityAlarm,
    recordSecurityViolation,
    showSecurityNotice,
    submittedResult,
  ]);

  // Anti-cheat: Tab Switch (visibilitychange === 'hidden'), Floating/Split-screen Resize, & Copy/Cut/Paste Blocking
  useEffect(() => {
    if (!isActiveExam) return;

    const inAndroidExambro = isAndroidDeviceOrExambro();

    const clearPendingTimers = () => {
      if (pendingVisibilityViolationTimerRef.current) {
        window.clearTimeout(pendingVisibilityViolationTimerRef.current);
        pendingVisibilityViolationTimerRef.current = null;
      }
    };

    const isEditableTarget = (target: EventTarget | null): boolean =>
      target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

    const handleVisibility = () => {
      if (document.visibilityState !== 'hidden') {
        if (pendingVisibilityViolationTimerRef.current) {
          window.clearTimeout(pendingVisibilityViolationTimerRef.current);
          pendingVisibilityViolationTimerRef.current = null;
        }
        return;
      }

      if (
        bypassLockdownWarningRef.current ||
        isExitDialogSuppressed() ||
        allowingExitRef.current ||
        submittedRef.current
      ) {
        return;
      }

      if (inAndroidExambro) {
        // Beri jeda konfirmasi 1.6 detik pada APK Android Exambro agar dialog PIN Keluar / penutupan
        // aplikasi resmi tidak langsung tercatat sebagai pelanggaran siswa.
        if (pendingVisibilityViolationTimerRef.current) {
          window.clearTimeout(pendingVisibilityViolationTimerRef.current);
        }
        pendingVisibilityViolationTimerRef.current = window.setTimeout(() => {
          pendingVisibilityViolationTimerRef.current = null;
          if (
            bypassLockdownWarningRef.current ||
            !isActiveExamRef.current ||
            submittedRef.current ||
            allowingExitRef.current ||
            isExitDialogSuppressed()
          ) {
            return;
          }
          if (document.visibilityState === 'hidden') {
            recordSecurityViolation(
              'Perpindahan aplikasi atau meminimalkan jendela ujian terdeteksi',
              { countAsTabSwitch: true }
            );
          }
        }, 1600);
        return;
      }

      recordSecurityViolation('Perpindahan tab atau meminimalkan jendela browser terdeteksi', {
        countAsTabSwitch: true,
      });
    };

    const handleWindowFocus = () => {
      clearPendingTimers();
    };

    const handlePageHide = () => {
      // Jika halaman ditutup oleh proses keluar APK Exambro, batalkan timer pelanggaran tertunda
      clearPendingTimers();
    };

    const handleWindowResize = () => {
      if (bypassLockdownWarningRef.current) return;
      if (Date.now() - lastFullscreenAttemptAtRef.current < 1500) return;
      if (isExitDialogSuppressed() || allowingExitRef.current || submittedRef.current) return;

      // Izinkan pinch-to-zoom (cubit zoom in/out) di tablet tanpa dianggap split-screen
      if (typeof window.visualViewport?.scale === 'number' && window.visualViewport.scale > 1.05) {
        return;
      }

      const activeEl = document.activeElement;
      const isTypingInput =
        activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      const base = baselineViewportRef.current ?? { width: curW, height: curH };

      // Saat dialog PIN Keluar APK Android terbuka bersama keyboard virtual, lebar tetap penuh
      // namun tinggi mengecil dan fokus pindah ke dialog native (!document.hasFocus()).
      const likelyNativeAndroidDialogKeyboard =
        inAndroidExambro &&
        !document.hidden &&
        (!document.hasFocus() || isExitDialogSuppressed()) &&
        curW >= base.width * 0.85;
      if (likelyNativeAndroidDialogKeyboard) {
        return;
      }

      const widthCollapsed =
        curW < base.width * 0.72 ||
        (typeof window.screen?.availWidth === 'number' &&
          window.screen.availWidth >= 768 &&
          curW < window.screen.availWidth * 0.6);
      const heightCollapsedNonKeyboard =
        !isTypingInput &&
        (curH < base.height * 0.6 ||
          (typeof window.screen?.availHeight === 'number' &&
            window.screen.availHeight >= 600 &&
            curH < window.screen.availHeight * 0.52));

      if (widthCollapsed || heightCollapsedNonKeyboard) {
        recordSecurityViolation(
          'Perubahan ukuran jendela / mode mengambang (floating / split-screen) terdeteksi',
          { countAsTabSwitch: true }
        );
      } else if (curW >= base.width && curH >= base.height) {
        baselineViewportRef.current = { width: curW, height: curH };
      }
    };

    const handleCopyOrCut = (e: ClipboardEvent) => {
      e.preventDefault();
      showSecurityNotice('Menyalin (copy) atau memotong (cut) teks dinonaktifkan selama ujian.');
    };

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      showSecurityNotice('Menempel (paste) teks dari luar diblokir selama sesi ujian berlangsung.');
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      showSecurityNotice('Menu klik kanan dinonaktifkan selama ujian berlangsung.');
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (e.key === 'PrintScreen') {
        e.preventDefault();
        showSecurityNotice('Tangkapan layar tidak diperbolehkan selama sesi ujian berlangsung.');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'v', 'u', 's', 'p'].includes(key)) {
        e.preventDefault();
        showSecurityNotice(
          'Pintasan keyboard copy, cut, paste, simpan, dan cetak diblokir selama ujian.'
        );
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'a' && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('resize', handleWindowResize);
    document.addEventListener('copy', handleCopyOrCut);
    document.addEventListener('cut', handleCopyOrCut);
    document.addEventListener('paste', handlePaste);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      clearPendingTimers();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('resize', handleWindowResize);
      document.removeEventListener('copy', handleCopyOrCut);
      document.removeEventListener('cut', handleCopyOrCut);
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isActiveExam, isExitDialogSuppressed, recordSecurityViolation, showSecurityNotice]);

  useEffect(() => {
    setActiveDropBlank(null);
    setDraggedOrderIdx(null);
  }, [currentIndex]);

  const updateAnswer = (qid: string, value: AnswerValue) => {
    dirtyRef.current = true;
    const nextAnswers = { ...latestProgressRef.current.answers, [qid]: value };
    // Auto-backup lokal instan (0 ms) ke localStorage sebelum sync ke cloud
    writeLocalAutosaveSnapshot({ answers: nextAnswers, pendingSync: true });
    setAnswers(nextAnswers);
    const now = new Date();
    setLastSavedTime(
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
    );
    scheduleDebouncedCloudSync();
  };

  const toggleFlag = useCallback(
    (qid: string) => {
      const nextFlagged = {
        ...latestProgressRef.current.flagged,
        [qid]: !latestProgressRef.current.flagged[qid],
      };
      writeLocalAutosaveSnapshot({ flagged: nextFlagged });
      setFlagged(nextFlagged);
    },
    [writeLocalAutosaveSnapshot]
  );

  const handleAutoAnswerAllKeys = useCallback(() => {
    if (!isPreview) return;
    const nextAnswers: Record<string, AnswerValue> = {};
    preparedQuestions.forEach(({ question }) => {
      const autoVal = buildAutoAnswerForQuestion(question);
      if (autoVal !== undefined) {
        nextAnswers[question.id] = autoVal;
      }
    });
    if (Object.keys(nextAnswers).length === 0) return;
    dirtyRef.current = true;
    const mergedAnswers = { ...latestProgressRef.current.answers, ...nextAnswers };
    writeLocalAutosaveSnapshot({ answers: mergedAnswers, pendingSync: true });
    setAnswers(mergedAnswers);
    const now = new Date();
    setLastSavedTime(
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
    );
    scheduleDebouncedCloudSync();
    setAutoAnswerDone(true);
    if (autoAnswerFeedbackTimerRef.current) {
      window.clearTimeout(autoAnswerFeedbackTimerRef.current);
    }
    autoAnswerFeedbackTimerRef.current = window.setTimeout(() => {
      setAutoAnswerDone(false);
    }, 2500);
  }, [isPreview, preparedQuestions, scheduleDebouncedCloudSync, writeLocalAutosaveSnapshot]);

  const isAnswered = useCallback(
    (qid: string): boolean => {
      const targetQ = preparedQuestions.find((p) => p.question.id === qid)?.question;
      if (targetQ?.type === 'description') return true;
      const val = answers[qid];
      if (val === null || val === undefined) return false;
      if (targetQ?.type === 'true_false') {
        if (typeof val !== 'object' || Array.isArray(val)) return false;
        const map = val as Record<string, number>;
        const totalStmts = targetQ.options.length;
        if (totalStmts === 0) return false;
        for (let i = 0; i < totalStmts; i++) {
          if (map[String(i)] !== 0 && map[String(i)] !== 1) {
            return false;
          }
        }
        return true;
      }
      if (targetQ?.type === 'matching') {
        if (typeof val !== 'object' || Array.isArray(val)) return false;
        const map = val as Record<string, string>;
        const pairs = targetQ.matchingPairs ?? [];
        if (pairs.length === 0) return false;
        return pairs.every((_, idx) => Boolean(String(map[String(idx)] ?? '').trim()));
      }
      if (targetQ?.type === 'cloze_select') {
        if (typeof val !== 'object' || Array.isArray(val)) return false;
        const map = val as Record<string, number>;
        const blanks = targetQ.clozeBlanks ?? [];
        if (blanks.length === 0) return false;
        return blanks.every(
          (b) => map[String(b.index)] !== undefined && map[String(b.index)] !== null && Number(map[String(b.index)]) >= 0
        );
      }
      if (targetQ?.type === 'drag_drop_text') {
        if (typeof val !== 'object' || Array.isArray(val)) return false;
        const map = val as Record<string, string>;
        const expected = targetQ.dragDropItems?.answers ?? [];
        if (expected.length === 0) return false;
        return expected.every((a) => Boolean(String(map[String(a.index)] ?? '').trim()));
      }
      if (targetQ?.type === 'numerical') {
        const s = String(val).trim().replace(',', '.');
        return s.length > 0 && Number.isFinite(Number(s));
      }
      if (Array.isArray(val)) return val.length > 0;
      if (typeof val === 'string') return val.trim().length > 0;
      return true;
    },
    [answers, preparedQuestions]
  );

  const totalQuestions = preparedQuestions.length;
  const answeredCount = preparedQuestions.filter((p) => isAnswered(p.question.id)).length;
  answeredCountRef.current = answeredCount;
  const flaggedCount = preparedQuestions.filter((p) => Boolean(flagged[p.question.id])).length;
  const unansweredCount = totalQuestions - answeredCount;

  const filteredMapIndices = useMemo(() => {
    return preparedQuestions
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (mapFilter === 'unanswered') return !isAnswered(item.question.id);
        if (mapFilter === 'flagged') return Boolean(flagged[item.question.id]);
        return true;
      });
  }, [preparedQuestions, mapFilter, isAnswered, flagged]);

  const participantInitial = session.name.trim().charAt(0).toUpperCase() || 'P';
  const participantMeta = session.student
    ? `${session.student.nisn} / ${session.student.className}`
    : 'Simulasi Pengawas / Admin';

  // Typography size classes controlled by A- / A / A+ / A++
  const promptSizeClass =
    fontScale === 'sm'
      ? 'text-sm md:text-[15px]'
      : fontScale === 'base'
        ? 'text-base md:text-[17px]'
        : fontScale === 'lg'
          ? 'text-lg md:text-xl'
          : 'text-xl md:text-2xl';

  const optionSizeClass =
    fontScale === 'sm'
      ? 'text-xs md:text-sm'
      : fontScale === 'base'
        ? 'text-sm md:text-[15px]'
        : fontScale === 'lg'
          ? 'text-base md:text-lg'
          : 'text-lg md:text-xl';

  // Post-Exam Result & Explanation Screen
  if (submittedResult) {
    const reviewItems = preparedQuestions.map((item, idx) => {
      const q = item.question;
      const given = submittedResult.answers[q.id];
      const isCorrect = isQuestionAnswerCorrect(q, given, submittedResult.essayScores);
      return { item, idx, q, given, isCorrect };
    });
    const gradableReviewItems = reviewItems.filter((entry) => entry.q.type !== 'description');
    const displayTotalQuestions =
      gradableReviewItems.length > 0
        ? gradableReviewItems.length
        : submittedResult.totalQuestions;
    const displayCorrectCount =
      gradableReviewItems.length > 0
        ? gradableReviewItems.filter((entry) => entry.isCorrect).length
        : submittedResult.correctCount;
    const displayDurationSeconds =
      submittedResult.durationSpentSeconds > 0
        ? submittedResult.durationSpentSeconds
        : completedDurationSeconds;

    const studentMeta = resolveStudentDisplayMeta(session, studentProfile);
    const effectiveKkm =
      Number.isFinite(Number(exam.kkm)) && Number(exam.kkm) > 0 ? Number(exam.kkm) : 75;
    const isPassedKkm = submittedResult.passed || submittedResult.score >= effectiveKkm;
    const motivation = getExamMotivationFeedback(
      submittedResult.score,
      effectiveKkm,
      Boolean(submittedResult.needsManualGrading)
    );
    const avatarRingClass = !exam.showResultToStudent
      ? 'ring-4 ring-sky-300/90 border-2 border-white shadow-lg shadow-sky-500/15'
      : submittedResult.needsManualGrading
        ? 'ring-4 ring-sky-400/90 border-2 border-white shadow-lg shadow-sky-500/20'
        : isPassedKkm
          ? 'ring-4 ring-emerald-400/90 border-2 border-white shadow-lg shadow-emerald-500/20'
          : 'ring-4 ring-amber-400/90 border-2 border-white shadow-lg shadow-amber-500/20';
    const avatarFallbackGradient = !exam.showResultToStudent
      ? 'bg-gradient-to-br from-[#EC4899] to-[#0EA5E9]'
      : submittedResult.needsManualGrading
        ? 'bg-gradient-to-br from-sky-500 to-indigo-500'
        : isPassedKkm
          ? 'bg-gradient-to-br from-emerald-500 to-teal-600'
          : 'bg-gradient-to-br from-amber-500 to-orange-500';
    const showAvatarImage = Boolean(studentMeta.photoUrl) && !resultAvatarLoadError;
    const violationSummary = summarizeExamViolationCard({
      violations: Math.max(Number(submittedResult.violations ?? 0), violations),
      tabSwitches: Math.max(Number(submittedResult.tabSwitches ?? 0), tabSwitches),
      violationLogs:
        submittedResult.violationLogs && submittedResult.violationLogs.length > 0
          ? submittedResult.violationLogs
          : violationLogs,
    });

    return (
      <div translate="no" className="notranslate min-h-screen bg-transparent p-4 md:p-8">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-sm">
            {/* Student Profile Avatar + Identity */}
            <div className="flex flex-col items-center">
              <div
                className={`w-24 h-24 rounded-full overflow-hidden flex items-center justify-center ${avatarRingClass} ${
                  showAvatarImage ? 'bg-slate-100' : avatarFallbackGradient
                }`}
              >
                {showAvatarImage ? (
                  <img
                    src={studentMeta.photoUrl}
                    alt={studentMeta.name}
                    onError={() => setResultAvatarLoadError(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <span className="text-2xl font-extrabold text-white tracking-wide font-display select-none">
                    {studentMeta.initials}
                  </span>
                )}
              </div>

              <div className="mt-3 space-y-0.5">
                <div className="text-base font-bold text-slate-900 font-display">
                  {studentMeta.name}
                </div>
                {studentMeta.className && (
                  <div className="text-xs font-semibold text-slate-500">
                    {studentMeta.className}
                  </div>
                )}
              </div>
            </div>

            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 font-display">
                Ujian Selesai Dikumpulkan
              </h1>
              <p className="text-sm text-slate-500 mt-1">{exam.title}</p>
            </div>

            {exam.showResultToStudent ? (
              <>
                {/* Dynamic Motivational & Praise Message Card */}
                <div
                  className={`max-w-2xl mx-auto rounded-2xl border p-4 sm:p-5 text-left sm:text-center shadow-2xs space-y-1.5 ${motivation.containerClassName}`}
                >
                  <div className="flex flex-wrap items-center sm:justify-center gap-2">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${motivation.badgeClassName}`}
                    >
                      {motivation.badgeText}
                    </span>
                    <span className={`text-sm font-extrabold font-display ${motivation.headlineClassName}`}>
                      {motivation.headline}
                    </span>
                  </div>
                  <p className={`text-xs sm:text-sm leading-relaxed ${motivation.textClassName}`}>
                    {motivation.message}
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 sm:gap-3.5 pt-1 max-w-4xl mx-auto tabular-nums">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">Nilai Akhir</div>
                    <div className="text-3xl font-extrabold text-blue-700 mt-1 font-display">
                      {submittedResult.score}
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">Jawaban Benar</div>
                    <div className="text-2xl font-bold text-slate-800 mt-1">
                      {displayCorrectCount}/{displayTotalQuestions}
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">Status KKM ({exam.kkm})</div>
                    <div
                      className={`text-lg font-extrabold mt-2 ${
                        submittedResult.passed ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {submittedResult.needsManualGrading
                        ? 'Menunggu Esai'
                        : submittedResult.passed
                          ? 'LULUS'
                          : 'REMEDIAL'}
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">Durasi</div>
                    <div className="text-xl font-bold text-slate-800 mt-2">
                      {formatTimeClock(displayDurationSeconds)}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl p-4 border col-span-2 sm:col-span-1 ${
                      violationSummary.isClean
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-rose-50/70 border-rose-200'
                    }`}
                  >
                    <div className="text-xs text-slate-500">Catatan Pelanggaran</div>
                    {violationSummary.isClean ? (
                      <>
                        <div className="text-sm sm:text-base font-extrabold text-emerald-600 mt-1.5 leading-snug">
                          {violationSummary.headlineText}
                        </div>
                        <div className="text-[10px] font-medium text-emerald-700/85 mt-1 leading-tight">
                          {violationSummary.subText}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-base sm:text-lg font-extrabold text-rose-600 mt-1 leading-snug">
                          {violationSummary.headlineText}
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-1 mt-1.5">
                          {violationSummary.badges.map((b) => (
                            <span
                              key={b.key}
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-tight ${
                                b.tone === 'rose'
                                  ? 'bg-rose-100/90 border-rose-300 text-rose-800'
                                  : 'bg-amber-100/90 border-amber-300 text-amber-800'
                              }`}
                            >
                              {b.label} ({b.count}x)
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-600">
                Jawaban Anda telah tersimpan aman di server. Nilai akan diumumkan oleh guru pengampu.
              </p>
            )}

            <div className="pt-4 flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={onExit}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-sm font-semibold shadow-sm cursor-pointer"
              >
                Kembali ke Portal
              </button>

              {resultCloudSynced === true ? (
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-lg">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Nilai tersinkronisasi aman ke Server Cloud</span>
                </div>
              ) : resultCloudSynced === false ? (
                <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                  <span>Nilai tersimpan di perangkat — menunggu sinkronisasi Cloud</span>
                  <button
                    type="button"
                    disabled={retryingCloudSync}
                    onClick={async () => {
                      setRetryingCloudSync(true);
                      try {
                        const resSync = await supabaseDb.syncPendingLocalExamResultsToSupabase();
                        const syncedNow =
                          resSync.syncedCount > 0 ||
                          isExamResultSyncedLocally(submittedResult.id) === true;
                        setResultCloudSynced(syncedNow);
                      } finally {
                        setRetryingCloudSync(false);
                      }
                    }}
                    className="px-2.5 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${retryingCloudSync ? 'animate-spin' : ''}`} />
                    <span>{retryingCloudSync ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {exam.showResultToStudent &&
            exam.showReviewAfterSubmit !== false &&
            exam.showExplanation !== false && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Pembahasan &amp; Koreksi Jawaban
                </h2>
                <div className="flex items-center gap-3 text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    Kunci / Benar
                  </span>
                  <span className="inline-flex items-center gap-1 text-rose-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                    Jawaban Salah
                  </span>
                </div>
              </div>
              <div className="space-y-3">
                {reviewItems.map(({ idx, q, given, isCorrect }) => {
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-blue-700">Soal {idx + 1}</span>
                        {q.type === 'description' ? (
                          <span className="font-semibold text-slate-500">Informasi / Wacana</span>
                        ) : q.type !== 'essay' && (
                          <span
                            className={`font-bold ${
                              isCorrect ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {isCorrect ? 'Benar' : 'Belum Tepat'}
                          </span>
                        )}
                      </div>
                      {q.stimulus && (
                        <div className="rounded-lg bg-white border border-slate-200 p-3 text-xs text-slate-700 max-w-prose text-left">
                          <MathText text={q.stimulus} className="block text-left" />
                        </div>
                      )}
                      <div
                        className={`text-sm text-slate-800 font-medium max-w-prose ${
                          q.isRtl || isPurelyArabic(q.prompt) ? 'text-right' : 'text-left'
                        }`}
                      >
                        <MathText
                          text={q.prompt}
                          forceRtl={q.isRtl}
                          className={`block ${
                            q.isRtl || isPurelyArabic(q.prompt) ? 'text-right' : 'text-left'
                          }`}
                        />
                      </div>
                      {q.type === 'true_false' && q.options.length > 0 ? (
                        <div className="overflow-x-auto pt-1">
                          <table className="w-full text-left border-collapse border border-slate-200 text-xs bg-white">
                            <thead>
                              <tr className="bg-slate-100 text-slate-700">
                                <th className="py-2 px-3 border border-slate-200 font-semibold">
                                  Pernyataan
                                </th>
                                <th className="py-2 px-3 border border-slate-200 font-semibold text-center w-24">
                                  Jawaban Anda
                                </th>
                                <th className="py-2 px-3 border border-slate-200 font-semibold text-center w-24">
                                  Kunci
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {q.options.map((stmt, sIdx) => {
                                const exp = Array.isArray(q.correctAnswer)
                                  ? q.correctAnswer.map(Number)
                                  : [Number(q.correctAnswer) || 0];
                                const ansMap =
                                  given && typeof given === 'object' && !Array.isArray(given)
                                    ? (given as Record<string, number>)
                                    : {};
                                const userChoice = ansMap[String(sIdx)];
                                const keyChoice = exp[sIdx] ?? 0;
                                return (
                                  <tr key={sIdx}>
                                    <td className="py-2 px-3 border border-slate-200">
                                      <MathText text={stmt} />
                                    </td>
                                    <td className="py-2 px-3 border border-slate-200 text-center font-semibold">
                                      {userChoice === 0
                                        ? 'Benar'
                                        : userChoice === 1
                                          ? 'Salah'
                                          : '-'}
                                    </td>
                                    <td className="py-2 px-3 border border-slate-200 text-center font-bold text-emerald-700">
                                      {keyChoice === 0 ? 'Benar' : 'Salah'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : q.type === 'matching' && (q.matchingPairs?.length ?? 0) > 0 ? (
                        <div className="space-y-1 text-slate-700">
                          {(q.matchingPairs ?? []).map((pair, pIdx) => {
                            const ansMap =
                              given && typeof given === 'object' && !Array.isArray(given)
                                ? (given as Record<string, string>)
                                : {};
                            return (
                              <div key={pIdx} className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold">{pair.left}</span>
                                <span>→</span>
                                <span>Jawaban Anda: <strong>{ansMap[String(pIdx)] || '-'}</strong></span>
                                <span className="text-emerald-700">(Kunci: <strong>{pair.right}</strong>)</span>
                              </div>
                            );
                          })}
                        </div>
                      ) : q.type === 'ordering' && q.options.length > 0 ? (
                        <div className="text-slate-700 space-y-1">
                          <div>
                            Urutan Benar:{' '}
                            <strong className="text-emerald-700">
                              {q.options.join(' → ')}
                            </strong>
                          </div>
                          {Array.isArray(given) && (
                            <div>
                              Urutan Anda:{' '}
                              <strong>
                                {given.map((i) => q.options[Number(i)] ?? '-').join(' → ')}
                              </strong>
                            </div>
                          )}
                        </div>
                      ) : q.type === 'cloze_select' && (q.clozeBlanks?.length ?? 0) > 0 ? (
                        <div className="text-slate-700 space-y-1">
                          {(q.clozeBlanks ?? []).map((b) => {
                            const ansMap =
                              given && typeof given === 'object' && !Array.isArray(given)
                                ? (given as Record<string, number>)
                                : {};
                            const pickedIdx = ansMap[String(b.index)];
                            return (
                              <div key={b.index}>
                                Rumpang [[{b.index}]]: Jawaban Anda{' '}
                                <strong>
                                  {pickedIdx !== undefined ? (b.choices[pickedIdx] ?? '-') : '-'}
                                </strong>{' '}
                                · Kunci:{' '}
                                <strong className="text-emerald-700">
                                  {b.choices[b.correctIndex] ?? ''}
                                </strong>
                              </div>
                            );
                          })}
                        </div>
                      ) : q.type === 'drag_drop_text' && (q.dragDropItems?.answers.length ?? 0) > 0 ? (
                        <div className="text-slate-700 space-y-1">
                          {(q.dragDropItems?.answers ?? []).map((a) => {
                            const ansMap =
                              given && typeof given === 'object' && !Array.isArray(given)
                                ? (given as Record<string, string>)
                                : {};
                            return (
                              <div key={a.index}>
                                Rumpang [[{a.index}]]: Jawaban Anda{' '}
                                <strong>{ansMap[String(a.index)] || '-'}</strong> · Kunci:{' '}
                                <strong className="text-emerald-700">{a.text}</strong>
                              </div>
                            );
                          })}
                        </div>
                      ) : q.type === 'numerical' ? (
                        <div className="text-slate-700 space-y-0.5">
                          <div>
                            Kunci:{' '}
                            <strong className="text-emerald-700">
                              {q.numericalConfig?.answer ?? q.correctAnswer}{' '}
                              {q.numericalConfig?.unit ?? ''}
                            </strong>{' '}
                            (Toleransi ±{q.numericalConfig?.tolerance ?? 0})
                          </div>
                          <div>
                            Jawaban Anda: <strong>{String(given ?? '-')}</strong>
                          </div>
                        </div>
                      ) : q.type === 'multiple_select' && q.options.length > 0 ? (
                        <div className="space-y-1.5 pt-1">
                          {q.options.map((opt, optIdx) => {
                            const keySet = new Set(
                              (Array.isArray(q.correctAnswer) ? q.correctAnswer : []).map(Number)
                            );
                            const studentSet = new Set(
                              (Array.isArray(given) ? given : []).map(Number)
                            );
                            const isKey = keySet.has(optIdx);
                            const isPick = studentSet.has(optIdx);
                            const isWrongPick = isPick && !isKey;
                            return (
                              <div
                                key={optIdx}
                                className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 ${
                                  isKey
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                                    : isWrongPick
                                      ? 'bg-rose-50 border-rose-300 text-rose-900 font-semibold'
                                      : 'bg-white border-slate-200 text-slate-600'
                                }`}
                              >
                                <span className="min-w-0">
                                  <MathText text={opt} />
                                </span>
                                {isPick && isKey && (
                                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                                    Dipilih · Benar
                                  </span>
                                )}
                                {!isPick && isKey && (
                                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                    Kunci Jawaban
                                  </span>
                                )}
                                {isWrongPick && (
                                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                    Jawaban Anda · Salah
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        q.options.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {q.options.map((opt, optIdx) => {
                              const keyIdx = Number(q.correctAnswer);
                              const studentIdx =
                                given !== undefined && given !== null && given !== ''
                                  ? Number(given)
                                  : -1;
                              const isKey = optIdx === keyIdx;
                              const isPick = optIdx === studentIdx;
                              const isWrongPick = isPick && !isKey;
                              return (
                                <div
                                  key={optIdx}
                                  className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 ${
                                    isKey
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                                      : isWrongPick
                                        ? 'bg-rose-50 border-rose-300 text-rose-900 font-semibold'
                                        : 'bg-white border-slate-200 text-slate-600'
                                  }`}
                                >
                                  <span className="min-w-0">
                                    <MathText text={opt} />
                                  </span>
                                  {isPick && isKey && (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                                      Jawaban Anda · Benar
                                    </span>
                                  )}
                                  {!isPick && isKey && (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                      Kunci Jawaban
                                    </span>
                                  )}
                                  {isWrongPick && (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                      Jawaban Anda · Salah
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )
                      )}
                      {q.explanation && (
                        <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 text-slate-700">
                          <span className="font-semibold text-blue-800">Pembahasan: </span>
                          <MathText text={q.explanation} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Direct-launch Token 6 Karakter & PIN Masuk Gate (web & APK Android)
  if (isTokenGateBlocked) {
    const verifyGateCredentials = (rawToken: string, rawPin: string) => {
      unlockExamAlarmAudio();
      const expectedToken = normalizeExamToken(liveExamToken || exam.token);
      const enteredToken = rawToken.trim().toUpperCase();
      const enteredPin = rawPin.trim();

      if (enteredToken !== expectedToken) {
        setGateError(
          'Token ujian 6 karakter tidak valid. Periksa kembali token / QR Code dari pengawas.'
        );
        return false;
      }
      if (securityPins.entryPin && enteredPin !== securityPins.entryPin) {
        setGateError('PIN Masuk Ujian tidak cocok. Minta PIN Masuk terbaru dari pengawas ruang.');
        return false;
      }

      setGateError('');
      setGateQrScannerOpen(false);
      startedAtRef.current = Date.now();
      setGateVerified(true);
      return true;
    };

    const handleVerifyGate = (e: React.FormEvent) => {
      e.preventDefault();
      verifyGateCredentials(gateTokenInput, gatePinInput);
    };

    const handleGateQrDecoded = (rawText: string) => {
      setGateQrScannerOpen(false);
      const parsed = parseScannedExamQrPayload(rawText);
      if (!parsed || (!parsed.token && !parsed.entryPin)) {
        setGateError(
          'QR Code tidak valid. Pastikan memindai QR Code Token Ujian dari pengawas ruang.'
        );
        return;
      }
      const nextToken = parsed.token ?? gateTokenInput;
      const nextPin = parsed.entryPin ?? gatePinInput;
      if (parsed.token) setGateTokenInput(parsed.token);
      if (parsed.entryPin) setGatePinInput(parsed.entryPin);

      if (nextToken && (nextPin || !securityPins.entryPin)) {
        verifyGateCredentials(nextToken, nextPin);
      } else if (nextToken && !nextPin) {
        setGateError('Token berhasil dipindai! Silakan masukkan PIN Masuk Ujian dari pengawas.');
      }
    };

    return (
      <div className="min-h-screen bg-transparent flex items-center justify-center p-4 sm:p-6">
        <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full overflow-hidden shadow-2xl">
          <div className="px-6 py-4 bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white">
            <div className="text-[10px] font-bold uppercase tracking-wider text-pink-100">
              ABSM Exam Protector
            </div>
            <h2 className="text-base font-bold font-display">
              Verifikasi Token &amp; PIN Masuk Ujian
            </h2>
          </div>

          {checkingCloudTokenGate ? (
            <div className="p-8 text-center space-y-3">
              <RefreshCw className="w-6 h-6 text-pink-600 animate-spin mx-auto" />
              <div className="text-xs font-semibold text-slate-600">
                Memeriksa pengaturan keamanan ujian terbaru...
              </div>
            </div>
          ) : (
            <form onSubmit={handleVerifyGate} className="p-5 sm:p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Ujian <strong>{exam.title}</strong> mewajibkan <strong>Token 6 karakter</strong>{' '}
                dan <strong>PIN Masuk</strong> sebelum soal dapat dibuka.
              </p>

              {gateQrScannerOpen ? (
                <ExamQrScannerBox
                  onDecoded={handleGateQrDecoded}
                  onClose={() => setGateQrScannerOpen(false)}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setGateError('');
                    setGateQrScannerOpen(true);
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
                  autoFocus={!gateQrScannerOpen}
                  maxLength={6}
                  value={gateTokenInput}
                  onChange={(e) => {
                    setGateError('');
                    setGateTokenInput(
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
                  value={gatePinInput}
                  onChange={(e) => {
                    setGateError('');
                    setGatePinInput(e.target.value);
                  }}
                  placeholder="Masukkan PIN Masuk (contoh: 1234)"
                  className="w-full px-4 py-3 rounded-xl cbt-inset text-center font-mono text-base font-bold tracking-[0.2em]"
                />
              </div>

              {gateError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
                  {gateError}
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setGateQrScannerOpen(false);
                    onExit();
                  }}
                  className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold shadow-md shadow-pink-500/20 cursor-pointer"
                >
                  Verifikasi &amp; Buka Soal
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  // AI Camera Permission Gate before opening exam questions
  if (isCameraBlocked) {
    return (
      <div className="min-h-screen bg-transparent flex items-center justify-center p-4 sm:p-6">
        <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-xl space-y-5">
          <div className="flex items-start gap-4">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                cameraStatus === 'denied'
                  ? 'bg-rose-50 text-rose-600 border border-rose-200'
                  : 'bg-emerald-50 text-emerald-600 border border-emerald-200'
              }`}
            >
              {cameraStatus === 'denied' ? (
                <CameraOff className="w-6 h-6" />
              ) : (
                <Camera className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-blue-700">
                Pengawas Proctoring AI
              </div>
              <h2 className="text-lg font-bold text-slate-900 font-display">
                {cameraStatus === 'requesting'
                  ? 'Meminta Izin Kamera & Mikrofon...'
                  : 'Izin Kamera & Mikrofon Diperlukan Sebelum Ujian'}
              </h2>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            Ujian <strong>{exam.title}</strong> mengaktifkan fitur{' '}
            <strong>Proctoring AI</strong>. Silakan izinkan akses <strong>kamera depan</strong>{' '}
            dan <strong>mikrofon</strong> pada browser atau perangkat Anda agar soal ujian dapat
            dibuka.
          </p>

          {cameraError && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-900 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="font-bold text-rose-900">{cameraError.title}</div>
                  <p className="leading-relaxed text-rose-800">{cameraError.message}</p>
                </div>
              </div>
              <div className="px-2.5 py-1.5 rounded-lg bg-white/80 border border-rose-200 font-mono text-[10px] text-rose-800 break-words">
                {cameraError.technicalDetail}
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-2 text-xs text-slate-600">
            <div className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Privasi Terjaga &amp; Hemat Kuota</span>
            </div>
            <ul className="list-disc pl-5 space-y-1 leading-relaxed">
              <li>Deteksi wajah berjalan 100% di browser Anda tanpa mengirim video ke server.</li>
              <li>Posisikan wajah menghadap layar dengan pencahayaan yang cukup.</li>
              <li>Timer ujian belum berjalan sampai kamera berhasil diaktifkan.</li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                allowingExitRef.current = true;
                exitExamFullscreen();
                stopCameraStream();
                onExit();
              }}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Kembali ke Portal
            </button>
            <button
              type="button"
              disabled={cameraStatus === 'requesting'}
              onClick={requestCameraAccess}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-md shadow-pink-500/20 inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cameraStatus === 'requesting' ? 'animate-spin' : ''}`} />
              <span>
                {cameraStatus === 'requesting'
                  ? 'Menghubungkan Kamera...'
                  : 'Izinkan & Aktifkan Kamera'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentItem = preparedQuestions[currentIndex];

  if (!currentItem) {
    return (
      <div className="min-h-screen bg-transparent flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <p className="text-sm text-slate-600">Ujian ini belum memiliki soal.</p>
          <button
            type="button"
            onClick={() => {
              allowingExitRef.current = true;
              exitExamFullscreen();
              stopCameraStream();
              onExit();
            }}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
          >
            Kembali
          </button>
        </div>
      </div>
    );
  }

  const q = currentItem.question;
  const currentAnswer = answers[q.id];
  const currentAnswered = isAnswered(q.id);
  const isCurrentFlagged = Boolean(flagged[q.id]);
  const isLastQuestion = currentIndex === totalQuestions - 1;
  const isCriticalTime = secondsLeft <= 300;

  const hasTkaStimulusText = Boolean(q.stimulus && q.stimulus.trim().length > 0);
  const hasTkaQuestionMedia = Boolean(
    q.imageUrl &&
      q.imageUrl.trim().length > 0 &&
      q.type !== 'cloze_select' &&
      q.type !== 'drag_drop_text'
  );
  const hasTkaLeftPane = hasTkaStimulusText || hasTkaQuestionMedia;

  const currentDragDropAllowedParenIndices =
    q.type === 'drag_drop_text' ? resolveDragDropAllowedParenIndices(q.dragDropItems, true) : null;

  const currentClozeAllowedParenIndices =
    q.type === 'cloze_select' ? resolveClozeAllowedParenIndices(q.clozeBlanks, true) : null;

  const currentDragDropMap: Record<string, string> =
    q.type === 'drag_drop_text' &&
    currentAnswer &&
    typeof currentAnswer === 'object' &&
    !Array.isArray(currentAnswer)
      ? (currentAnswer as Record<string, string>)
      : {};

  const currentClozeMap: Record<string, number> =
    q.type === 'cloze_select' &&
    currentAnswer &&
    typeof currentAnswer === 'object' &&
    !Array.isArray(currentAnswer)
      ? (currentAnswer as Record<string, number>)
      : {};

  const currentDragDropBlankNums =
    q.type === 'drag_drop_text'
      ? Array.from(
          new Set([
            ...extractInlineBlankNumbers(currentDragDropAllowedParenIndices, q.stimulus, q.prompt),
            ...(q.dragDropItems?.answers ?? [])
              .filter((a) => isValidDragDropWord(a.text))
              .map((a) => a.index),
          ])
        ).sort((a, b) => a - b)
      : [];

  const handleAssignDragDropWord = (blankNum: number, word: string, fromBlank?: number) => {
    const nextMap = { ...currentDragDropMap };
    if (fromBlank !== undefined && fromBlank !== blankNum) {
      const targetExisting = nextMap[String(blankNum)];
      if (targetExisting) nextMap[String(fromBlank)] = targetExisting;
      else delete nextMap[String(fromBlank)];
    }
    nextMap[String(blankNum)] = word;
    updateAnswer(q.id, nextMap);
    setActiveDropBlank(null);
  };

  const handleClearDragDropBlank = (blankNum: number) => {
    const nextMap = { ...currentDragDropMap };
    delete nextMap[String(blankNum)];
    updateAnswer(q.id, nextMap);
  };

  const handleSelectClozeChoice = (blankNum: number, choiceIndex: number | null) => {
    const nextMap = { ...currentClozeMap };
    if (choiceIndex === null) delete nextMap[String(blankNum)];
    else nextMap[String(blankNum)] = choiceIndex;
    updateAnswer(q.id, nextMap);
  };

  return (
    <div
      translate="no"
      className={`notranslate min-h-screen flex flex-col transition-colors cbt-pinch-zoom ${
        highContrast
          ? 'bg-slate-950 text-slate-100 cbt-high-contrast'
          : 'bg-[#F1F5F9] text-slate-900'
      }`}
    >
      {activeLayoutMode === 'standard' ? (
        <>
          {/* 1. HEADER / NAVBAR ATAS (SELARAS BIRU ROYAL TKA) */}
          <header className="sticky top-0 z-30 shadow-sm">
            <div className="bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB] text-white border-b border-blue-900/40">
              <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
                {/* Kiri: Tombol pill ← Dashboard + Logo & Judul Sekolah/Aplikasi + Mapel & Paket Ujian */}
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      ensureAlarmAudioContext();
                      if (isRealStudentSession) {
                        playSecurityAlarm();
                      }
                      setExitConfirmOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Dashboard</span>
                  </button>

                  <div className="flex items-center gap-2.5 min-w-0">
                    {settings?.schoolLogoUrl ? (
                      <img
                        src={settings.schoolLogoUrl}
                        alt={settings.schoolName || 'Logo'}
                        className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain shrink-0 shadow-xs"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center shrink-0 shadow-xs">
                        CBT
                      </div>
                    )}
                    <div className="min-w-0 leading-tight">
                      <div className="text-xs sm:text-sm font-extrabold tracking-wide text-white truncate font-display">
                        {settings?.appName || 'Syahill CBT'} —{' '}
                        {settings?.schoolName || "SMP 'Aisyiyah Boarding School Malang"}
                      </div>
                      <div className="text-[11px] text-blue-100 truncate">
                        {exam.subject} · {exam.title}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Kanan: Identitas Siswa (Nama - NISN / Kelas) */}
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="flex items-center gap-2 pl-2 border-l border-white/25">
                    {session.avatarUrl ? (
                      <img
                        src={session.avatarUrl}
                        alt={session.name}
                        className="w-7 h-7 rounded-full object-cover object-top border border-white/60 bg-white shrink-0"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-white text-blue-800 font-extrabold text-xs flex items-center justify-center shrink-0">
                        {participantInitial}
                      </div>
                    )}
                    <div className="text-xs font-bold text-white whitespace-nowrap tabular-nums">
                      {session.name}{' '}
                      <span className="font-normal text-blue-100 hidden sm:inline">
                        - {participantMeta}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </header>

      {/* Pita Notifikasi Pesan Pengawas Real-Time (tampil rapi di browser laptop/desktop non-APK) */}
      {liveProctorBanner && !hasNativeBannerBridge && (
        <div
          role="status"
          aria-live="polite"
          className="bg-gradient-to-r from-[#BE185D] via-[#DB2777] to-[#0284C7] text-white border-b border-white/15 shadow-xs"
        >
          <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-2 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-white/20 border border-white/25 text-[10px] font-extrabold tracking-wide uppercase inline-flex items-center gap-1 shrink-0">
                <Megaphone className="w-3 h-3" />
                <span>
                  {liveProctorBanner.isPersonal ? 'Pesan Pribadi Pengawas' : 'Pesan Pengawas'}
                </span>
              </span>
              <span className="font-semibold text-white truncate sm:whitespace-normal">
                {liveProctorBanner.message}
              </span>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-pink-100 shrink-0 tabular-nums">
              <span>{liveProctorBanner.senderName}</span>
            </div>
          </div>
        </div>
      )}

      {/* Banner Izin Kamar Mandi (Deteksi AI Dijeda Sementara oleh Pengawas) */}
      {bathroomPermitStartedAt && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-gradient-to-r from-amber-500 via-orange-500 to-teal-600 text-white border-b border-amber-300/60 shadow-sm"
        >
          <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white text-amber-800 text-[10px] font-extrabold uppercase tracking-wider shrink-0 shadow-xs">
                <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                <span>Izin Kamar Mandi (AI Dijeda)</span>
              </span>
              <span className="font-bold leading-snug">
                Status: Izin Kamar Mandi — Deteksi Kamera Dijeda Sementara oleh Pengawas
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/30 border border-white/25 text-[11px] font-extrabold tabular-nums shrink-0">
              <Clock className="w-3.5 h-3.5" />
              <span>Durasi Izin: {formatTimeClock(bathroomPermitElapsedSeconds)}</span>
            </span>
          </div>
        </div>
      )}

      {/* Main Content Container (select-none mencegah seleksi & salin teks soal/opsi; cbt-pinch-zoom mendukung cubit zoom di tablet) */}
      <main translate="no" className="notranslate flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-4 md:px-5 py-2.5 space-y-2.5 select-none cbt-pinch-zoom">
        {/* Notifikasi Toast Tambahan Waktu Darurat dari Pengawas */}
        {extraTimeToast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-20 right-4 z-[60] max-w-sm rounded-xl bg-emerald-600 text-white border border-emerald-400 shadow-xl px-4 py-3 flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2 font-bold">
              <Clock className="w-4 h-4 text-emerald-100 shrink-0" />
              <span>{extraTimeToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setExtraTimeToast('')}
              className="text-emerald-100 hover:text-white font-bold cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Pemberitahuan Blokir Copy/Cut/Paste/Back */}
        {securityNotice && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-rose-900">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{securityNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setSecurityNotice('')}
              className="text-rose-700 font-bold hover:underline cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Anti-Cheat Tab Switch / Focus Loss Warning Banner */}
        {tabWarning && (
          <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Peringatan Lockdown: {tabWarningReason} ({tabSwitches}/
                {exam.maxTabSwitches} pindah fokus · {violations} total pelanggaran). Tetap fokus di halaman ujian.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTabWarning(false)}
              className="text-amber-800 font-bold hover:underline cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Grid Area Utama Soal (Kiri Lebih Lebar) + Sidebar Peta Soal (Kanan) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* 2. AREA UTAMA SOAL (KARTU KIRI) */}
          <section
            className={`lg:col-span-8 xl:col-span-9 rounded-2xl border shadow-sm flex flex-col justify-between transition-colors cbt-pinch-zoom ${
              highContrast
                ? 'bg-slate-900 border-slate-700 text-white'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <div className="p-4 md:p-5 space-y-3.5">
              {/* Baris Atas: Badge biru "Soal nomor X" (dari Y) + status pill di kiri, Badge pill Sisa Waktu di kanan */}
              <div
                className={`flex flex-wrap md:flex-nowrap items-center justify-between gap-2 pb-2.5 border-b ${
                  highContrast ? 'border-slate-700' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap md:flex-nowrap items-center gap-2 min-w-0">
                  <span className="px-2.5 py-1 rounded-md bg-[#1D4ED8] text-white text-xs font-extrabold tracking-wide tabular-nums whitespace-nowrap shadow-2xs">
                    Soal nomor {currentIndex + 1}
                  </span>
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      highContrast ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    dari {totalQuestions}
                  </span>

                  {currentAnswered ? (
                    <span
                      className={`px-3 py-1 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 ${
                        highContrast
                          ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>Terjawab</span>
                    </span>
                  ) : (
                    <span
                      className={`px-3 py-1 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 ${
                        highContrast
                          ? 'bg-slate-800 border-slate-600 text-slate-300'
                          : 'bg-slate-100 border-slate-200 text-slate-600'
                      }`}
                    >
                      <span>Belum Dijawab</span>
                    </span>
                  )}

                  {cloudSyncStatus === 'offline_pending' ? (
                    <span
                      title="Jawaban tersimpan aman di perangkat. Akan otomatis dikirim ke Cloud saat sinyal kembali."
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                        highContrast
                          ? 'bg-amber-950/80 border-amber-600 text-amber-200'
                          : 'bg-amber-50 border-amber-300 text-amber-800'
                      }`}
                    >
                      <CloudOff className="w-3.5 h-3.5 shrink-0" />
                      <span>Tersimpan Offline (Menunggu Sinyal)</span>
                    </span>
                  ) : cloudSyncStatus === 'syncing' ? (
                    <span
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                        highContrast
                          ? 'bg-sky-950/70 border-sky-700 text-sky-300'
                          : 'bg-sky-50 border-sky-200 text-sky-700'
                      }`}
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
                      <span>Menyinkronkan ke Cloud...</span>
                    </span>
                  ) : (
                    <span
                      title="Seluruh jawaban sudah tersinkron aman ke Server Cloud."
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                        highContrast
                          ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      }`}
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span>Tersinkron ke Cloud</span>
                    </span>
                  )}
                </div>

                {/* Badge Pill Sisa Waktu (Selaras Mode TKA) */}
                <div
                  className={`px-3.5 py-1.5 rounded-full border font-mono text-xs font-extrabold tabular-nums inline-flex items-center gap-1.5 ${
                    isCriticalTime
                      ? highContrast
                        ? 'bg-rose-950/80 border-rose-500 text-rose-200 animate-pulse'
                        : 'bg-rose-50 border-rose-300 text-rose-700 animate-pulse'
                      : highContrast
                        ? 'bg-slate-800 border-slate-600 text-slate-200'
                        : 'bg-slate-100 border-slate-300 text-slate-800'
                  }`}
                >
                  <span>Sisa Waktu</span>
                  <span
                    className={
                      isCriticalTime
                        ? highContrast
                          ? 'text-rose-300'
                          : 'text-rose-700'
                        : highContrast
                          ? 'text-emerald-300'
                          : 'text-[#1D4ED8]'
                    }
                  >
                    {formatTimerHMS(secondsLeft)}
                  </span>
                  {appliedExtraMinutes > 0 && (
                    <span
                      className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-extrabold leading-none"
                      title={`Tambahan waktu dari pengawas: +${appliedExtraMinutes} menit`}
                    >
                      +{appliedExtraMinutes}m
                    </span>
                  )}
                </div>
              </div>

              {/* Baris Sub-Header: Tipe Soal + Poin di kiri, Kontrol Aksesibilitas (Ukuran font soal A A A & Kontras) di kanan */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold tracking-wide border ${
                      highContrast
                        ? 'bg-slate-800 text-slate-200 border-slate-700'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {formatQuestionTypeBadge(q.type)}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold tabular-nums ${
                      highContrast
                        ? 'bg-slate-800 text-blue-300 border border-slate-700'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {(q.weight || 10).toFixed(1)} Poin
                  </span>
                </div>

                {/* Kontrol Aksesibilitas (+ Kontrol Simulasi Pengawas / Admin) */}
                <div className="flex flex-wrap items-center gap-2">
                  {isPreview && (
                    <>
                      <button
                        type="button"
                        onClick={handleAutoAnswerAllKeys}
                        title="Otomatis isi seluruh jawaban sesuai kunci jawaban (Mode Simulasi Pengawas/Admin)"
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          autoAnswerDone
                            ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                            : highContrast
                              ? 'bg-indigo-600 border-indigo-400 text-white hover:bg-indigo-500'
                              : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                        }`}
                      >
                        {autoAnswerDone ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        <span>{autoAnswerDone ? 'Kunci Terisi!' : 'Auto-Answer Kunci'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowAnswerKey((v) => !v)}
                        aria-pressed={showPreviewAnswerKey}
                        title="Tampilkan atau sembunyikan indikator kunci jawaban (Mode Simulasi Pengawas/Admin)"
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          showPreviewAnswerKey
                            ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                            : highContrast
                              ? 'bg-slate-800 border-emerald-500/70 text-emerald-300 hover:bg-slate-700'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {showPreviewAnswerKey ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>Lihat Kunci</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleOpenAiAuditor}
                        title={
                          canUseAiAuditor
                            ? 'Audit seluruh soal, stimulus, opsi, dan kunci jawaban (Khusus Admin / Super Admin)'
                            : 'Fitur Premium — Hanya tersedia untuk akun Admin / Super Admin'
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          highContrast
                            ? 'bg-violet-600 border-violet-400 text-white hover:bg-violet-500'
                            : 'bg-gradient-to-r from-indigo-600 to-violet-600 border-indigo-600 text-white hover:from-indigo-700 hover:to-violet-700 shadow-2xs'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI Korektor Soal &amp; Kunci</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBypassLockdownWarning((v) => !v)}
                        aria-pressed={effectiveBypassLockdownWarning}
                        title={
                          effectiveBypassLockdownWarning
                            ? 'Bebas Peringatan Tab AKTIF: pindah tab/fokus/resize diabaikan selama simulasi. Klik untuk mematikan jika ingin menguji alarm pelanggaran.'
                            : 'Bebas Peringatan Tab NONAKTIF: alarm pelanggaran pindah tab aktif untuk pengujian. Klik untuk mengaktifkan kembali.'
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          effectiveBypassLockdownWarning
                            ? highContrast
                              ? 'bg-teal-600 border-teal-400 text-white hover:bg-teal-500'
                              : 'bg-teal-600 border-teal-600 text-white hover:bg-teal-700 shadow-2xs'
                            : highContrast
                              ? 'bg-slate-800 border-rose-500/80 text-rose-300 hover:bg-slate-700'
                              : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                        }`}
                      >
                        {effectiveBypassLockdownWarning ? (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        )}
                        <span>Bebas Peringatan Tab</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                            effectiveBypassLockdownWarning
                              ? 'bg-white/20 text-white'
                              : 'bg-rose-200/80 text-rose-900'
                          }`}
                        >
                          {effectiveBypassLockdownWarning ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </>
                  )}

                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[11px] font-semibold hidden sm:inline ${
                        highContrast ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      Ukuran font soal:
                    </span>
                    <div
                      className={`inline-flex items-baseline rounded-lg border px-1 py-0.5 gap-1 ${
                        highContrast
                          ? 'bg-slate-800 border-slate-700'
                          : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setFontScale('sm')}
                        title="Ukuran Font Kecil"
                        className={`px-2 py-0.5 rounded text-xs font-bold transition-colors cursor-pointer ${
                          fontScale === 'sm'
                            ? 'bg-[#1D4ED8] text-white'
                            : highContrast
                              ? 'text-slate-300 hover:text-white'
                              : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => setFontScale('base')}
                        title="Ukuran Font Sedang"
                        className={`px-2 py-0.5 rounded text-sm font-bold transition-colors cursor-pointer ${
                          fontScale === 'base'
                            ? 'bg-[#1D4ED8] text-white'
                            : highContrast
                              ? 'text-slate-300 hover:text-white'
                              : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => setFontScale('lg')}
                        title="Ukuran Font Besar"
                        className={`px-2 py-0.5 rounded text-base font-extrabold transition-colors cursor-pointer ${
                          fontScale === 'lg' || fontScale === 'xl'
                            ? 'bg-[#1D4ED8] text-white'
                            : highContrast
                              ? 'text-slate-300 hover:text-white'
                              : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        A
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setHighContrast((v) => !v)}
                    aria-pressed={highContrast}
                    title="Aktifkan/Nonaktifkan Mode Kontras Tinggi (Tema Gelap)"
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      highContrast
                        ? 'bg-amber-400 border-amber-300 text-slate-950 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Contrast className="w-3.5 h-3.5" />
                    <span>Kontras</span>
                  </button>
                </div>
              </div>

              {/* Teks Bacaan / Wacana (Stimulus) Opsional untuk Soal Literasi / Narasi Panjang */}
              {q.stimulus && (
                <div
                  translate="no"
                  className={`notranslate rounded-xl border p-4 md:p-5 space-y-2.5 cbt-pinch-zoom ${
                    highContrast
                      ? 'bg-slate-800/75 border-slate-700 text-slate-100'
                      : 'bg-slate-50/75 border-slate-200 text-slate-800'
                  }`}
                >
                  <div
                    className={`text-[11px] font-extrabold uppercase tracking-wider pb-1.5 border-b ${
                      highContrast
                        ? 'text-sky-300 border-slate-700'
                        : 'text-[#1D4ED8] border-slate-200/80'
                    }`}
                  >
                    Wacana / Stimulus Bacaan
                  </div>
                  <div
                    translate="no"
                    className={`notranslate w-full max-w-prose text-left whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full overflow-hidden leading-relaxed font-normal cbt-pinch-zoom ${optionSizeClass}`}
                  >
                    {q.type === 'drag_drop_text' &&
                    hasInlineBlankMarkers(q.stimulus, currentDragDropAllowedParenIndices) ? (
                      <DragDropInlineText
                        text={q.stimulus}
                        placements={currentDragDropMap}
                        activeBlank={activeDropBlank}
                        onSelectBlank={setActiveDropBlank}
                        onDropWord={handleAssignDragDropWord}
                        onClearBlank={handleClearDragDropBlank}
                        allowedParenthesizedIndices={currentDragDropAllowedParenIndices}
                        highContrast={highContrast}
                        dragScopeId="exam-runner"
                        className="w-full"
                      />
                    ) : q.type === 'cloze_select' &&
                      hasInlineBlankMarkers(q.stimulus, currentClozeAllowedParenIndices) ? (
                      <ClozeInlineText
                        text={q.stimulus}
                        clozeBlanks={q.clozeBlanks}
                        selections={currentClozeMap}
                        onSelectChoice={handleSelectClozeChoice}
                        optionOrders={currentItem.clozeOptionOrders}
                        allowedParenthesizedIndices={currentClozeAllowedParenIndices}
                        highContrast={highContrast}
                        className="w-full"
                      />
                    ) : (
                      <MathText text={q.stimulus} className="block w-full" />
                    )}
                  </div>
                </div>
              )}

              {/* Konten Soal: Garis vertikal aksen biru royal di sisi kiri teks pertanyaan (kecuali Cloze & Drag-Drop inline) */}
              {q.type !== 'cloze_select' && q.type !== 'drag_drop_text' && (
                <div translate="no" className="notranslate border-l-4 border-[#1D4ED8] pl-4 py-1 space-y-3 min-w-0 overflow-hidden cbt-pinch-zoom">
                  <div
                    className={`w-full max-w-prose whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full overflow-hidden font-semibold leading-relaxed cbt-pinch-zoom ${
                      q.isRtl || isPurelyArabic(q.prompt) ? 'text-right' : 'text-left'
                    } ${promptSizeClass} ${
                      highContrast ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    <MathText text={q.prompt} forceRtl={q.isRtl} className="block w-full" />
                  </div>

                  {q.imageUrl && (
                    isVideoMedia(q.imageUrl) ? (
                      <div className="my-2">
                        <video
                          controls
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          className="max-h-72 max-w-full rounded-xl border border-slate-200 bg-black/5 shadow-sm"
                        />
                      </div>
                    ) : isAudioMedia(q.imageUrl) ? (
                      <div className="my-2 p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 max-w-md">
                        <Volume2 className="w-4 h-4 text-amber-600 shrink-0" />
                        <audio
                          controls
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          className="w-full"
                        />
                      </div>
                    ) : (
                      <div className="inline-block relative group cbt-pinch-zoom">
                        <img
                          src={q.imageUrl}
                          alt={`Ilustrasi Soal ${currentIndex + 1}`}
                          onClick={() => setZoomImageUrl(q.imageUrl!)}
                          className="max-h-64 rounded-xl border border-slate-200 object-contain bg-white cursor-zoom-in cbt-pinch-zoom"
                        />
                        <button
                          type="button"
                          onClick={() => setZoomImageUrl(q.imageUrl!)}
                          title="Perbesar gambar"
                          className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-slate-900/75 text-white opacity-80 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <ZoomIn className="w-4 h-4" />
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Pemisah "PILIHAN JAWABAN" (sembunyikan untuk mode deskripsi/informasi) */}
              {q.type !== 'description' && (
                <div className="flex items-center gap-3 pt-2">
                  <div
                    className={`h-px flex-1 ${
                      highContrast ? 'bg-slate-700' : 'bg-slate-200'
                    }`}
                  />
                  <span
                    className={`text-[11px] font-bold tracking-widest uppercase ${
                      highContrast ? 'text-slate-400' : 'text-slate-400'
                    }`}
                  >
                    {q.type === 'cloze_select' || q.type === 'drag_drop_text'
                      ? 'LENGKAPI TEKS RUMPANG'
                      : 'PILIHAN JAWABAN'}
                  </span>
                  <div
                    className={`h-px flex-1 ${
                      highContrast ? 'bg-slate-700' : 'bg-slate-200'
                    }`}
                  />
                </div>
              )}

              {/* Pilihan Jawaban Full-Width (Pilihan Ganda — Gaya Radio Button Bersih Selaras Mode TKA) */}
              {q.type === 'multiple_choice' && (
                <div translate="no" className="notranslate space-y-2.5">
                  {currentItem.optionOrder.map((origIdx, dispIdx) => {
                    const optText = q.options[origIdx] ?? '';
                    const optImg = q.optionImages?.[origIdx] ?? '';
                    const letter = String.fromCharCode(65 + dispIdx);
                    const selected =
                      currentAnswer !== null &&
                      currentAnswer !== undefined &&
                      Number(currentAnswer) === origIdx;
                    const isMcCorrectKey =
                      showPreviewAnswerKey && resolveMultipleChoiceKeyIndex(q) === origIdx;

                    return (
                      <button
                        key={origIdx}
                        type="button"
                        onClick={() => updateAnswer(q.id, origIdx)}
                        className={`w-full px-4 py-3 rounded-xl border text-left flex items-start justify-between gap-3 transition-all cursor-pointer ${
                          isMcCorrectKey
                            ? highContrast
                              ? 'border-emerald-400 bg-emerald-950/60 ring-2 ring-emerald-400/50'
                              : 'border-emerald-500 bg-emerald-50/80 ring-2 ring-emerald-500/25'
                            : selected
                              ? highContrast
                                ? 'border-blue-400 bg-blue-950/70 ring-1 ring-blue-400'
                                : 'border-[#1D4ED8] bg-blue-50/60 ring-1 ring-[#1D4ED8]/25'
                              : highContrast
                                ? 'border-slate-700 bg-slate-800/70 hover:border-slate-500 hover:bg-slate-800'
                                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/80'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {/* Radio Button Bulat Bersih Selaras Mode TKA */}
                          <span
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                              isMcCorrectKey
                                ? 'border-emerald-500 bg-emerald-600'
                                : selected
                                  ? highContrast
                                    ? 'border-blue-400 bg-slate-900'
                                    : 'border-[#1D4ED8] bg-white'
                                  : highContrast
                                    ? 'border-slate-500 bg-slate-900'
                                    : 'border-slate-400 bg-white'
                            }`}
                          >
                            {(selected || isMcCorrectKey) && (
                              <span
                                className={`w-2.5 h-2.5 rounded-full ${
                                  isMcCorrectKey
                                    ? 'bg-white'
                                    : highContrast
                                      ? 'bg-blue-400'
                                      : 'bg-[#1D4ED8]'
                                }`}
                              />
                            )}
                          </span>

                          <span
                            className={`font-bold shrink-0 ${optionSizeClass} ${
                              highContrast ? 'text-slate-100' : 'text-slate-800'
                            }`}
                          >
                            {letter}.
                          </span>

                          <div className="space-y-2 min-w-0 flex-1 overflow-hidden">
                            {optText && (
                              <span
                                className={`font-medium block break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden ${optionSizeClass} ${
                                  highContrast ? 'text-slate-100' : 'text-slate-800'
                                }`}
                              >
                                <MathText text={optText} />
                              </span>
                            )}
                            {optImg && (
                              <div
                                onClick={(e) => {
                                  if (!isVideoMedia(optImg) && !isAudioMedia(optImg)) {
                                    e.stopPropagation();
                                    setZoomImageUrl(optImg);
                                  }
                                }}
                                title={
                                  !isVideoMedia(optImg) && !isAudioMedia(optImg)
                                    ? 'Klik untuk memperbesar gambar'
                                    : undefined
                                }
                                className="inline-flex items-end gap-1.5 group relative"
                              >
                                {isVideoMedia(optImg) ? (
                                  <div onClick={(e) => e.stopPropagation()} className="my-1.5">
                                    <video
                                      controls
                                      src={optimizeCloudinaryMediaUrl(optImg)}
                                      className="max-h-[180px] max-w-full rounded-lg border border-slate-200 bg-black/5"
                                    />
                                  </div>
                                ) : isAudioMedia(optImg) ? (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className={`my-1.5 p-2 rounded-lg border ${
                                      highContrast
                                        ? 'bg-slate-800 border-slate-700'
                                        : 'bg-slate-50 border-slate-200'
                                    }`}
                                  >
                                    <audio
                                      controls
                                      src={optimizeCloudinaryMediaUrl(optImg)}
                                      className="w-full max-w-xs"
                                    />
                                  </div>
                                ) : (
                                  <>
                                    <img
                                      src={optImg}
                                      alt={`Gambar Pilihan ${letter}`}
                                      className="max-h-[160px] max-w-full rounded-lg border border-slate-200 bg-white object-contain p-1 cursor-zoom-in"
                                    />
                                    <span className="p-1.5 rounded-lg bg-slate-900/70 text-white opacity-75 group-hover:opacity-100 transition-opacity mb-1">
                                      <ZoomIn className="w-3.5 h-3.5" />
                                    </span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {isMcCorrectKey && (
                          <span className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 shadow-2xs">
                            <Check className="w-3 h-3 stroke-[3]" />
                            <span>Kunci Jawaban</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Tabel Multi-Pernyataan BENAR / SALAH (Model AKM/ANBK) */}
              {q.type === 'true_false' && (
                <div className="space-y-2.5">
                  <div
                    className={`overflow-x-auto rounded-xl border ${
                      highContrast ? 'border-slate-700' : 'border-slate-300'
                    }`}
                  >
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr
                          className={
                            highContrast
                              ? 'bg-slate-800 text-slate-100'
                              : 'bg-slate-100 text-slate-800'
                          }
                        >
                          <th
                            className={`py-3 px-4 text-xs font-extrabold tracking-wide uppercase border-b ${
                              highContrast ? 'border-slate-700' : 'border-slate-300'
                            }`}
                          >
                            Pernyataan
                          </th>
                          <th
                            className={`py-3 px-4 text-xs font-extrabold tracking-wide uppercase text-center w-24 sm:w-28 border-b border-l ${
                              highContrast ? 'border-slate-700' : 'border-slate-300'
                            }`}
                          >
                            Benar
                          </th>
                          <th
                            className={`py-3 px-4 text-xs font-extrabold tracking-wide uppercase text-center w-24 sm:w-28 border-b border-l ${
                              highContrast ? 'border-slate-700' : 'border-slate-300'
                            }`}
                          >
                            Salah
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {q.options.map((stmt, sIdx) => {
                          const currentMap =
                            currentAnswer &&
                            typeof currentAnswer === 'object' &&
                            !Array.isArray(currentAnswer)
                              ? (currentAnswer as Record<string, number>)
                              : {};
                          const chosen = currentMap[String(sIdx)];
                          const isBenar = chosen === 0;
                          const isSalah = chosen === 1;
                          const rowAnswered = isBenar || isSalah;
                          const expectedTfArr = Array.isArray(q.correctAnswer)
                            ? q.correctAnswer.map(Number)
                            : [Number(q.correctAnswer) || 0];
                          const expectedTfVal = expectedTfArr[sIdx] === 1 ? 1 : 0;

                          const handlePickStatement = (val: 0 | 1) => {
                            updateAnswer(q.id, {
                              ...currentMap,
                              [String(sIdx)]: val,
                            });
                          };

                          return (
                            <tr
                              key={sIdx}
                              className={`transition-colors ${
                                rowAnswered
                                  ? highContrast
                                    ? 'bg-blue-950/35'
                                    : 'bg-blue-50/40'
                                  : highContrast
                                    ? 'bg-slate-900 hover:bg-slate-800/60'
                                    : 'bg-white hover:bg-slate-50/70'
                              }`}
                            >
                              <td
                                className={`py-3.5 px-4 border-t leading-relaxed font-medium ${optionSizeClass} ${
                                  highContrast
                                    ? 'border-slate-700 text-slate-100'
                                    : 'border-slate-200 text-slate-800'
                                }`}
                              >
                                <div className="space-y-1.5">
                                  <MathText text={stmt} />
                                  {showPreviewAnswerKey && (
                                    <div>
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-bold">
                                        <Check className="w-3 h-3 stroke-[3]" />
                                        <span>Kunci: {expectedTfVal === 0 ? 'Benar' : 'Salah'}</span>
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </td>

                              <td
                                onClick={() => handlePickStatement(0)}
                                className={`py-3.5 px-3 border-t border-l text-center align-middle cursor-pointer transition-colors ${
                                  highContrast ? 'border-slate-700' : 'border-slate-200'
                                } ${
                                  showPreviewAnswerKey && expectedTfVal === 0
                                    ? highContrast
                                      ? 'bg-emerald-950/60 ring-1 ring-inset ring-emerald-400/70'
                                      : 'bg-emerald-50/80 ring-1 ring-inset ring-emerald-400/70'
                                    : isBenar
                                      ? highContrast
                                        ? 'bg-blue-900/50'
                                        : 'bg-blue-100/50'
                                      : ''
                                }`}
                              >
                                <label className="inline-flex items-center justify-center w-full h-full cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`tf-${q.id}-${sIdx}`}
                                    checked={isBenar}
                                    onChange={() => handlePickStatement(0)}
                                    translate="no"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    autoCapitalize="off"
                                    spellCheck={false}
                                    data-gramm="false"
                                    onPaste={(e) => e.preventDefault()}
                                    onDrop={(e) => e.preventDefault()}
                                    onContextMenu={(e) => e.preventDefault()}
                                    aria-label={`Pernyataan ${sIdx + 1} Benar`}
                                    className="w-5 h-5 accent-blue-600 cursor-pointer"
                                  />
                                </label>
                              </td>

                              <td
                                onClick={() => handlePickStatement(1)}
                                className={`py-3.5 px-3 border-t border-l text-center align-middle cursor-pointer transition-colors ${
                                  highContrast ? 'border-slate-700' : 'border-slate-200'
                                } ${
                                  showPreviewAnswerKey && expectedTfVal === 1
                                    ? highContrast
                                      ? 'bg-emerald-950/60 ring-1 ring-inset ring-emerald-400/70'
                                      : 'bg-emerald-50/80 ring-1 ring-inset ring-emerald-400/70'
                                    : isSalah
                                      ? highContrast
                                        ? 'bg-blue-900/50'
                                        : 'bg-blue-100/50'
                                      : ''
                                }`}
                              >
                                <label className="inline-flex items-center justify-center w-full h-full cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`tf-${q.id}-${sIdx}`}
                                    checked={isSalah}
                                    onChange={() => handlePickStatement(1)}
                                    translate="no"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    autoCapitalize="off"
                                    spellCheck={false}
                                    data-gramm="false"
                                    onPaste={(e) => e.preventDefault()}
                                    onDrop={(e) => e.preventDefault()}
                                    onContextMenu={(e) => e.preventDefault()}
                                    aria-label={`Pernyataan ${sIdx + 1} Salah`}
                                    className="w-5 h-5 accent-blue-600 cursor-pointer"
                                  />
                                </label>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {(() => {
                    const currentMap =
                      currentAnswer &&
                      typeof currentAnswer === 'object' &&
                      !Array.isArray(currentAnswer)
                        ? (currentAnswer as Record<string, number>)
                        : {};
                    const filledCount = q.options.filter(
                      (_, i) => currentMap[String(i)] === 0 || currentMap[String(i)] === 1
                    ).length;

                    if (filledCount > 0 && filledCount < q.options.length) {
                      return (
                        <div className="text-xs font-medium text-amber-600 tabular-nums">
                          {filledCount} dari {q.options.length} pernyataan telah dipilih — lengkapi semua baris agar soal tercatat Terjawab.
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>
              )}

              {q.type === 'multiple_select' && (
                <div className="space-y-2.5">
                  <div
                    className={`text-xs font-medium ${
                      highContrast ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    Pilih lebih dari satu jawaban yang benar (centang pada kotak yang tersedia):
                  </div>
                  {currentItem.optionOrder.map((origIdx, dispIdx) => {
                    const optText = q.options[origIdx] ?? '';
                    const optImg = q.optionImages?.[origIdx] ?? '';
                    const currentList = Array.isArray(currentAnswer) ? currentAnswer : [];
                    const selected = currentList.includes(origIdx);
                    const isSelectCorrectKey =
                      showPreviewAnswerKey &&
                      Array.isArray(q.correctAnswer) &&
                      q.correctAnswer.map(Number).includes(origIdx);

                    return (
                      <button
                        key={origIdx}
                        type="button"
                        role="checkbox"
                        aria-checked={selected}
                        onClick={() => {
                          const next = selected
                            ? currentList.filter((i) => i !== origIdx)
                            : [...currentList, origIdx].sort((a, b) => a - b);
                          updateAnswer(q.id, next);
                        }}
                        className={`w-full px-4 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                          isSelectCorrectKey
                            ? highContrast
                              ? 'border-emerald-400 bg-emerald-950/60 ring-2 ring-emerald-400/50'
                              : 'border-emerald-500 bg-emerald-50/75 ring-2 ring-emerald-500/25'
                            : selected
                              ? highContrast
                                ? 'border-blue-400 bg-blue-950/60'
                                : 'border-[#1D4ED8] bg-blue-50/60'
                              : highContrast
                                ? 'border-slate-700 bg-slate-800/70 hover:border-slate-500'
                                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/80'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span
                            className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                              selected
                                ? isSelectCorrectKey
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                                : isSelectCorrectKey
                                  ? 'bg-emerald-50 border-emerald-500'
                                  : highContrast
                                    ? 'bg-slate-900 border-slate-500'
                                    : 'bg-white border-slate-400'
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                          <div className="space-y-2 min-w-0 flex-1 overflow-hidden">
                            {optText && (
                              <span
                                className={`font-medium block break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden ${optionSizeClass} ${
                                  highContrast ? 'text-slate-100' : 'text-slate-800'
                                }`}
                              >
                                <MathText text={optText} />
                              </span>
                            )}
                            {optImg && (
                              <div
                                onClick={(e) => {
                                  if (!isVideoMedia(optImg) && !isAudioMedia(optImg)) {
                                    e.stopPropagation();
                                    setZoomImageUrl(optImg);
                                  }
                                }}
                                title={
                                  !isVideoMedia(optImg) && !isAudioMedia(optImg)
                                    ? 'Klik untuk memperbesar gambar'
                                    : undefined
                                }
                                className="inline-flex items-end gap-1.5 group relative"
                              >
                                {isVideoMedia(optImg) ? (
                                  <div onClick={(e) => e.stopPropagation()} className="my-1.5">
                                    <video
                                      controls
                                      src={optimizeCloudinaryMediaUrl(optImg)}
                                      className="max-h-[180px] max-w-full rounded-lg border border-slate-200 bg-black/5"
                                    />
                                  </div>
                                ) : isAudioMedia(optImg) ? (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="my-1.5 p-2 rounded-lg bg-slate-50 border border-slate-200"
                                  >
                                    <audio
                                      controls
                                      src={optimizeCloudinaryMediaUrl(optImg)}
                                      className="w-full max-w-xs"
                                    />
                                  </div>
                                ) : (
                                  <>
                                    <img
                                      src={optImg}
                                      alt={`Gambar Pernyataan ${dispIdx + 1}`}
                                      className="max-h-[160px] max-w-full rounded-lg border border-slate-200 bg-white object-contain p-1 cursor-zoom-in"
                                    />
                                    <span className="p-1.5 rounded-lg bg-slate-900/70 text-white opacity-75 group-hover:opacity-100 transition-opacity mb-1">
                                      <ZoomIn className="w-3.5 h-3.5" />
                                    </span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {isSelectCorrectKey && (
                          <span className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 shadow-2xs">
                            <Check className="w-3 h-3 stroke-[3]" />
                            <span>Kunci Jawaban</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 1. MENCOCOKKAN (MATCHING: Interaktif Dua Kolom dengan Garis Bezier SVG) */}
              {q.type === 'matching' && (
                <MatchingQuestionBoard
                  questionId={q.id}
                  pairs={q.matchingPairs ?? []}
                  rightChoices={currentItem.matchingChoices}
                  answerMap={
                    currentAnswer &&
                    typeof currentAnswer === 'object' &&
                    !Array.isArray(currentAnswer)
                      ? (currentAnswer as Record<string, string>)
                      : {}
                  }
                  optionSizeClass={optionSizeClass}
                  highContrast={highContrast}
                  onChangeAnswer={(nextMap) => updateAnswer(q.id, nextMap)}
                />
              )}

              {/* 2. MENGURUTKAN (ORDERING: Drag-and-Drop + Tombol Panah Atas/Bawah) */}
              {q.type === 'ordering' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      Susun urutan kartu di bawah menggunakan tombol panah (▲/▼) atau seret (drag &amp; drop).
                    </span>
                    {!Array.isArray(currentAnswer) && (
                      <button
                        type="button"
                        onClick={() => updateAnswer(q.id, currentItem.initialOrdering)}
                        className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 font-semibold cursor-pointer"
                      >
                        ✓ Konfirmasi Urutan Ini
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {(Array.isArray(currentAnswer)
                      ? currentAnswer.map(Number)
                      : currentItem.initialOrdering
                    ).map((origIdx, posIdx, arr) => {
                      const moveItem = (fromPos: number, toPos: number) => {
                        if (toPos < 0 || toPos >= arr.length) return;
                        const next = [...arr];
                        const [moved] = next.splice(fromPos, 1);
                        next.splice(toPos, 0, moved);
                        updateAnswer(q.id, next);
                      };

                      return (
                        <div
                          key={`${origIdx}-${posIdx}`}
                          draggable
                          onDragStart={() => setDraggedOrderIdx(posIdx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (draggedOrderIdx !== null && draggedOrderIdx !== posIdx) {
                              moveItem(draggedOrderIdx, posIdx);
                            }
                            setDraggedOrderIdx(null);
                          }}
                          onDragEnd={() => setDraggedOrderIdx(null)}
                          className={`px-4 py-3 rounded-xl border flex items-center justify-between gap-3 transition-all cursor-grab active:cursor-grabbing ${
                            draggedOrderIdx === posIdx
                              ? 'opacity-50 border-blue-500 bg-blue-50'
                              : highContrast
                                ? 'border-slate-700 bg-slate-800/70 text-white'
                                : 'border-slate-200 bg-white hover:border-blue-300 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <GripVertical className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="w-7 h-7 rounded-lg bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                              {posIdx + 1}
                            </span>
                            <span className={`font-medium ${optionSizeClass}`}>
                              <MathText text={q.options[origIdx] ?? ''} />
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={posIdx === 0}
                              onClick={() => moveItem(posIdx, posIdx - 1)}
                              title="Geser ke atas"
                              className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 text-slate-600 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={posIdx === arr.length - 1}
                              onClick={() => moveItem(posIdx, posIdx + 1)}
                              title="Geser ke bawah"
                              className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 text-slate-600 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. PILIH KATA YANG HILANG / RUMPANG (CLOZE SELECT) */}
              {q.type === 'cloze_select' && (
                <div className="space-y-3">
                  {q.imageUrl && (
                    isVideoMedia(q.imageUrl) ? (
                      <video
                        controls
                        src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                        className="max-h-64 max-w-full rounded-xl border border-slate-200 bg-black/5"
                      />
                    ) : isAudioMedia(q.imageUrl) ? (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 max-w-md">
                        <Volume2 className="w-4 h-4 text-amber-600 shrink-0" />
                        <audio
                          controls
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          className="w-full"
                        />
                      </div>
                    ) : (
                      <img
                        src={q.imageUrl}
                        alt={`Ilustrasi Soal ${currentIndex + 1}`}
                        onClick={() => setZoomImageUrl(q.imageUrl!)}
                        className="max-h-60 rounded-xl border border-slate-200 object-contain bg-white cursor-zoom-in cbt-pinch-zoom"
                      />
                    )
                  )}
                  <div
                    className={`border-l-4 border-blue-600 pl-4 py-2 max-w-prose text-left whitespace-pre-wrap leading-loose font-medium ${promptSizeClass} ${
                      highContrast ? 'text-slate-100' : 'text-slate-900'
                    }`}
                  >
                    {hasInlineBlankMarkers(q.prompt, currentClozeAllowedParenIndices) ? (
                      <ClozeInlineText
                        text={q.prompt}
                        clozeBlanks={q.clozeBlanks}
                        selections={currentClozeMap}
                        onSelectChoice={handleSelectClozeChoice}
                        optionOrders={currentItem.clozeOptionOrders}
                        allowedParenthesizedIndices={currentClozeAllowedParenIndices}
                        forceRtl={q.isRtl}
                        highContrast={highContrast}
                      />
                    ) : (
                      <MathText text={q.prompt} forceRtl={q.isRtl} className="block w-full" />
                    )}
                  </div>
                </div>
              )}

              {/* 4. SERET DAN LEPAS KE TEKS (DRAG AND DROP INTO TEXT: Drag & Drop + Klik) */}
              {q.type === 'drag_drop_text' && (
                <div className="space-y-4">
                  {q.imageUrl && (
                    isVideoMedia(q.imageUrl) ? (
                      <video
                        controls
                        src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                        className="max-h-64 max-w-full rounded-xl border border-slate-200 bg-black/5"
                      />
                    ) : isAudioMedia(q.imageUrl) ? (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 max-w-md">
                        <Volume2 className="w-4 h-4 text-amber-600 shrink-0" />
                        <audio
                          controls
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          className="w-full"
                        />
                      </div>
                    ) : (
                      <img
                        src={q.imageUrl}
                        alt={`Ilustrasi Soal ${currentIndex + 1}`}
                        onClick={() => setZoomImageUrl(q.imageUrl!)}
                        className="max-h-60 rounded-xl border border-slate-200 object-contain bg-white cursor-zoom-in"
                      />
                    )
                  )}

                  <div
                    className={`border-l-4 border-blue-600 pl-4 py-2 max-w-prose text-left whitespace-pre-wrap leading-loose font-medium ${promptSizeClass} ${
                      highContrast ? 'text-slate-100' : 'text-slate-900'
                    }`}
                  >
                    {hasInlineBlankMarkers(q.prompt, currentDragDropAllowedParenIndices) ? (
                      <DragDropInlineText
                        text={q.prompt}
                        placements={currentDragDropMap}
                        activeBlank={activeDropBlank}
                        onSelectBlank={setActiveDropBlank}
                        onDropWord={handleAssignDragDropWord}
                        onClearBlank={handleClearDragDropBlank}
                        allowedParenthesizedIndices={currentDragDropAllowedParenIndices}
                        forceRtl={q.isRtl}
                        highContrast={highContrast}
                        dragScopeId="exam-runner"
                      />
                    ) : (
                      <MathText text={q.prompt} forceRtl={q.isRtl} className="block w-full" />
                    )}
                  </div>

                  <DragDropWordBank
                    words={currentItem.dragDropPool}
                    placements={currentDragDropMap}
                    blankNums={currentDragDropBlankNums}
                    activeBlank={activeDropBlank}
                    onPlaceWord={(blankNum, word) => handleAssignDragDropWord(blankNum, word)}
                    highContrast={highContrast}
                    dragScopeId="exam-runner"
                  />
                </div>
              )}

              {/* 5. NUMERIK / PERHITUNGAN EKSAK */}
              {q.type === 'numerical' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-3 max-w-md">
                    <input
                      type="text"
                      inputMode="decimal"
                      translate="no"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-gramm="false"
                      value={typeof currentAnswer === 'string' ? currentAnswer : ''}
                      onChange={(e) => {
                        const sanitized = e.target.value.replace(/[^0-9.,-]/g, '');
                        updateAnswer(q.id, sanitized);
                      }}
                      onBeforeInput={(e) => {
                        const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                        if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
                          e.preventDefault();
                          showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                        }
                      }}
                      onPaste={(e) => {
                        e.preventDefault();
                        showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        showSecurityNotice('Drag & drop teks tidak diperbolehkan pada kolom jawaban.');
                      }}
                      onContextMenu={(e) => e.preventDefault()}
                      onCopy={(e) => e.preventDefault()}
                      onCut={(e) => e.preventDefault()}
                      placeholder="Masukkan hasil angka..."
                      className={`select-text flex-1 px-4 py-3 rounded-xl border font-mono font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${optionSizeClass} ${
                        highContrast
                          ? 'bg-slate-800 border-slate-600 text-white'
                          : 'bg-slate-50 border-slate-300 text-slate-900'
                      }`}
                    />
                    {q.numericalConfig?.unit && (
                      <span
                        className={`px-4 py-3 rounded-xl border text-sm font-bold shrink-0 ${
                          highContrast
                            ? 'bg-slate-800 border-slate-700 text-blue-300'
                            : 'bg-slate-100 border-slate-200 text-slate-700'
                        }`}
                      >
                        {q.numericalConfig.unit}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Gunakan titik (.) atau koma (,) untuk angka desimal.
                  </p>
                </div>
              )}

              {/* 6. DESKRIPSI / WACANA PENGANTAR */}
              {q.type === 'description' && (
                <div
                  className={`rounded-xl border px-4 py-3 flex items-center gap-2.5 text-xs font-medium ${
                    highContrast
                      ? 'bg-slate-800/80 border-slate-700 text-blue-300'
                      : 'bg-blue-50/70 border-blue-200 text-blue-800'
                  }`}
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>
                    Ini adalah informasi / wacana pengantar (tidak memerlukan jawaban dan otomatis tercatat selesai dibaca).
                  </span>
                </div>
              )}

              {q.type === 'short_answer' && (
                <div>
                  <input
                    type="text"
                    translate="no"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-gramm="false"
                    value={typeof currentAnswer === 'string' ? currentAnswer : ''}
                    onChange={(e) => updateAnswer(q.id, e.target.value)}
                    onBeforeInput={(e) => {
                      const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                      if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
                        e.preventDefault();
                        showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                      }
                    }}
                    onPaste={(e) => {
                      e.preventDefault();
                      showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      showSecurityNotice('Drag & drop teks tidak diperbolehkan pada kolom jawaban.');
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                    onCopy={(e) => e.preventDefault()}
                    onCut={(e) => e.preventDefault()}
                    placeholder="Ketik jawaban singkat Anda di sini..."
                    className={`select-text w-full px-4 py-3 rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${optionSizeClass} ${
                      highContrast
                        ? 'bg-slate-800 border-slate-600 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              )}

              {q.type === 'essay' && (
                <div>
                  <textarea
                    rows={5}
                    translate="no"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-gramm="false"
                    value={typeof currentAnswer === 'string' ? currentAnswer : ''}
                    onChange={(e) => updateAnswer(q.id, e.target.value)}
                    onBeforeInput={(e) => {
                      const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                      if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
                        e.preventDefault();
                        showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                      }
                    }}
                    onPaste={(e) => {
                      e.preventDefault();
                      showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      showSecurityNotice('Drag & drop teks tidak diperbolehkan pada kolom jawaban.');
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                    onCopy={(e) => e.preventDefault()}
                    onCut={(e) => e.preventDefault()}
                    placeholder="Tuliskan uraian jawaban Anda secara lengkap..."
                    className={`select-text w-full p-4 rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${optionSizeClass} ${
                      highContrast
                        ? 'bg-slate-800 border-slate-600 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              )}

              {/* Kotak Kunci Jawaban & Pembahasan — HANYA tampil pada Mode Simulasi Pengawas/Admin saat toggle Lihat Kunci aktif */}
              {showPreviewAnswerKey &&
                q.type !== 'description' &&
                ([
                  'matching',
                  'ordering',
                  'cloze_select',
                  'drag_drop_text',
                  'numerical',
                  'short_answer',
                  'essay',
                ].includes(q.type) ||
                  Boolean(q.explanation?.trim())) && (
                  <div
                    className={`rounded-xl border p-4 space-y-2.5 text-xs ${
                      highContrast
                        ? 'bg-emerald-950/50 border-emerald-500/60 text-emerald-100'
                        : 'bg-emerald-50/85 border-emerald-300 text-emerald-950'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-extrabold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide text-[11px]">
                      <KeyRound className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {[
                          'matching',
                          'ordering',
                          'cloze_select',
                          'drag_drop_text',
                          'numerical',
                          'short_answer',
                          'essay',
                        ].includes(q.type)
                          ? 'Kunci Jawaban & Pembahasan'
                          : 'Pembahasan Kunci Jawaban'}
                      </span>
                    </div>

                    {q.type === 'matching' && (q.matchingPairs?.length ?? 0) > 0 && (
                      <div className="space-y-1.5">
                        {(q.matchingPairs ?? []).map((pair, pIdx) => (
                          <div
                            key={pIdx}
                            className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1.5 ${
                              highContrast
                                ? 'bg-slate-900/70 border-emerald-500/40'
                                : 'bg-white border-emerald-200'
                            }`}
                          >
                            <span className="font-semibold">
                              <MathText text={pair.left} />
                            </span>
                            <span className="text-emerald-600 font-bold">→</span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-300">
                              <MathText text={pair.right} />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {q.type === 'ordering' && q.options.length > 0 && (
                      <ol className="list-decimal list-inside space-y-1 font-medium">
                        {q.options.map((opt, idx) => (
                          <li key={idx}>
                            <MathText text={opt} />
                          </li>
                        ))}
                      </ol>
                    )}

                    {q.type === 'cloze_select' && (q.clozeBlanks?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {(q.clozeBlanks ?? []).map((b) => (
                          <span
                            key={b.index}
                            className={`px-2.5 py-1 rounded-lg border font-semibold ${
                              highContrast
                                ? 'bg-slate-900/70 border-emerald-500/40'
                                : 'bg-white border-emerald-200'
                            }`}
                          >
                            [[{b.index}]] →{' '}
                            <strong className="text-emerald-700 dark:text-emerald-300">
                              {b.choices[b.correctIndex] ?? '-'}
                            </strong>
                          </span>
                        ))}
                      </div>
                    )}

                    {q.type === 'drag_drop_text' && (q.dragDropItems?.answers.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {(q.dragDropItems?.answers ?? []).map((a) => (
                          <span
                            key={a.index}
                            className={`px-2.5 py-1 rounded-lg border font-semibold ${
                              highContrast
                                ? 'bg-slate-900/70 border-emerald-500/40'
                                : 'bg-white border-emerald-200'
                            }`}
                          >
                            [[{a.index}]] →{' '}
                            <strong className="text-emerald-700 dark:text-emerald-300">{a.text}</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    {q.type === 'numerical' && (
                      <div className="font-semibold text-sm">
                        Kunci:{' '}
                        <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300">
                          {q.numericalConfig?.answer ?? q.correctAnswer}{' '}
                          {q.numericalConfig?.unit ?? ''}
                        </span>{' '}
                        <span className="text-xs font-medium opacity-80">
                          (Toleransi ±{q.numericalConfig?.tolerance ?? 0})
                        </span>
                      </div>
                    )}

                    {q.type === 'short_answer' && (
                      <div
                        className={`rounded-lg border px-3 py-2 font-semibold text-sm ${
                          highContrast
                            ? 'bg-slate-900/70 border-emerald-500/40'
                            : 'bg-white border-emerald-200'
                        }`}
                      >
                        {String(q.correctAnswer ?? '').trim() ? (
                          <MathText text={String(q.correctAnswer)} />
                        ) : (
                          <span className="italic opacity-70">Belum ada kunci jawaban singkat.</span>
                        )}
                      </div>
                    )}

                    {q.type === 'essay' && (
                      <div
                        className={`rounded-lg border px-3 py-2 whitespace-pre-wrap leading-relaxed font-medium text-sm ${
                          highContrast
                            ? 'bg-slate-900/70 border-emerald-500/40'
                            : 'bg-white border-emerald-200'
                        }`}
                      >
                        {String(q.correctAnswer ?? '').trim() ? (
                          <MathText text={String(q.correctAnswer)} />
                        ) : (
                          <span className="italic opacity-70">
                            Belum ada kunci jawaban / rubrik uraian yang diisi.
                          </span>
                        )}
                      </div>
                    )}

                    {q.explanation?.trim() && (
                      <div
                        className={`pt-2 border-t leading-relaxed ${
                          highContrast
                            ? 'border-emerald-500/30 text-emerald-100'
                            : 'border-emerald-200/80 text-emerald-900'
                        }`}
                      >
                        <div className="text-[11px] font-bold uppercase tracking-wide opacity-80 mb-1">
                          Pembahasan:
                        </div>
                        <div className="whitespace-pre-wrap">
                          <MathText text={q.explanation} />
                        </div>
                      </div>
                    )}
                  </div>
                )}
            </div>

            {/* Footer Kartu Soal: Autosave aktif */}
            <div
              className={`px-5 md:px-7 py-3 border-t flex items-center justify-between text-[11px] ${
                highContrast
                  ? 'border-slate-700 text-slate-400'
                  : 'border-slate-100 text-slate-500'
              }`}
            >
              <span className="inline-flex flex-wrap items-center gap-2 font-medium">
                {cloudSyncStatus === 'offline_pending' ? (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span
                      className={
                        highContrast ? 'text-amber-300 font-semibold' : 'text-amber-700 font-semibold'
                      }
                    >
                      Tersimpan Offline (Menunggu Sinyal)
                      {lastSavedTime ? ` • Cadangan lokal ${lastSavedTime}` : ''}
                    </span>
                  </>
                ) : cloudSyncStatus === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-sky-500 animate-spin shrink-0" />
                    <span className={highContrast ? 'text-sky-300' : 'text-sky-700'}>
                      Menyinkronkan ke Cloud...
                      {lastSavedTime ? ` (${lastSavedTime})` : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>
                      Tersinkron ke Cloud • Autosave aktif
                      {lastSavedTime ? ` (${lastSavedTime})` : ''}
                    </span>
                  </>
                )}
              </span>
            </div>
          </section>

          {/* 3. SIDEBAR NAVIGASI SOAL (KARTU KANAN: PETA SOAL) */}
          <aside
            className={`lg:col-span-4 xl:col-span-3 rounded-2xl border p-5 shadow-sm space-y-4 transition-colors ${
              highContrast
                ? 'bg-slate-900 border-slate-700 text-white'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {/* Header PETA SOAL & Progres */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-extrabold tracking-wider uppercase">PETA SOAL</h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums border ${
                    highContrast
                      ? 'bg-slate-800 text-sky-300 border-slate-700'
                      : 'bg-blue-50 text-[#1D4ED8] border-blue-200'
                  }`}
                >
                  {answeredCount}/{totalQuestions}
                </span>
              </div>

              <div
                className={`text-xs font-semibold ${
                  unansweredCount === 0
                    ? 'text-emerald-600'
                    : highContrast
                      ? 'text-slate-300'
                      : 'text-slate-500'
                }`}
              >
                {unansweredCount === 0
                  ? '✓ Semua soal telah terjawab'
                  : `${unansweredCount} soal belum terjawab`}
              </div>
            </div>

            {/* Filter Tabs: Semua, Belum, Ragu */}
            <div
              className={`grid grid-cols-3 gap-1 p-1 rounded-xl text-[11px] font-semibold ${
                highContrast ? 'bg-slate-800' : 'bg-slate-100'
              }`}
            >
              <button
                type="button"
                onClick={() => setMapFilter('all')}
                className={`py-1.5 px-2 rounded-lg transition-colors tabular-nums cursor-pointer ${
                  mapFilter === 'all'
                    ? highContrast
                      ? 'bg-[#1D4ED8] text-white'
                      : 'bg-white text-slate-900 shadow-2xs'
                    : highContrast
                      ? 'text-slate-300 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua ({totalQuestions})
              </button>
              <button
                type="button"
                onClick={() => setMapFilter('unanswered')}
                className={`py-1.5 px-2 rounded-lg transition-colors tabular-nums cursor-pointer ${
                  mapFilter === 'unanswered'
                    ? highContrast
                      ? 'bg-[#1D4ED8] text-white'
                      : 'bg-white text-slate-900 shadow-2xs'
                    : highContrast
                      ? 'text-slate-300 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Belum ({unansweredCount})
              </button>
              <button
                type="button"
                onClick={() => setMapFilter('flagged')}
                className={`py-1.5 px-2 rounded-lg transition-colors tabular-nums cursor-pointer ${
                  mapFilter === 'flagged'
                    ? highContrast
                      ? 'bg-[#1D4ED8] text-white'
                      : 'bg-white text-slate-900 shadow-2xs'
                    : highContrast
                      ? 'text-slate-300 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ragu ({flaggedCount})
              </button>
            </div>

            {/* Grid Nomor Soal (5 Kolom) */}
            {filteredMapIndices.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Tidak ada soal pada filter ini.
              </div>
            ) : (
              <div className="grid grid-cols-5 gap-2">
                {filteredMapIndices.map(({ item, idx }) => {
                  const active = idx === currentIndex;
                  const answered = isAnswered(item.question.id);
                  const isRagu = Boolean(flagged[item.question.id]);

                  let btnColorClass = highContrast
                    ? 'bg-slate-800 border-2 border-slate-600 text-slate-200 hover:border-blue-400'
                    : 'bg-white border-2 border-slate-300 text-slate-700 hover:border-[#1D4ED8]';

                  if (isRagu) {
                    btnColorClass =
                      'bg-[#F59E0B] border-2 border-amber-600 text-white shadow-2xs';
                  } else if (answered) {
                    btnColorClass =
                      'bg-emerald-600 border-2 border-emerald-700 text-white shadow-2xs';
                  }

                  return (
                    <button
                      key={item.question.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      className={`h-10 rounded-xl text-xs font-extrabold tabular-nums transition-all flex items-center justify-center cursor-pointer ${btnColorClass} ${
                        active
                          ? highContrast
                            ? 'ring-2 ring-blue-400 ring-offset-2 ring-offset-slate-900'
                            : 'ring-2 ring-[#1D4ED8] ring-offset-2 ring-offset-white'
                          : ''
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Legenda Status Horizontal */}
            <div
              className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold tabular-nums ${
                highContrast
                  ? 'border-slate-700 text-slate-300'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded bg-emerald-600 inline-block" />
                <span>Sudah ({answeredCount})</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded bg-[#F59E0B] inline-block" />
                <span>Ragu ({flaggedCount})</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-2.5 h-2.5 rounded border inline-block ${
                    highContrast
                      ? 'bg-slate-800 border-slate-500'
                      : 'bg-white border-slate-400'
                  }`}
                />
                <span>Belum ({unansweredCount})</span>
              </span>
            </div>
          </aside>
        </div>

        {/* 4. BOTTOM NAVIGATION BAR (SELARAS MODE TKA: 3 TOMBOL PILL MERAH/CORAL, KUNING/AMBER, BIRU/HIJAU) */}
        <div
          className={`border rounded-2xl px-3 sm:px-4 py-2 shadow-xs flex flex-wrap items-center justify-between gap-2 transition-colors ${
            highContrast
              ? 'bg-slate-900 border-slate-700'
              : 'bg-white border-slate-300'
          }`}
        >
          {/* Kiri: Tombol pill ← Soal sebelumnya (merah/coral) */}
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
            className="px-4 sm:px-5 py-2 rounded-full bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>← Soal sebelumnya</span>
          </button>

          {/* Tengah: Tombol pill ☐ Ragu-ragu (kuning/amber) */}
          <button
            type="button"
            onClick={() => toggleFlag(q.id)}
            className={`px-5 py-2 rounded-full text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer ${
              isCurrentFlagged
                ? 'bg-amber-600 text-white ring-2 ring-amber-400'
                : 'bg-[#F59E0B] hover:bg-[#D97706] text-white'
            }`}
          >
            <span className="text-base leading-none">
              {isCurrentFlagged ? '☑' : '☐'}
            </span>
            <span>Ragu-ragu</span>
          </button>

          {/* Kanan: Tombol pill Soal berikutnya → (biru) atau Selesai Ujian (hijau) */}
          {isLastQuestion ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
              className="px-5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-60 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Mengirim...' : 'Selesai Ujian'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                setCurrentIndex((i) => Math.min(totalQuestions - 1, i + 1))
              }
              className="px-5 py-2 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <span>Soal berikutnya →</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </main>
        </>
      ) : (
        /* ============================================================================
         * FORMAT TKA / PUSMENDIK (SPLIT-SCREEN 2 KOLOM BERDAMPINGAN)
         * ============================================================================ */
        <>
          {/* 1. HEADER ATAS TKA: Bar Biru Atas + Sub-Header Putih */}
          <header className="sticky top-0 z-30 shadow-sm">
            {/* Bar Biru Atas: Logo/Judul Aplikasi di kiri & Identitas Siswa di kanan */}
            <div className="bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB] text-white border-b border-blue-900/40">
              <div className="max-w-[1600px] mx-auto px-3 md:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                {/* Kiri: Tombol Keluar + Logo + Nama Aplikasi/Sekolah */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      ensureAlarmAudioContext();
                      if (isRealStudentSession) {
                        playSecurityAlarm();
                      }
                      setExitConfirmOpen(true);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Dashboard</span>
                  </button>

                  <div className="flex items-center gap-2 min-w-0">
                    {settings?.schoolLogoUrl ? (
                      <img
                        src={settings.schoolLogoUrl}
                        alt={settings.schoolName || 'Logo'}
                        className="w-7 h-7 rounded-lg bg-white p-0.5 object-contain shrink-0 shadow-xs"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-lg bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center shrink-0 shadow-xs">
                        TKA
                      </div>
                    )}
                    <div className="min-w-0 leading-tight">
                      <div className="text-xs sm:text-sm font-extrabold tracking-wide text-white truncate font-display">
                        {settings?.appName || 'SYAHILL CBT'} — {settings?.schoolName || 'PUSMENDIK TKA'}
                      </div>
                      <div className="text-[10px] text-blue-100 truncate">
                        Sistem Ujian Berbasis Komputer (Mode Split-Screen TKA)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Kanan: Kontrol Simulasi (jika Admin/Guru) + Identitas Siswa */}
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {isPreview && (
                    <div className="hidden xl:flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleAutoAnswerAllKeys}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          autoAnswerDone
                            ? 'bg-emerald-500 border-emerald-300 text-white'
                            : 'bg-white/15 hover:bg-white/25 border-white/25 text-white'
                        }`}
                      >
                        <Wand2 className="w-3 h-3" />
                        <span>{autoAnswerDone ? 'Kunci Terisi!' : 'Auto-Answer Kunci'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAnswerKey((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          showPreviewAnswerKey
                            ? 'bg-emerald-500 border-emerald-300 text-white'
                            : 'bg-white/15 hover:bg-white/25 border-white/25 text-white'
                        }`}
                      >
                        {showPreviewAnswerKey ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>Lihat Kunci</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenAiAuditor}
                        title={
                          canUseAiAuditor
                            ? 'Audit seluruh soal, stimulus, opsi, dan kunci jawaban (Khusus Admin / Super Admin)'
                            : 'Fitur Premium — Hanya tersedia untuk akun Admin / Super Admin'
                        }
                        className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>AI Korektor</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBypassLockdownWarning((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          effectiveBypassLockdownWarning
                            ? 'bg-teal-500 border-teal-300 text-white'
                            : 'bg-rose-500/80 border-rose-300 text-white'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Bebas Tab: {effectiveBypassLockdownWarning ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-2 pl-2 border-l border-white/25">
                    {session.avatarUrl ? (
                      <img
                        src={session.avatarUrl}
                        alt={session.name}
                        className="w-7 h-7 rounded-full object-cover object-top border border-white/60 bg-white shrink-0"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-white text-blue-800 font-extrabold text-xs flex items-center justify-center shrink-0">
                        {participantInitial}
                      </div>
                    )}
                    <div className="text-xs font-bold text-white whitespace-nowrap tabular-nums">
                      {session.name}{' '}
                      <span className="font-normal text-blue-100">
                        - {participantMeta}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Sub-Header Putih TKA (1 Baris Horizontal Sejajar di Tablet/Desktop Landscape) */}
            <div
              className={`border-b transition-colors ${
                highContrast
                  ? 'bg-slate-900 border-slate-700 text-white'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              <div className="max-w-[1600px] mx-auto px-3 md:px-5 py-1.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-2">
                {/* Kiri: Soal nomor X (dari Y) + Ukuran font (A A A) + Kontras */}
                <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5 lg:gap-2.5 shrink-0">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2.5 py-1 rounded-md bg-[#1D4ED8] text-white text-xs font-extrabold tracking-wide tabular-nums whitespace-nowrap shadow-2xs">
                      Soal nomor {currentIndex + 1}
                    </span>
                    <span
                      className={`text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                        highContrast ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      dari {totalQuestions}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`hidden lg:inline text-[11px] font-semibold whitespace-nowrap ${
                        highContrast ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      Ukuran font:
                    </span>
                    <div
                      className={`inline-flex items-baseline rounded-md border px-0.5 py-0.5 gap-0.5 shrink-0 ${
                        highContrast
                          ? 'bg-slate-800 border-slate-700'
                          : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setFontScale('sm')}
                        title="Ukuran Font Kecil"
                        className={`px-1.5 py-0.5 rounded text-[11px] font-bold leading-none transition-colors cursor-pointer ${
                          fontScale === 'sm'
                            ? 'bg-[#1D4ED8] text-white'
                            : highContrast
                              ? 'text-slate-300 hover:text-white'
                              : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => setFontScale('base')}
                        title="Ukuran Font Sedang"
                        className={`px-1.5 py-0.5 rounded text-xs font-bold leading-none transition-colors cursor-pointer ${
                          fontScale === 'base'
                            ? 'bg-[#1D4ED8] text-white'
                            : highContrast
                              ? 'text-slate-300 hover:text-white'
                              : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => setFontScale('lg')}
                        title="Ukuran Font Besar"
                        className={`px-1.5 py-0.5 rounded text-sm font-extrabold leading-none transition-colors cursor-pointer ${
                          fontScale === 'lg' || fontScale === 'xl'
                            ? 'bg-[#1D4ED8] text-white'
                            : highContrast
                              ? 'text-slate-300 hover:text-white'
                              : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        A
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setHighContrast((v) => !v)}
                    aria-pressed={highContrast}
                    title="Aktifkan/Nonaktifkan Mode Kontras Tinggi (Tema Gelap)"
                    className={`px-2 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      highContrast
                        ? 'bg-amber-400 border-amber-300 text-slate-950 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Contrast className="w-3.5 h-3.5 shrink-0" />
                    <span>Kontras</span>
                  </button>
                </div>

                {/* Tengah / Kanan: Info Ikon Ringkas, Status Cloud, Sisa Waktu (+Xm), Daftar Soal, Label Mapel & Paket */}
                <div className="flex flex-wrap md:flex-nowrap items-center justify-end gap-1.5 lg:gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setTkaInfoSoalOpen(true)}
                    title="Informasi Soal"
                    aria-label="Informasi Soal"
                    className={`p-1.5 rounded-full border inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      highContrast
                        ? 'bg-sky-950/70 hover:bg-sky-900 border-sky-700 text-sky-200'
                        : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-700'
                    }`}
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>

                  {cloudSyncStatus === 'offline_pending' ? (
                    <span
                      title="Jawaban tersimpan aman di perangkat. Akan otomatis dikirim ke Cloud saat sinyal kembali."
                      className={`px-2 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        highContrast
                          ? 'bg-amber-950/80 border-amber-600 text-amber-200'
                          : 'bg-amber-50 border-amber-300 text-amber-800'
                      }`}
                    >
                      <CloudOff className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden lg:inline">Tersimpan Offline</span>
                      <span className="lg:hidden">Offline</span>
                    </span>
                  ) : cloudSyncStatus === 'syncing' ? (
                    <span
                      className={`px-2 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        highContrast
                          ? 'bg-sky-950/70 border-sky-700 text-sky-300'
                          : 'bg-sky-50 border-sky-200 text-sky-700'
                      }`}
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
                      <span>Menyinkronkan...</span>
                    </span>
                  ) : (
                    <span
                      title="Seluruh jawaban sudah tersimpan aman ke Server Cloud."
                      className={`px-2 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        highContrast
                          ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      }`}
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden lg:inline">Tersimpan ke Cloud</span>
                      <span className="lg:hidden">Tersimpan</span>
                    </span>
                  )}

                  <div
                    className={`px-2.5 py-1 rounded-full border font-mono text-[11px] font-extrabold tabular-nums inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      isCriticalTime
                        ? highContrast
                          ? 'bg-rose-950/80 border-rose-500 text-rose-200 animate-pulse'
                          : 'bg-rose-50 border-rose-300 text-rose-700 animate-pulse'
                        : highContrast
                          ? 'bg-slate-800 border-slate-600 text-slate-200'
                          : 'bg-slate-100 border-slate-300 text-slate-800'
                    }`}
                  >
                    <span className="hidden lg:inline font-sans font-bold">Sisa Waktu</span>
                    <span
                      className={
                        isCriticalTime
                          ? highContrast
                            ? 'text-rose-300'
                            : 'text-rose-700'
                          : highContrast
                            ? 'text-emerald-300'
                            : 'text-[#1D4ED8]'
                      }
                    >
                      {formatTimerHMS(secondsLeft)}
                    </span>
                    {appliedExtraMinutes > 0 && (
                      <span
                        className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-extrabold leading-none"
                        title={`Tambahan waktu dari pengawas: +${appliedExtraMinutes} menit`}
                      >
                        +{appliedExtraMinutes}m
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setTkaDaftarSoalOpen(true)}
                    className="px-2.5 py-1 rounded-full bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs cursor-pointer transition-colors"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                    <span>Daftar Soal</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[10px] tabular-nums">
                      {answeredCount}/{totalQuestions}
                    </span>
                  </button>

                  <span
                    title={`${exam.subject} - ${exam.title}`}
                    className={`px-2 py-1 rounded-md border text-[11px] font-bold truncate min-w-0 max-w-[140px] lg:max-w-[180px] xl:max-w-[230px] ${
                      highContrast
                        ? 'bg-slate-800 border-slate-700 text-slate-200'
                        : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {exam.subject} - {exam.title}
                  </span>
                </div>
              </div>
            </div>
          </header>

          {/* Pita Notifikasi Pesan Pengawas Real-Time */}
          {liveProctorBanner && !hasNativeBannerBridge && (
            <div
              role="status"
              aria-live="polite"
              className="bg-gradient-to-r from-[#BE185D] via-[#DB2777] to-[#0284C7] text-white border-b border-white/15 shadow-xs"
            >
              <div className="max-w-[1600px] mx-auto px-4 md:px-6 py-2 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded-md bg-white/20 border border-white/25 text-[10px] font-extrabold tracking-wide uppercase inline-flex items-center gap-1 shrink-0">
                    <Megaphone className="w-3 h-3" />
                    <span>
                      {liveProctorBanner.isPersonal ? 'Pesan Pribadi Pengawas' : 'Pesan Pengawas'}
                    </span>
                  </span>
                  <span className="font-semibold text-white truncate sm:whitespace-normal">
                    {liveProctorBanner.message}
                  </span>
                </div>
                <div className="hidden sm:flex items-center gap-2 text-[11px] text-pink-100 shrink-0 tabular-nums">
                  <span>{liveProctorBanner.senderName}</span>
                </div>
              </div>
            </div>
          )}

          {/* Banner Izin Kamar Mandi pada mode TKA Split-Screen */}
          {bathroomPermitStartedAt && (
            <div
              role="status"
              aria-live="polite"
              className="w-full bg-gradient-to-r from-amber-500 via-orange-500 to-teal-600 text-white border-b border-amber-300/60 shadow-sm"
            >
              <div className="max-w-[1600px] mx-auto px-3 sm:px-5 md:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white text-amber-800 text-[10px] font-extrabold uppercase tracking-wider shrink-0 shadow-xs">
                    <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                    <span>Izin Kamar Mandi (AI Dijeda)</span>
                  </span>
                  <span className="font-bold leading-snug">
                    Status: Izin Kamar Mandi — Deteksi Kamera Dijeda Sementara oleh Pengawas
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/30 border border-white/25 text-[11px] font-extrabold tabular-nums shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Durasi Izin: {formatTimeClock(bathroomPermitElapsedSeconds)}</span>
                </span>
              </div>
            </div>
          )}

          {/* 2. AREA KONTEN UTAMA 2 KOLOM BERDAMPINGAN (SPLIT-SCREEN DENGAN SCROLL INDEPENDEN) */}
          <main translate="no" className="notranslate flex-1 w-full max-w-[1600px] mx-auto px-3 sm:px-4 md:px-5 py-2 flex flex-col justify-between gap-2 select-none cbt-pinch-zoom">
            {extraTimeToast && (
              <div
                role="status"
                aria-live="polite"
                className="fixed top-20 right-4 z-[60] max-w-sm rounded-xl bg-emerald-600 text-white border border-emerald-400 shadow-xl px-4 py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2 font-bold">
                  <Clock className="w-4 h-4 text-emerald-100 shrink-0" />
                  <span>{extraTimeToast}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setExtraTimeToast('')}
                  className="text-emerald-100 hover:text-white font-bold cursor-pointer shrink-0"
                >
                  Tutup
                </button>
              </div>
            )}

            {securityNotice && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-rose-900">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{securityNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSecurityNotice('')}
                  className="text-rose-700 font-bold hover:underline cursor-pointer shrink-0"
                >
                  Tutup
                </button>
              </div>
            )}

            {tabWarning && (
              <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Peringatan Lockdown: {tabWarningReason} ({tabSwitches}/
                    {exam.maxTabSwitches} pindah fokus · {violations} total pelanggaran). Tetap fokus di halaman ujian.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTabWarning(false)}
                  className="text-amber-800 font-bold hover:underline cursor-pointer shrink-0"
                >
                  Tutup
                </button>
              </div>
            )}

            {/* Kontainer Split-Screen 2 Kolom (atau 1 Kolom 100% jika soal tidak memiliki Wacana/Stimulus) */}
            <div
              translate="no"
              className={`notranslate flex-1 rounded-2xl border shadow-sm overflow-hidden transition-colors ${
                highContrast
                  ? 'bg-slate-900 border-slate-700 text-white'
                  : 'bg-white border-slate-300 text-slate-900'
              } ${
                hasTkaLeftPane
                  ? highContrast
                    ? 'grid grid-cols-1 sm:grid-cols-2 sm:divide-x-2 sm:divide-slate-700'
                    : 'grid grid-cols-1 sm:grid-cols-2 sm:divide-x-2 sm:divide-slate-300'
                  : 'flex flex-col'
              }`}
            >
              {/* KOLOM KIRI (50% lebar di tablet/laptop, overflow-y-auto terpisah): Wacana / Stimulus & Gambar Ilustrasi */}
              {hasTkaLeftPane && (
                <div
                  translate="no"
                  className={`notranslate p-4 md:p-5 space-y-3 min-w-0 overflow-x-hidden sm:max-h-[calc(100vh-165px)] sm:overflow-y-auto border-b-2 sm:border-b-0 cbt-pinch-zoom ${
                    highContrast ? 'border-slate-700 bg-slate-900/95' : 'border-slate-200'
                  }`}
                >
                  <div
                    className={`flex items-center justify-between gap-2 pb-2 border-b ${
                      highContrast ? 'border-slate-700' : 'border-slate-200/80'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-extrabold uppercase tracking-wider ${
                        highContrast ? 'text-sky-300' : 'text-[#1D4ED8]'
                      }`}
                    >
                      Wacana / Stimulus Bacaan
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      Gulir panel kiri untuk membaca wacana
                    </span>
                  </div>

                  {hasTkaStimulusText && (
                    <div
                      className={`w-full text-left whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full overflow-hidden leading-relaxed font-normal cbt-pinch-zoom ${optionSizeClass} ${
                        highContrast ? 'text-slate-100' : 'text-slate-800'
                      }`}
                    >
                      {q.type === 'drag_drop_text' &&
                      hasInlineBlankMarkers(q.stimulus, currentDragDropAllowedParenIndices) ? (
                        <DragDropInlineText
                          text={q.stimulus!}
                          placements={currentDragDropMap}
                          activeBlank={activeDropBlank}
                          onSelectBlank={setActiveDropBlank}
                          onDropWord={handleAssignDragDropWord}
                          onClearBlank={handleClearDragDropBlank}
                          allowedParenthesizedIndices={currentDragDropAllowedParenIndices}
                          highContrast={highContrast}
                          dragScopeId="exam-runner"
                          className="w-full"
                        />
                      ) : q.type === 'cloze_select' &&
                        hasInlineBlankMarkers(q.stimulus, currentClozeAllowedParenIndices) ? (
                        <ClozeInlineText
                          text={q.stimulus!}
                          clozeBlanks={q.clozeBlanks}
                          selections={currentClozeMap}
                          onSelectChoice={handleSelectClozeChoice}
                          optionOrders={currentItem.clozeOptionOrders}
                          allowedParenthesizedIndices={currentClozeAllowedParenIndices}
                          highContrast={highContrast}
                          className="w-full"
                        />
                      ) : (
                        <MathText text={q.stimulus!} className="block w-full" />
                      )}
                    </div>
                  )}

                  {hasTkaQuestionMedia && q.imageUrl && (
                    <div className="pt-1">
                      {isVideoMedia(q.imageUrl) ? (
                        <video
                          controls
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          className={`max-h-80 max-w-full rounded-xl border bg-black/5 shadow-sm ${
                            highContrast ? 'border-slate-700' : 'border-slate-200'
                          }`}
                        />
                      ) : isAudioMedia(q.imageUrl) ? (
                        <div
                          className={`p-3 rounded-xl border flex items-center gap-2.5 max-w-md ${
                            highContrast
                              ? 'bg-slate-800 border-slate-700'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <Volume2 className="w-4 h-4 text-amber-500 shrink-0" />
                          <audio
                            controls
                            src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                            className="w-full"
                          />
                        </div>
                      ) : (
                        <div className="inline-block relative group cbt-pinch-zoom">
                          <img
                            src={q.imageUrl}
                            alt={`Ilustrasi Wacana Soal ${currentIndex + 1}`}
                            onClick={() => setZoomImageUrl(q.imageUrl!)}
                            className={`max-h-80 rounded-xl border object-contain bg-white cursor-zoom-in cbt-pinch-zoom ${
                              highContrast ? 'border-slate-700' : 'border-slate-200'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setZoomImageUrl(q.imageUrl!)}
                            title="Perbesar gambar"
                            className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-slate-900/75 text-white opacity-85 group-hover:opacity-100 transition-opacity cursor-pointer"
                          >
                            <ZoomIn className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* KOLOM KANAN (50% lebar di tablet/laptop jika ada wacana, atau 100% penuh jika tanpa wacana, overflow-y-auto terpisah): Pertanyaan & Opsi Jawaban */}
              <div translate="no" className="notranslate p-4 md:p-5 space-y-4 min-w-0 overflow-x-hidden sm:max-h-[calc(100vh-165px)] sm:overflow-y-auto flex flex-col justify-between cbt-pinch-zoom">
                <div className="space-y-4 min-w-0">
                  {/* Teks Pertanyaan */}
                  {q.type !== 'cloze_select' && q.type !== 'drag_drop_text' && (
                    <div translate="no" className="notranslate space-y-3 min-w-0 overflow-hidden cbt-pinch-zoom">
                      <div
                        className={`w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full overflow-hidden font-semibold leading-relaxed cbt-pinch-zoom ${
                          q.isRtl || isPurelyArabic(q.prompt) ? 'text-right' : 'text-left'
                        } ${promptSizeClass} ${
                          highContrast ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        <MathText text={q.prompt} forceRtl={q.isRtl} className="block w-full" />
                      </div>
                    </div>
                  )}

                  {/* Pilihan Ganda (Radio Button Bersih ala TKA Pusmendik) */}
                  {q.type === 'multiple_choice' && (
                    <div translate="no" className="notranslate space-y-2.5 pt-1">
                      {currentItem.optionOrder.map((origIdx, dispIdx) => {
                        const optText = q.options[origIdx] ?? '';
                        const optImg = q.optionImages?.[origIdx] ?? '';
                        const letter = String.fromCharCode(65 + dispIdx);
                        const selected =
                          currentAnswer !== null &&
                          currentAnswer !== undefined &&
                          Number(currentAnswer) === origIdx;
                        const isMcCorrectKey =
                          showPreviewAnswerKey && resolveMultipleChoiceKeyIndex(q) === origIdx;

                        return (
                          <button
                            key={origIdx}
                            type="button"
                            onClick={() => updateAnswer(q.id, origIdx)}
                            className={`w-full px-4 py-3 rounded-xl border text-left flex items-start justify-between gap-3 transition-all cursor-pointer ${
                              isMcCorrectKey
                                ? highContrast
                                  ? 'border-emerald-400 bg-emerald-950/60 ring-2 ring-emerald-400/50'
                                  : 'border-emerald-500 bg-emerald-50/80 ring-2 ring-emerald-500/25'
                                : selected
                                  ? highContrast
                                    ? 'border-blue-400 bg-blue-950/70 ring-1 ring-blue-400'
                                    : 'border-[#1D4ED8] bg-blue-50/60 ring-1 ring-[#1D4ED8]/25'
                                  : highContrast
                                    ? 'border-slate-700 bg-slate-800/70 hover:border-slate-500 hover:bg-slate-800'
                                    : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/80'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              {/* Radio Button Bulat Bersih ala TKA */}
                              <span
                                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                  isMcCorrectKey
                                    ? 'border-emerald-500 bg-emerald-600'
                                    : selected
                                      ? highContrast
                                        ? 'border-blue-400 bg-slate-900'
                                        : 'border-[#1D4ED8] bg-white'
                                      : highContrast
                                        ? 'border-slate-500 bg-slate-900'
                                        : 'border-slate-400 bg-white'
                                }`}
                              >
                                {(selected || isMcCorrectKey) && (
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full ${
                                      isMcCorrectKey
                                        ? 'bg-white'
                                        : highContrast
                                          ? 'bg-blue-400'
                                          : 'bg-[#1D4ED8]'
                                    }`}
                                  />
                                )}
                              </span>

                              <span
                                className={`font-bold shrink-0 ${optionSizeClass} ${
                                  highContrast ? 'text-slate-100' : 'text-slate-800'
                                }`}
                              >
                                {letter}.
                              </span>

                              <div className="space-y-2 min-w-0 flex-1 overflow-hidden">
                                {optText && (
                                  <span
                                    className={`font-medium block break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden ${optionSizeClass} ${
                                      highContrast ? 'text-slate-100' : 'text-slate-800'
                                    }`}
                                  >
                                    <MathText text={optText} />
                                  </span>
                                )}
                                {optImg && (
                                  <div
                                    onClick={(e) => {
                                      if (!isVideoMedia(optImg) && !isAudioMedia(optImg)) {
                                        e.stopPropagation();
                                        setZoomImageUrl(optImg);
                                      }
                                    }}
                                    className="inline-flex items-end gap-1.5 group relative"
                                  >
                                    {isVideoMedia(optImg) ? (
                                      <div onClick={(e) => e.stopPropagation()} className="my-1.5">
                                        <video
                                          controls
                                          src={optimizeCloudinaryMediaUrl(optImg)}
                                          className="max-h-[180px] max-w-full rounded-lg border border-slate-200 bg-black/5"
                                        />
                                      </div>
                                    ) : isAudioMedia(optImg) ? (
                                      <div
                                        onClick={(e) => e.stopPropagation()}
                                        className={`my-1.5 p-2 rounded-lg border ${
                                          highContrast
                                            ? 'bg-slate-800 border-slate-700'
                                            : 'bg-slate-50 border-slate-200'
                                        }`}
                                      >
                                        <audio
                                          controls
                                          src={optimizeCloudinaryMediaUrl(optImg)}
                                          className="w-full max-w-xs"
                                        />
                                      </div>
                                    ) : (
                                      <>
                                        <img
                                          src={optImg}
                                          alt={`Gambar Pilihan ${letter}`}
                                          className="max-h-[160px] max-w-full rounded-lg border border-slate-200 bg-white object-contain p-1 cursor-zoom-in"
                                        />
                                        <span className="p-1.5 rounded-lg bg-slate-900/70 text-white opacity-75 group-hover:opacity-100 transition-opacity mb-1">
                                          <ZoomIn className="w-3.5 h-3.5" />
                                        </span>
                                      </>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            {isMcCorrectKey && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold inline-flex items-center gap-1 shrink-0">
                                <Check className="w-3 h-3 stroke-[3]" />
                                <span>Kunci</span>
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Tabel Multi-Pernyataan BENAR / SALAH */}
                  {q.type === 'true_false' && (
                    <div className="space-y-2.5">
                      <div
                        className={`overflow-x-auto rounded-xl border ${
                          highContrast ? 'border-slate-700' : 'border-slate-300'
                        }`}
                      >
                        <table className="w-full border-collapse text-left">
                          <thead>
                            <tr
                              className={
                                highContrast
                                  ? 'bg-slate-800 text-slate-100'
                                  : 'bg-slate-100 text-slate-800'
                              }
                            >
                              <th
                                className={`py-3 px-4 text-xs font-extrabold tracking-wide uppercase border-b ${
                                  highContrast ? 'border-slate-700' : 'border-slate-300'
                                }`}
                              >
                                Pernyataan
                              </th>
                              <th
                                className={`py-3 px-4 text-xs font-extrabold tracking-wide uppercase text-center w-24 border-b border-l ${
                                  highContrast ? 'border-slate-700' : 'border-slate-300'
                                }`}
                              >
                                Benar
                              </th>
                              <th
                                className={`py-3 px-4 text-xs font-extrabold tracking-wide uppercase text-center w-24 border-b border-l ${
                                  highContrast ? 'border-slate-700' : 'border-slate-300'
                                }`}
                              >
                                Salah
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {q.options.map((stmt, sIdx) => {
                              const currentMap =
                                currentAnswer &&
                                typeof currentAnswer === 'object' &&
                                !Array.isArray(currentAnswer)
                                  ? (currentAnswer as Record<string, number>)
                                  : {};
                              const chosen = currentMap[String(sIdx)];
                              const isBenar = chosen === 0;
                              const isSalah = chosen === 1;
                              const expectedTfArr = Array.isArray(q.correctAnswer)
                                ? q.correctAnswer.map(Number)
                                : [Number(q.correctAnswer) || 0];
                              const expectedTfVal = expectedTfArr[sIdx] === 1 ? 1 : 0;

                              const handlePickStatement = (val: 0 | 1) => {
                                updateAnswer(q.id, {
                                  ...currentMap,
                                  [String(sIdx)]: val,
                                });
                              };

                              return (
                                <tr
                                  key={sIdx}
                                  className={
                                    isBenar || isSalah
                                      ? highContrast
                                        ? 'bg-blue-950/50'
                                        : 'bg-blue-50/40'
                                      : highContrast
                                        ? 'bg-slate-900/90 hover:bg-slate-800/80'
                                        : 'bg-white hover:bg-slate-50/70'
                                  }
                                >
                                  <td
                                    className={`py-3 px-4 border-t leading-relaxed font-medium ${optionSizeClass} ${
                                      highContrast
                                        ? 'border-slate-700 text-slate-100'
                                        : 'border-slate-200 text-slate-800'
                                    }`}
                                  >
                                    <div className="space-y-1">
                                      <MathText text={stmt} />
                                      {showPreviewAnswerKey && (
                                        <div>
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-bold">
                                            <Check className="w-3 h-3 stroke-[3]" />
                                            <span>Kunci: {expectedTfVal === 0 ? 'Benar' : 'Salah'}</span>
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td
                                    onClick={() => handlePickStatement(0)}
                                    className={`py-3 px-3 border-t border-l text-center align-middle cursor-pointer ${
                                      highContrast ? 'border-slate-700' : 'border-slate-200'
                                    }`}
                                  >
                                    <input
                                      type="radio"
                                      name={`tka-tf-${q.id}-${sIdx}`}
                                      checked={isBenar}
                                      onChange={() => handlePickStatement(0)}
                                      translate="no"
                                      autoComplete="off"
                                      autoCorrect="off"
                                      autoCapitalize="off"
                                      spellCheck={false}
                                      data-gramm="false"
                                      onPaste={(e) => e.preventDefault()}
                                      onDrop={(e) => e.preventDefault()}
                                      onContextMenu={(e) => e.preventDefault()}
                                      className="w-5 h-5 accent-blue-600 cursor-pointer"
                                    />
                                  </td>
                                  <td
                                    onClick={() => handlePickStatement(1)}
                                    className={`py-3 px-3 border-t border-l text-center align-middle cursor-pointer ${
                                      highContrast ? 'border-slate-700' : 'border-slate-200'
                                    }`}
                                  >
                                    <input
                                      type="radio"
                                      name={`tka-tf-${q.id}-${sIdx}`}
                                      checked={isSalah}
                                      onChange={() => handlePickStatement(1)}
                                      translate="no"
                                      autoComplete="off"
                                      autoCorrect="off"
                                      autoCapitalize="off"
                                      spellCheck={false}
                                      data-gramm="false"
                                      onPaste={(e) => e.preventDefault()}
                                      onDrop={(e) => e.preventDefault()}
                                      onContextMenu={(e) => e.preventDefault()}
                                      className="w-5 h-5 accent-blue-600 cursor-pointer"
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Pilihan Ganda Kompleks (Checkbox) */}
                  {q.type === 'multiple_select' && (
                    <div className="space-y-2.5">
                      <div
                        className={`text-xs font-medium ${
                          highContrast ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        Pilih lebih dari satu jawaban yang benar (centang pada kotak yang tersedia):
                      </div>
                      {currentItem.optionOrder.map((origIdx, dispIdx) => {
                        const optText = q.options[origIdx] ?? '';
                        const optImg = q.optionImages?.[origIdx] ?? '';
                        const currentList = Array.isArray(currentAnswer) ? currentAnswer : [];
                        const selected = currentList.includes(origIdx);
                        const isSelectCorrectKey =
                          showPreviewAnswerKey &&
                          Array.isArray(q.correctAnswer) &&
                          q.correctAnswer.map(Number).includes(origIdx);

                        return (
                          <button
                            key={origIdx}
                            type="button"
                            role="checkbox"
                            aria-checked={selected}
                            onClick={() => {
                              const next = selected
                                ? currentList.filter((i) => i !== origIdx)
                                : [...currentList, origIdx].sort((a, b) => a - b);
                              updateAnswer(q.id, next);
                            }}
                            className={`w-full px-4 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                              isSelectCorrectKey
                                ? highContrast
                                  ? 'border-emerald-400 bg-emerald-950/60 ring-2 ring-emerald-400/50'
                                  : 'border-emerald-500 bg-emerald-50/75 ring-2 ring-emerald-500/25'
                                : selected
                                  ? highContrast
                                    ? 'border-blue-400 bg-blue-950/60'
                                    : 'border-blue-600 bg-blue-50/40'
                                  : highContrast
                                    ? 'border-slate-700 bg-slate-800/70 hover:border-slate-500'
                                    : 'border-slate-200 bg-white hover:border-blue-300'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <span
                                className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                                  selected
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : highContrast
                                      ? 'bg-slate-900 border-slate-500'
                                      : 'bg-white border-slate-400'
                                }`}
                              >
                                {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </span>
                              <div className="space-y-2 min-w-0 flex-1 overflow-hidden">
                                {optText && (
                                  <span
                                    className={`font-medium block break-words [overflow-wrap:anywhere] whitespace-pre-wrap max-w-full overflow-hidden ${optionSizeClass} ${
                                      highContrast ? 'text-slate-100' : 'text-slate-800'
                                    }`}
                                  >
                                    <MathText text={optText} />
                                  </span>
                                )}
                                {optImg && (
                                  <img
                                    src={optImg}
                                    alt={`Gambar Pernyataan ${dispIdx + 1}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setZoomImageUrl(optImg);
                                    }}
                                    className="max-h-[160px] max-w-full rounded-lg border border-slate-200 bg-white object-contain p-1 cursor-zoom-in"
                                  />
                                )}
                              </div>
                            </div>
                            {isSelectCorrectKey && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                                Kunci
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Mencocokkan (Matching) */}
                  {q.type === 'matching' && (
                    <MatchingQuestionBoard
                      questionId={q.id}
                      pairs={q.matchingPairs ?? []}
                      rightChoices={currentItem.matchingChoices}
                      answerMap={
                        currentAnswer &&
                        typeof currentAnswer === 'object' &&
                        !Array.isArray(currentAnswer)
                          ? (currentAnswer as Record<string, string>)
                          : {}
                      }
                      optionSizeClass={optionSizeClass}
                      highContrast={highContrast}
                      onChangeAnswer={(nextMap) => updateAnswer(q.id, nextMap)}
                    />
                  )}

                  {/* Mengurutkan (Ordering) */}
                  {q.type === 'ordering' && (
                    <div className="space-y-3">
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 text-xs ${
                          highContrast ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        <span>
                          Susun urutan kartu di bawah menggunakan tombol panah (▲/▼) atau seret (drag &amp; drop).
                        </span>
                        {!Array.isArray(currentAnswer) && (
                          <button
                            type="button"
                            onClick={() => updateAnswer(q.id, currentItem.initialOrdering)}
                            className={`px-3 py-1 rounded-lg border font-semibold cursor-pointer ${
                              highContrast
                                ? 'bg-blue-950/70 hover:bg-blue-900 border-blue-700 text-blue-200'
                                : 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700'
                            }`}
                          >
                            ✓ Konfirmasi Urutan Ini
                          </button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {(Array.isArray(currentAnswer)
                          ? currentAnswer.map(Number)
                          : currentItem.initialOrdering
                        ).map((origIdx, posIdx, arr) => {
                          const moveItem = (fromPos: number, toPos: number) => {
                            if (toPos < 0 || toPos >= arr.length) return;
                            const next = [...arr];
                            const [moved] = next.splice(fromPos, 1);
                            next.splice(toPos, 0, moved);
                            updateAnswer(q.id, next);
                          };
                          return (
                            <div
                              key={`${origIdx}-${posIdx}`}
                              className={`px-4 py-3 rounded-xl border flex items-center justify-between gap-3 ${
                                highContrast
                                  ? 'border-slate-700 bg-slate-800/80 text-slate-100'
                                  : 'border-slate-200 bg-white text-slate-800'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="w-7 h-7 rounded-lg bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                                  {posIdx + 1}
                                </span>
                                <span className={`font-medium ${optionSizeClass}`}>
                                  <MathText text={q.options[origIdx] ?? ''} />
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={posIdx === 0}
                                  onClick={() => moveItem(posIdx, posIdx - 1)}
                                  className={`p-1.5 rounded-lg border disabled:opacity-30 cursor-pointer ${
                                    highContrast
                                      ? 'border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-200'
                                      : 'border-slate-200 bg-slate-50 hover:bg-blue-50 text-slate-600'
                                  }`}
                                >
                                  <ArrowUp className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={posIdx === arr.length - 1}
                                  onClick={() => moveItem(posIdx, posIdx + 1)}
                                  className={`p-1.5 rounded-lg border disabled:opacity-30 cursor-pointer ${
                                    highContrast
                                      ? 'border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-200'
                                      : 'border-slate-200 bg-slate-50 hover:bg-blue-50 text-slate-600'
                                  }`}
                                >
                                  <ArrowDown className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Pilih Kata Rumpang (Cloze Select) */}
                  {q.type === 'cloze_select' && (
                    <div className="space-y-3">
                      {q.imageUrl && (
                        <img
                          src={q.imageUrl}
                          alt={`Ilustrasi Soal ${currentIndex + 1}`}
                          onClick={() => setZoomImageUrl(q.imageUrl!)}
                          className="max-h-60 rounded-xl border border-slate-200 object-contain bg-white cursor-zoom-in"
                        />
                      )}
                      <div
                        className={`border-l-4 border-blue-600 pl-4 py-2 text-left whitespace-pre-wrap leading-loose font-medium ${promptSizeClass} ${
                          highContrast ? 'text-slate-100' : 'text-slate-900'
                        }`}
                      >
                        {hasInlineBlankMarkers(q.prompt, currentClozeAllowedParenIndices) ? (
                          <ClozeInlineText
                            text={q.prompt}
                            clozeBlanks={q.clozeBlanks}
                            selections={currentClozeMap}
                            onSelectChoice={handleSelectClozeChoice}
                            optionOrders={currentItem.clozeOptionOrders}
                            allowedParenthesizedIndices={currentClozeAllowedParenIndices}
                            forceRtl={q.isRtl}
                            highContrast={highContrast}
                          />
                        ) : (
                          <MathText text={q.prompt} forceRtl={q.isRtl} className="block w-full" />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Drag & Drop ke Teks */}
                  {q.type === 'drag_drop_text' && (
                    <div className="space-y-4">
                      {q.imageUrl && (
                        isVideoMedia(q.imageUrl) ? (
                          <video
                            controls
                            src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                            className="max-h-64 max-w-full rounded-xl border border-slate-200 bg-black/5"
                          />
                        ) : isAudioMedia(q.imageUrl) ? (
                          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 max-w-md">
                            <Volume2 className="w-4 h-4 text-amber-600 shrink-0" />
                            <audio
                              controls
                              src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                              className="w-full"
                            />
                          </div>
                        ) : (
                          <img
                            src={q.imageUrl}
                            alt={`Ilustrasi Soal ${currentIndex + 1}`}
                            onClick={() => setZoomImageUrl(q.imageUrl!)}
                            className="max-h-60 rounded-xl border border-slate-200 object-contain bg-white cursor-zoom-in"
                          />
                        )
                      )}

                      <div
                        className={`border-l-4 border-blue-600 pl-4 py-2 text-left whitespace-pre-wrap leading-loose font-medium ${promptSizeClass} ${
                          highContrast ? 'text-slate-100' : 'text-slate-900'
                        }`}
                      >
                        {hasInlineBlankMarkers(q.prompt, currentDragDropAllowedParenIndices) ? (
                          <DragDropInlineText
                            text={q.prompt}
                            placements={currentDragDropMap}
                            activeBlank={activeDropBlank}
                            onSelectBlank={setActiveDropBlank}
                            onDropWord={handleAssignDragDropWord}
                            onClearBlank={handleClearDragDropBlank}
                            allowedParenthesizedIndices={currentDragDropAllowedParenIndices}
                            forceRtl={q.isRtl}
                            highContrast={highContrast}
                            dragScopeId="exam-runner"
                          />
                        ) : (
                          <MathText text={q.prompt} forceRtl={q.isRtl} className="block w-full" />
                        )}
                      </div>

                      <DragDropWordBank
                        words={currentItem.dragDropPool}
                        placements={currentDragDropMap}
                        blankNums={currentDragDropBlankNums}
                        activeBlank={activeDropBlank}
                        onPlaceWord={(blankNum, word) => handleAssignDragDropWord(blankNum, word)}
                        highContrast={highContrast}
                        dragScopeId="exam-runner"
                      />
                    </div>
                  )}

                  {/* Numerik */}
                  {q.type === 'numerical' && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-3 max-w-md">
                        <input
                          type="text"
                          inputMode="decimal"
                          translate="no"
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          data-gramm="false"
                          value={typeof currentAnswer === 'string' ? currentAnswer : ''}
                          onChange={(e) => {
                            const sanitized = e.target.value.replace(/[^0-9.,-]/g, '');
                            updateAnswer(q.id, sanitized);
                          }}
                          onBeforeInput={(e) => {
                            const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                            if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
                              e.preventDefault();
                              showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                            }
                          }}
                          onPaste={(e) => {
                            e.preventDefault();
                            showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            showSecurityNotice('Drag & drop teks tidak diperbolehkan pada kolom jawaban.');
                          }}
                          onContextMenu={(e) => e.preventDefault()}
                          onCopy={(e) => e.preventDefault()}
                          onCut={(e) => e.preventDefault()}
                          placeholder="Masukkan hasil angka..."
                          className={`select-text flex-1 px-4 py-3 rounded-xl border font-mono font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${optionSizeClass} ${
                            highContrast
                              ? 'border-slate-600 bg-slate-800 text-white placeholder:text-slate-400'
                              : 'border-slate-300 bg-slate-50 text-slate-900'
                          }`}
                        />
                        {q.numericalConfig?.unit && (
                          <span
                            className={`px-4 py-3 rounded-xl border text-sm font-bold shrink-0 ${
                              highContrast
                                ? 'border-slate-600 bg-slate-800 text-slate-200'
                                : 'border-slate-200 bg-slate-100 text-slate-700'
                            }`}
                          >
                            {q.numericalConfig.unit}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Deskripsi */}
                  {q.type === 'description' && (
                    <div
                      className={`rounded-xl border px-4 py-3 flex items-center gap-2.5 text-xs font-medium ${
                        highContrast
                          ? 'border-blue-700 bg-blue-950/60 text-blue-200'
                          : 'border-blue-200 bg-blue-50/70 text-blue-800'
                      }`}
                    >
                      <BookOpen className="w-4 h-4 shrink-0" />
                      <span>
                        Ini adalah informasi / wacana pengantar (tidak memerlukan jawaban dan otomatis tercatat selesai dibaca).
                      </span>
                    </div>
                  )}

                  {/* Isian Singkat */}
                  {q.type === 'short_answer' && (
                    <div>
                      <input
                        type="text"
                        translate="no"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-gramm="false"
                        value={typeof currentAnswer === 'string' ? currentAnswer : ''}
                        onChange={(e) => updateAnswer(q.id, e.target.value)}
                        onBeforeInput={(e) => {
                          const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                          if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
                            e.preventDefault();
                            showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                          }
                        }}
                        onPaste={(e) => {
                          e.preventDefault();
                          showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          showSecurityNotice('Drag & drop teks tidak diperbolehkan pada kolom jawaban.');
                        }}
                        onContextMenu={(e) => e.preventDefault()}
                        onCopy={(e) => e.preventDefault()}
                        onCut={(e) => e.preventDefault()}
                        placeholder="Ketik jawaban singkat Anda di sini..."
                        className={`select-text w-full px-4 py-3 rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${optionSizeClass} ${
                          highContrast
                            ? 'border-slate-600 bg-slate-800 text-white placeholder:text-slate-400'
                            : 'border-slate-300 bg-slate-50 text-slate-900'
                        }`}
                      />
                    </div>
                  )}

                  {/* Uraian / Esai */}
                  {q.type === 'essay' && (
                    <div>
                      <textarea
                        rows={5}
                        translate="no"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-gramm="false"
                        value={typeof currentAnswer === 'string' ? currentAnswer : ''}
                        onChange={(e) => updateAnswer(q.id, e.target.value)}
                        onBeforeInput={(e) => {
                          const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                          if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
                            e.preventDefault();
                            showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                          }
                        }}
                        onPaste={(e) => {
                          e.preventDefault();
                          showSecurityNotice('Paste dari luar tidak diperbolehkan pada kolom jawaban.');
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          showSecurityNotice('Drag & drop teks tidak diperbolehkan pada kolom jawaban.');
                        }}
                        onContextMenu={(e) => e.preventDefault()}
                        onCopy={(e) => e.preventDefault()}
                        onCut={(e) => e.preventDefault()}
                        placeholder="Tuliskan uraian jawaban Anda secara lengkap..."
                        className={`select-text w-full p-4 rounded-xl border focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${optionSizeClass} ${
                          highContrast
                            ? 'border-slate-600 bg-slate-800 text-white placeholder:text-slate-400'
                            : 'border-slate-300 bg-slate-50 text-slate-900'
                        }`}
                      />
                    </div>
                  )}

                  {/* Kotak Kunci & Pembahasan khusus Mode Simulasi Pengawas/Admin */}
                  {showPreviewAnswerKey && q.explanation?.trim() && (
                    <div
                      className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                        highContrast
                          ? 'border-emerald-700 bg-emerald-950/60 text-emerald-100'
                          : 'border-emerald-300 bg-emerald-50/85 text-emerald-950'
                      }`}
                    >
                      <div
                        className={`font-extrabold uppercase tracking-wide text-[11px] ${
                          highContrast ? 'text-emerald-300' : 'text-emerald-700'
                        }`}
                      >
                        Pembahasan Kunci Jawaban:
                      </div>
                      <div className="whitespace-pre-wrap">
                        <MathText text={q.explanation} />
                      </div>
                    </div>
                  )}
                </div>

                <div
                  className={`pt-4 mt-4 border-t flex items-center justify-between text-[11px] ${
                    highContrast
                      ? 'border-slate-800 text-slate-400'
                      : 'border-slate-100 text-slate-500'
                  }`}
                >
                  <span className="inline-flex flex-wrap items-center gap-1.5 font-medium">
                    {cloudSyncStatus === 'offline_pending' ? (
                      <>
                        <CloudOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span
                          className={
                            highContrast
                              ? 'text-amber-300 font-semibold'
                              : 'text-amber-700 font-semibold'
                          }
                        >
                          Tersimpan Offline (Menunggu Sinyal)
                          {lastSavedTime ? ` • Cadangan lokal ${lastSavedTime}` : ''}
                        </span>
                      </>
                    ) : cloudSyncStatus === 'syncing' ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 text-sky-500 animate-spin shrink-0" />
                        <span className={highContrast ? 'text-sky-300' : 'text-sky-700'}>
                          Menyinkronkan ke Cloud...
                          {lastSavedTime ? ` (${lastSavedTime})` : ''}
                        </span>
                      </>
                    ) : (
                      <>
                        <Cloud className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>
                          Tersinkron ke Cloud • Autosave aktif
                          {lastSavedTime ? ` (${lastSavedTime})` : ''}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="font-semibold text-slate-400">
                    {formatQuestionTypeBadge(q.type)} • {(q.weight || 10).toFixed(1)} Poin
                  </span>
                </div>
              </div>
            </div>

            {/* 3. FOOTER NAVIGASI BAWAH ALA TKA (3 TOMBOL PILL: KIRI MERAH/CORAL, TENGAH KUNING/AMBER, KANAN BIRU/HIJAU) */}
            <div
              className={`border rounded-2xl px-3 sm:px-4 py-2 shadow-xs flex flex-wrap items-center justify-between gap-2 transition-colors ${
                highContrast
                  ? 'bg-slate-900 border-slate-700'
                  : 'bg-white border-slate-300'
              }`}
            >
              {/* Kiri: Tombol pill ← Soal sebelumnya (merah/coral) */}
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="px-4 sm:px-5 py-2 rounded-full bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>← Soal sebelumnya</span>
              </button>

              {/* Tengah: Tombol pill ☐ Ragu-ragu (kuning/amber) */}
              <button
                type="button"
                onClick={() => toggleFlag(q.id)}
                className={`px-5 py-2 rounded-full text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer ${
                  isCurrentFlagged
                    ? 'bg-amber-600 text-white ring-2 ring-amber-400'
                    : 'bg-[#F59E0B] hover:bg-[#D97706] text-white'
                }`}
              >
                <span className="text-base leading-none">
                  {isCurrentFlagged ? '☑' : '☐'}
                </span>
                <span>Ragu-ragu</span>
              </button>

              {/* Kanan: Tombol pill Soal berikutnya → (biru) atau Selesai / Kumpulkan Ujian (hijau) */}
              {isLastQuestion ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmOpen(true)}
                  className="px-5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-60 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{submitting ? 'Mengirim...' : 'Selesai / Kumpulkan Ujian'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIndex((i) => Math.min(totalQuestions - 1, i + 1))
                  }
                  className="px-5 py-2 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <span>Soal berikutnya →</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </main>

          {/* Modal / Drawer "Daftar Soal" khusus Mode TKA */}
          {tkaDaftarSoalOpen && (
            <div
              onClick={() => setTkaDaftarSoalOpen(false)}
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/75"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className={`border rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl transition-colors ${
                  highContrast
                    ? 'bg-slate-900 border-slate-700 text-white'
                    : 'bg-white border-slate-200 text-slate-900'
                }`}
              >
                <div className="px-6 py-4 bg-gradient-to-r from-[#1E3A8A] to-[#2563EB] text-white flex items-center justify-between shrink-0">
                  <div>
                    <h3 className="text-base font-bold font-display">Daftar Nomor Soal</h3>
                    <p className="text-[11px] text-blue-100">
                      {answeredCount} dari {totalQuestions} soal telah dijawab • {flaggedCount} ragu-ragu
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTkaDaftarSoalOpen(false)}
                    className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="px-5 pt-4 pb-2 shrink-0">
                    <div
                      className={`grid grid-cols-3 gap-1.5 p-1 rounded-xl text-xs font-semibold ${
                        highContrast ? 'bg-slate-800' : 'bg-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setMapFilter('all')}
                        className={`py-1.5 px-2 rounded-lg cursor-pointer ${
                          mapFilter === 'all'
                            ? highContrast
                              ? 'bg-slate-700 text-white shadow-2xs'
                              : 'bg-white text-slate-900 shadow-2xs'
                            : highContrast
                              ? 'text-slate-300'
                              : 'text-slate-600'
                        }`}
                      >
                        Semua ({totalQuestions})
                      </button>
                      <button
                        type="button"
                        onClick={() => setMapFilter('unanswered')}
                        className={`py-1.5 px-2 rounded-lg cursor-pointer ${
                          mapFilter === 'unanswered'
                            ? highContrast
                              ? 'bg-slate-700 text-white shadow-2xs'
                              : 'bg-white text-slate-900 shadow-2xs'
                            : highContrast
                              ? 'text-slate-300'
                              : 'text-slate-600'
                        }`}
                      >
                        Belum ({unansweredCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setMapFilter('flagged')}
                        className={`py-1.5 px-2 rounded-lg cursor-pointer ${
                          mapFilter === 'flagged'
                            ? highContrast
                              ? 'bg-slate-700 text-white shadow-2xs'
                              : 'bg-white text-slate-900 shadow-2xs'
                            : highContrast
                              ? 'text-slate-300'
                              : 'text-slate-600'
                        }`}
                      >
                        Ragu-ragu ({flaggedCount})
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 max-h-[60vh] overflow-y-auto pt-3 pb-6 px-4">
                    {filteredMapIndices.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">
                        Tidak ada nomor soal pada filter ini.
                      </div>
                    ) : (
                      <div className="grid grid-cols-5 sm:grid-cols-6 gap-2.5 p-1">
                        {filteredMapIndices.map(({ item, idx }) => {
                          const active = idx === currentIndex;
                          const answered = isAnswered(item.question.id);
                          const isRagu = Boolean(flagged[item.question.id]);

                          let btnColorClass = highContrast
                            ? 'bg-slate-800 border-2 border-slate-600 text-slate-200 hover:border-blue-400'
                            : 'bg-white border-2 border-slate-300 text-slate-700 hover:border-blue-500';
                          if (isRagu) {
                            btnColorClass = 'bg-[#F59E0B] border-2 border-amber-600 text-white';
                          } else if (answered) {
                            btnColorClass = 'bg-emerald-600 border-2 border-emerald-700 text-white';
                          }

                          return (
                            <button
                              key={item.question.id}
                              type="button"
                              onClick={() => {
                                setCurrentIndex(idx);
                                setTkaDaftarSoalOpen(false);
                              }}
                              className={`h-11 rounded-xl text-xs font-extrabold tabular-nums flex items-center justify-center cursor-pointer transition-all ${btnColorClass} ${
                                active
                                  ? highContrast
                                    ? 'ring-2 ring-blue-400 ring-offset-2 ring-offset-slate-900'
                                    : 'ring-2 ring-blue-600 ring-offset-2'
                                  : ''
                              }`}
                            >
                              {idx + 1}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div
                    className={`px-5 py-3.5 border-t shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold ${
                      highContrast
                        ? 'border-slate-700 text-slate-300'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-emerald-600 inline-block" />
                      <span>Sudah Dijawab ({answeredCount})</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-[#F59E0B] inline-block" />
                      <span>Ragu-ragu ({flaggedCount})</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`w-3 h-3 rounded border inline-block ${
                          highContrast
                            ? 'bg-slate-800 border-slate-500'
                            : 'bg-white border-slate-400'
                        }`}
                      />
                      <span>Belum Dijawab ({unansweredCount})</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Modal "INFORMASI SOAL" khusus Mode TKA */}
          {tkaInfoSoalOpen && (
            <div
              onClick={() => setTkaInfoSoalOpen(false)}
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/75"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className={`border rounded-3xl w-full max-w-md overflow-hidden shadow-2xl transition-colors ${
                  highContrast
                    ? 'bg-slate-900 border-slate-700 text-white'
                    : 'bg-white border-slate-200 text-slate-900'
                }`}
              >
                <div className="px-6 py-4 bg-gradient-to-r from-[#1E3A8A] to-[#2563EB] text-white flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Info className="w-5 h-5 text-sky-200" />
                    <h3 className="text-base font-bold font-display">Informasi Soal #{currentIndex + 1}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTkaInfoSoalOpen(false)}
                    className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="p-6 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div
                      className={`p-3 rounded-xl border ${
                        highContrast
                          ? 'bg-slate-800 border-slate-700'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className={highContrast ? 'text-slate-400' : 'text-slate-500'}>
                        Mata Pelajaran
                      </div>
                      <div className={`font-bold mt-0.5 ${highContrast ? 'text-white' : 'text-slate-900'}`}>
                        {exam.subject}
                      </div>
                    </div>
                    <div
                      className={`p-3 rounded-xl border ${
                        highContrast
                          ? 'bg-slate-800 border-slate-700'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className={highContrast ? 'text-slate-400' : 'text-slate-500'}>
                        Tipe Soal
                      </div>
                      <div className={`font-bold mt-0.5 ${highContrast ? 'text-sky-300' : 'text-blue-700'}`}>
                        {formatQuestionTypeBadge(q.type)}
                      </div>
                    </div>
                    <div
                      className={`p-3 rounded-xl border ${
                        highContrast
                          ? 'bg-slate-800 border-slate-700'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className={highContrast ? 'text-slate-400' : 'text-slate-500'}>
                        Bobot Nilai
                      </div>
                      <div className={`font-bold mt-0.5 ${highContrast ? 'text-white' : 'text-slate-900'}`}>
                        {(q.weight || 10).toFixed(1)} Poin
                      </div>
                    </div>
                    <div
                      className={`p-3 rounded-xl border ${
                        highContrast
                          ? 'bg-slate-800 border-slate-700'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className={highContrast ? 'text-slate-400' : 'text-slate-500'}>
                        Topik / Kompetensi
                      </div>
                      <div className={`font-bold mt-0.5 ${highContrast ? 'text-white' : 'text-slate-900'}`}>
                        {q.topic || 'Umum'}
                      </div>
                    </div>
                  </div>
                  {exam.description && (
                    <div
                      className={`p-3 rounded-xl border ${
                        highContrast
                          ? 'bg-blue-950/60 border-blue-800 text-slate-200'
                          : 'bg-blue-50/70 border-blue-200 text-slate-700'
                      }`}
                    >
                      <div className={`font-bold mb-0.5 ${highContrast ? 'text-sky-300' : 'text-blue-900'}`}>
                        Petunjuk Ujian:
                      </div>
                      <div>{exam.description}</div>
                    </div>
                  )}
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => setTkaInfoSoalOpen(false)}
                      className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold cursor-pointer"
                    >
                      Tutup Informasi
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Confirm Submit Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/75">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl text-slate-900">
            <h3 className="text-lg font-bold font-display">
              Kumpulkan Jawaban Ujian?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Anda telah menjawab <strong>{answeredCount}</strong> dari{' '}
              <strong>{totalQuestions}</strong> soal.
              {flaggedCount > 0 && (
                <span className="text-amber-700 font-semibold">
                  {' '}
                  Masih ada {flaggedCount} soal ditandai Ragu-Ragu.
                </span>
              )}
              {unansweredCount > 0 && (
                <span className="text-rose-700 font-semibold">
                  {' '}
                  {unansweredCount} soal belum dijawab.
                </span>
              )}
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                onClick={doFinish}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Ya, Selesaikan Ujian
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Firm Security Violation Modal Overlay (Tab Switch / Focus Loss / Fullscreen Exit / Floating) */}
      {securityModalOpen && !exitConfirmOpen && !confirmOpen && !submittedResult && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/75"
        >
          <div className="bg-white border-2 border-rose-500 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl text-slate-900">
            <div className="bg-gradient-to-r from-rose-600 to-pink-600 text-white px-6 py-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <Volume2 className="w-5 h-5 animate-pulse" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-100">
                  Peringatan Pengawas &amp; Alarm Keamanan
                </div>
                <h3 className="text-base font-bold font-display leading-snug">
                  Pelanggaran Fokus / Keluar Layar Terdeteksi!
                </h3>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-3 text-xs text-rose-900 space-y-1">
                <div className="font-bold text-rose-800">Aktivitas Terdeteksi:</div>
                <p className="leading-relaxed font-medium">
                  {securityModalReason ||
                    'Perpindahan tab, kehilangan fokus layar, atau jendela mengambang terdeteksi.'}
                </p>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Anda <strong>belum menekan tombol Selesai Ujian</strong>. Dilarang keluar halaman,
                berpindah tab/aplikasi, atau membuka layar mengambang selama ujian berlangsung.
                Kejadian ini telah dicatat dan disinkronkan ke pengawas.
              </p>

              <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs font-bold tabular-nums">
                <span className="text-slate-600">Catatan Pelanggaran Saat Ini</span>
                <span
                  className={
                    tabSwitches >= exam.maxTabSwitches ? 'text-rose-600' : 'text-amber-700'
                  }
                >
                  {tabSwitches}/{exam.maxTabSwitches} Pindah Fokus · {violations}x Total
                </span>
              </div>

              {isRealStudentSession ? (
                <form
                  autoComplete="off"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (proctorPinInput.trim() === securityPins.proctorPin) {
                      // Beri masa tenang (grace period) 3 detik tepat setelah buka kunci
                      // agar transisi modal/fullscreen tidak langsung memicu deteksi ulang
                      unlockGraceUntilRef.current = Date.now() + 3000;
                      if (pendingVisibilityViolationTimerRef.current) {
                        window.clearTimeout(pendingVisibilityViolationTimerRef.current);
                        pendingVisibilityViolationTimerRef.current = null;
                      }
                      ensureAlarmAudioContext();
                      setProctorPinInput('');
                      setProctorPinError('');
                      setSecurityModalOpen(false);
                      if (fullscreenSupported && !document.fullscreenElement) {
                        void requestExamFullscreen();
                      }
                    } else {
                      setProctorPinError('PIN Pengawas salah. Panggil pengawas ruang untuk membuka kunci layar.');
                    }
                  }}
                  className="space-y-3 pt-1 border-t border-slate-100"
                >
                  <div className="space-y-1.5">
                    <label
                      htmlFor="proctor_pin_code"
                      className="text-xs font-bold text-slate-800 flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5 text-rose-600" />
                      <span>Masukkan PIN Pengawas untuk Buka Kunci Layar</span>
                    </label>
                    <input
                      id="proctor_pin_code"
                      name="proctor_pin_code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      autoFocus
                      required
                      value={proctorPinInput}
                      onChange={(e) => {
                        setProctorPinError('');
                        setProctorPinInput(e.target.value);
                      }}
                      placeholder="PIN Pengawas..."
                      style={{ WebkitTextSecurity: 'disc' } as React.CSSProperties}
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-rose-200 text-center font-mono text-base font-extrabold tracking-[0.24em] text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                    />
                    {proctorPinError && (
                      <p className="text-[11px] font-semibold text-rose-600">{proctorPinError}</p>
                    )}
                  </div>
                  <button
                    type="submit"
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold shadow-md shadow-pink-500/20 cursor-pointer transition-all"
                  >
                    Buka Kunci &amp; Lanjutkan Ujian
                  </button>
                </form>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
                    Mode Simulasi Admin — Pada perangkat siswa, layar ini hanya dapat dibuka dengan{' '}
                    <strong>PIN Pengawas ({securityPins.proctorPin})</strong>.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      unlockGraceUntilRef.current = Date.now() + 3000;
                      if (pendingVisibilityViolationTimerRef.current) {
                        window.clearTimeout(pendingVisibilityViolationTimerRef.current);
                        pendingVisibilityViolationTimerRef.current = null;
                      }
                      ensureAlarmAudioContext();
                      setSecurityModalOpen(false);
                      if (fullscreenSupported && !document.fullscreenElement) {
                        void requestExamFullscreen();
                      }
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold shadow-md shadow-pink-500/20 cursor-pointer transition-all"
                  >
                    Lanjutkan Ujian (Mode Simulasi)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Firm Confirm Exit Pre-Submit Warning Modal */}
      {exitConfirmOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/75"
        >
          <div className="bg-white border-2 border-amber-400 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl text-slate-900">
            <div className="bg-gradient-to-r from-amber-500 to-rose-600 text-white px-6 py-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-50">
                  Peringatan Keluar Sebelum Submit
                </div>
                <h3 className="text-base font-bold font-display">
                  Ujian Belum Diselesaikan!
                </h3>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed">
                {isRealStudentSession
                  ? 'PERINGATAN: Anda sedang berada di sesi ujian aktif dan belum menekan tombol Selesai Ujian. Untuk keluar paksa sebelum submit, pengawas wajib memasukkan PIN Pengawas atau PIN Keluar APK.'
                  : 'Apakah Anda yakin ingin keluar dari simulasi ujian? Jawaban pada sesi ini tidak akan dikirimkan sebelum Anda menekan tombol Selesai Ujian.'}
              </p>

              {isRealStudentSession && (
                <>
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[11px] font-semibold text-rose-800 flex items-center justify-between tabular-nums">
                    <span>Pelanggaran Tercatat</span>
                    <span>
                      {tabSwitches}/{exam.maxTabSwitches} Pindah Fokus · {violations}x Total
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="exit_proctor_pin_code"
                      className="text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                      <span>PIN Pengawas / PIN Keluar APK</span>
                    </label>
                    <input
                      id="exit_proctor_pin_code"
                      name="exit_proctor_pin_code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={exitPinInput}
                      onChange={(e) => {
                        setExitPinError('');
                        setExitPinInput(e.target.value);
                      }}
                      placeholder="Masukkan PIN untuk keluar paksa"
                      style={{ WebkitTextSecurity: 'disc' } as React.CSSProperties}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center font-mono text-sm font-bold tracking-[0.2em]"
                    />
                    {exitPinError && (
                      <p className="text-[11px] font-semibold text-rose-600">{exitPinError}</p>
                    )}
                  </div>
                </>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (isRealStudentSession) {
                      const typed = exitPinInput.trim();
                      if (
                        typed !== securityPins.proctorPin &&
                        typed !== securityPins.exitApkPin
                      ) {
                        setExitPinError(
                          'PIN Pengawas / PIN Keluar APK tidak cocok. Silakan lanjutkan mengerjakan ujian.'
                        );
                        return;
                      }
                    }
                    allowingExitRef.current = true;
                    setExitPinInput('');
                    setExitPinError('');
                    setExitConfirmOpen(false);
                    setSecurityModalOpen(false);
                    exitExamFullscreen();
                    stopCameraStream();
                    onExit();
                  }}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {isRealStudentSession ? 'Verifikasi & Keluar' : 'Ya, Keluar ke Dashboard'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockGraceUntilRef.current = Date.now() + 3000;
                    if (pendingVisibilityViolationTimerRef.current) {
                      window.clearTimeout(pendingVisibilityViolationTimerRef.current);
                      pendingVisibilityViolationTimerRef.current = null;
                    }
                    ensureAlarmAudioContext();
                    setExitPinInput('');
                    setExitPinError('');
                    setExitConfirmOpen(false);
                    if (fullscreenSupported && !document.fullscreenElement) {
                      void requestExamFullscreen();
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold shadow-md cursor-pointer"
                >
                  Kembali Kerjakan Ujian
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Camera Proctoring Floating Overlay (100% Client-Side, Controlled by Master Switch & Sensitivity Mode) */}
      {requiresAiCamera && cameraStream && !submittedResult && (
        <AiProctoringOverlay
          stream={cameraStream}
          violations={violations}
          active={!submittedResult}
          paused={Boolean(bathroomPermitStartedAt)}
          sensitivityMode={aiSensitivityMode}
          liveWatchRequested={examLiveVideoToggleEnabled && isLiveWatchedByAdmin}
          onViolation={handleAiViolation}
          onTelemetry={handleProctoringTelemetry}
        />
      )}

      {/* Lightbox Modal Perbesar Gambar Opsi / Soal (mendukung pinch-to-zoom di tablet) */}
      {zoomImageUrl && (
        <div
          onClick={() => setZoomImageUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/75 overflow-auto cbt-pinch-zoom"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-[92vw] max-h-[88vh] flex flex-col items-center cbt-pinch-zoom"
          >
            <button
              type="button"
              onClick={() => setZoomImageUrl(null)}
              title="Tutup gambar"
              className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-white text-slate-900 shadow-lg flex items-center justify-center hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={zoomImageUrl}
              alt="Pratinjau gambar diperbesar"
              className="max-h-[84vh] max-w-[90vw] object-contain rounded-2xl bg-white p-2 shadow-2xl cbt-pinch-zoom"
            />
          </div>
        </div>
      )}

      {/* Modal Notifikasi Fitur Premium AI Korektor untuk Akun Guru (Non-Admin) */}
      {isPreview && premiumAuditorModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPremiumAuditorModalOpen(false)}
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/75"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-amber-200 shadow-2xl w-full max-w-md overflow-hidden text-slate-900"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-100">
                    Akses Terbatas
                  </div>
                  <h3 className="text-base font-extrabold tracking-tight">Fitur Premium</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPremiumAuditorModalOpen(false)}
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
                  onClick={() => setPremiumAuditorModalOpen(false)}
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal AI Korektor Soal & Kunci Jawaban — HANYA untuk akun Admin / Super Admin */}
      {isPreview && canUseAiAuditor && aiAuditOpen && (
        <AiQuestionAuditModal
          open={aiAuditOpen}
          onClose={() => setAiAuditOpen(false)}
          examTitle={exam.title}
          subject={exam.subject}
          questions={auditQuestions}
          session={session}
          canApplyFixes={false}
          onJumpToQuestion={(idx) => {
            if (idx >= 0 && idx < preparedQuestions.length) {
              setCurrentIndex(idx);
            }
          }}
        />
      )}
    </div>
  );
};
