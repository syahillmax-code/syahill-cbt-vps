import type {
  ActiveProctoringSession,
  ActiveStaffSession,
  AdminTab,
  AiProctoringSensitivityMode,
  Announcement,
  AnswerValue,
  AuthSession,
  CbtDatabase,
  ClozeBlank,
  DifficultyLevel,
  DragDropTextConfig,
  Exam,
  ExamBlueprint,
  ExamCategory,
  ExamLayoutMode,
  ExamMinuteRecord,
  ExamResult,
  ExamStatus,
  GlobalProctoringRuntimeConfig,
  MatchingPair,
  NumericalConfig,
  ProctoringFaceStatus,
  Question,
  QuestionType,
  RemedialTargetMode,
  SchoolClass,
  SchoolSettings,
  Student,
  Teacher,
  UserRole,
  ViolationLogEntry,
  ViolationLogType,
} from '../types';
import {
  assignUniqueStudentUsernames,
  DEFAULT_STUDENT_PASSWORD,
  generateUniqueFirstNameUsername,
  isDuplicateStudentRecord,
  normalizeNisn,
} from '../data/kelas7StudentsSeed';
import {
  ABSM_TEACHERS_SEED,
  DEFAULT_TEACHER_PASSWORD,
  ensureTeachersSeedInList,
  isSuperAdminTeacher,
} from '../data/teachersSeed';
import {
  collectUniqueSubjects,
  migrateLegacySubjectListString,
  migrateLegacySubjectName,
  normalizeExamCategory,
  normalizeSubjectKey,
  readLocalCustomSubjects,
  saveLocalCustomSubjects,
} from '../utils/examCategories';
import {
  cleanQuestionCategoryName,
  isDefaultQuestionCategory,
  mergeQuestionCategoriesMaps,
  readLocalQuestionCategoriesMap,
  sanitizeQuestionCategoriesMap,
  saveLocalQuestionCategoriesMap,
  type QuestionCategoriesBySubject,
} from '../utils/questionCategories';
import { gradeExamQuestions } from '../utils/grading';
import {
  ABSM_LIVE_EXAM_MESSAGE_PREFIX,
  ABSM_LIVE_EXAM_MESSAGE_TARGET,
  ABSM_PROTECTOR_CONFIG_TITLE,
  ABSM_PROTECTOR_SYSTEM_TARGET,
  ABSM_STAFF_SESSION_PREFIX,
  ABSM_STAFF_SESSION_TARGET,
  ABSM_STUDENT_SESSION_PREFIX,
  ABSM_STUDENT_SESSION_TARGET,
  DEFAULT_ENTRY_PIN,
  DEFAULT_EXIT_APK_PIN,
  DEFAULT_PROCTOR_PIN,
  isSystemProtectorAnnouncement,
  readLocalDefaultSecurityPins,
  readLocalExamOptionsMap,
  readLocalExamSecurityMap,
  saveLocalDefaultSecurityPins,
  saveLocalExamOptions,
  saveLocalExamSecurityPins,
  syncExitPinToAndroidBridge,
  type AbsmProtectorSyncedConfig,
  type LiveExamBannerMessage,
} from '../utils/examProtector';
import {
  readLocalSharedExamAdminConfig,
  saveLocalSharedExamAdminConfig,
  type SharedExamAdminStoredConfig,
} from '../utils/examAdminPrint';
import { supabase } from './supabase';

export type CloudConnectionStatus = 'checking' | 'connected' | 'permission_error' | 'offline';
export type TeachersCloudStatus = 'synced' | 'permission_error' | 'missing_table' | 'offline';

export interface CloudBootstrapResult {
  status: CloudConnectionStatus;
  db?: CbtDatabase;
  error?: string;
  teachersCloudStatus?: TeachersCloudStatus;
  teachersCloudError?: string;
}

export const SUPABASE_SETUP_SQL = `-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor
-- agar aplikasi Syahill CBT dapat membaca & menulis ke semua tabel:

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['classes','students','exams','questions','results','announcements','app_settings']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Allow public CBT access" ON public.%I;', tbl);
    EXECUTE format('CREATE POLICY "Allow public CBT access" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);', tbl);
  END LOOP;
END $$;

ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS enable_ai_proctoring boolean DEFAULT false;
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS video_live_enabled boolean DEFAULT false;
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS entry_pin text DEFAULT '1234';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS proctor_pin text DEFAULT '1212';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS exit_pin text DEFAULT '1112';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS exit_apk_pin text DEFAULT '1111';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS require_token boolean DEFAULT false;
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS max_attempts integer DEFAULT 1;
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS pin_masuk_ujian text DEFAULT '1234';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS pin_pengawas text DEFAULT '1212';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS pin_keluar_apk text DEFAULT '1111';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS target_classes jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS layout_mode text DEFAULT 'standard';
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS security_meta jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS default_entry_pin text DEFAULT '1234';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS default_proctor_pin text DEFAULT '1212';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS default_exit_apk_pin text DEFAULT '1111';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS pin_masuk_ujian text DEFAULT '1234';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS pin_pengawas text DEFAULT '1212';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS pin_keluar_apk text DEFAULT '1111';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS custom_subjects jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS ai_camera_master_enabled boolean DEFAULT true;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS ai_sensitivity_mode text DEFAULT 'normal';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS bathroom_break_students jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS live_monitored_student_id text;
ALTER TABLE public.results ADD COLUMN IF NOT EXISTS violations integer DEFAULT 0;
ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS subject text DEFAULT 'Umum';
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS status text DEFAULT 'active';
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS photo_url text;

CREATE TABLE IF NOT EXISTS public.teachers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nip text DEFAULT '',
  full_name text NOT NULL,
  email text DEFAULT '',
  username text NOT NULL,
  password text NOT NULL,
  subject text DEFAULT '',
  subject_or_role text DEFAULT '',
  class_names jsonb DEFAULT '[]'::jsonb,
  photo_url text DEFAULT '',
  status text DEFAULT 'Aktif',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS full_name text DEFAULT '';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS nip text DEFAULT '';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS email text DEFAULT '';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS username text DEFAULT '';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS password text DEFAULT 'guru123';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS subject text DEFAULT '';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS subject_or_role text DEFAULT '';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS class_names jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS photo_url text DEFAULT '';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS status text DEFAULT 'Aktif';
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CBT access" ON public.teachers;
CREATE POLICY "Allow public CBT access" ON public.teachers FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL PRIVILEGES ON TABLE public.teachers TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.exam_extra_times (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  extra_minutes integer NOT NULL DEFAULT 0,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (exam_id, student_id)
);
ALTER TABLE public.exam_extra_times ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CBT access" ON public.exam_extra_times;
CREATE POLICY "Allow public CBT access" ON public.exam_extra_times FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL PRIVILEGES ON TABLE public.exam_extra_times TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.exam_minutes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_name text NOT NULL DEFAULT 'SUMATIF AKHIR TAHUN',
  exam_title text DEFAULT '',
  academic_year text DEFAULT '',
  exam_date text NOT NULL,
  day_name text DEFAULT '',
  start_time text DEFAULT '07.30',
  end_time text DEFAULT '09.00',
  subject_name text NOT NULL,
  room_name text NOT NULL,
  expected_count integer NOT NULL DEFAULT 0,
  present_count integer NOT NULL DEFAULT 0,
  absent_count integer NOT NULL DEFAULT 0,
  absent_students text DEFAULT '-',
  incident_notes text DEFAULT '',
  proctor1_name text DEFAULT '',
  proctor1_nip text DEFAULT '',
  proctor1_signature text DEFAULT '',
  proctor2_name text DEFAULT '',
  proctor2_nip text DEFAULT '',
  proctor2_signature text DEFAULT '',
  signer_title text DEFAULT 'Kepala Sekolah',
  signer_name text DEFAULT '',
  signer_nip text DEFAULT '',
  print_city text DEFAULT 'Malang',
  created_by_id text DEFAULT '',
  created_by_name text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.exam_minutes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CBT access" ON public.exam_minutes;
CREATE POLICY "Allow public CBT access" ON public.exam_minutes FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL PRIVILEGES ON TABLE public.exam_minutes TO anon, authenticated;`;

const EXAM_CACHE_PREFIX = 'cbt_exam_pkg_v1_';
const EXAM_AI_PROCTOR_STORAGE_KEY = 'cbt_exam_ai_proctor_flags_v1';
const STUDENT_META_OVERRIDES_KEY = 'cbt_student_meta_overrides_v1';
const TEACHERS_LOCAL_STORAGE_KEY = 'cbt_teachers_local_v1';
const TEACHERS_DIRTY_META_KEY = 'cbt_teachers_dirty_meta_v1';
const LOCAL_EXAM_RESULTS_STORAGE_KEY = 'cbt_student_exam_results_cloud_sync_v1';
const EXAM_RESULTS_BROADCAST_CHANNEL = 'absm-exam-results-live-v1';
const EXAM_RESULTS_BROADCAST_EVENT = 'exam_result_submitted';
const EXAM_RESULTS_DELETE_EVENT = 'exam_result_deleted';
const EXAM_EXTRA_TIME_STORAGE_KEY = 'cbt_exam_extra_times_v1';
const EXAM_EXTRA_TIME_BROADCAST_CHANNEL = 'absm-exam-extra-time-live-v1';
const EXAM_EXTRA_TIME_BROADCAST_EVENT = 'exam_extra_time_updated';
const ABSM_PROTECTOR_TARGET_CLASS = ABSM_PROTECTOR_SYSTEM_TARGET;
const ABSM_PROTECTOR_TITLE = ABSM_PROTECTOR_CONFIG_TITLE;

const submittedAttemptIds = new Set<string>();

/* -------------------- Shared Realtime Multiplexer & Column Select Helpers -------------------- */

interface SharedBroadcastEntry {
  channel: ReturnType<typeof supabase.channel>;
  status: string;
  refCount: number;
  selfEcho: boolean;
  listeners: Map<string, Set<(payload: unknown) => void>>;
}

const sharedBroadcastHub = new Map<string, SharedBroadcastEntry>();

function ensureSharedBroadcastEntry(
  topic: string,
  options?: { self?: boolean }
): SharedBroadcastEntry {
  const existing = sharedBroadcastHub.get(topic);
  if (existing && existing.status !== 'CLOSED') {
    return existing;
  }
  const selfEcho = options?.self ?? false;
  const entry: SharedBroadcastEntry = {
    channel: supabase.channel(topic, {
      config: { broadcast: { self: selfEcho } },
    }),
    status: 'JOINING',
    refCount: existing?.refCount ?? 0,
    selfEcho,
    listeners: existing?.listeners ?? new Map(),
  };

  entry.channel.on('broadcast', { event: '*' }, (envelope) => {
    const env = envelope as { event?: string; payload?: unknown };
    const evName = String(env?.event ?? '').trim();
    if (!evName) return;
    const set = entry.listeners.get(evName);
    if (!set || set.size === 0) return;
    for (const cb of Array.from(set)) {
      try {
        cb(env?.payload);
      } catch {
        // Isolate subscriber errors
      }
    }
  });

  sharedBroadcastHub.set(topic, entry);
  entry.channel.subscribe((status) => {
    entry.status = status;
    if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      if (sharedBroadcastHub.get(topic) === entry && entry.refCount <= 0) {
        sharedBroadcastHub.delete(topic);
      }
    }
  });
  return entry;
}

function subscribeSharedBroadcast<T = unknown>(
  topic: string,
  event: string,
  onPayload: (payload: T) => void,
  options?: { self?: boolean }
): () => void {
  const entry = ensureSharedBroadcastEntry(topic, options);
  entry.refCount += 1;
  let set = entry.listeners.get(event);
  if (!set) {
    set = new Set();
    entry.listeners.set(event, set);
  }
  const wrapped = (raw: unknown) => {
    onPayload(raw as T);
  };
  set.add(wrapped);

  return () => {
    const current = sharedBroadcastHub.get(topic);
    if (!current) return;
    const evSet = current.listeners.get(event);
    if (evSet) {
      evSet.delete(wrapped);
      if (evSet.size === 0) {
        current.listeners.delete(event);
      }
    }
    current.refCount = Math.max(0, current.refCount - 1);
    if (current.refCount === 0 && current.listeners.size === 0) {
      sharedBroadcastHub.delete(topic);
      try {
        void supabase.removeChannel(current.channel);
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

async function sendSharedBroadcast(
  topic: string,
  event: string,
  payload: unknown,
  options?: { self?: boolean }
): Promise<void> {
  try {
    const existing = sharedBroadcastHub.get(topic);
    if (existing && existing.status !== 'CLOSED') {
      if (existing.status === 'SUBSCRIBED') {
        await existing.channel.send({ type: 'broadcast', event, payload });
        return;
      }
      await new Promise<void>((resolve) => {
        let elapsed = 0;
        const poll = setInterval(() => {
          elapsed += 100;
          if (existing.status === 'SUBSCRIBED') {
            clearInterval(poll);
            void existing.channel
              .send({ type: 'broadcast', event, payload })
              .finally(resolve);
          } else if (elapsed >= 1500 || existing.status === 'CLOSED') {
            clearInterval(poll);
            resolve();
          }
        }, 100);
      });
      return;
    }

    const tempCh = supabase.channel(topic, {
      config: { broadcast: { self: options?.self ?? false } },
    });
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          void supabase.removeChannel(tempCh);
        } catch {
          // Ignore
        }
        done();
      }, 1500);
      tempCh.subscribe((status) => {
        if (settled) return;
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          void tempCh
            .send({ type: 'broadcast', event, payload })
            .finally(() => {
              setTimeout(() => {
                try {
                  void supabase.removeChannel(tempCh);
                } catch {
                  // Ignore
                }
              }, 300);
              done();
            });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timer);
          try {
            void supabase.removeChannel(tempCh);
          } catch {
            // Ignore
          }
          done();
        }
      });
    });
  } catch {
    // Non-blocking broadcast
  }
}

interface SharedPgEntry {
  channel: ReturnType<typeof supabase.channel>;
  listeners: Set<(payload: { eventType: string; new: unknown; old: unknown }) => void>;
}

const sharedPgHub = new Map<string, SharedPgEntry>();

function subscribeSharedPostgresChanges(
  spec: { event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE'; schema?: string; table: string; filter?: string },
  onPayload: (payload: { eventType: string; new: unknown; old: unknown }) => void
): () => void {
  const eventType = spec.event ?? '*';
  const schema = spec.schema ?? 'public';
  const key = `${schema}:${spec.table}:${eventType}:${spec.filter ?? '*'}`;
  let entry = sharedPgHub.get(key);
  if (!entry) {
    const channelName = `absm-shared-pg-${spec.table}-${Math.random().toString(36).slice(2, 8)}`;
    const listeners = new Set<(payload: { eventType: string; new: unknown; old: unknown }) => void>();
    const filterConfig: {
      event: '*';
      schema: string;
      table: string;
      filter?: string;
    } = {
      event: '*',
      schema,
      table: spec.table,
      ...(spec.filter ? { filter: spec.filter } : {}),
    };
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', filterConfig, (payload) => {
        const normalized = {
          eventType: String((payload as { eventType?: string }).eventType ?? ''),
          new: (payload as { new?: unknown }).new,
          old: (payload as { old?: unknown }).old,
        };
        for (const cb of Array.from(listeners)) {
          try {
            cb(normalized);
          } catch {
            // Isolate listener errors
          }
        }
      })
      .subscribe();
    entry = { channel, listeners };
    sharedPgHub.set(key, entry);
  }
  entry.listeners.add(onPayload);
  return () => {
    const current = sharedPgHub.get(key);
    if (!current) return;
    current.listeners.delete(onPayload);
    if (current.listeners.size === 0) {
      sharedPgHub.delete(key);
      try {
        void supabase.removeChannel(current.channel);
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

const knownMissingColumnsBySelectKey = new Map<string, Set<string>>();

async function selectWithColumnFallback<T = unknown>(
  cacheKey: string,
  columns: string[],
  executor: (selectStr: string) => PromiseLike<{ data: unknown; error: unknown }>
): Promise<{ data: T | null; error: unknown }> {
  let missingSet = knownMissingColumnsBySelectKey.get(cacheKey);
  if (!missingSet) {
    missingSet = new Set<string>();
    knownMissingColumnsBySelectKey.set(cacheKey, missingSet);
  }
  const activeCols = columns.filter((col) => !missingSet!.has(col));
  for (let attempt = 0; attempt < Math.max(4, columns.length + 1); attempt++) {
    const selectStr = activeCols.length > 0 ? activeCols.join(', ') : '*';
    const res = await executor(selectStr);
    if (!res.error) {
      return res as { data: T | null; error: unknown };
    }
    const missingCol = extractMissingColumn(res.error);
    if (missingCol) {
      const idx = activeCols.findIndex((c) => c === missingCol);
      if (idx >= 0) {
        missingSet.add(missingCol);
        activeCols.splice(idx, 1);
        continue;
      }
    }
    if (activeCols.length > 0) {
      // Fallback to '*' only if a composite/unexpected column error occurs
      const starRes = await executor('*');
      if (!starRes.error) {
        return starRes as { data: T | null; error: unknown };
      }
      return starRes as { data: T | null; error: unknown };
    }
    return res as { data: T | null; error: unknown };
  }
  const finalRes = await executor('*');
  return finalRes as { data: T | null; error: unknown };
}

const QUESTION_SELECT_COLS = [
  'id',
  'exam_id',
  'in_bank',
  'subject',
  'topic',
  'difficulty',
  'type',
  'stimulus',
  'question_text',
  'image_url',
  'options_data',
  'correct_answer',
  'points',
  'explanation',
  'created_at',
];

const RESULT_SELECT_COLS = [
  'id',
  'exam_id',
  'student_id',
  'student_name',
  'student_nisn',
  'student_class',
  'score',
  'answers',
  'violations',
  'submitted_at',
];

const RESULT_DRAFT_COLS = [
  'id',
  'exam_id',
  'student_id',
  'student_name',
  'student_nisn',
  'student_class',
  'answers',
  'violations',
  'submitted_at',
];

const ANNOUNCEMENT_SELECT_COLS = [
  'id',
  'title',
  'content',
  'author',
  'created_at',
];

const APP_SETTINGS_PROCTORING_COLS = [
  'id',
  'ai_camera_master_enabled',
  'ai_sensitivity_mode',
  'bathroom_break_students',
  'live_monitored_student_id',
];

const APP_SETTINGS_PINS_COLS = [
  'id',
  'app_name',
  'school_name',
  'logo_url',
  'admin_name',
  'admin_role',
];

const CLOUD_PROTECTOR_CACHE_TTL_MS = 20_000;
let cloudProtectorConfigCache: { value: CloudProtectorConfig | null; fetchedAt: number } | null = null;
let inFlightCloudProtectorRead: Promise<CloudProtectorConfig | null> | null = null;

const PROTECTOR_SYNC_CACHE_TTL_MS = 10_000;
let protectorSyncCache: {
  key: string;
  value: AbsmProtectorSyncedConfig;
  fetchedAt: number;
} | null = null;
const inFlightProtectorSync = new Map<string, Promise<AbsmProtectorSyncedConfig>>();

const PROCTORING_RUNTIME_CACHE_TTL_MS = 5_000;
let proctoringRuntimeConfigCache: {
  value: GlobalProctoringRuntimeConfig;
  fetchedAt: number;
} | null = null;
let inFlightProctoringRuntimeConfig: Promise<GlobalProctoringRuntimeConfig> | null = null;

const proctoringWatchTargetSyncedRef: { known: boolean; value: string | null } = {
  known: false,
  value: null,
};

const examQuestionsMemoryCache = new Map<
  string,
  { signature: string; questions: Question[]; cachedAt: number }
>();

const lastStudentHeartbeatById = new Map<string, { sig: string; sentAt: number }>();
const lastStaffHeartbeatById = new Map<string, { sig: string; sentAt: number }>();

export interface LocalExamResultRecord {
  result: ExamResult;
  synced: boolean;
  savedAt: string;
  lastError?: string;
}

export function normalizeNisnStripLeadingZeros(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  return digits.replace(/^0+/, '') || '0';
}

export function readLocalExamResultRecords(): LocalExamResultRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LOCAL_EXAM_RESULTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is LocalExamResultRecord =>
          Boolean(entry && typeof entry === 'object' && entry.result && entry.result.id)
      )
      .map((entry) => ({
        ...entry,
        result: {
          ...entry.result,
          subject: migrateLegacySubjectName(entry.result.subject),
        },
      }));
  } catch {
    return [];
  }
}

export function saveLocalExamResultRecord(
  result: ExamResult,
  synced: boolean,
  lastError?: string
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const current = readLocalExamResultRecords();
    const nextRecord: LocalExamResultRecord = {
      result,
      synced,
      savedAt: new Date().toISOString(),
      ...(lastError ? { lastError } : {}),
    };
    const merged = [
      nextRecord,
      ...current.filter((item) => item.result.id !== result.id),
    ].slice(0, 120);
    localStorage.setItem(LOCAL_EXAM_RESULTS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeLocalExamResultRecord(
  resultId: string,
  examId?: string,
  studentId?: string
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const cleanId = String(resultId ?? '').trim();
    const cleanUuid = cleanId ? ensureUuid(cleanId) : '';
    const current = readLocalExamResultRecords();
    const filtered = current.filter((item) => {
      const itemId = String(item.result?.id ?? '').trim();
      if (!itemId) return false;
      if (cleanId && (itemId === cleanId || ensureUuid(itemId) === cleanUuid)) {
        return false;
      }
      return true;
    });
    if (filtered.length !== current.length) {
      localStorage.setItem(LOCAL_EXAM_RESULTS_STORAGE_KEY, JSON.stringify(filtered));
    }
    const cleanExamId = String(examId ?? '').trim();
    const cleanStudentId = String(studentId ?? '').trim();
    if (cleanExamId && cleanStudentId) {
      localStorage.removeItem(`cbt_exam_autosave_v1_${cleanExamId}_${cleanStudentId}`);
      const examUuid = ensureUuid(cleanExamId);
      const studentUuid = ensureUuid(cleanStudentId);
      if (examUuid !== cleanExamId) {
        localStorage.removeItem(`cbt_exam_autosave_v1_${examUuid}_${cleanStudentId}`);
      }
      if (studentUuid !== cleanStudentId) {
        localStorage.removeItem(`cbt_exam_autosave_v1_${cleanExamId}_${studentUuid}`);
        localStorage.removeItem(`cbt_exam_autosave_v1_${examUuid}_${studentUuid}`);
      }
      removeLocalExtraTimeEntry(cleanExamId, cleanStudentId);
      removeLocalExtraTimeEntry(examUuid, studentUuid);
    }
  } catch {
    // Ignore storage errors
  }
}

export function reconcileSyncedLocalExamResultsForStudent(
  studentId: string,
  studentNisn: string | undefined,
  validCloudIds: Set<string>,
  examId?: string
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const cleanStudentId = String(studentId ?? '').trim();
    const cleanNisnNoZero = normalizeNisnStripLeadingZeros(studentNisn);
    const cleanExamId = String(examId ?? '').trim();
    const cleanExamUuid = cleanExamId ? ensureUuid(cleanExamId) : '';
    const current = readLocalExamResultRecords();
    const filtered = current.filter((item) => {
      // Pertahankan hasil offline yang belum tersinkronisasi agar tidak hilang
      if (!item.synced) return true;
      const r = item.result;
      const matchesStudent =
        (cleanStudentId && r.studentId === cleanStudentId) ||
        (cleanNisnNoZero &&
          normalizeNisnStripLeadingZeros(r.studentNisn) === cleanNisnNoZero);
      if (!matchesStudent) return true;
      if (cleanExamId) {
        const resExamId = String(r.examId ?? '').trim();
        const matchesExam =
          resExamId === cleanExamId ||
          (resExamId && ensureUuid(resExamId) === cleanExamUuid);
        if (!matchesExam) return true;
      }
      const resId = String(r.id ?? '').trim();
      return validCloudIds.has(resId) || (resId ? validCloudIds.has(ensureUuid(resId)) : false);
    });
    if (filtered.length !== current.length) {
      localStorage.setItem(LOCAL_EXAM_RESULTS_STORAGE_KEY, JSON.stringify(filtered));
    }
  } catch {
    // Ignore storage errors
  }
}

export function isExamResultSyncedLocally(resultId: string): boolean | null {
  const matched = readLocalExamResultRecords().find((r) => r.result.id === resultId);
  return matched ? Boolean(matched.synced) : null;
}

export function getPendingLocalExamResults(): ExamResult[] {
  return readLocalExamResultRecords()
    .filter((r) => !r.synced)
    .map((r) => r.result);
}

export interface ExamExtraTimeRecord {
  examId: string;
  studentId: string;
  rawExamId?: string;
  rawStudentId?: string;
  extraMinutes: number;
  updatedAt?: string;
}

export function makeExtraTimeCompositeKey(examId: string, studentId: string): string {
  const cleanExam = String(examId ?? '').trim();
  const cleanStudent = String(studentId ?? '').trim();
  const canonicalExam = cleanExam ? ensureUuid(cleanExam).toLowerCase() : '';
  const canonicalStudent = cleanStudent ? ensureUuid(cleanStudent).toLowerCase() : '';
  return `${canonicalExam}::${canonicalStudent}`;
}

function readLocalExtraTimesMap(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(EXAM_EXTRA_TIME_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      const mins = Math.max(0, Math.floor(Number(val) || 0));
      if (mins > 0) out[key] = mins;
    }
    return out;
  } catch {
    return {};
  }
}

function saveLocalExtraTimeEntry(examId: string, studentId: string, extraMinutes: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const key = makeExtraTimeCompositeKey(examId, studentId);
    const current = readLocalExtraTimesMap();
    const cleanMins = Math.max(0, Math.floor(Number(extraMinutes) || 0));
    if (cleanMins > 0) {
      current[key] = cleanMins;
    } else {
      delete current[key];
    }
    localStorage.setItem(EXAM_EXTRA_TIME_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

function removeLocalExtraTimeEntry(examId: string, studentId: string): void {
  saveLocalExtraTimeEntry(examId, studentId, 0);
}

interface CloudExamProtectorEntry {
  token?: string;
  examToken?: string;
  useToken?: boolean;
  use_token?: boolean;
  requireToken?: boolean;
  tokenRequired?: boolean;
  maxAttempts?: number;
  max_attempts?: number;
  showResultToStudent?: boolean;
  show_result_to_student?: boolean;
  showExplanation?: boolean;
  show_explanation?: boolean;
  showReviewAfterSubmit?: boolean;
  show_review_after_submit?: boolean;
  examCategory?: ExamCategory;
  exam_category?: ExamCategory;
  category?: string;
  targetClasses?: string[];
  target_classes?: string[];
  targetClassIds?: string[];
  target_class_ids?: string[];
  remedialTargetMode?: RemedialTargetMode;
  remedialSourceExamId?: string;
  allowedStudentIds?: string[];
  createdByTeacherId?: string;
  createdByName?: string;
  pin_masuk_ujian?: string;
  pinMasukUjian?: string;
  pin_pengawas?: string;
  pinPengawas?: string;
  pin_keluar_apk?: string;
  pinKeluarApk?: string;
  enableAiProctoring?: boolean;
  enable_ai_proctoring?: boolean;
  layoutMode?: ExamLayoutMode;
  layout_mode?: ExamLayoutMode;
  updated_at?: string;
}

interface CloudProtectorConfig {
  examToken?: string;
  token?: string;
  pin_masuk_ujian?: string;
  pinMasukUjian?: string;
  pin_pengawas?: string;
  pinPengawas?: string;
  pin_keluar_apk?: string;
  pinKeluarApk?: string;
  custom_subjects?: string[];
  question_categories_by_subject?: QuestionCategoriesBySubject;
  exam_admin_config?: SharedExamAdminStoredConfig;
  exams?: Record<string, CloudExamProtectorEntry>;
  updated_at?: string;
}

interface StudentMetaOverride {
  username?: string;
  status?: 'active' | 'suspended';
  classId?: string;
  className?: string;
  photoUrl?: string;
}

interface TeacherDirtyEntry {
  updatedAt: string;
  deleted?: boolean;
  deletedPhoto?: boolean;
}

function extractSupabaseErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').trim();
    if (msg) return msg;
  }
  return fallback;
}

function readLocalTeachers(): Teacher[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(TEACHERS_LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as Teacher[]).map((t) => ({
          ...t,
          subject: migrateLegacySubjectListString(t.subject),
        }))
      : [];
  } catch {
    return [];
  }
}

function saveLocalTeachers(teachers: Teacher[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TEACHERS_LOCAL_STORAGE_KEY, JSON.stringify(teachers));
  } catch {
    // Ignore storage errors
  }
}

function readTeacherDirtyMeta(): Record<string, TeacherDirtyEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(TEACHERS_DIRTY_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, TeacherDirtyEntry>) : {};
  } catch {
    return {};
  }
}

function writeTeacherDirtyMeta(map: Record<string, TeacherDirtyEntry>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TEACHERS_DIRTY_META_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function markTeacherDirty(id: string, entry: Partial<TeacherDirtyEntry>): void {
  const current = readTeacherDirtyMeta();
  current[id] = {
    updatedAt: entry.updatedAt ?? new Date().toISOString(),
    ...(entry.deleted !== undefined ? { deleted: entry.deleted } : {}),
    ...(entry.deletedPhoto !== undefined ? { deletedPhoto: entry.deletedPhoto } : {}),
  };
  writeTeacherDirtyMeta(current);
}

function clearTeacherDirty(ids: string[]): void {
  if (ids.length === 0) return;
  const current = readTeacherDirtyMeta();
  let changed = false;
  for (const id of ids) {
    if (id in current) {
      delete current[id];
      changed = true;
    }
  }
  if (changed) {
    writeTeacherDirtyMeta(current);
  }
}

function mergeLocalTeacherPhotos(remoteTeachers: Teacher[], localTeachers: Teacher[]): Teacher[] {
  if (!Array.isArray(localTeachers) || localTeachers.length === 0) return remoteTeachers;
  const dirtyMeta = readTeacherDirtyMeta();
  return remoteTeachers.map((rt) => {
    const rId = rt.id?.trim();
    const rUser = rt.username?.trim().toLowerCase();
    const rEmail = rt.email?.trim().toLowerCase();
    const rName = rt.name?.trim().toLowerCase();
    const localMatch = localTeachers.find(
      (lt) =>
        (rId && lt.id === rId) ||
        (rUser && lt.username?.trim().toLowerCase() === rUser) ||
        (rEmail && lt.email?.trim().toLowerCase() === rEmail) ||
        (rName && lt.name?.trim().toLowerCase() === rName)
    );
    if (!localMatch) return rt;
    const dirty = dirtyMeta[localMatch.id] ?? (rId ? dirtyMeta[rId] : undefined);
    if (dirty && !dirty.deleted) {
      return {
        ...rt,
        ...localMatch,
        id: rt.id,
        photoUrl: dirty.deletedPhoto ? undefined : localMatch.photoUrl ?? rt.photoUrl,
        password: localMatch.password || rt.password || DEFAULT_TEACHER_PASSWORD,
      };
    }
    return {
      ...rt,
      photoUrl: rt.photoUrl || localMatch.photoUrl,
      password: rt.password || localMatch.password || DEFAULT_TEACHER_PASSWORD,
    };
  });
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = String(e.message ?? '').toLowerCase();
  return (
    e.code === 'PGRST205' ||
    e.code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

function readLocalStudentMetaOverrides(): Record<string, StudentMetaOverride> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STUDENT_META_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, StudentMetaOverride>)
      : {};
  } catch {
    return {};
  }
}

function saveLocalStudentMetaOverride(
  studentId: string,
  nisn: string | undefined,
  meta: StudentMetaOverride
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readLocalStudentMetaOverrides();
    const cleanPatch: StudentMetaOverride = {};
    if (meta.username !== undefined && meta.username.trim()) {
      cleanPatch.username = meta.username.trim().toLowerCase();
    }
    if (meta.status !== undefined) {
      cleanPatch.status = meta.status;
    }
    if (meta.classId !== undefined && meta.classId.trim()) {
      cleanPatch.classId = meta.classId.trim();
    }
    if (meta.className !== undefined && meta.className.trim()) {
      cleanPatch.className = meta.className.trim();
    }
    if (meta.photoUrl !== undefined && meta.photoUrl.trim()) {
      cleanPatch.photoUrl = meta.photoUrl.trim();
    }
    if (Object.keys(cleanPatch).length === 0) return;

    if (studentId) {
      map[studentId] = { ...(map[studentId] ?? {}), ...cleanPatch };
    }
    const cleanNisn = nisn ? normalizeNisn(nisn) : '';
    if (cleanNisn) {
      map[`nisn:${cleanNisn}`] = { ...(map[`nisn:${cleanNisn}`] ?? {}), ...cleanPatch };
    }
    localStorage.setItem(STUDENT_META_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function removeLocalStudentMetaOverride(studentId: string, nisn?: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readLocalStudentMetaOverrides();
    delete map[studentId];
    const cleanNisn = nisn ? normalizeNisn(nisn) : '';
    if (cleanNisn) {
      delete map[`nisn:${cleanNisn}`];
    }
    localStorage.setItem(STUDENT_META_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function readLocalAiProctorMap(): Record<string, boolean> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(EXAM_AI_PROCTOR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveLocalAiProctorFlag(examId: string, enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readLocalAiProctorMap();
    map[examId] = Boolean(enabled);
    localStorage.setItem(EXAM_AI_PROCTOR_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function ensureUuid(rawId?: string | null): string {
  if (!rawId) return makeUuid();
  if (UUID_REGEX.test(rawId)) return rawId;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < rawId.length; i++) {
    const c = rawId.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (c + i * 7), 0x27d4eb2f) >>> 0;
  }
  const hex =
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0') +
    h3.toString(16).padStart(8, '0') +
    h4.toString(16).padStart(8, '0');
  const part3 = `4${hex.slice(13, 16)}`;
  const variantNibble = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const part4 = `${variantNibble}${hex.slice(17, 20)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${part3}-${part4}-${hex.slice(20, 32)}`;
}

const ABSM_PROTECTOR_CLOUD_CONFIG_ID = ensureUuid('__absm_exam_protector_cloud_config_v1__');

function makeStudentSessionAnnouncementId(studentId: string): string {
  return ensureUuid(`__absm_student_session_v1__:${studentId}`);
}

function makeStaffSessionAnnouncementId(userId: string): string {
  return ensureUuid(`__absm_staff_session_v1__:${userId}`);
}

const LIVE_EXAM_MESSAGE_LOCAL_KEY = 'absm_live_exam_messages_v1';
const LIVE_EXAM_MESSAGE_CHANNEL = 'absm-live-exam-messages';
const LIVE_EXAM_MESSAGE_EVENT = 'live_banner_message';
const DEFAULT_LIVE_MESSAGE_MAX_AGE_MS = 4 * 60 * 60 * 1000;

function makeLiveExamMessageAnnouncementId(targetStudentId: string): string {
  const cleanTarget = String(targetStudentId || 'ALL').trim() || 'ALL';
  return ensureUuid(`__absm_live_exam_msg_v1__:${cleanTarget}`);
}

function readLocalLiveExamMessages(): Record<string, LiveExamBannerMessage> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LIVE_EXAM_MESSAGE_LOCAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, LiveExamBannerMessage>)
      : {};
  } catch {
    return {};
  }
}

function saveLocalLiveExamMessage(record: LiveExamBannerMessage): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readLocalLiveExamMessages();
    map[record.target_student_id] = record;
    localStorage.setItem(LIVE_EXAM_MESSAGE_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function parseLiveExamMessageRow(
  row?: Record<string, unknown> | null
): LiveExamBannerMessage | null {
  if (!row) return null;
  const title = String(row.title ?? '').trim();
  if (!title.toUpperCase().startsWith(ABSM_LIVE_EXAM_MESSAGE_PREFIX)) return null;
  const parsed = parseJsonField<Record<string, unknown> | null>(row.content, null);
  if (!parsed || typeof parsed !== 'object') return null;

  const fallbackTarget = title.slice(ABSM_LIVE_EXAM_MESSAGE_PREFIX.length).replace(/^:/, '').trim() || 'ALL';
  const targetStudentId = String(
    parsed.target_student_id ?? parsed.targetStudentId ?? fallbackTarget
  ).trim() || 'ALL';
  const message = String(parsed.message ?? '').trim();
  const isCleared = Boolean(parsed.is_cleared ?? parsed.isCleared ?? !message);
  const senderName = String(parsed.sender_name ?? parsed.senderName ?? 'Pengawas Ujian').trim() || 'Pengawas Ujian';
  const updatedAt = String(
    parsed.updated_at ?? parsed.updatedAt ?? row.created_at ?? row.createdAt ?? new Date().toISOString()
  );

  return {
    id: String(row.id ?? makeLiveExamMessageAnnouncementId(targetStudentId)),
    target_student_id: targetStudentId,
    target_student_name:
      typeof parsed.target_student_name === 'string' && parsed.target_student_name.trim()
        ? parsed.target_student_name.trim()
        : undefined,
    message: isCleared ? '' : message,
    is_cleared: isCleared,
    sender_name: senderName,
    sender_role:
      typeof parsed.sender_role === 'string' && parsed.sender_role.trim()
        ? parsed.sender_role.trim()
        : undefined,
    exam_id:
      typeof parsed.exam_id === 'string' && parsed.exam_id.trim()
        ? parsed.exam_id.trim()
        : undefined,
    updated_at: updatedAt,
  };
}

async function broadcastLiveExamMessageToRealtime(record: LiveExamBannerMessage): Promise<void> {
  await sendSharedBroadcast(LIVE_EXAM_MESSAGE_CHANNEL, LIVE_EXAM_MESSAGE_EVENT, record, {
    self: false,
  });
}

function isActualProtectorConfigRow(row?: Record<string, unknown> | null): boolean {
  if (!row) return false;
  const id = String(row.id ?? '');
  if (id === ABSM_PROTECTOR_CLOUD_CONFIG_ID) return true;
  const title = String(row.title ?? '').trim().toUpperCase();
  const target = String(row.targetClass ?? row.target_class ?? '').trim().toUpperCase();
  return (
    title.includes(ABSM_PROTECTOR_CONFIG_TITLE) ||
    target.includes(ABSM_PROTECTOR_SYSTEM_TARGET)
  );
}

function isHiddenProtectorConfigRow(row?: Record<string, unknown> | null): boolean {
  if (!row) return false;
  const id = String(row.id ?? '');
  return id === ABSM_PROTECTOR_CLOUD_CONFIG_ID || isSystemProtectorAnnouncement(row);
}

function pickCleanString(...candidates: unknown[]): string | undefined {
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return undefined;
}

function parseTargetClassesList(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  let items: unknown[] = [];

  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '[]' || trimmed === '{}' || trimmed.toLowerCase() === 'null') {
      return [];
    }
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          items = parsed;
        }
      } catch {
        // Fallback below
      }
    }
    if (items.length === 0 && trimmed.startsWith('{') && trimmed.endsWith('}')) {
      items = trimmed
        .slice(1, -1)
        .split(',')
        .map((part) => part.trim().replace(/^"(.*)"$/, '$1'));
    }
    if (items.length === 0) {
      items = trimmed.includes(',') ? trimmed.split(',') : [trimmed];
    }
  } else {
    return [];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const str = String(item ?? '').trim();
    if (!str) continue;
    const key = str.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(str);
  }
  return out;
}

function parseCloudProtectorConfigRow(
  row?: Record<string, unknown> | null
): CloudProtectorConfig | null {
  if (!row) return null;
  const parsed = parseJsonField<Record<string, unknown> | null>(row.content, null);
  if (!parsed || typeof parsed !== 'object') return null;

  const rawExams =
    parsed.exams && typeof parsed.exams === 'object'
      ? (parsed.exams as Record<string, Record<string, unknown>>)
      : {};
  const normalizedExams: Record<string, CloudExamProtectorEntry> = {};
  for (const [examId, entry] of Object.entries(rawExams)) {
    if (!entry || typeof entry !== 'object') continue;
    const tok = pickCleanString(entry.token, entry.examToken);
    const entryPin = pickCleanString(
      entry.pin_masuk_ujian,
      entry.pinMasukUjian,
      entry.entryPin,
      entry.entry_pin
    );
    const proctorPin = pickCleanString(
      entry.pin_pengawas,
      entry.pinPengawas,
      entry.proctorPin,
      entry.proctor_pin
    );
    const exitPin = pickCleanString(
      entry.exit_pin,
      entry.pin_keluar_apk,
      entry.pinKeluarApk,
      entry.exitApkPin,
      entry.exit_apk_pin
    );
    const proctorFlag =
      typeof entry.enableAiProctoring === 'boolean'
        ? entry.enableAiProctoring
        : typeof entry.enable_ai_proctoring === 'boolean'
          ? entry.enable_ai_proctoring
          : undefined;
    const useTokenFlag =
      typeof entry.require_token === 'boolean'
        ? entry.require_token
        : typeof entry.useToken === 'boolean'
          ? entry.useToken
          : typeof entry.use_token === 'boolean'
            ? entry.use_token
            : typeof entry.requireToken === 'boolean'
              ? entry.requireToken
              : typeof entry.tokenRequired === 'boolean'
                ? entry.tokenRequired
                : undefined;
    const rawMaxAttempts = entry.maxAttempts ?? entry.max_attempts;
    const parsedMaxAttempts =
      rawMaxAttempts !== undefined && rawMaxAttempts !== null && Number.isFinite(Number(rawMaxAttempts))
        ? Math.max(1, Math.floor(Number(rawMaxAttempts)))
        : undefined;
    const showResultFlag =
      typeof entry.showResultToStudent === 'boolean'
        ? entry.showResultToStudent
        : typeof entry.show_result_to_student === 'boolean'
          ? entry.show_result_to_student
          : undefined;
    const showReviewFlag =
      typeof entry.showReviewAfterSubmit === 'boolean'
        ? entry.showReviewAfterSubmit
        : typeof entry.show_review_after_submit === 'boolean'
          ? entry.show_review_after_submit
          : typeof entry.showExplanation === 'boolean'
            ? entry.showExplanation
            : typeof entry.show_explanation === 'boolean'
              ? entry.show_explanation
              : undefined;
    const parsedExamCategory = normalizeExamCategory(
      entry.examCategory ?? entry.exam_category ?? entry.category
    );
    const parsedCategoryRaw = pickCleanString(
      entry.category,
      entry.examCategory,
      entry.exam_category
    );
    const parsedTargetClasses = parseTargetClassesList(
      entry.targetClasses ?? entry.target_classes
    );
    const parsedTargetClassIds = parseTargetClassesList(
      entry.targetClassIds ?? entry.target_class_ids
    );
    const parsedRemedialMode: RemedialTargetMode | undefined =
      entry.remedialTargetMode === 'below_kkm' || entry.remedialTargetMode === 'all_class'
        ? entry.remedialTargetMode
        : undefined;
    const parsedRemedialSourceId =
      typeof entry.remedialSourceExamId === 'string' && entry.remedialSourceExamId.trim()
        ? entry.remedialSourceExamId.trim()
        : undefined;
    const parsedAllowedStudentIds = Array.isArray(entry.allowedStudentIds)
      ? entry.allowedStudentIds.map((sid) => String(sid)).filter(Boolean)
      : undefined;
    const parsedCreatedByTeacherId =
      typeof entry.createdByTeacherId === 'string' && entry.createdByTeacherId.trim()
        ? entry.createdByTeacherId.trim()
        : undefined;
    const parsedCreatedByName =
      typeof entry.createdByName === 'string' && entry.createdByName.trim()
        ? entry.createdByName.trim()
        : undefined;
    const rawLayoutMode = entry.layoutMode ?? entry.layout_mode;
    const parsedLayoutMode: ExamLayoutMode | undefined =
      rawLayoutMode === 'tka' || rawLayoutMode === 'standard' ? rawLayoutMode : undefined;
    normalizedExams[examId] = {
      ...(tok ? { token: tok, examToken: tok } : {}),
      ...(useTokenFlag !== undefined
        ? {
            useToken: useTokenFlag,
            use_token: useTokenFlag,
            requireToken: useTokenFlag,
            tokenRequired: useTokenFlag,
          }
        : {}),
      ...(parsedMaxAttempts !== undefined
        ? { maxAttempts: parsedMaxAttempts, max_attempts: parsedMaxAttempts }
        : {}),
      ...(showResultFlag !== undefined
        ? { showResultToStudent: showResultFlag, show_result_to_student: showResultFlag }
        : {}),
      ...(showReviewFlag !== undefined
        ? {
            showExplanation: showReviewFlag,
            show_explanation: showReviewFlag,
            showReviewAfterSubmit: showReviewFlag,
            show_review_after_submit: showReviewFlag,
          }
        : {}),
      ...(parsedExamCategory
        ? {
            examCategory: parsedExamCategory,
            exam_category: parsedExamCategory,
            category: parsedCategoryRaw ?? parsedExamCategory,
          }
        : parsedCategoryRaw
          ? { category: parsedCategoryRaw }
          : {}),
      ...(parsedTargetClasses.length > 0
        ? { targetClasses: parsedTargetClasses, target_classes: parsedTargetClasses }
        : {}),
      ...(parsedTargetClassIds.length > 0
        ? { targetClassIds: parsedTargetClassIds, target_class_ids: parsedTargetClassIds }
        : {}),
      ...(parsedRemedialMode ? { remedialTargetMode: parsedRemedialMode } : {}),
      ...(parsedRemedialSourceId ? { remedialSourceExamId: parsedRemedialSourceId } : {}),
      ...(parsedAllowedStudentIds ? { allowedStudentIds: parsedAllowedStudentIds } : {}),
      ...(parsedCreatedByTeacherId ? { createdByTeacherId: parsedCreatedByTeacherId } : {}),
      ...(parsedCreatedByName ? { createdByName: parsedCreatedByName } : {}),
      ...(entryPin ? { pin_masuk_ujian: entryPin, pinMasukUjian: entryPin } : {}),
      ...(proctorPin ? { pin_pengawas: proctorPin, pinPengawas: proctorPin } : {}),
      ...(exitPin ? { pin_keluar_apk: exitPin, pinKeluarApk: exitPin } : {}),
      ...(proctorFlag !== undefined
        ? { enableAiProctoring: proctorFlag, enable_ai_proctoring: proctorFlag }
        : {}),
      ...(parsedLayoutMode
        ? { layoutMode: parsedLayoutMode, layout_mode: parsedLayoutMode }
        : {}),
      updated_at: typeof entry.updated_at === 'string' ? entry.updated_at : undefined,
    };
  }

  const rootToken = pickCleanString(parsed.examToken, parsed.token);
  const rootEntry = pickCleanString(
    parsed.pin_masuk_ujian,
    parsed.pinMasukUjian,
    parsed.entryPin,
    parsed.defaultEntryPin
  );
  const rootProctor = pickCleanString(
    parsed.pin_pengawas,
    parsed.pinPengawas,
    parsed.proctorPin,
    parsed.defaultProctorPin
  );
  const rootExit = pickCleanString(
    parsed.pin_keluar_apk,
    parsed.pinKeluarApk,
    parsed.exitApkPin,
    parsed.defaultExitApkPin
  );

  const rootCustomSubjects = Array.isArray(parsed.custom_subjects)
    ? collectUniqueSubjects(
        parsed.custom_subjects.filter((s): s is string => typeof s === 'string')
      )
    : Array.isArray(parsed.customSubjects)
      ? collectUniqueSubjects(
          parsed.customSubjects.filter((s): s is string => typeof s === 'string')
        )
      : undefined;

  const rawRootQuestionCategories =
    parsed.question_categories_by_subject ?? parsed.questionCategoriesBySubject;
  const rootQuestionCategories =
    rawRootQuestionCategories && typeof rawRootQuestionCategories === 'object'
      ? sanitizeQuestionCategoriesMap(rawRootQuestionCategories)
      : undefined;

  const rawExamAdminConfig = parsed.exam_admin_config ?? parsed.examAdminConfig;
  const rootExamAdminConfig: SharedExamAdminStoredConfig | undefined =
    rawExamAdminConfig && typeof rawExamAdminConfig === 'object'
      ? {
          ...(typeof (rawExamAdminConfig as Record<string, unknown>).examTitle === 'string'
            ? { examTitle: String((rawExamAdminConfig as Record<string, unknown>).examTitle) }
            : {}),
          ...(typeof (rawExamAdminConfig as Record<string, unknown>).academicYearLabel === 'string'
            ? {
                academicYearLabel: String(
                  (rawExamAdminConfig as Record<string, unknown>).academicYearLabel
                ),
              }
            : {}),
          ...(typeof (rawExamAdminConfig as Record<string, unknown>).signerTitle === 'string'
            ? { signerTitle: String((rawExamAdminConfig as Record<string, unknown>).signerTitle) }
            : {}),
          ...(typeof (rawExamAdminConfig as Record<string, unknown>).signerName === 'string'
            ? { signerName: String((rawExamAdminConfig as Record<string, unknown>).signerName) }
            : {}),
          ...(typeof (rawExamAdminConfig as Record<string, unknown>).signerNip === 'string'
            ? { signerNip: String((rawExamAdminConfig as Record<string, unknown>).signerNip) }
            : {}),
          ...(typeof (rawExamAdminConfig as Record<string, unknown>).signerSignatureUrl ===
          'string'
            ? {
                signerSignatureUrl: String(
                  (rawExamAdminConfig as Record<string, unknown>).signerSignatureUrl
                ),
              }
            : {}),
          ...(typeof (rawExamAdminConfig as Record<string, unknown>).printCity === 'string'
            ? { printCity: String((rawExamAdminConfig as Record<string, unknown>).printCity) }
            : {}),
        }
      : undefined;

  return {
    ...(rootToken ? { examToken: rootToken, token: rootToken } : {}),
    ...(rootEntry ? { pin_masuk_ujian: rootEntry, pinMasukUjian: rootEntry } : {}),
    ...(rootProctor ? { pin_pengawas: rootProctor, pinPengawas: rootProctor } : {}),
    ...(rootExit ? { pin_keluar_apk: rootExit, pinKeluarApk: rootExit } : {}),
    ...(rootCustomSubjects !== undefined ? { custom_subjects: rootCustomSubjects } : {}),
    ...(rootQuestionCategories !== undefined
      ? { question_categories_by_subject: rootQuestionCategories }
      : {}),
    ...(rootExamAdminConfig !== undefined ? { exam_admin_config: rootExamAdminConfig } : {}),
    exams: normalizedExams,
    updated_at:
      typeof parsed.updated_at === 'string'
        ? parsed.updated_at
        : typeof row.created_at === 'string'
          ? row.created_at
          : undefined,
  };
}

function pickSyncedPin(
  dbVal: string,
  cloudVal: string | undefined,
  localVal: string | undefined,
  fallback: string
): string {
  // Selalu prioritaskan konfigurasi terbaru dari tabel announcements (__ABSM_EXAM_PROTECTOR_CONFIG__) saat online
  const cleanCloud = (cloudVal ?? '').trim();
  if (cleanCloud) return cleanCloud;
  const cleanDb = dbVal.trim();
  if (cleanDb) return cleanDb;
  const cleanLocal = (localVal ?? '').trim();
  if (cleanLocal) return cleanLocal;
  return fallback;
}

async function readCloudProtectorConfigFromSupabase(
  forceRefresh = false
): Promise<CloudProtectorConfig | null> {
  if (
    !forceRefresh &&
    cloudProtectorConfigCache &&
    Date.now() - cloudProtectorConfigCache.fetchedAt < CLOUD_PROTECTOR_CACHE_TTL_MS
  ) {
    return cloudProtectorConfigCache.value;
  }
  if (!forceRefresh && inFlightCloudProtectorRead) {
    return inFlightCloudProtectorRead;
  }

  let runFetch!: Promise<CloudProtectorConfig | null>;
  runFetch = (async () => {
    try {
      const byIdRes = await supabase
        .from('announcements')
        .select('id, content, created_at')
        .eq('id', ABSM_PROTECTOR_CLOUD_CONFIG_ID)
        .maybeSingle();

      if (!byIdRes.error && byIdRes.data) {
        const parsed = parseCloudProtectorConfigRow(byIdRes.data as Record<string, unknown>);
        if (parsed) {
          cloudProtectorConfigCache = { value: parsed, fetchedAt: Date.now() };
          return parsed;
        }
      }

      const byTitleRes = await supabase
        .from('announcements')
        .select('id, content, created_at')
        .ilike('title', `%${ABSM_PROTECTOR_TITLE}%`)
        .order('created_at', { ascending: false })
        .limit(3);

      const candidates =
        !byTitleRes.error && Array.isArray(byTitleRes.data)
          ? (byTitleRes.data as Array<Record<string, unknown>>)
          : [];
      for (const candidate of candidates) {
        const parsed = parseCloudProtectorConfigRow(candidate);
        if (parsed) {
          cloudProtectorConfigCache = { value: parsed, fetchedAt: Date.now() };
          return parsed;
        }
      }
      cloudProtectorConfigCache = { value: null, fetchedAt: Date.now() };
      return null;
    } catch {
      return cloudProtectorConfigCache?.value ?? null;
    } finally {
      if (inFlightCloudProtectorRead === runFetch) {
        inFlightCloudProtectorRead = null;
      }
    }
  })();

  inFlightCloudProtectorRead = runFetch;
  return runFetch;
}

async function upsertCloudProtectorConfig(patch: {
  examToken?: string;
  pin_masuk_ujian?: string;
  pin_pengawas?: string;
  pin_keluar_apk?: string;
  custom_subjects?: string[];
  question_categories_by_subject?: QuestionCategoriesBySubject;
  exam_admin_config?: SharedExamAdminStoredConfig;
  examId?: string;
  examEntry?: CloudExamProtectorEntry;
}): Promise<CloudProtectorConfig | null> {
  try {
    const existing = (await readCloudProtectorConfigFromSupabase()) ?? {};
    const nextExams: Record<string, CloudExamProtectorEntry> = {
      ...(existing.exams ?? {}),
    };
    if (patch.examId && patch.examEntry) {
      const prevExam = nextExams[patch.examId] ?? {};
      const nextTok = patch.examEntry.token ?? patch.examEntry.examToken ?? prevExam.token;
      const nextE =
        patch.examEntry.pin_masuk_ujian ??
        patch.examEntry.pinMasukUjian ??
        prevExam.pin_masuk_ujian;
      const nextP =
        patch.examEntry.pin_pengawas ??
        patch.examEntry.pinPengawas ??
        prevExam.pin_pengawas;
      const nextX =
        patch.examEntry.pin_keluar_apk ??
        patch.examEntry.pinKeluarApk ??
        prevExam.pin_keluar_apk;
      const nextProctoring =
        typeof patch.examEntry.enableAiProctoring === 'boolean'
          ? patch.examEntry.enableAiProctoring
          : typeof patch.examEntry.enable_ai_proctoring === 'boolean'
            ? patch.examEntry.enable_ai_proctoring
            : typeof prevExam.enableAiProctoring === 'boolean'
              ? prevExam.enableAiProctoring
              : typeof prevExam.enable_ai_proctoring === 'boolean'
                ? prevExam.enable_ai_proctoring
                : undefined;
      const nextUseToken =
        typeof patch.examEntry.useToken === 'boolean'
          ? patch.examEntry.useToken
          : typeof patch.examEntry.use_token === 'boolean'
            ? patch.examEntry.use_token
            : typeof patch.examEntry.requireToken === 'boolean'
              ? patch.examEntry.requireToken
              : typeof prevExam.useToken === 'boolean'
                ? prevExam.useToken
                : typeof prevExam.use_token === 'boolean'
                  ? prevExam.use_token
                  : undefined;
      const rawNextMaxAttempts =
        patch.examEntry.maxAttempts ??
        patch.examEntry.max_attempts ??
        prevExam.maxAttempts ??
        prevExam.max_attempts;
      const nextMaxAttempts =
        rawNextMaxAttempts !== undefined && Number.isFinite(Number(rawNextMaxAttempts))
          ? Math.max(1, Math.floor(Number(rawNextMaxAttempts)))
          : undefined;
      const nextShowResult =
        typeof patch.examEntry.showResultToStudent === 'boolean'
          ? patch.examEntry.showResultToStudent
          : typeof patch.examEntry.show_result_to_student === 'boolean'
            ? patch.examEntry.show_result_to_student
            : typeof prevExam.showResultToStudent === 'boolean'
              ? prevExam.showResultToStudent
              : typeof prevExam.show_result_to_student === 'boolean'
                ? prevExam.show_result_to_student
                : undefined;
      const nextShowReview =
        typeof patch.examEntry.showReviewAfterSubmit === 'boolean'
          ? patch.examEntry.showReviewAfterSubmit
          : typeof patch.examEntry.show_review_after_submit === 'boolean'
            ? patch.examEntry.show_review_after_submit
            : typeof patch.examEntry.showExplanation === 'boolean'
              ? patch.examEntry.showExplanation
              : typeof patch.examEntry.show_explanation === 'boolean'
                ? patch.examEntry.show_explanation
                : typeof prevExam.showReviewAfterSubmit === 'boolean'
                  ? prevExam.showReviewAfterSubmit
                  : typeof prevExam.showExplanation === 'boolean'
                    ? prevExam.showExplanation
                    : undefined;
      const hasExplicitCategoryPatch =
        'examCategory' in patch.examEntry ||
        'exam_category' in patch.examEntry ||
        'category' in patch.examEntry;
      const nextExamCategory = hasExplicitCategoryPatch
        ? normalizeExamCategory(
            patch.examEntry.examCategory ??
              patch.examEntry.exam_category ??
              patch.examEntry.category
          )
        : normalizeExamCategory(
            prevExam.examCategory ?? prevExam.exam_category ?? prevExam.category
          );
      const nextCategoryRaw = hasExplicitCategoryPatch
        ? pickCleanString(
            patch.examEntry.category,
            patch.examEntry.examCategory,
            patch.examEntry.exam_category
          )
        : pickCleanString(prevExam.category, prevExam.examCategory, prevExam.exam_category);
      const hasExplicitTargetsPatch =
        'targetClasses' in patch.examEntry ||
        'target_classes' in patch.examEntry ||
        'targetClassIds' in patch.examEntry ||
        'target_class_ids' in patch.examEntry;
      const nextTargetClasses = hasExplicitTargetsPatch
        ? parseTargetClassesList(
            patch.examEntry.targetClasses ??
              patch.examEntry.target_classes ??
              patch.examEntry.targetClassIds ??
              patch.examEntry.target_class_ids
          )
        : parseTargetClassesList(prevExam.targetClasses ?? prevExam.target_classes);
      const nextTargetClassIds = hasExplicitTargetsPatch
        ? parseTargetClassesList(
            patch.examEntry.targetClassIds ??
              patch.examEntry.target_class_ids ??
              patch.examEntry.targetClasses ??
              patch.examEntry.target_classes
          )
        : parseTargetClassesList(prevExam.targetClassIds ?? prevExam.target_class_ids);
      const nextRemedialMode =
        'remedialTargetMode' in patch.examEntry
          ? patch.examEntry.remedialTargetMode
          : prevExam.remedialTargetMode;
      const nextRemedialSourceId =
        'remedialSourceExamId' in patch.examEntry
          ? patch.examEntry.remedialSourceExamId
          : prevExam.remedialSourceExamId;
      const nextAllowedStudentIds =
        'allowedStudentIds' in patch.examEntry
          ? patch.examEntry.allowedStudentIds
          : prevExam.allowedStudentIds;
      const nextCreatedByTeacherId =
        'createdByTeacherId' in patch.examEntry
          ? patch.examEntry.createdByTeacherId
          : prevExam.createdByTeacherId;
      const nextCreatedByName =
        'createdByName' in patch.examEntry
          ? patch.examEntry.createdByName
          : prevExam.createdByName;
      const rawNextLayoutMode =
        patch.examEntry.layoutMode ??
        patch.examEntry.layout_mode ??
        prevExam.layoutMode ??
        prevExam.layout_mode;
      const nextLayoutMode: ExamLayoutMode | undefined =
        rawNextLayoutMode === 'tka' || rawNextLayoutMode === 'standard'
          ? rawNextLayoutMode
          : undefined;
      nextExams[patch.examId] = {
        ...(nextTok ? { token: nextTok, examToken: nextTok } : {}),
        ...(nextUseToken !== undefined
          ? {
              useToken: nextUseToken,
              use_token: nextUseToken,
              requireToken: nextUseToken,
              tokenRequired: nextUseToken,
            }
          : {}),
        ...(nextMaxAttempts !== undefined
          ? { maxAttempts: nextMaxAttempts, max_attempts: nextMaxAttempts }
          : {}),
        ...(nextShowResult !== undefined
          ? { showResultToStudent: nextShowResult, show_result_to_student: nextShowResult }
          : {}),
        ...(nextShowReview !== undefined
          ? {
              showExplanation: nextShowReview,
              show_explanation: nextShowReview,
              showReviewAfterSubmit: nextShowReview,
              show_review_after_submit: nextShowReview,
            }
          : {}),
        ...(nextExamCategory
          ? {
              examCategory: nextExamCategory,
              exam_category: nextExamCategory,
              category: nextCategoryRaw ?? nextExamCategory,
            }
          : nextCategoryRaw
            ? { category: nextCategoryRaw }
            : {}),
        ...(nextTargetClasses.length > 0
          ? { targetClasses: nextTargetClasses, target_classes: nextTargetClasses }
          : {}),
        ...(nextTargetClassIds.length > 0
          ? { targetClassIds: nextTargetClassIds, target_class_ids: nextTargetClassIds }
          : {}),
        ...(nextRemedialMode ? { remedialTargetMode: nextRemedialMode } : {}),
        ...(nextRemedialSourceId ? { remedialSourceExamId: nextRemedialSourceId } : {}),
        ...(Array.isArray(nextAllowedStudentIds)
          ? { allowedStudentIds: nextAllowedStudentIds }
          : {}),
        ...(nextCreatedByTeacherId ? { createdByTeacherId: nextCreatedByTeacherId } : {}),
        ...(nextCreatedByName ? { createdByName: nextCreatedByName } : {}),
        ...(nextE ? { pin_masuk_ujian: nextE, pinMasukUjian: nextE } : {}),
        ...(nextP ? { pin_pengawas: nextP, pinPengawas: nextP } : {}),
        ...(nextX ? { pin_keluar_apk: nextX, pinKeluarApk: nextX } : {}),
        ...(nextProctoring !== undefined
          ? { enableAiProctoring: nextProctoring, enable_ai_proctoring: nextProctoring }
          : {}),
        ...(nextLayoutMode
          ? { layoutMode: nextLayoutMode, layout_mode: nextLayoutMode }
          : {}),
        updated_at: new Date().toISOString(),
      };
    }

    const nextEntryPin =
      patch.pin_masuk_ujian !== undefined
        ? patch.pin_masuk_ujian.trim() || DEFAULT_ENTRY_PIN
        : existing.pin_masuk_ujian || existing.pinMasukUjian;
    const nextProctorPin =
      patch.pin_pengawas !== undefined
        ? patch.pin_pengawas.trim() || DEFAULT_PROCTOR_PIN
        : existing.pin_pengawas || existing.pinPengawas;
    const nextExitPin =
      patch.pin_keluar_apk !== undefined
        ? patch.pin_keluar_apk.trim() || DEFAULT_EXIT_APK_PIN
        : existing.pin_keluar_apk || existing.pinKeluarApk;
    // Jika PIN Keluar APK Universal diperbarui, seragamkan pada seluruh entri ujian di config cloud
    if (patch.pin_keluar_apk !== undefined && nextExitPin) {
      for (const eid of Object.keys(nextExams)) {
        nextExams[eid] = {
          ...nextExams[eid],
          pin_keluar_apk: nextExitPin,
          pinKeluarApk: nextExitPin,
        };
      }
    }
    const nextRootToken =
      patch.examToken ?? patch.examEntry?.token ?? existing.examToken ?? existing.token;

    const nextCustomSubjects =
      patch.custom_subjects !== undefined
        ? collectUniqueSubjects(patch.custom_subjects)
        : existing.custom_subjects;

    const nextQuestionCategories =
      patch.question_categories_by_subject !== undefined
        ? sanitizeQuestionCategoriesMap(patch.question_categories_by_subject)
        : existing.question_categories_by_subject;

    const nextExamAdminConfig =
      patch.exam_admin_config !== undefined
        ? {
            ...(existing.exam_admin_config ?? {}),
            ...patch.exam_admin_config,
          }
        : existing.exam_admin_config;

    const nextConfig: CloudProtectorConfig = {
      ...(nextRootToken ? { examToken: nextRootToken, token: nextRootToken } : {}),
      ...(nextEntryPin ? { pin_masuk_ujian: nextEntryPin, pinMasukUjian: nextEntryPin } : {}),
      ...(nextProctorPin ? { pin_pengawas: nextProctorPin, pinPengawas: nextProctorPin } : {}),
      ...(nextExitPin ? { pin_keluar_apk: nextExitPin, pinKeluarApk: nextExitPin } : {}),
      ...(nextCustomSubjects !== undefined ? { custom_subjects: nextCustomSubjects } : {}),
      ...(nextQuestionCategories !== undefined
        ? { question_categories_by_subject: nextQuestionCategories }
        : {}),
      ...(nextExamAdminConfig !== undefined ? { exam_admin_config: nextExamAdminConfig } : {}),
      exams: nextExams,
      updated_at: new Date().toISOString(),
    };

    const row = mapAnnouncementToRow({
      id: ABSM_PROTECTOR_CLOUD_CONFIG_ID,
      title: ABSM_PROTECTOR_TITLE,
      content: JSON.stringify(nextConfig),
      targetClass: ABSM_PROTECTOR_TARGET_CLASS,
      priority: 'info',
      author: 'SYSTEM',
      createdAt: new Date().toISOString(),
    });

    await runWithColumnFallback(row, (clean) =>
      supabase.from('announcements').upsert(clean, { onConflict: 'id' })
    );
    cloudProtectorConfigCache = { value: nextConfig, fetchedAt: Date.now() };
    protectorSyncCache = null;
    return nextConfig;
  } catch {
    return null;
  }
}

function defaultSettings(): SchoolSettings {
  return {
    schoolName: "SMP 'Aisyiyah Boarding School Malang",
    appName: 'Syahill CBT',
    schoolLogoUrl:
      'https://res.cloudinary.com/h4bmtwx2/image/upload/v1795134316/Logo_AISYIYAH_BOARDING_SCHOOL_SMP_1.png',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    defaultKkm: 75,
    adminName: 'Nuh Hasibuan',
    adminNip: '',
    adminRoleLabel: 'Administrator',
    adminAvatarUrl: '',
    adminUsername: 'admin',
    adminPassword: 'admin123',
    cloudSyncEnabled: true,
    cloudWorkspaceId: 'SYAHILL-CLOUD',
    lastSyncedAt: new Date().toISOString(),
    isPremium: false,
    subscriptionPlan: 'free',
    defaultEntryPin: DEFAULT_ENTRY_PIN,
    defaultProctorPin: DEFAULT_PROCTOR_PIN,
    defaultExitApkPin: DEFAULT_EXIT_APK_PIN,
  };
}

export function isSupabasePermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = String(e.message ?? '').toLowerCase();
  return (
    e.code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security')
  );
}

function extractMissingColumn(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as { code?: string; message?: string; details?: string };
  const msg = `${String(e.message ?? '')} ${String(e.details ?? '')}`;
  if (e.code === 'PGRST204' || /Could not find the '([^']+)' column/i.test(msg)) {
    const match = msg.match(/Could not find the '([^']+)' column/i);
    if (match) return match[1];
  }
  if (e.code === '42703' || /column "([^"]+)"/i.test(msg)) {
    const match = msg.match(/column "([^"]+)"/i);
    if (match) return match[1];
  }
  const qualifiedMatch = msg.match(/column\s+[a-zA-Z0-9_]+\.([a-zA-Z0-9_]+)/i);
  if (qualifiedMatch) return qualifiedMatch[1];
  const unquotedMatch = msg.match(/column\s+([a-zA-Z0-9_]+)\s+of relation/i);
  if (unquotedMatch) return unquotedMatch[1];
  const bareMatch = msg.match(/column\s+([a-zA-Z0-9_]+)\s+does not exist/i);
  if (bareMatch) return bareMatch[1];
  return null;
}

function isInvalidUuidSyntaxError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = String(e.message ?? '').toLowerCase();
  return e.code === '22P02' || msg.includes('invalid input syntax for type uuid');
}

async function runWithColumnFallback<T>(
  payload: Record<string, unknown>,
  executor: (
    cleanPayload: Record<string, unknown>
  ) => PromiseLike<{ data: T | null; error: unknown }>
): Promise<T | null> {
  const working = { ...payload };
  for (let attempt = 0; attempt < 30; attempt++) {
    if (Object.keys(working).length === 0) {
      return null;
    }
    const { data, error } = await executor(working);
    if (!error) return data;
    const missingCol = extractMissingColumn(error);
    if (missingCol && missingCol in working) {
      delete working[missingCol];
      continue;
    }
    throw error;
  }
  throw new Error('Gagal menyimpan data ke Server Cloud.');
}

const RESULT_TABLE_CANDIDATES = ['results', 'exam_results', 'submissions'] as const;
let resolvedResultsTableCache: (typeof RESULT_TABLE_CANDIDATES)[number] = 'results';

async function broadcastExamResultLive(result: ExamResult): Promise<void> {
  await sendSharedBroadcast(EXAM_RESULTS_BROADCAST_CHANNEL, EXAM_RESULTS_BROADCAST_EVENT, result, {
    self: true,
  });
}

async function broadcastExamResultDeleted(payload: {
  resultId: string;
  examId?: string;
  studentId?: string;
}): Promise<void> {
  await sendSharedBroadcast(EXAM_RESULTS_BROADCAST_CHANNEL, EXAM_RESULTS_DELETE_EVENT, payload, {
    self: true,
  });
}

interface ExtraTimeBroadcastPayload {
  examId?: string;
  rawExamId?: string;
  studentId?: string;
  rawStudentId?: string;
  extraMinutes?: number;
  addedMinutes?: number;
  updatedAt?: string;
}

function subscribeExtraTimeBroadcast(
  listener: (payload: ExtraTimeBroadcastPayload) => void
): () => void {
  return subscribeSharedBroadcast<ExtraTimeBroadcastPayload>(
    EXAM_EXTRA_TIME_BROADCAST_CHANNEL,
    EXAM_EXTRA_TIME_BROADCAST_EVENT,
    (raw) => {
      if (!raw || typeof raw !== 'object') return;
      listener(raw);
    },
    { self: true }
  );
}

async function broadcastExamExtraTimeUpdate(payload: {
  examId: string;
  rawExamId?: string;
  studentId: string;
  rawStudentId?: string;
  extraMinutes: number;
  addedMinutes?: number;
  updatedAt: string;
}): Promise<void> {
  await sendSharedBroadcast(
    EXAM_EXTRA_TIME_BROADCAST_CHANNEL,
    EXAM_EXTRA_TIME_BROADCAST_EVENT,
    payload,
    { self: true }
  );
}

const resolvedStudentUuidCache = new Map<string, string>();
const resolvedExamUuidCache = new Map<string, string>();

export async function resolveCanonicalStudentUuid(
  studentId?: string | null,
  studentNisn?: string | null,
  studentName?: string | null
): Promise<string | null> {
  const cleanId = String(studentId ?? '').trim();
  const cleanNisn = String(studentNisn ?? '').trim();
  const strippedNisn = normalizeNisnStripLeadingZeros(cleanNisn);
  const cleanName = String(studentName ?? '').trim();

  if (cleanId === 'preview-admin') return null;

  const cacheKey = `${cleanId.toLowerCase()}|${cleanNisn}|${strippedNisn}|${cleanName.toLowerCase()}`;
  const cached = resolvedStudentUuidCache.get(cacheKey);
  if (cached) return cached;

  // If cleanId is already a valid UUID and we have no NISN to verify against, return directly
  if (cleanId && UUID_REGEX.test(cleanId) && !cleanNisn) {
    resolvedStudentUuidCache.set(cacheKey, cleanId);
    return cleanId;
  }

  try {
    // 1. Check direct id match in public.students when cleanId is a valid UUID
    if (cleanId && UUID_REGEX.test(cleanId)) {
      const { data: byIdRow } = await supabase
        .from('students')
        .select('id')
        .eq('id', cleanId)
        .maybeSingle();
      if (byIdRow && typeof (byIdRow as { id?: unknown }).id === 'string') {
        const foundUuid = String((byIdRow as { id: string }).id).trim();
        if (UUID_REGEX.test(foundUuid)) {
          resolvedStudentUuidCache.set(cacheKey, foundUuid);
          return foundUuid;
        }
      }
    }

    // 2. Match by NISN (exact or stripped leading zeros) in public.students
    if (cleanNisn) {
      const nisnCandidates = Array.from(
        new Set([cleanNisn, strippedNisn].filter((v) => v && v.length > 0))
      );
      if (nisnCandidates.length > 0) {
        const { data: nisnRows } = await supabase
          .from('students')
          .select('id, nisn')
          .in('nisn', nisnCandidates)
          .limit(5);
        if (Array.isArray(nisnRows) && nisnRows.length > 0) {
          const exactRow =
            nisnRows.find((r) => String((r as { nisn?: unknown }).nisn ?? '').trim() === cleanNisn) ??
            nisnRows[0];
          const foundUuid = String((exactRow as { id?: unknown }).id ?? '').trim();
          if (UUID_REGEX.test(foundUuid)) {
            resolvedStudentUuidCache.set(cacheKey, foundUuid);
            return foundUuid;
          }
        }
      }
    }

    // 3. Fallback: match by exact case-insensitive name if cleanId is not a UUID
    if (cleanName && (!cleanId || !UUID_REGEX.test(cleanId))) {
      const { data: nameRows } = await supabase
        .from('students')
        .select('id')
        .ilike('name', cleanName)
        .limit(2);
      if (Array.isArray(nameRows) && nameRows.length === 1) {
        const foundUuid = String((nameRows[0] as { id?: unknown }).id ?? '').trim();
        if (UUID_REGEX.test(foundUuid)) {
          resolvedStudentUuidCache.set(cacheKey, foundUuid);
          return foundUuid;
        }
      }
    }
  } catch {
    // Non-fatal: fall back to deterministic UUID below
  }

  if (cleanId) {
    const fallback = ensureUuid(cleanId);
    resolvedStudentUuidCache.set(cacheKey, fallback);
    return fallback;
  }
  return null;
}

export async function resolveCanonicalExamUuid(
  examId?: string | null,
  examTitle?: string | null
): Promise<string | null> {
  const cleanId = String(examId ?? '').trim();
  const cleanTitle = String(examTitle ?? '').trim();
  if (!cleanId && !cleanTitle) return null;

  const cacheKey = `${cleanId.toLowerCase()}|${cleanTitle.toLowerCase()}`;
  const cached = resolvedExamUuidCache.get(cacheKey);
  if (cached) return cached;

  if (cleanId && UUID_REGEX.test(cleanId)) {
    resolvedExamUuidCache.set(cacheKey, cleanId);
    return cleanId;
  }

  try {
    if (cleanTitle) {
      const { data: examRows } = await supabase
        .from('exams')
        .select('id')
        .eq('title', cleanTitle)
        .limit(2);
      if (Array.isArray(examRows) && examRows.length === 1) {
        const foundUuid = String((examRows[0] as { id?: unknown }).id ?? '').trim();
        if (UUID_REGEX.test(foundUuid)) {
          resolvedExamUuidCache.set(cacheKey, foundUuid);
          return foundUuid;
        }
      }
    }
  } catch {
    // Non-fatal
  }

  if (cleanId) {
    const fallback = ensureUuid(cleanId);
    resolvedExamUuidCache.set(cacheKey, fallback);
    return fallback;
  }
  return null;
}

async function persistExamResultRowToSupabase(resultObj: ExamResult): Promise<ExamResult> {
  const fullRow = mapResultToRow(resultObj);
  const coreRow: Record<string, unknown> = {
    id: fullRow.id,
    exam_id: fullRow.exam_id,
    exam_title: fullRow.exam_title,
    subject: fullRow.subject,
    student_id: fullRow.student_id,
    student_name: fullRow.student_name,
    student_nisn: fullRow.student_nisn,
    nisn: fullRow.nisn,
    class_name: fullRow.class_name,
    score: fullRow.score,
    correct_count: fullRow.correct_count,
    total_questions: fullRow.total_questions,
    passed: fullRow.passed,
    answers: fullRow.answers,
    duration_spent_seconds: fullRow.duration_spent_seconds,
    duration: fullRow.duration,
    submitted_at: fullRow.submitted_at,
  };
  const minimalRow: Record<string, unknown> = {
    id: fullRow.id,
    exam_id: fullRow.exam_id,
    student_id: fullRow.student_id,
    student_name: fullRow.student_name,
    student_nisn: fullRow.student_nisn,
    class_name: fullRow.class_name,
    score: fullRow.score,
    answers: fullRow.answers,
    submitted_at: fullRow.submitted_at,
  };

  const tablesToTry: Array<(typeof RESULT_TABLE_CANDIDATES)[number]> = [
    resolvedResultsTableCache,
    ...RESULT_TABLE_CANDIDATES.filter((t) => t !== resolvedResultsTableCache),
  ];

  let lastError: unknown = null;

  for (const tableName of tablesToTry) {
    const tryUpsertOrInsert = async (rowPayload: Record<string, unknown>) => {
      try {
        return await runWithColumnFallback(rowPayload, (clean) =>
          supabase.from(tableName).upsert(clean, { onConflict: 'id' }).select().maybeSingle()
        );
      } catch (err) {
        if (isInvalidUuidSyntaxError(err) && rowPayload.student_id) {
          const uuidSafePayload = {
            ...rowPayload,
            student_id: ensureUuid(String(rowPayload.student_id)),
          };
          return await runWithColumnFallback(uuidSafePayload, (clean) =>
            supabase.from(tableName).upsert(clean, { onConflict: 'id' }).select().maybeSingle()
          );
        }
        if (isMissingTableError(err)) {
          throw err;
        }
        // Fallback: try direct insert / update in case upsert conflict target differs
        const updated = await runWithColumnFallback(rowPayload, (clean) =>
          supabase.from(tableName).update(clean).eq('id', String(rowPayload.id)).select().maybeSingle()
        ).catch(() => null);
        if (updated) return updated;
        return await runWithColumnFallback(rowPayload, (clean) =>
          supabase.from(tableName).insert(clean).select().maybeSingle()
        );
      }
    };

    try {
      const data = await tryUpsertOrInsert(fullRow);
      resolvedResultsTableCache = tableName;
      const mapped = mapRowToResult((data ?? fullRow) as Record<string, unknown>) ?? resultObj;
      return finalizeMappedResult(mapped, resultObj);
    } catch (errFull) {
      if (isMissingTableError(errFull)) {
        lastError = errFull;
        continue;
      }
      lastError = errFull;
      try {
        const data = await tryUpsertOrInsert(coreRow);
        resolvedResultsTableCache = tableName;
        const mapped = mapRowToResult((data ?? coreRow) as Record<string, unknown>) ?? resultObj;
        return finalizeMappedResult(mapped, resultObj);
      } catch (errCore) {
        lastError = errCore;
        try {
          const data = await tryUpsertOrInsert(minimalRow);
          resolvedResultsTableCache = tableName;
          const mapped =
            mapRowToResult((data ?? minimalRow) as Record<string, unknown>) ?? resultObj;
          return finalizeMappedResult(mapped, resultObj);
        } catch (errMin) {
          lastError = errMin;
        }
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(
        String((lastError as { message?: string } | null)?.message || 'Gagal menyimpan hasil ujian ke Server Cloud.')
      );
}

function finalizeMappedResult(mapped: ExamResult, fallback: ExamResult): ExamResult {
  return {
    ...fallback,
    ...mapped,
    examTitle: mapped.examTitle || fallback.examTitle,
    subject: mapped.subject || fallback.subject,
    studentId: mapped.studentId || fallback.studentId,
    studentName: mapped.studentName || fallback.studentName,
    studentNisn: mapped.studentNisn || fallback.studentNisn,
    className: mapped.className || fallback.className,
    tabSwitches: Number(mapped.tabSwitches || fallback.tabSwitches || 0),
    violations: Number(mapped.violations || fallback.violations || 0),
    violationLogs:
      mapped.violationLogs && mapped.violationLogs.length > 0
        ? mapped.violationLogs
        : fallback.violationLogs,
    correctCount: mapped.totalQuestions > 0 ? mapped.correctCount : fallback.correctCount,
    totalQuestions: mapped.totalQuestions > 0 ? mapped.totalQuestions : fallback.totalQuestions,
    durationSpentSeconds:
      mapped.durationSpentSeconds > 0
        ? mapped.durationSpentSeconds
        : fallback.durationSpentSeconds,
  };
}

/* -------------------- Row <-> Domain Mappers -------------------- */

function mapRowToClass(row: Record<string, unknown>): SchoolClass {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    grade: String(row.grade ?? ''),
    homeroomTeacher: String(row.homeroom_teacher ?? row.homeroomTeacher ?? ''),
    academicYear: String(row.academic_year ?? row.academicYear ?? '2026/2027'),
  };
}

function mapClassToRow(c: Partial<SchoolClass> & { id?: string }): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (c.id !== undefined) row.id = c.id;
  if (c.name !== undefined) row.name = c.name;
  if (c.grade !== undefined) row.grade = c.grade;
  if (c.homeroomTeacher !== undefined) row.homeroom_teacher = c.homeroomTeacher;
  if (c.academicYear !== undefined) row.academic_year = c.academicYear;
  return row;
}

function mapRowToStudent(row: Record<string, unknown>): Student {
  const rawUsername =
    row.username !== undefined && row.username !== null ? String(row.username).trim() : '';
  const rawPhotoUrl =
    row.photo_url !== undefined && row.photo_url !== null
      ? String(row.photo_url).trim()
      : row.photoUrl !== undefined && row.photoUrl !== null
        ? String(row.photoUrl).trim()
        : '';
  return {
    id: String(row.id),
    nisn: String(row.nisn ?? ''),
    name: String(row.name ?? ''),
    classId: String(row.class_id ?? row.classId ?? ''),
    className: String(row.class_name ?? row.className ?? ''),
    username: rawUsername,
    password: String(row.password ?? DEFAULT_STUDENT_PASSWORD),
    photoUrl: rawPhotoUrl || undefined,
    status: row.status === 'suspended' ? 'suspended' : 'active',
  };
}

function hydrateSupabaseStudents(
  rows: Array<Record<string, unknown>>,
  classes: SchoolClass[]
): Student[] {
  const classById = new Map(classes.map((c) => [c.id, c]));
  const classByName = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c]));
  const overrides = readLocalStudentMetaOverrides();
  const explicitUsernames = new Map<string, string>();

  const mapped = rows.map((row) => {
    const base = mapRowToStudent(row);
    const cleanNisn = normalizeNisn(base.nisn);
    const override = overrides[base.id] ?? (cleanNisn ? overrides[`nisn:${cleanNisn}`] : undefined);

    const hasDbUsername =
      row.username !== undefined && row.username !== null && String(row.username).trim() !== '';
    const hasDbStatus = row.status !== undefined && row.status !== null && String(row.status).trim() !== '';
    const hasDbPhoto =
      (row.photo_url !== undefined && row.photo_url !== null && String(row.photo_url).trim() !== '') ||
      (row.photoUrl !== undefined && row.photoUrl !== null && String(row.photoUrl).trim() !== '');

    const resolvedUsername = hasDbUsername
      ? String(row.username).trim().toLowerCase()
      : override?.username?.trim().toLowerCase() || '';

    if (resolvedUsername) {
      explicitUsernames.set(base.id, resolvedUsername);
    }

    const candidateClassId = base.classId || override?.classId || '';
    const candidateClassName = base.className || override?.className || '';
    const matchedById = candidateClassId ? classById.get(candidateClassId) : undefined;
    const matchedByName = candidateClassName
      ? classByName.get(candidateClassName.trim().toLowerCase())
      : undefined;
    const resolvedClass = matchedById ?? matchedByName;

    return {
      ...base,
      classId: resolvedClass ? resolvedClass.id : candidateClassId,
      className: resolvedClass ? resolvedClass.name : candidateClassName,
      username: resolvedUsername,
      photoUrl: hasDbPhoto ? base.photoUrl : (override?.photoUrl || base.photoUrl),
      status: hasDbStatus ? base.status : (override?.status ?? base.status),
    };
  });

  return assignUniqueStudentUsernames(mapped, {
    explicitUsernames,
    regenerateAll: true,
  });
}

function mapStudentToRow(s: Partial<Student> & { id?: string }): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (s.id !== undefined) row.id = s.id;
  if (s.nisn !== undefined) row.nisn = s.nisn;
  if (s.name !== undefined) row.name = s.name;
  if (s.classId !== undefined) row.class_id = s.classId;
  if (s.className !== undefined) row.class_name = s.className;
  if (s.username !== undefined) row.username = s.username;
  if (s.password !== undefined) row.password = s.password;
  if (s.photoUrl !== undefined) row.photo_url = s.photoUrl;
  if (s.status !== undefined) row.status = s.status;
  return row;
}

function mapRowToTeacher(row: Record<string, unknown>): Teacher {
  const rawClasses = parseJsonField<unknown>(row.class_names ?? row.classNames, []);
  let classNames = Array.isArray(rawClasses)
    ? rawClasses.map((x) => String(x ?? '').trim()).filter(Boolean)
    : typeof rawClasses === 'string' && rawClasses.trim()
      ? rawClasses
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
  if (classNames.length === 0 && typeof row.classes === 'string') {
    const rawStr = row.classes.trim();
    const lowerStr = rawStr.toLowerCase();
    if (
      rawStr &&
      lowerStr !== '-' &&
      !lowerStr.includes('semua kelas') &&
      !lowerStr.includes('belum diatur') &&
      !lowerStr.includes('akses penuh')
    ) {
      classNames = rawStr
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
    }
  }
  const rawPhoto =
    row.photo_url !== undefined && row.photo_url !== null
      ? String(row.photo_url).trim()
      : row.photoUrl !== undefined && row.photoUrl !== null
        ? String(row.photoUrl).trim()
        : '';
  const resolvedName = String(row.full_name ?? row.name ?? row.nama ?? '').trim();
  const resolvedSubject = String(
    row.subject || row.subject_or_role || row.role_label || ''
  ).trim();
  const rawStatus = String(row.status ?? '').trim().toLowerCase();
  const resolvedStatus: 'active' | 'suspended' =
    rawStatus === 'suspended' || rawStatus === 'nonaktif' || rawStatus === 'inactive'
      ? 'suspended'
      : 'active';

  return {
    id: String(row.id),
    nip: String(row.nip ?? ''),
    name: resolvedName,
    email: String(row.email ?? ''),
    username: String(row.username ?? '').trim().toLowerCase(),
    password: String(row.password ?? DEFAULT_TEACHER_PASSWORD),
    subject: migrateLegacySubjectListString(resolvedSubject),
    classNames,
    photoUrl: rawPhoto || undefined,
    status: resolvedStatus,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
  };
}

function resolveTeacherFullName(
  candidate: Partial<Teacher> & { id?: string },
  fallbackTeacher?: Partial<Teacher> | null
): string {
  const direct = String(candidate.name ?? '').trim();
  if (direct) return direct;
  const fromFallback = String(fallbackTeacher?.name ?? '').trim();
  if (fromFallback) return fromFallback;

  const targetId = String(candidate.id ?? fallbackTeacher?.id ?? '').trim();
  const targetUser = String(candidate.username ?? fallbackTeacher?.username ?? '')
    .trim()
    .toLowerCase();
  const targetEmail = String(candidate.email ?? fallbackTeacher?.email ?? '')
    .trim()
    .toLowerCase();

  const localMatch = readLocalTeachers().find(
    (t) =>
      (targetId && t.id === targetId) ||
      (targetUser && t.username?.trim().toLowerCase() === targetUser) ||
      (targetEmail && t.email?.trim().toLowerCase() === targetEmail)
  );
  if (localMatch?.name?.trim()) return localMatch.name.trim();

  const seedMatch = ABSM_TEACHERS_SEED.find(
    (s) =>
      (targetId && s.id === targetId) ||
      (targetUser && s.username.trim().toLowerCase() === targetUser) ||
      (targetEmail && s.email.trim().toLowerCase() === targetEmail)
  );
  if (seedMatch?.name?.trim()) return seedMatch.name.trim();

  return '';
}

function mapTeacherToRow(
  t: Partial<Teacher> & { id?: string },
  fallbackTeacher?: Partial<Teacher> | null
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (t.id !== undefined) row.id = t.id;
  if (t.nip !== undefined) row.nip = t.nip;
  const resolvedName = resolveTeacherFullName(t, fallbackTeacher);
  if (resolvedName) {
    row.full_name = resolvedName;
    row.name = resolvedName;
  }
  if (t.email !== undefined) row.email = t.email;
  if (t.username !== undefined) row.username = t.username;
  if (t.password !== undefined) row.password = t.password;
  if (t.subject !== undefined) {
    row.subject = t.subject;
    row.subject_or_role = t.subject;
    const isSuper = isSuperAdminTeacher({
      subject: t.subject,
      username: t.username ?? fallbackTeacher?.username ?? '',
      email: t.email ?? fallbackTeacher?.email ?? '',
    });
    row.role = isSuper ? 'super_admin' : 'teacher';
    row.role_label = isSuper ? 'Super Admin' : 'Guru Pengampu';
  }
  if (t.classNames !== undefined) row.class_names = t.classNames;
  if (t.photoUrl !== undefined) row.photo_url = t.photoUrl ?? '';
  if (t.status !== undefined) row.status = t.status === 'suspended' ? 'Nonaktif' : 'Aktif';
  if (t.createdAt !== undefined) row.created_at = t.createdAt;
  return row;
}

function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

const LOCAL_QUESTIONS_MIRROR_KEY = 'cbt_local_questions_mirror_v1';
const LOCAL_EXAMS_MIRROR_KEY = 'cbt_local_exams_mirror_v1';

export function readLocalQuestionsMirror(): Record<string, Question> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_QUESTIONS_MIRROR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Question>) : {};
  } catch {
    return {};
  }
}

export function saveLocalQuestionMirror(question: Question, legacyId?: string): void {
  if (typeof window === 'undefined' || !question.id) return;
  try {
    const current = readLocalQuestionsMirror();
    current[question.id] = question;
    if (legacyId && legacyId !== question.id) {
      current[legacyId] = question;
    }
    window.localStorage.setItem(LOCAL_QUESTIONS_MIRROR_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveLocalQuestionsMirrorBatch(questions: Question[]): void {
  if (typeof window === 'undefined' || questions.length === 0) return;
  try {
    const current = readLocalQuestionsMirror();
    for (const q of questions) {
      if (q && q.id) {
        current[q.id] = q;
      }
    }
    window.localStorage.setItem(LOCAL_QUESTIONS_MIRROR_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeLocalQuestionsMirror(ids: string[]): void {
  if (typeof window === 'undefined' || ids.length === 0) return;
  try {
    const current = readLocalQuestionsMirror();
    for (const id of ids) {
      delete current[id];
      delete current[ensureUuid(id)];
    }
    window.localStorage.setItem(LOCAL_QUESTIONS_MIRROR_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

export function readLocalExamsMirror(): Record<string, Partial<Exam>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_EXAMS_MIRROR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Partial<Exam>>) : {};
  } catch {
    return {};
  }
}

export function saveLocalExamMirror(examId: string, patch: Partial<Exam>): void {
  if (typeof window === 'undefined' || !examId) return;
  try {
    const current = readLocalExamsMirror();
    const { questions: _ignoredQuestions, ...serializablePatch } = patch;
    void _ignoredQuestions;
    current[examId] = {
      ...(current[examId] ?? {}),
      ...serializablePatch,
    };
    window.localStorage.setItem(LOCAL_EXAMS_MIRROR_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

export function removeLocalExamMirror(examId: string): void {
  if (typeof window === 'undefined' || !examId) return;
  try {
    const current = readLocalExamsMirror();
    delete current[examId];
    delete current[ensureUuid(examId)];
    window.localStorage.setItem(LOCAL_EXAMS_MIRROR_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

function mapRowToQuestion(row: Record<string, unknown>): Question {
  const rawOptionsData = parseJsonField<unknown>(row.options_data ?? row.options, []);
  let options: string[] = [];
  let optionImages: string[] | undefined;
  let matchingPairs: MatchingPair[] | undefined;
  let clozeBlanks: ClozeBlank[] | undefined;
  let dragDropItems: DragDropTextConfig | undefined;
  let numericalConfig: NumericalConfig | undefined;
  let isRtl: boolean | undefined;
  let optionsDataSubject = '';
  let optionsDataCategory: string | null | undefined;
  let optionsDataCreatedByTeacherId: string | undefined;
  let optionsDataCreatedByName: string | undefined;
  let optionsDataStimulus: string | null | undefined;
  let optionsDataImageUrl: string | null | undefined;
  let optionsDataExplanation: string | null | undefined;
  let optionsDataDifficulty: DifficultyLevel | undefined;
  let optionsDataWeight: number | undefined;
  let optionsDataTopic: string | undefined;
  let optionsDataType: QuestionType | undefined;
  let optionsDataPrompt: string | undefined;
  let optionsDataCorrectAnswer: number | number[] | string | undefined;
  let optionsDataExamId: string | null | undefined;

  if (Array.isArray(rawOptionsData)) {
    options = rawOptionsData.map((x) => String(x ?? ''));
  } else if (rawOptionsData && typeof rawOptionsData === 'object') {
    const obj = rawOptionsData as Record<string, unknown>;
    if (Array.isArray(obj.options)) {
      options = obj.options.map((x) => String(x ?? ''));
    }
    if (Array.isArray(obj.optionImages)) {
      optionImages = obj.optionImages.map((x) => String(x ?? ''));
    }
    if (Array.isArray(obj.matchingPairs)) {
      matchingPairs = obj.matchingPairs as MatchingPair[];
    }
    if (Array.isArray(obj.clozeBlanks)) {
      clozeBlanks = obj.clozeBlanks as ClozeBlank[];
    }
    if (obj.dragDropItems && typeof obj.dragDropItems === 'object') {
      dragDropItems = obj.dragDropItems as DragDropTextConfig;
    }
    if (obj.numericalConfig && typeof obj.numericalConfig === 'object') {
      numericalConfig = obj.numericalConfig as NumericalConfig;
    }
    if (typeof obj.isRtl === 'boolean') {
      isRtl = obj.isRtl;
    }
    if (typeof obj.subject === 'string' && obj.subject.trim()) {
      optionsDataSubject = obj.subject.trim();
    }
    if ('category' in obj) {
      const cleanCat = cleanQuestionCategoryName(
        typeof obj.category === 'string' ? obj.category : ''
      );
      optionsDataCategory = cleanCat && !isDefaultQuestionCategory(cleanCat) ? cleanCat : null;
    }
    if (typeof obj.createdByTeacherId === 'string' && obj.createdByTeacherId.trim()) {
      optionsDataCreatedByTeacherId = obj.createdByTeacherId.trim();
    }
    if (typeof obj.createdByName === 'string' && obj.createdByName.trim()) {
      optionsDataCreatedByName = obj.createdByName.trim();
    }
    if ('stimulus' in obj) {
      optionsDataStimulus =
        obj.stimulus === null || obj.stimulus === ''
          ? null
          : typeof obj.stimulus === 'string'
            ? obj.stimulus
            : undefined;
    }
    if ('imageUrl' in obj) {
      optionsDataImageUrl =
        obj.imageUrl === null || obj.imageUrl === ''
          ? null
          : typeof obj.imageUrl === 'string' && obj.imageUrl.trim()
            ? obj.imageUrl.trim()
            : null;
    }
    if ('explanation' in obj) {
      optionsDataExplanation =
        obj.explanation === null || obj.explanation === ''
          ? null
          : typeof obj.explanation === 'string'
            ? obj.explanation
            : undefined;
    }
    if (typeof obj.difficulty === 'string' && obj.difficulty.trim()) {
      optionsDataDifficulty = obj.difficulty.trim() as DifficultyLevel;
    }
    if (obj.weight !== undefined && obj.weight !== null && Number.isFinite(Number(obj.weight))) {
      optionsDataWeight = Number(obj.weight);
    }
    if (typeof obj.topic === 'string') {
      optionsDataTopic = obj.topic;
    }
    if (typeof obj.type === 'string' && obj.type.trim()) {
      optionsDataType = obj.type.trim() as QuestionType;
    }
    if (typeof obj.prompt === 'string') {
      optionsDataPrompt = obj.prompt;
    }
    if (obj.correctAnswer !== undefined && obj.correctAnswer !== null) {
      optionsDataCorrectAnswer = obj.correctAnswer as number | number[] | string;
    }
    if ('examId' in obj) {
      optionsDataExamId =
        obj.examId === null || obj.examId === ''
          ? null
          : typeof obj.examId === 'string' && obj.examId.trim()
            ? obj.examId.trim()
            : undefined;
    }
  }

  const qType = String(row.type ?? optionsDataType ?? 'multiple_choice') as QuestionType;
  let correctAnswer: number | number[] | string = '';
  const rawCorrect = row.correct_answer ?? row.correctAnswer ?? optionsDataCorrectAnswer;
  if (typeof rawCorrect === 'number' || Array.isArray(rawCorrect)) {
    correctAnswer = rawCorrect as number | number[];
  } else if (typeof rawCorrect === 'string') {
    const trimmed = rawCorrect.trim();
    if (
      (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
      (qType === 'multiple_choice' && /^\d+$/.test(trimmed))
    ) {
      try {
        correctAnswer = JSON.parse(trimmed) as number | number[];
      } catch {
        correctAnswer = rawCorrect;
      }
    } else {
      correctAnswer = rawCorrect;
    }
  } else if (rawCorrect !== null && rawCorrect !== undefined) {
    correctAnswer = rawCorrect as number | number[] | string;
  }

  const rawRowSubject =
    row.subject !== undefined && row.subject !== null ? String(row.subject).trim() : '';
  const resolvedSubject =
    (rawRowSubject && rawRowSubject.toLowerCase() !== 'umum' ? rawRowSubject : '') ||
    optionsDataSubject ||
    rawRowSubject ||
    'Umum';

  const rowHasStimulusCol = 'stimulus' in row;
  const resolvedStimulus = rowHasStimulusCol
    ? row.stimulus
      ? String(row.stimulus)
      : undefined
    : optionsDataStimulus
      ? optionsDataStimulus
      : undefined;

  const rowHasImageCol = 'image_url' in row || 'imageUrl' in row;
  const resolvedImageUrl = rowHasImageCol
    ? row.image_url && String(row.image_url).trim()
      ? String(row.image_url).trim()
      : row.imageUrl && String(row.imageUrl).trim()
        ? String(row.imageUrl).trim()
        : undefined
    : optionsDataImageUrl
      ? optionsDataImageUrl
      : undefined;

  const rowHasExplanationCol = 'explanation' in row;
  const resolvedExplanation = rowHasExplanationCol
    ? row.explanation
      ? String(row.explanation)
      : undefined
    : optionsDataExplanation
      ? optionsDataExplanation
      : undefined;

  const rowPromptRaw = row.question_text ?? row.prompt ?? row.question ?? row.questionText;
  const resolvedPrompt =
    rowPromptRaw !== undefined && rowPromptRaw !== null && String(rowPromptRaw).trim() !== ''
      ? String(rowPromptRaw)
      : optionsDataPrompt !== undefined
        ? optionsDataPrompt
        : rowPromptRaw !== undefined && rowPromptRaw !== null
          ? String(rowPromptRaw)
          : '';

  const rawRowCategory =
    row.category !== undefined && row.category !== null
      ? cleanQuestionCategoryName(String(row.category))
      : '';
  const resolvedCategoryRaw =
    (rawRowCategory && !isDefaultQuestionCategory(rawRowCategory) ? rawRowCategory : '') ||
    (optionsDataCategory && !isDefaultQuestionCategory(optionsDataCategory)
      ? optionsDataCategory
      : '');

  return {
    id: String(row.id),
    subject: migrateLegacySubjectName(resolvedSubject),
    category: resolvedCategoryRaw || undefined,
    topic: String(row.topic ?? optionsDataTopic ?? ''),
    difficulty:
      (String(row.difficulty ?? optionsDataDifficulty ?? 'sedang') as DifficultyLevel) || 'sedang',
    type: qType,
    stimulus: resolvedStimulus,
    prompt: resolvedPrompt,
    imageUrl: resolvedImageUrl,
    options,
    optionImages,
    correctAnswer,
    matchingPairs,
    clozeBlanks,
    dragDropItems,
    numericalConfig,
    weight: Number(row.points ?? row.weight ?? optionsDataWeight ?? 10),
    explanation: resolvedExplanation,
    isRtl,
    examId: row.exam_id ? String(row.exam_id) : optionsDataExamId ?? undefined,
    inBank: row.in_bank !== undefined ? Boolean(row.in_bank) : true,
    createdByTeacherId:
      (typeof row.created_by_teacher_id === 'string' && row.created_by_teacher_id.trim()) ||
      (typeof row.createdByTeacherId === 'string' && row.createdByTeacherId.trim()) ||
      optionsDataCreatedByTeacherId ||
      undefined,
    createdByName:
      (typeof row.created_by_name === 'string' && row.created_by_name.trim()) ||
      (typeof row.createdByName === 'string' && row.createdByName.trim()) ||
      optionsDataCreatedByName ||
      undefined,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
  };
}

function buildOptionsData(
  q: Partial<Question> & Record<string, unknown>,
  extra?: { examId?: string | null }
): Record<string, unknown> {
  const cleanSubject =
    q.subject !== undefined && q.subject !== null ? String(q.subject).trim() : '';
  const cleanCreatedByTeacherId =
    typeof q.createdByTeacherId === 'string' ? q.createdByTeacherId.trim() : '';
  const cleanCreatedByName =
    typeof q.createdByName === 'string' ? q.createdByName.trim() : '';
  const cleanImageUrl =
    'imageUrl' in q
      ? q.imageUrl && String(q.imageUrl).trim()
        ? String(q.imageUrl).trim()
        : null
      : undefined;
  const cleanStimulus =
    'stimulus' in q
      ? q.stimulus && String(q.stimulus).trim()
        ? String(q.stimulus)
        : null
      : undefined;
  const cleanExplanation =
    'explanation' in q
      ? q.explanation && String(q.explanation).trim()
        ? String(q.explanation)
        : null
      : undefined;
  const cleanPrompt = extractQuestionText(q);
  const resolvedExamId =
    extra && 'examId' in extra
      ? extra.examId ?? null
      : 'examId' in q
        ? q.examId ?? null
        : undefined;

  const cleanCategory =
    'category' in q
      ? (() => {
          const c = cleanQuestionCategoryName(typeof q.category === 'string' ? q.category : '');
          return c && !isDefaultQuestionCategory(c) ? c : null;
        })()
      : undefined;

  return {
    options: q.options ?? [],
    ...(q.optionImages ? { optionImages: q.optionImages } : {}),
    ...(q.matchingPairs ? { matchingPairs: q.matchingPairs } : {}),
    ...(q.clozeBlanks ? { clozeBlanks: q.clozeBlanks } : {}),
    ...(q.dragDropItems ? { dragDropItems: q.dragDropItems } : {}),
    ...(q.numericalConfig ? { numericalConfig: q.numericalConfig } : {}),
    ...(q.isRtl !== undefined ? { isRtl: q.isRtl } : {}),
    ...(cleanSubject ? { subject: cleanSubject } : {}),
    ...(cleanCategory !== undefined ? { category: cleanCategory } : {}),
    ...(cleanCreatedByTeacherId ? { createdByTeacherId: cleanCreatedByTeacherId } : {}),
    ...(cleanCreatedByName ? { createdByName: cleanCreatedByName } : {}),
    ...(cleanStimulus !== undefined ? { stimulus: cleanStimulus } : {}),
    ...(cleanImageUrl !== undefined ? { imageUrl: cleanImageUrl } : {}),
    ...(cleanExplanation !== undefined ? { explanation: cleanExplanation } : {}),
    ...(q.difficulty !== undefined ? { difficulty: q.difficulty } : {}),
    ...(q.weight !== undefined ? { weight: Number(q.weight) } : {}),
    ...(q.topic !== undefined ? { topic: q.topic } : {}),
    ...(q.type !== undefined ? { type: q.type } : {}),
    ...(cleanPrompt ? { prompt: cleanPrompt } : {}),
    ...(q.correctAnswer !== undefined ? { correctAnswer: q.correctAnswer } : {}),
    ...(resolvedExamId !== undefined ? { examId: resolvedExamId } : {}),
  };
}

function extractQuestionText(q: Partial<Question> & Record<string, unknown>): string {
  const raw = q.prompt ?? q.question_text ?? q.questionText ?? q.question ?? q.text ?? '';
  return raw === null || raw === undefined ? '' : String(raw);
}

function mapQuestionToRow(
  q: Partial<Question> & { id?: string } & Record<string, unknown>,
  options?: { examId?: string | null; inBank?: boolean; isCreate?: boolean }
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  const isCreate = Boolean(options?.isCreate);

  if (q.id !== undefined) row.id = q.id;
  if (options && 'examId' in options) {
    row.exam_id = options.examId ?? null;
  } else if ('examId' in q) {
    row.exam_id = q.examId ?? null;
  }

  if (options && options.inBank !== undefined) {
    row.in_bank = options.inBank;
  } else if (q.inBank !== undefined) {
    row.in_bank = q.inBank;
  } else if (isCreate) {
    row.in_bank = true;
  }

  const cleanSubject =
    q.subject !== undefined && q.subject !== null ? String(q.subject).trim() : undefined;
  if (cleanSubject !== undefined || isCreate) {
    row.subject = cleanSubject || 'Umum';
  }
  if ('category' in q || isCreate) {
    const cleanCat = cleanQuestionCategoryName(typeof q.category === 'string' ? q.category : '');
    row.category = cleanCat && !isDefaultQuestionCategory(cleanCat) ? cleanCat : null;
  }
  if (q.topic !== undefined || isCreate) row.topic = q.topic ?? '';
  if (q.difficulty !== undefined || isCreate) row.difficulty = q.difficulty ?? 'sedang';
  if (q.type !== undefined || isCreate) row.type = q.type ?? 'multiple_choice';
  if ('stimulus' in q || isCreate) row.stimulus = q.stimulus ?? null;

  if (
    isCreate ||
    q.prompt !== undefined ||
    'question_text' in q ||
    'questionText' in q ||
    'question' in q ||
    'text' in q
  ) {
    const safeQuestionText = extractQuestionText(q);
    row.question_text = safeQuestionText;
    row.prompt = safeQuestionText;
  }

  if ('imageUrl' in q || isCreate) {
    const trimmedImg = q.imageUrl !== undefined && q.imageUrl !== null ? String(q.imageUrl).trim() : '';
    row.image_url = trimmedImg ? trimmedImg : null;
  }

  if (
    isCreate ||
    q.options !== undefined ||
    q.optionImages !== undefined ||
    q.matchingPairs !== undefined ||
    q.clozeBlanks !== undefined ||
    q.dragDropItems !== undefined ||
    q.numericalConfig !== undefined ||
    q.isRtl !== undefined ||
    'category' in q ||
    q.createdByTeacherId !== undefined ||
    q.createdByName !== undefined ||
    'stimulus' in q ||
    'imageUrl' in q ||
    'explanation' in q ||
    q.difficulty !== undefined ||
    q.weight !== undefined ||
    q.topic !== undefined ||
    q.type !== undefined ||
    q.prompt !== undefined ||
    q.correctAnswer !== undefined
  ) {
    row.options_data = buildOptionsData(q, options);
  }

  if (q.correctAnswer !== undefined || isCreate) {
    row.correct_answer = q.correctAnswer ?? '';
  }

  if (q.weight !== undefined || isCreate) {
    const pts = Number(q.weight ?? 10);
    row.points = pts;
    row.weight = pts;
  }

  if ('explanation' in q || isCreate) row.explanation = q.explanation ?? null;
  if (q.createdAt !== undefined) row.created_at = q.createdAt;
  return row;
}

function mapRowToExam(
  row: Record<string, unknown>,
  questionRows: Array<Record<string, unknown>>,
  cloudExamConfig?: CloudExamProtectorEntry | null
): Exam {
  const examId = String(row.id);
  const rawQids = parseJsonField<unknown[]>(row.question_ids ?? row.questionIds, []);
  const explicitIds = Array.isArray(rawQids) ? rawQids.map(String) : [];

  const linkedByExamId = questionRows
    .filter((qr) => qr.exam_id !== null && qr.exam_id !== undefined && String(qr.exam_id) === examId)
    .map((qr) => String(qr.id));

  const existingQuestionSet = new Set(questionRows.map((qr) => String(qr.id)));
  const mergedIds = Array.from(
    new Set([
      ...explicitIds.filter((id) => existingQuestionSet.size === 0 || existingQuestionSet.has(id)),
      ...linkedByExamId,
    ])
  );

  const dbTargetClasses = parseTargetClassesList(row.target_classes ?? row.targetClasses);
  const dbTargetClassIds = parseTargetClassesList(row.target_class_ids ?? row.targetClassIds);
  const dbClassesFallback = parseTargetClassesList(row.classes);
  const cloudTargetClasses = parseTargetClassesList(
    cloudExamConfig?.targetClasses ?? cloudExamConfig?.target_classes
  );
  const cloudTargetClassIds = parseTargetClassesList(
    cloudExamConfig?.targetClassIds ?? cloudExamConfig?.target_class_ids
  );

  const localProctorFlags = readLocalAiProctorMap();
  const cloudProctorFlag =
    typeof cloudExamConfig?.enableAiProctoring === 'boolean'
      ? cloudExamConfig.enableAiProctoring
      : typeof cloudExamConfig?.enable_ai_proctoring === 'boolean'
        ? cloudExamConfig.enable_ai_proctoring
        : undefined;
  const hasVideoLiveCol =
    row.video_live_enabled !== undefined && row.video_live_enabled !== null;
  const hasDbProctorCol =
    (row.enable_ai_proctoring !== undefined && row.enable_ai_proctoring !== null) ||
    (row.enableAiProctoring !== undefined && row.enableAiProctoring !== null);
  const enableAiProctoring = hasVideoLiveCol
    ? Boolean(row.video_live_enabled)
    : hasDbProctorCol
      ? Boolean(row.enable_ai_proctoring ?? row.enableAiProctoring)
      : cloudProctorFlag !== undefined
        ? cloudProctorFlag
        : Boolean(localProctorFlags[examId] ?? false);

  const securityMeta = parseJsonField<Record<string, unknown>>(
    row.security_meta ?? row.securityMeta,
    {}
  );
  const localPins = readLocalExamSecurityMap()[examId];

  const dbEntryPin = String(
    row.entry_pin ??
      row.pin_masuk_ujian ??
      row.entryPin ??
      securityMeta?.entryPin ??
      securityMeta?.pin_masuk_ujian ??
      ''
  ).trim();
  const dbProctorPin = String(
    row.proctor_pin ??
      row.pin_pengawas ??
      row.proctorPin ??
      securityMeta?.proctorPin ??
      securityMeta?.pin_pengawas ??
      ''
  ).trim();
  const dbExitApkPin = String(
    row.exit_pin ??
      row.exitPin ??
      row.pin_keluar_apk ??
      row.exit_apk_pin ??
      row.exitApkPin ??
      securityMeta?.exit_pin ??
      securityMeta?.pin_keluar_apk ??
      securityMeta?.exitApkPin ??
      ''
  ).trim();

  const resolvedEntryPin =
    dbEntryPin ||
    cloudExamConfig?.pinMasukUjian ||
    cloudExamConfig?.pin_masuk_ujian ||
    localPins?.entryPin ||
    undefined;
  const resolvedProctorPin =
    dbProctorPin ||
    cloudExamConfig?.pinPengawas ||
    cloudExamConfig?.pin_pengawas ||
    localPins?.proctorPin ||
    undefined;
  const resolvedExitApkPin =
    dbExitApkPin ||
    cloudExamConfig?.pinKeluarApk ||
    cloudExamConfig?.pin_keluar_apk ||
    localPins?.exitApkPin ||
    undefined;

  const localOptions = readLocalExamOptionsMap()[examId];
  const cloudUseToken =
    typeof cloudExamConfig?.useToken === 'boolean'
      ? cloudExamConfig.useToken
      : typeof cloudExamConfig?.use_token === 'boolean'
        ? cloudExamConfig.use_token
        : typeof cloudExamConfig?.requireToken === 'boolean'
          ? cloudExamConfig.requireToken
          : typeof cloudExamConfig?.tokenRequired === 'boolean'
            ? cloudExamConfig.tokenRequired
            : undefined;
  const dbUseToken =
    row.require_token !== undefined
      ? Boolean(row.require_token)
      : row.use_token !== undefined
        ? Boolean(row.use_token)
        : row.useToken !== undefined
          ? Boolean(row.useToken)
          : row.token_required !== undefined
            ? Boolean(row.token_required)
            : typeof securityMeta?.requireToken === 'boolean'
              ? securityMeta.requireToken
              : typeof securityMeta?.useToken === 'boolean'
                ? securityMeta.useToken
                : undefined;
  const resolvedUseToken =
    dbUseToken !== undefined
      ? dbUseToken
      : cloudUseToken !== undefined
        ? cloudUseToken
        : typeof localOptions?.useToken === 'boolean'
          ? localOptions.useToken
          : false;

  const rawMaxAttempts =
    row.max_attempts ??
    row.maxAttempts ??
    cloudExamConfig?.maxAttempts ??
    cloudExamConfig?.max_attempts ??
    securityMeta?.maxAttempts ??
    localOptions?.maxAttempts;
  const resolvedMaxAttempts =
    rawMaxAttempts !== undefined && rawMaxAttempts !== null && Number.isFinite(Number(rawMaxAttempts))
      ? Math.max(1, Math.floor(Number(rawMaxAttempts)))
      : 1;

  const cloudShowResult =
    typeof cloudExamConfig?.showResultToStudent === 'boolean'
      ? cloudExamConfig.showResultToStudent
      : typeof cloudExamConfig?.show_result_to_student === 'boolean'
        ? cloudExamConfig.show_result_to_student
        : undefined;
  const resolvedShowResultToStudent =
    cloudShowResult !== undefined
      ? cloudShowResult
      : row.show_result_to_student !== undefined
        ? Boolean(row.show_result_to_student)
        : row.showResultToStudent !== undefined
          ? Boolean(row.showResultToStudent)
          : typeof localOptions?.showResultToStudent === 'boolean'
            ? localOptions.showResultToStudent
            : true;

  const cloudShowReview =
    typeof cloudExamConfig?.showReviewAfterSubmit === 'boolean'
      ? cloudExamConfig.showReviewAfterSubmit
      : typeof cloudExamConfig?.show_review_after_submit === 'boolean'
        ? cloudExamConfig.show_review_after_submit
        : typeof cloudExamConfig?.showExplanation === 'boolean'
          ? cloudExamConfig.showExplanation
          : typeof cloudExamConfig?.show_explanation === 'boolean'
            ? cloudExamConfig.show_explanation
            : undefined;
  const resolvedShowReview =
    cloudShowReview !== undefined
      ? cloudShowReview
      : row.show_review_after_submit !== undefined
        ? Boolean(row.show_review_after_submit)
        : row.showReviewAfterSubmit !== undefined
          ? Boolean(row.showReviewAfterSubmit)
          : row.show_explanation !== undefined
            ? Boolean(row.show_explanation)
            : row.showExplanation !== undefined
              ? Boolean(row.showExplanation)
              : typeof localOptions?.showReviewAfterSubmit === 'boolean'
                ? localOptions.showReviewAfterSubmit
                : typeof localOptions?.showExplanation === 'boolean'
                  ? localOptions.showExplanation
                  : true;

  const dbToken = String(row.token ?? '').trim();
  const resolvedToken = cloudExamConfig?.examToken || cloudExamConfig?.token || dbToken || '';
  const resolvedExamCategory =
    normalizeExamCategory(row.category ?? row.exam_category ?? row.examCategory) ??
    normalizeExamCategory(
      cloudExamConfig?.category ??
        cloudExamConfig?.examCategory ??
        cloudExamConfig?.exam_category
    ) ??
    normalizeExamCategory(localOptions?.examCategory);
  const resolvedCategoryRaw =
    pickCleanString(
      row.category,
      row.exam_category,
      row.examCategory,
      cloudExamConfig?.category,
      cloudExamConfig?.examCategory,
      cloudExamConfig?.exam_category,
      localOptions?.examCategory
    ) ?? resolvedExamCategory;
  const localTargetClasses = parseTargetClassesList(localOptions?.targetClasses);
  const localTargetClassIds = parseTargetClassesList(localOptions?.targetClassIds);
  const resolvedTargetClasses =
    dbTargetClasses.length > 0
      ? dbTargetClasses
      : dbClassesFallback.length > 0
        ? dbClassesFallback
        : cloudTargetClasses.length > 0
          ? cloudTargetClasses
          : dbTargetClassIds.length > 0
            ? dbTargetClassIds
            : cloudTargetClassIds.length > 0
              ? cloudTargetClassIds
              : localTargetClasses.length > 0
                ? localTargetClasses
                : localTargetClassIds;
  const resolvedTargetClassIds =
    dbTargetClassIds.length > 0
      ? dbTargetClassIds
      : resolvedTargetClasses.length > 0
        ? resolvedTargetClasses
        : cloudTargetClassIds.length > 0
          ? cloudTargetClassIds
          : localTargetClassIds;
  const resolvedRemedialMode =
    cloudExamConfig?.remedialTargetMode ?? localOptions?.remedialTargetMode;
  const resolvedRemedialSourceId =
    cloudExamConfig?.remedialSourceExamId ?? localOptions?.remedialSourceExamId;
  const resolvedAllowedStudentIds =
    cloudExamConfig?.allowedStudentIds ?? localOptions?.allowedStudentIds;
  const resolvedCreatedByTeacherId =
    cloudExamConfig?.createdByTeacherId ?? localOptions?.createdByTeacherId;
  const resolvedCreatedByName =
    cloudExamConfig?.createdByName ?? localOptions?.createdByName;

  const localExamMirror = readLocalExamsMirror()[examId];
  const resolvedShuffleQuestions =
    row.shuffle_questions !== undefined || row.shuffleQuestions !== undefined
      ? Boolean(row.shuffle_questions ?? row.shuffleQuestions)
      : localExamMirror?.shuffleQuestions !== undefined
        ? Boolean(localExamMirror.shuffleQuestions)
        : false;
  const resolvedShuffleOptions =
    row.shuffle_options !== undefined || row.shuffleOptions !== undefined
      ? Boolean(row.shuffle_options ?? row.shuffleOptions)
      : localExamMirror?.shuffleOptions !== undefined
        ? Boolean(localExamMirror.shuffleOptions)
        : false;
  const resolvedStartDate =
    row.start_date
      ? String(row.start_date)
      : row.startDate
        ? String(row.startDate)
        : localExamMirror?.startDate;
  const resolvedEndDate =
    row.end_date
      ? String(row.end_date)
      : row.endDate
        ? String(row.endDate)
        : localExamMirror?.endDate;
  const finalQuestionIds =
    mergedIds.length > 0
      ? mergedIds
      : Array.isArray(localExamMirror?.questionIds) && localExamMirror.questionIds.length > 0
        ? localExamMirror.questionIds
        : mergedIds;

  const cloudLayoutCandidate =
    cloudExamConfig?.layoutMode ?? cloudExamConfig?.layout_mode;
  const rowLayoutCandidate =
    row.layout_mode ??
    row.layoutMode ??
    securityMeta?.layoutMode ??
    securityMeta?.layout_mode;
  const rawLayoutCandidate =
    cloudLayoutCandidate === 'tka' || cloudLayoutCandidate === 'standard'
      ? cloudLayoutCandidate
      : rowLayoutCandidate === 'tka' || rowLayoutCandidate === 'standard'
        ? rowLayoutCandidate
        : localOptions?.layoutMode ?? localExamMirror?.layoutMode;
  const resolvedLayoutMode: ExamLayoutMode =
    rawLayoutCandidate === 'tka' ? 'tka' : 'standard';

  return {
    id: examId,
    title: String(row.title ?? localExamMirror?.title ?? ''),
    subject: migrateLegacySubjectName(String(row.subject ?? localExamMirror?.subject ?? '')),
    ...(resolvedExamCategory ? { examCategory: resolvedExamCategory } : {}),
    ...(resolvedCategoryRaw ? { category: resolvedCategoryRaw } : {}),
    ...(resolvedRemedialMode ? { remedialTargetMode: resolvedRemedialMode } : {}),
    ...(resolvedRemedialSourceId ? { remedialSourceExamId: resolvedRemedialSourceId } : {}),
    ...(Array.isArray(resolvedAllowedStudentIds)
      ? { allowedStudentIds: resolvedAllowedStudentIds }
      : {}),
    ...(resolvedCreatedByTeacherId ? { createdByTeacherId: resolvedCreatedByTeacherId } : {}),
    ...(resolvedCreatedByName ? { createdByName: resolvedCreatedByName } : {}),
    description: String(row.description ?? localExamMirror?.description ?? ''),
    targetClassIds: resolvedTargetClassIds,
    targetClasses: resolvedTargetClasses,
    durationMinutes: Number(
      row.duration_minutes ?? row.duration ?? row.durationMinutes ?? localExamMirror?.durationMinutes ?? 60
    ),
    kkm: Number(row.kkm ?? localExamMirror?.kkm ?? 75),
    token: resolvedToken,
    useToken: resolvedUseToken,
    shuffleQuestions: resolvedShuffleQuestions,
    shuffleOptions: resolvedShuffleOptions,
    maxTabSwitches: Number(row.max_tab_switches ?? row.maxTabSwitches ?? localExamMirror?.maxTabSwitches ?? 3),
    maxAttempts: resolvedMaxAttempts,
    enableAiProctoring,
    showResultToStudent: resolvedShowResultToStudent,
    showExplanation: resolvedShowReview,
    showReviewAfterSubmit: resolvedShowReview,
    startDate: resolvedStartDate,
    endDate: resolvedEndDate,
    ...(resolvedEntryPin ? { entryPin: resolvedEntryPin } : {}),
    ...(resolvedProctorPin ? { proctorPin: resolvedProctorPin } : {}),
    ...(resolvedExitApkPin ? { exitApkPin: resolvedExitApkPin } : {}),
    layoutMode: resolvedLayoutMode,
    status: (String(row.status ?? localExamMirror?.status ?? 'draft') as ExamStatus) || 'draft',
    questionIds: finalQuestionIds,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
  };
}

function mapExamToRow(e: Partial<Exam> & { id?: string }): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (e.id !== undefined) row.id = e.id;
  if (e.title !== undefined) row.title = e.title;
  if (e.subject !== undefined) row.subject = e.subject;
  if ('category' in e || 'examCategory' in e) {
    const cleanCat = pickCleanString(e.category, e.examCategory) ?? null;
    row.category = cleanCat;
    row.exam_category = cleanCat;
  }
  if (e.description !== undefined) row.description = e.description;
  if (e.targetClasses !== undefined || e.targetClassIds !== undefined) {
    const cleanTargetClasses = parseTargetClassesList(
      Array.isArray(e.targetClasses) && e.targetClasses.length > 0
        ? e.targetClasses
        : e.targetClassIds
    );
    const cleanTargetClassIds = parseTargetClassesList(
      Array.isArray(e.targetClassIds) && e.targetClassIds.length > 0
        ? e.targetClassIds
        : cleanTargetClasses
    );
    row.target_classes = cleanTargetClasses;
    row.target_class_ids = cleanTargetClassIds;
  }
  if (e.durationMinutes !== undefined) {
    row.duration_minutes = e.durationMinutes;
    row.duration = e.durationMinutes;
  }
  if (e.kkm !== undefined) row.kkm = e.kkm;
  if (e.token !== undefined) row.token = e.token;
  if (e.useToken !== undefined) {
    row.require_token = Boolean(e.useToken);
    row.use_token = Boolean(e.useToken);
  }
  if (e.shuffleQuestions !== undefined) row.shuffle_questions = e.shuffleQuestions;
  if (e.shuffleOptions !== undefined) row.shuffle_options = e.shuffleOptions;
  if (e.maxTabSwitches !== undefined) row.max_tab_switches = e.maxTabSwitches;
  if (e.maxAttempts !== undefined) {
    row.max_attempts = Math.max(1, Math.floor(Number(e.maxAttempts) || 1));
  }
  if (e.enableAiProctoring !== undefined) {
    const flag = Boolean(e.enableAiProctoring);
    row.video_live_enabled = flag;
    row.enable_ai_proctoring = flag;
  }
  if (e.showResultToStudent !== undefined) row.show_result_to_student = e.showResultToStudent;
  const effectiveReview =
    e.showReviewAfterSubmit !== undefined
      ? e.showReviewAfterSubmit
      : e.showExplanation;
  if (effectiveReview !== undefined) {
    row.show_explanation = Boolean(effectiveReview);
    row.show_review_after_submit = Boolean(effectiveReview);
  }
  if ('startDate' in e) row.start_date = e.startDate || null;
  if ('endDate' in e) row.end_date = e.endDate || null;
  if (e.entryPin !== undefined) {
    const cleanEntry = e.entryPin.trim() || DEFAULT_ENTRY_PIN;
    row.entry_pin = cleanEntry;
    row.pin_masuk_ujian = cleanEntry;
  }
  if (e.proctorPin !== undefined) {
    const cleanProctor = e.proctorPin.trim() || DEFAULT_PROCTOR_PIN;
    row.proctor_pin = cleanProctor;
    row.pin_pengawas = cleanProctor;
  }
  if (e.exitApkPin !== undefined) {
    const cleanExit = e.exitApkPin.trim() || DEFAULT_EXIT_APK_PIN;
    row.exit_pin = cleanExit;
    row.exit_apk_pin = cleanExit;
    row.pin_keluar_apk = cleanExit;
  }
  if (e.layoutMode !== undefined) {
    row.layout_mode = e.layoutMode === 'tka' ? 'tka' : 'standard';
  }
  if (
    e.entryPin !== undefined ||
    e.proctorPin !== undefined ||
    e.exitApkPin !== undefined ||
    e.token !== undefined ||
    e.layoutMode !== undefined
  ) {
    const cleanEntry = e.entryPin !== undefined ? e.entryPin.trim() || DEFAULT_ENTRY_PIN : undefined;
    const cleanProctor =
      e.proctorPin !== undefined ? e.proctorPin.trim() || DEFAULT_PROCTOR_PIN : undefined;
    const cleanExit =
      e.exitApkPin !== undefined ? e.exitApkPin.trim() || DEFAULT_EXIT_APK_PIN : undefined;
    const cleanLayout =
      e.layoutMode !== undefined ? (e.layoutMode === 'tka' ? 'tka' : 'standard') : undefined;
    row.security_meta = {
      ...(cleanEntry !== undefined ? { entryPin: cleanEntry, pin_masuk_ujian: cleanEntry } : {}),
      ...(cleanProctor !== undefined ? { proctorPin: cleanProctor, pin_pengawas: cleanProctor } : {}),
      ...(cleanExit !== undefined
        ? { exit_pin: cleanExit, exitApkPin: cleanExit, pin_keluar_apk: cleanExit }
        : {}),
      ...(e.token !== undefined ? { token: e.token } : {}),
      ...(cleanLayout !== undefined ? { layoutMode: cleanLayout, layout_mode: cleanLayout } : {}),
    };
  }
  if (e.status !== undefined) row.status = e.status;
  if (e.questionIds !== undefined) row.question_ids = e.questionIds;
  if (e.createdAt !== undefined) row.created_at = e.createdAt;
  return row;
}

function mapRowToResult(row: Record<string, unknown>): ExamResult | null {
  const rawAnswers = parseJsonField<Record<string, unknown>>(row.answers, {});
  if (rawAnswers && rawAnswers.__inProgress === true) {
    return null;
  }
  const cleanAnswers: Record<string, AnswerValue> = {};
  if (rawAnswers && typeof rawAnswers === 'object') {
    for (const [k, v] of Object.entries(rawAnswers)) {
      if (k.startsWith('__')) {
        continue;
      }
      cleanAnswers[k] = v as AnswerValue;
    }
  }
  const violationsCount = Number(
    row.violations ?? rawAnswers?.__violations ?? 0
  );
  const rawViolationLogsSource =
    row.violation_logs ??
    row.violationLogs ??
    rawAnswers?.__violationLogs ??
    (rawAnswers?.__proctoringMeta && typeof rawAnswers.__proctoringMeta === 'object'
      ? (rawAnswers.__proctoringMeta as Record<string, unknown>).violationLogs
      : undefined);
  const parsedViolationLogs = parseViolationLogsField(rawViolationLogsSource);
  const correctCountVal = Number(
    row.correct_count ?? row.correctCount ?? rawAnswers?.__correctCount ?? 0
  );
  const totalQuestionsVal = Number(
    row.total_questions ?? row.totalQuestions ?? rawAnswers?.__totalQuestions ?? 0
  );
  const durationSpentVal = Number(
    row.duration_spent_seconds ??
      row.duration ??
      row.durationSpentSeconds ??
      rawAnswers?.__durationSpentSeconds ??
      0
  );
  const resolvedPassed =
    typeof row.passed === 'boolean'
      ? row.passed
      : typeof rawAnswers?.__passed === 'boolean'
        ? Boolean(rawAnswers.__passed)
        : false;
  return {
    id: String(row.id),
    examId: String(row.exam_id ?? row.examId ?? ''),
    examTitle: String(row.exam_title ?? row.examTitle ?? rawAnswers?.__examTitle ?? ''),
    subject: migrateLegacySubjectName(String(row.subject ?? rawAnswers?.__subject ?? '')),
    studentId: String(row.student_id ?? row.studentId ?? rawAnswers?.__studentId ?? ''),
    studentName: String(row.student_name ?? row.studentName ?? rawAnswers?.__studentName ?? ''),
    studentNisn: String(
      row.student_nisn ?? row.nisn ?? row.studentNisn ?? rawAnswers?.__studentNisn ?? ''
    ),
    className: String(
      row.class_name ?? row.student_class ?? row.className ?? rawAnswers?.__className ?? ''
    ),
    answers: cleanAnswers,
    essayScores: parseJsonField<Record<string, number>>(row.essay_scores ?? row.essayScores, {}),
    essayNotes: parseJsonField<Record<string, string> | undefined>(
      row.essay_notes ?? row.essayNotes,
      undefined
    ),
    score: Number(row.score ?? 0),
    correctCount: Number.isFinite(correctCountVal) ? correctCountVal : 0,
    totalQuestions: Number.isFinite(totalQuestionsVal) ? totalQuestionsVal : 0,
    passed: resolvedPassed,
    tabSwitches: Number(row.tab_switches ?? row.tabSwitches ?? rawAnswers?.__tabSwitches ?? 0),
    violations: Number.isFinite(violationsCount) ? violationsCount : 0,
    ...(parsedViolationLogs && parsedViolationLogs.length > 0
      ? { violationLogs: parsedViolationLogs }
      : {}),
    durationSpentSeconds: Number.isFinite(durationSpentVal) ? durationSpentVal : 0,
    needsManualGrading: Boolean(row.needs_manual_grading ?? row.needsManualGrading ?? false),
    submittedAt: String(row.submitted_at ?? row.submittedAt ?? new Date().toISOString()),
  };
}

function parseViolationLogsField(raw: unknown): ViolationLogEntry[] | undefined {
  const arr = parseJsonField<unknown[]>(raw, []);
  if (!Array.isArray(arr) || arr.length === 0) return undefined;
  const validTypes = new Set<ViolationLogType>([
    'tab_switch',
    'ai_away',
    'ai_drowsy',
    'fullscreen_exit',
    'window_resize',
    'other',
  ]);
  const cleaned: ViolationLogEntry[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawType = String(obj.type ?? 'other') as ViolationLogType;
    const type: ViolationLogType = validTypes.has(rawType) ? rawType : 'other';
    const description = String(obj.description ?? '').trim();
    const timestamp = String(obj.timestamp ?? '').trim();
    if (!description) continue;
    cleaned.push({
      type,
      description,
      timestamp: timestamp || new Date().toISOString(),
    });
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function mapResultToRow(r: ExamResult): Record<string, unknown> {
  const safeTabSwitches = Number(r.tabSwitches ?? 0);
  const safeViolations = Number(r.violations ?? 0);
  const safeCorrectCount = Number(r.correctCount ?? 0);
  const safeTotalQuestions = Number(r.totalQuestions ?? 0);
  const safeDurationSeconds = Number(r.durationSpentSeconds ?? 0);
  const answersPayload: Record<string, unknown> = {
    ...(r.answers ?? {}),
    ...(r.examTitle ? { __examTitle: r.examTitle } : {}),
    ...(r.subject ? { __subject: r.subject } : {}),
    ...(r.studentId ? { __studentId: r.studentId } : {}),
    ...(r.studentName ? { __studentName: r.studentName } : {}),
    ...(r.studentNisn ? { __studentNisn: r.studentNisn } : {}),
    ...(r.className ? { __className: r.className } : {}),
    __passed: Boolean(r.passed),
    ...(safeTabSwitches > 0 ? { __tabSwitches: safeTabSwitches } : {}),
    ...(safeViolations > 0 ? { __violations: safeViolations } : {}),
    ...(r.violationLogs && r.violationLogs.length > 0
      ? { __violationLogs: r.violationLogs }
      : {}),
    ...(safeTotalQuestions > 0
      ? { __correctCount: safeCorrectCount, __totalQuestions: safeTotalQuestions }
      : {}),
    ...(safeDurationSeconds > 0 ? { __durationSpentSeconds: safeDurationSeconds } : {}),
  };
  return {
    id: r.id,
    exam_id: r.examId,
    exam_title: r.examTitle,
    subject: r.subject,
    student_id: r.studentId,
    student_name: r.studentName,
    student_nisn: r.studentNisn,
    nisn: r.studentNisn,
    class_name: r.className,
    answers: answersPayload,
    essay_scores: r.essayScores,
    essay_notes: r.essayNotes ?? {},
    score: r.score,
    correct_count: safeCorrectCount,
    total_questions: safeTotalQuestions,
    passed: r.passed,
    tab_switches: r.tabSwitches,
    violations: safeViolations,
    duration_spent_seconds: safeDurationSeconds,
    duration: safeDurationSeconds,
    needs_manual_grading: r.needsManualGrading,
    submitted_at: r.submittedAt,
  };
}

function mapRowToAnnouncement(row: Record<string, unknown>): Announcement {
  const priorityRaw = String(row.priority ?? 'info');
  const priority: Announcement['priority'] =
    priorityRaw === 'important' || priorityRaw === 'urgent' ? priorityRaw : 'info';
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    content: String(row.content ?? ''),
    targetClass: String(row.target_class ?? row.targetClass ?? 'ALL'),
    priority,
    author: String(row.author ?? 'Administrator'),
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
  };
}

function mapAnnouncementToRow(a: Partial<Announcement> & { id?: string }): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (a.id !== undefined) row.id = a.id;
  if (a.title !== undefined) row.title = a.title;
  if (a.content !== undefined) row.content = a.content;
  if (a.targetClass !== undefined) row.target_class = a.targetClass;
  if (a.priority !== undefined) row.priority = a.priority;
  if (a.author !== undefined) row.author = a.author;
  if (a.createdAt !== undefined) row.created_at = a.createdAt;
  return row;
}

const CLOUDINARY_SETTINGS_LOCAL_KEY = 'cbt_cloudinary_settings_v1';

interface LocalCloudinarySettings {
  cloudinaryCloudName?: string;
  cloudinaryUploadPreset?: string;
  cloudinaryStudentFolder?: string;
}

function readLocalCloudinarySettings(): LocalCloudinarySettings {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CLOUDINARY_SETTINGS_LOCAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as LocalCloudinarySettings;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalCloudinarySettings(patch: LocalCloudinarySettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const current = readLocalCloudinarySettings();
    const next: LocalCloudinarySettings = {
      cloudinaryCloudName:
        patch.cloudinaryCloudName !== undefined
          ? patch.cloudinaryCloudName.trim()
          : current.cloudinaryCloudName,
      cloudinaryUploadPreset:
        patch.cloudinaryUploadPreset !== undefined
          ? patch.cloudinaryUploadPreset.trim()
          : current.cloudinaryUploadPreset,
      cloudinaryStudentFolder:
        patch.cloudinaryStudentFolder !== undefined
          ? patch.cloudinaryStudentFolder.trim()
          : current.cloudinaryStudentFolder,
    };
    localStorage.setItem(CLOUDINARY_SETTINGS_LOCAL_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

const PROCTORING_RUNTIME_CONFIG_LOCAL_KEY = 'cbt_proctoring_runtime_config_v1';

function normalizeAiSensitivityMode(raw: unknown): AiProctoringSensitivityMode {
  if (raw === 'strict' || raw === 'normal' || raw === 'relaxed') {
    return raw;
  }
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (clean === 'strict' || clean === 'ketat') return 'strict';
    if (clean === 'relaxed' || clean === 'longgar') return 'relaxed';
    if (clean === 'normal') return 'normal';
  }
  return 'normal';
}

function readLocalProctoringRuntimeConfig(): GlobalProctoringRuntimeConfig | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PROCTORING_RUNTIME_CONFIG_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const masterEnabled =
      typeof parsed.masterAiCameraEnabled === 'boolean' ? parsed.masterAiCameraEnabled : true;
    const mode = normalizeAiSensitivityMode(parsed.sensitivityMode);
    const permits: Record<string, string> = {};
    if (parsed.bathroomPermits && typeof parsed.bathroomPermits === 'object') {
      for (const [k, v] of Object.entries(parsed.bathroomPermits as Record<string, unknown>)) {
        if (k && typeof v === 'string' && v.trim()) {
          permits[k] = v.trim();
        }
      }
    }
    const studentIds = Array.isArray(parsed.bathroomBreakStudents)
      ? parsed.bathroomBreakStudents
          .map((item) => String(item ?? '').trim())
          .filter(Boolean)
      : Object.keys(permits);
    for (const sid of studentIds) {
      if (!permits[sid]) {
        permits[sid] =
          typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
            ? parsed.updatedAt.trim()
            : new Date().toISOString();
      }
    }
    return {
      masterAiCameraEnabled: masterEnabled,
      sensitivityMode: mode,
      bathroomBreakStudents: studentIds,
      bathroomPermits: permits,
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
          ? parsed.updatedAt.trim()
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function saveLocalProctoringRuntimeConfig(cfg: GlobalProctoringRuntimeConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PROCTORING_RUNTIME_CONFIG_LOCAL_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore quota errors
  }
}

function parseBathroomBreakStudents(
  raw: unknown,
  existingPermits: Record<string, string> = {}
): { studentIds: string[]; permits: Record<string, string> } {
  const nowIso = new Date().toISOString();
  const studentIds: string[] = [];
  const seen = new Set<string>();
  const permits: Record<string, string> = {};

  const addStudent = (idRaw: unknown, startedAtRaw?: unknown) => {
    const sid = String(idRaw ?? '').trim();
    if (!sid || seen.has(sid)) return;
    seen.add(sid);
    studentIds.push(sid);
    const cleanStarted =
      typeof startedAtRaw === 'string' && startedAtRaw.trim()
        ? startedAtRaw.trim()
        : existingPermits[sid] || nowIso;
    permits[sid] = cleanStarted;
  };

  let candidate = raw;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === '[]' || trimmed === '{}' || trimmed.toLowerCase() === 'null') {
      return { studentIds: [], permits: {} };
    }
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        candidate = JSON.parse(trimmed);
      } catch {
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          const parts = trimmed
            .slice(1, -1)
            .split(',')
            .map((p) => p.trim().replace(/^"(.*)"$/, '$1'))
            .filter(Boolean);
          for (const p of parts) {
            addStudent(p);
          }
          return { studentIds, permits };
        }
      }
    } else {
      for (const p of trimmed.split(',')) {
        addStudent(p);
      }
      return { studentIds, permits };
    }
  }

  if (Array.isArray(candidate)) {
    for (const item of candidate) {
      if (typeof item === 'string' || typeof item === 'number') {
        addStudent(item);
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        addStudent(
          obj.studentId ?? obj.student_id ?? obj.id,
          obj.startedAt ?? obj.started_at ?? obj.timestamp
        );
      }
    }
  } else if (candidate && typeof candidate === 'object') {
    for (const [k, v] of Object.entries(candidate as Record<string, unknown>)) {
      if (typeof v === 'boolean') {
        if (v) addStudent(k);
      } else if (typeof v === 'string') {
        addStudent(k, v);
      } else if (v && typeof v === 'object') {
        const obj = v as Record<string, unknown>;
        addStudent(k, obj.startedAt ?? obj.started_at);
      } else {
        addStudent(k);
      }
    }
  }

  return { studentIds, permits };
}

function extractProctoringConfigFromAppSettingsRow(
  row?: Record<string, unknown> | null,
  existingPermits: Record<string, string> = {}
): GlobalProctoringRuntimeConfig | null {
  if (!row || typeof row !== 'object') return null;
  const hasMasterCol =
    (row.ai_camera_master_enabled !== undefined && row.ai_camera_master_enabled !== null) ||
    (row.aiCameraMasterEnabled !== undefined && row.aiCameraMasterEnabled !== null);
  const hasModeCol =
    (row.ai_sensitivity_mode !== undefined && row.ai_sensitivity_mode !== null) ||
    (row.aiSensitivityMode !== undefined && row.aiSensitivityMode !== null);
  const hasBreakCol =
    (row.bathroom_break_students !== undefined && row.bathroom_break_students !== null) ||
    (row.bathroomBreakStudents !== undefined && row.bathroomBreakStudents !== null);
  const hasLiveMonitorCol =
    'live_monitored_student_id' in row || 'liveMonitoredStudentId' in row;

  if (!hasMasterCol && !hasModeCol && !hasBreakCol && !hasLiveMonitorCol) {
    return null;
  }

  const localFallback = readLocalProctoringRuntimeConfig();
  const mergedExistingPermits: Record<string, string> = {
    ...(localFallback?.bathroomPermits ?? {}),
    ...existingPermits,
  };

  const rawMaster = row.ai_camera_master_enabled ?? row.aiCameraMasterEnabled;
  const masterAiCameraEnabled =
    typeof rawMaster === 'boolean'
      ? rawMaster
      : typeof rawMaster === 'string'
        ? rawMaster.trim().toLowerCase() !== 'false' && rawMaster.trim() !== '0'
        : localFallback?.masterAiCameraEnabled ?? true;

  const sensitivityMode = hasModeCol
    ? normalizeAiSensitivityMode(row.ai_sensitivity_mode ?? row.aiSensitivityMode)
    : localFallback?.sensitivityMode ?? 'normal';

  const rawBreak = row.bathroom_break_students ?? row.bathroomBreakStudents;
  const { studentIds, permits } = hasBreakCol
    ? parseBathroomBreakStudents(rawBreak, mergedExistingPermits)
    : {
        studentIds: localFallback?.bathroomBreakStudents ?? Object.keys(mergedExistingPermits),
        permits: mergedExistingPermits,
      };

  const rawLiveId = row.live_monitored_student_id ?? row.liveMonitoredStudentId;
  const liveMonitoredStudentId = hasLiveMonitorCol
    ? typeof rawLiveId === 'string' && rawLiveId.trim()
      ? rawLiveId.trim()
      : null
    : localFallback?.liveMonitoredStudentId ?? null;

  const rawUpdatedAt =
    row.last_synced_at ?? row.lastSyncedAt ?? row.updated_at ?? row.updatedAt;
  const updatedAt =
    typeof rawUpdatedAt === 'string' && rawUpdatedAt.trim()
      ? rawUpdatedAt.trim()
      : new Date().toISOString();

  return {
    masterAiCameraEnabled,
    sensitivityMode,
    bathroomBreakStudents: studentIds,
    bathroomPermits: permits,
    liveMonitoredStudentId,
    updatedAt,
  };
}

function mapRowToSettings(
  row?: Record<string, unknown> | null,
  cloudConfig?: CloudProtectorConfig | null
): SchoolSettings {
  const def = defaultSettings();
  const localCld = readLocalCloudinarySettings();
  const localPins = readLocalDefaultSecurityPins();
  const localCustomSubjects = readLocalCustomSubjects();
  const localQuestionCategories = readLocalQuestionCategoriesMap();
  const localProctoringCfg = readLocalProctoringRuntimeConfig();
  const cloudCustomSubjects = Array.isArray(cloudConfig?.custom_subjects)
    ? collectUniqueSubjects(cloudConfig.custom_subjects)
    : undefined;
  const cloudQuestionCategories = cloudConfig?.question_categories_by_subject
    ? sanitizeQuestionCategoriesMap(cloudConfig.question_categories_by_subject)
    : undefined;
  const localAdminConfig = readLocalSharedExamAdminConfig();
  const cloudAdminConfig = cloudConfig?.exam_admin_config;
  if (!row) {
    const resolvedCustom = cloudCustomSubjects ?? localCustomSubjects;
    if (cloudCustomSubjects !== undefined) {
      saveLocalCustomSubjects(cloudCustomSubjects);
    }
    const resolvedQuestionCategories = mergeQuestionCategoriesMaps(
      localQuestionCategories,
      cloudQuestionCategories
    );
    if (cloudQuestionCategories !== undefined) {
      saveLocalQuestionCategoriesMap(resolvedQuestionCategories);
    }
    const resolvedAdminConfig: SharedExamAdminStoredConfig = {
      ...localAdminConfig,
      ...(cloudAdminConfig ?? {}),
    };
    if (cloudAdminConfig) {
      saveLocalSharedExamAdminConfig(resolvedAdminConfig);
    }
    return {
      ...def,
      cloudinaryCloudName: localCld.cloudinaryCloudName || '',
      cloudinaryUploadPreset: localCld.cloudinaryUploadPreset || '',
      cloudinaryStudentFolder: localCld.cloudinaryStudentFolder || '',
      defaultEntryPin: pickSyncedPin('', cloudConfig?.pin_masuk_ujian, localPins.entryPin, DEFAULT_ENTRY_PIN),
      defaultProctorPin: pickSyncedPin('', cloudConfig?.pin_pengawas, localPins.proctorPin, DEFAULT_PROCTOR_PIN),
      defaultExitApkPin: pickSyncedPin('', cloudConfig?.pin_keluar_apk, localPins.exitApkPin, DEFAULT_EXIT_APK_PIN),
      customSubjects: resolvedCustom,
      questionCategoriesBySubject: resolvedQuestionCategories,
      aiCameraMasterEnabled: localProctoringCfg?.masterAiCameraEnabled ?? true,
      aiSensitivityMode: localProctoringCfg?.sensitivityMode ?? 'normal',
      bathroomBreakStudents: localProctoringCfg?.bathroomBreakStudents ?? [],
      ...(resolvedAdminConfig.examTitle !== undefined
        ? { examAdminTitle: resolvedAdminConfig.examTitle }
        : {}),
      ...(resolvedAdminConfig.academicYearLabel !== undefined
        ? { examAdminAcademicYear: resolvedAdminConfig.academicYearLabel }
        : {}),
      ...(resolvedAdminConfig.signerTitle !== undefined
        ? { examAdminSignerTitle: resolvedAdminConfig.signerTitle }
        : {}),
      ...(resolvedAdminConfig.signerName !== undefined
        ? { examAdminSignerName: resolvedAdminConfig.signerName }
        : {}),
      ...(resolvedAdminConfig.signerNip !== undefined
        ? { examAdminSignerNip: resolvedAdminConfig.signerNip }
        : {}),
      ...(resolvedAdminConfig.signerSignatureUrl !== undefined
        ? { examAdminSignerSignatureUrl: resolvedAdminConfig.signerSignatureUrl }
        : {}),
      ...(resolvedAdminConfig.printCity !== undefined
        ? { examAdminPrintCity: resolvedAdminConfig.printCity }
        : {}),
    };
  }
  const extractedProctoring = extractProctoringConfigFromAppSettingsRow(
    row,
    localProctoringCfg?.bathroomPermits ?? {}
  );
  if (extractedProctoring) {
    saveLocalProctoringRuntimeConfig(extractedProctoring);
  }
  const resolvedProctoring = extractedProctoring ?? localProctoringCfg;

  const rawRowCustomSubjects = row.custom_subjects ?? row.customSubjects;
  const parsedRowCustomSubjects =
    rawRowCustomSubjects !== undefined && rawRowCustomSubjects !== null
      ? parseJsonField<unknown>(rawRowCustomSubjects, null)
      : null;
  const dbCustomSubjects = Array.isArray(parsedRowCustomSubjects)
    ? collectUniqueSubjects(
        parsedRowCustomSubjects.filter((s): s is string => typeof s === 'string')
      )
    : undefined;
  const resolvedCustomSubjects =
    cloudCustomSubjects ?? dbCustomSubjects ?? localCustomSubjects;
  if (cloudCustomSubjects !== undefined || dbCustomSubjects !== undefined) {
    saveLocalCustomSubjects(resolvedCustomSubjects);
  }
  const rawRowQuestionCategories =
    row.question_categories_by_subject ?? row.questionCategoriesBySubject;
  const parsedRowQuestionCategories =
    rawRowQuestionCategories !== undefined && rawRowQuestionCategories !== null
      ? parseJsonField<unknown>(rawRowQuestionCategories, null)
      : null;
  const dbQuestionCategories =
    parsedRowQuestionCategories && typeof parsedRowQuestionCategories === 'object'
      ? sanitizeQuestionCategoriesMap(parsedRowQuestionCategories)
      : undefined;
  const resolvedQuestionCategories = mergeQuestionCategoriesMaps(
    localQuestionCategories,
    dbQuestionCategories,
    cloudQuestionCategories
  );
  if (cloudQuestionCategories !== undefined || dbQuestionCategories !== undefined) {
    saveLocalQuestionCategoriesMap(resolvedQuestionCategories);
  }
  const dbCloudName = String(row.cloudinary_cloud_name ?? row.cloudinaryCloudName ?? '').trim();
  const dbUploadPreset = String(row.cloudinary_upload_preset ?? row.cloudinaryUploadPreset ?? '').trim();
  const dbStudentFolder = String(row.cloudinary_student_folder ?? row.cloudinaryStudentFolder ?? '').trim();
  const dbEntryPin = String(
    row.pin_masuk_ujian ?? row.default_entry_pin ?? row.defaultEntryPin ?? ''
  ).trim();
  const dbProctorPin = String(
    row.pin_pengawas ?? row.default_proctor_pin ?? row.defaultProctorPin ?? ''
  ).trim();
  const dbExitApkPin = String(
    row.pin_keluar_apk ?? row.default_exit_apk_pin ?? row.defaultExitApkPin ?? ''
  ).trim();
  const rawSchoolName = String(row.school_name ?? row.schoolName ?? def.schoolName).trim();
  const normalizedSchoolName =
    !rawSchoolName || rawSchoolName.toLowerCase() === 'sma nusantara cendekia'
      ? def.schoolName
      : rawSchoolName;
  const rawLogoUrl = String(row.school_logo_url ?? row.logo_url ?? row.schoolLogoUrl ?? '').trim();
  const rowAdminTitle = row.exam_admin_title ?? row.examAdminTitle;
  const rowAdminAcademicYear = row.exam_admin_academic_year ?? row.examAdminAcademicYear;
  const rowAdminSignerTitle = row.exam_admin_signer_title ?? row.examAdminSignerTitle;
  const rowAdminSignerName = row.exam_admin_signer_name ?? row.examAdminSignerName;
  const rowAdminSignerNip = row.exam_admin_signer_nip ?? row.examAdminSignerNip;
  const rowAdminSignerSig = row.exam_admin_signer_signature_url ?? row.examAdminSignerSignatureUrl;
  const rowAdminPrintCity = row.exam_admin_print_city ?? row.examAdminPrintCity;

  const resolvedAdminConfig: SharedExamAdminStoredConfig = {
    ...(cloudAdminConfig?.examTitle !== undefined
      ? { examTitle: cloudAdminConfig.examTitle }
      : typeof rowAdminTitle === 'string'
        ? { examTitle: rowAdminTitle }
        : localAdminConfig.examTitle !== undefined
          ? { examTitle: localAdminConfig.examTitle }
          : {}),
    ...(cloudAdminConfig?.academicYearLabel !== undefined
      ? { academicYearLabel: cloudAdminConfig.academicYearLabel }
      : typeof rowAdminAcademicYear === 'string'
        ? { academicYearLabel: rowAdminAcademicYear }
        : localAdminConfig.academicYearLabel !== undefined
          ? { academicYearLabel: localAdminConfig.academicYearLabel }
          : {}),
    ...(cloudAdminConfig?.signerTitle !== undefined
      ? { signerTitle: cloudAdminConfig.signerTitle }
      : typeof rowAdminSignerTitle === 'string'
        ? { signerTitle: rowAdminSignerTitle }
        : localAdminConfig.signerTitle !== undefined
          ? { signerTitle: localAdminConfig.signerTitle }
          : {}),
    ...(cloudAdminConfig?.signerName !== undefined
      ? { signerName: cloudAdminConfig.signerName }
      : typeof rowAdminSignerName === 'string'
        ? { signerName: rowAdminSignerName }
        : localAdminConfig.signerName !== undefined
          ? { signerName: localAdminConfig.signerName }
          : {}),
    ...(cloudAdminConfig?.signerNip !== undefined
      ? { signerNip: cloudAdminConfig.signerNip }
      : typeof rowAdminSignerNip === 'string'
        ? { signerNip: rowAdminSignerNip }
        : localAdminConfig.signerNip !== undefined
          ? { signerNip: localAdminConfig.signerNip }
          : {}),
    ...(cloudAdminConfig?.signerSignatureUrl !== undefined
      ? { signerSignatureUrl: cloudAdminConfig.signerSignatureUrl }
      : typeof rowAdminSignerSig === 'string'
        ? { signerSignatureUrl: rowAdminSignerSig }
        : localAdminConfig.signerSignatureUrl !== undefined
          ? { signerSignatureUrl: localAdminConfig.signerSignatureUrl }
          : {}),
    ...(cloudAdminConfig?.printCity !== undefined
      ? { printCity: cloudAdminConfig.printCity }
      : typeof rowAdminPrintCity === 'string'
        ? { printCity: rowAdminPrintCity }
        : localAdminConfig.printCity !== undefined
          ? { printCity: localAdminConfig.printCity }
          : {}),
  };
  if (cloudAdminConfig || typeof rowAdminSignerSig === 'string') {
    saveLocalSharedExamAdminConfig(resolvedAdminConfig);
  }
  return {
    schoolName: normalizedSchoolName,
    appName: String(row.app_name ?? row.appName ?? def.appName),
    schoolLogoUrl: rawLogoUrl || def.schoolLogoUrl,
    academicYear: String(row.academic_year ?? row.academicYear ?? def.academicYear),
    semester: row.semester === 'Genap' ? 'Genap' : 'Ganjil',
    defaultKkm: Number(row.default_kkm ?? row.defaultKkm ?? def.defaultKkm),
    adminName: String(row.admin_name ?? row.adminName ?? def.adminName),
    adminNip: String(row.admin_nip ?? row.adminNip ?? ''),
    adminRoleLabel: String(row.admin_role_label ?? row.adminRoleLabel ?? def.adminRoleLabel),
    adminAvatarUrl: String(row.admin_avatar_url ?? row.adminAvatarUrl ?? ''),
    adminUsername: String(row.admin_username ?? row.adminUsername ?? def.adminUsername),
    adminPassword: String(row.admin_password ?? row.adminPassword ?? def.adminPassword),
    cloudSyncEnabled:
      row.cloud_sync_enabled !== undefined ? Boolean(row.cloud_sync_enabled) : true,
    cloudWorkspaceId: String(row.cloud_workspace_id ?? def.cloudWorkspaceId),
    lastSyncedAt: String(row.last_synced_at ?? row.lastSyncedAt ?? def.lastSyncedAt),
    isPremium:
      row.is_premium !== undefined
        ? Boolean(row.is_premium)
        : row.isPremium !== undefined
          ? Boolean(row.isPremium)
          : row.subscription_plan === 'premium',
    subscriptionPlan:
      row.subscription_plan === 'premium' || row.subscriptionPlan === 'premium'
        ? 'premium'
        : 'free',
    cloudinaryCloudName: dbCloudName || localCld.cloudinaryCloudName || '',
    cloudinaryUploadPreset: dbUploadPreset || localCld.cloudinaryUploadPreset || '',
    cloudinaryStudentFolder: dbStudentFolder || localCld.cloudinaryStudentFolder || '',
    defaultEntryPin: pickSyncedPin(
      dbEntryPin,
      cloudConfig?.pin_masuk_ujian,
      localPins.entryPin,
      DEFAULT_ENTRY_PIN
    ),
    defaultProctorPin: pickSyncedPin(
      dbProctorPin,
      cloudConfig?.pin_pengawas,
      localPins.proctorPin,
      DEFAULT_PROCTOR_PIN
    ),
    defaultExitApkPin: pickSyncedPin(
      dbExitApkPin,
      cloudConfig?.pin_keluar_apk,
      localPins.exitApkPin,
      DEFAULT_EXIT_APK_PIN
    ),
    customSubjects: resolvedCustomSubjects,
    questionCategoriesBySubject: resolvedQuestionCategories,
    aiCameraMasterEnabled: resolvedProctoring?.masterAiCameraEnabled ?? true,
    aiSensitivityMode: resolvedProctoring?.sensitivityMode ?? 'normal',
    bathroomBreakStudents: resolvedProctoring?.bathroomBreakStudents ?? [],
    liveMonitoredStudentId: resolvedProctoring?.liveMonitoredStudentId ?? null,
    ...(resolvedAdminConfig.examTitle !== undefined
      ? { examAdminTitle: resolvedAdminConfig.examTitle }
      : {}),
    ...(resolvedAdminConfig.academicYearLabel !== undefined
      ? { examAdminAcademicYear: resolvedAdminConfig.academicYearLabel }
      : {}),
    ...(resolvedAdminConfig.signerTitle !== undefined
      ? { examAdminSignerTitle: resolvedAdminConfig.signerTitle }
      : {}),
    ...(resolvedAdminConfig.signerName !== undefined
      ? { examAdminSignerName: resolvedAdminConfig.signerName }
      : {}),
    ...(resolvedAdminConfig.signerNip !== undefined
      ? { examAdminSignerNip: resolvedAdminConfig.signerNip }
      : {}),
    ...(resolvedAdminConfig.signerSignatureUrl !== undefined
      ? { examAdminSignerSignatureUrl: resolvedAdminConfig.signerSignatureUrl }
      : {}),
    ...(resolvedAdminConfig.printCity !== undefined
      ? { examAdminPrintCity: resolvedAdminConfig.printCity }
      : {}),
  };
}

function mapSettingsToRow(s: Partial<SchoolSettings>): Record<string, unknown> {
  const row: Record<string, unknown> = { id: 1 };
  if (s.schoolName !== undefined) row.school_name = s.schoolName;
  if (s.appName !== undefined) row.app_name = s.appName;
  if (s.schoolLogoUrl !== undefined) {
    row.school_logo_url = s.schoolLogoUrl;
    row.logo_url = s.schoolLogoUrl;
  }
  if (s.academicYear !== undefined) row.academic_year = s.academicYear;
  if (s.semester !== undefined) row.semester = s.semester;
  if (s.defaultKkm !== undefined) row.default_kkm = s.defaultKkm;
  if (s.adminName !== undefined) row.admin_name = s.adminName;
  if (s.adminNip !== undefined) row.admin_nip = s.adminNip;
  if (s.adminRoleLabel !== undefined) row.admin_role_label = s.adminRoleLabel;
  if (s.adminAvatarUrl !== undefined) row.admin_avatar_url = s.adminAvatarUrl;
  if (s.adminUsername !== undefined) row.admin_username = s.adminUsername;
  if (s.adminPassword !== undefined) row.admin_password = s.adminPassword;
  if (s.cloudSyncEnabled !== undefined) row.cloud_sync_enabled = s.cloudSyncEnabled;
  if (s.cloudWorkspaceId !== undefined) row.cloud_workspace_id = s.cloudWorkspaceId;
  if (s.isPremium !== undefined) row.is_premium = s.isPremium;
  if (s.subscriptionPlan !== undefined) row.subscription_plan = s.subscriptionPlan;
  if (s.cloudinaryCloudName !== undefined) row.cloudinary_cloud_name = s.cloudinaryCloudName.trim();
  if (s.cloudinaryUploadPreset !== undefined) row.cloudinary_upload_preset = s.cloudinaryUploadPreset.trim();
  if (s.cloudinaryStudentFolder !== undefined) row.cloudinary_student_folder = s.cloudinaryStudentFolder.trim();
  if (s.defaultEntryPin !== undefined) {
    const clean = s.defaultEntryPin.trim() || DEFAULT_ENTRY_PIN;
    row.default_entry_pin = clean;
    row.pin_masuk_ujian = clean;
  }
  if (s.defaultProctorPin !== undefined) {
    const clean = s.defaultProctorPin.trim() || DEFAULT_PROCTOR_PIN;
    row.default_proctor_pin = clean;
    row.pin_pengawas = clean;
  }
  if (s.defaultExitApkPin !== undefined) {
    const clean = s.defaultExitApkPin.trim() || DEFAULT_EXIT_APK_PIN;
    row.default_exit_apk_pin = clean;
    row.pin_keluar_apk = clean;
  }
  if (s.customSubjects !== undefined) {
    row.custom_subjects = collectUniqueSubjects(s.customSubjects);
  }
  if (s.questionCategoriesBySubject !== undefined) {
    row.question_categories_by_subject = sanitizeQuestionCategoriesMap(
      s.questionCategoriesBySubject
    );
  }
  if (s.aiCameraMasterEnabled !== undefined) {
    row.ai_camera_master_enabled = Boolean(s.aiCameraMasterEnabled);
  }
  if (s.aiSensitivityMode !== undefined) {
    row.ai_sensitivity_mode = normalizeAiSensitivityMode(s.aiSensitivityMode);
  }
  if (s.bathroomBreakStudents !== undefined) {
    row.bathroom_break_students = Array.isArray(s.bathroomBreakStudents)
      ? s.bathroomBreakStudents.map((id) => String(id ?? '').trim()).filter(Boolean)
      : [];
  }
  if (s.liveMonitoredStudentId !== undefined) {
    row.live_monitored_student_id =
      typeof s.liveMonitoredStudentId === 'string' && s.liveMonitoredStudentId.trim()
        ? s.liveMonitoredStudentId.trim()
        : null;
  }
  if (s.examAdminTitle !== undefined) row.exam_admin_title = s.examAdminTitle;
  if (s.examAdminAcademicYear !== undefined) {
    row.exam_admin_academic_year = s.examAdminAcademicYear;
  }
  if (s.examAdminSignerTitle !== undefined) row.exam_admin_signer_title = s.examAdminSignerTitle;
  if (s.examAdminSignerName !== undefined) row.exam_admin_signer_name = s.examAdminSignerName;
  if (s.examAdminSignerNip !== undefined) row.exam_admin_signer_nip = s.examAdminSignerNip;
  if (s.examAdminSignerSignatureUrl !== undefined) {
    row.exam_admin_signer_signature_url = s.examAdminSignerSignatureUrl;
  }
  if (s.examAdminPrintCity !== undefined) row.exam_admin_print_city = s.examAdminPrintCity;
  row.last_synced_at = new Date().toISOString();
  return row;
}

/* -------------------- Bootstrap & Auth -------------------- */

function findTeacherMatch(list: Teacher[], candidate: Pick<Teacher, 'id' | 'username' | 'email' | 'name'>): Teacher | undefined {
  const cId = candidate.id?.trim();
  const cUser = candidate.username?.trim().toLowerCase();
  const cEmail = candidate.email?.trim().toLowerCase();
  const cName = candidate.name?.trim().toLowerCase();
  return list.find(
    (item) =>
      (cId && item.id === cId) ||
      (cUser && item.username?.trim().toLowerCase() === cUser) ||
      (cEmail && item.email?.trim().toLowerCase() === cEmail) ||
      (cName && item.name?.trim().toLowerCase() === cName)
  );
}

function hasTeacherSyncDiff(remote: Teacher, desired: Teacher): boolean {
  if ((remote.name || '') !== (desired.name || '')) return true;
  if ((remote.email || '') !== (desired.email || '')) return true;
  if ((remote.username || '').toLowerCase() !== (desired.username || '').toLowerCase()) return true;
  if ((remote.password || '') !== (desired.password || '')) return true;
  if ((remote.subject || '') !== (desired.subject || '')) return true;
  if ((remote.nip || '') !== (desired.nip || '')) return true;
  if ((remote.photoUrl || '') !== (desired.photoUrl || '')) return true;
  if ((remote.status || 'active') !== (desired.status || 'active')) return true;
  if (JSON.stringify(remote.classNames ?? []) !== JSON.stringify(desired.classNames ?? [])) return true;
  return false;
}

export async function syncTeachersWithSupabase(
  localCandidates: Teacher[] = []
): Promise<{
  teachers: Teacher[];
  status: TeachersCloudStatus;
  error?: string;
  syncedCount: number;
}> {
  const dirtyMeta = readTeacherDirtyMeta();
  const storedLocal = readLocalTeachers();
  const combinedLocalRaw = [...storedLocal, ...localCandidates];
  const combinedLocal: Teacher[] = [];
  for (const t of combinedLocalRaw) {
    if (!t || !t.name?.trim()) continue;
    if (dirtyMeta[t.id]?.deleted) continue;
    if (!findTeacherMatch(combinedLocal, t)) {
      combinedLocal.push(t);
    }
  }

  let tchRes: { data: unknown[] | null; error: unknown };
  try {
    tchRes = await supabase.from('teachers').select('*');
  } catch (err) {
    const seededLocal = ensureTeachersSeedInList(combinedLocal);
    saveLocalTeachers(seededLocal.teachers);
    return {
      teachers: seededLocal.teachers,
      status: 'offline',
      error: extractSupabaseErrorMessage(err, 'Tidak dapat menghubungi Server Cloud.'),
      syncedCount: 0,
    };
  }

  if (tchRes.error) {
    const seededLocal = ensureTeachersSeedInList(combinedLocal);
    saveLocalTeachers(seededLocal.teachers);
    if (isMissingTableError(tchRes.error)) {
      return {
        teachers: seededLocal.teachers,
        status: 'missing_table',
        error: extractSupabaseErrorMessage(tchRes.error, 'Data guru belum tersedia di Server Cloud.'),
        syncedCount: 0,
      };
    }
    if (isSupabasePermissionError(tchRes.error)) {
      return {
        teachers: seededLocal.teachers,
        status: 'permission_error',
        error: extractSupabaseErrorMessage(tchRes.error, 'Izin sinkronisasi data guru di Server Cloud belum aktif.'),
        syncedCount: 0,
      };
    }
    return {
      teachers: seededLocal.teachers,
      status: 'offline',
      error: extractSupabaseErrorMessage(tchRes.error, 'Gagal membaca data guru dari Server Cloud.'),
      syncedCount: 0,
    };
  }

  const rawRemote = ((tchRes.data ?? []) as Array<Record<string, unknown>>).map((raw) => {
    const mapped = mapRowToTeacher(raw);
    if (!mapped.name) {
      const repaired = resolveTeacherFullName(mapped);
      if (repaired) mapped.name = repaired;
    }
    return mapped;
  });

  // Process any pending local deletions first
  const clearedIds: string[] = [];
  const activeRemote: Teacher[] = [];
  for (const rt of rawRemote) {
    if (dirtyMeta[rt.id]?.deleted) {
      try {
        const { error: delErr } = await supabase.from('teachers').delete().eq('id', rt.id);
        if (!delErr) clearedIds.push(rt.id);
      } catch {
        // Retry on next sync
      }
      continue;
    }
    activeRemote.push(rt);
  }

  const toUpsert: Teacher[] = [];
  const mergedList: Teacher[] = [];

  for (const rt of activeRemote) {
    const localMatch = findTeacherMatch(combinedLocal, rt);
    if (!localMatch) {
      if (rt.name) mergedList.push(rt);
      continue;
    }

    const dirty = dirtyMeta[localMatch.id] ?? dirtyMeta[rt.id];
    let merged: Teacher;
    if (dirty && !dirty.deleted) {
      merged = {
        ...rt,
        ...localMatch,
        id: rt.id,
        name: resolveTeacherFullName(localMatch, rt) || rt.name,
        photoUrl: dirty.deletedPhoto ? undefined : localMatch.photoUrl ?? rt.photoUrl,
        password: localMatch.password || rt.password || DEFAULT_TEACHER_PASSWORD,
      };
    } else {
      merged = {
        ...rt,
        name: resolveTeacherFullName(rt, localMatch) || localMatch.name,
        subject: rt.subject || localMatch.subject,
        photoUrl: rt.photoUrl || localMatch.photoUrl,
        password: rt.password || localMatch.password || DEFAULT_TEACHER_PASSWORD,
      };
    }
    if (!merged.name?.trim()) continue;
    mergedList.push(merged);
    if (hasTeacherSyncDiff(rt, merged)) {
      toUpsert.push(merged);
    }
  }

  // Add local-only teachers (created offline or in local DB) not yet on Supabase
  for (const lt of combinedLocal) {
    if (findTeacherMatch(mergedList, lt)) continue;
    const repairedName = resolveTeacherFullName(lt);
    if (!repairedName) continue;
    const prepared: Teacher = {
      ...lt,
      id: ensureUuid(lt.id),
      name: repairedName,
      username: lt.username?.trim().toLowerCase() ?? '',
      password: lt.password?.trim() || DEFAULT_TEACHER_PASSWORD,
      status: lt.status === 'suspended' ? 'suspended' : 'active',
      createdAt: lt.createdAt || new Date().toISOString(),
    };
    mergedList.push(prepared);
    toUpsert.push(prepared);
  }

  // Ensure Super Admin Sahil + 9 Guru Pengampu seeds exist without duplicates
  const seeded = ensureTeachersSeedInList(mergedList);
  for (const addedSeed of seeded.added) {
    toUpsert.push(addedSeed);
  }

  let syncedCount = 0;
  const finalTeachersMap = new Map<string, Teacher>();
  for (const t of seeded.teachers) {
    finalTeachersMap.set(t.id, t);
  }

  for (const target of toUpsert) {
    const fullName = resolveTeacherFullName(target);
    if (!fullName) {
      // Skip rows without a valid full_name so NOT NULL constraint is never violated
      continue;
    }
    const cleanRow = mapTeacherToRow({
      ...target,
      id: ensureUuid(target.id),
      name: fullName,
      photoUrl: target.photoUrl ?? '',
    });
    if (!cleanRow.full_name) continue;
    try {
      const savedData = await runWithColumnFallback(cleanRow, (clean) =>
        supabase.from('teachers').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
      );
      syncedCount += 1;
      clearedIds.push(target.id);
      if (savedData) {
        const mapped = mapRowToTeacher(savedData as Record<string, unknown>);
        finalTeachersMap.set(mapped.id, {
          ...target,
          ...mapped,
          name: mapped.name || fullName,
          photoUrl: mapped.photoUrl ?? target.photoUrl,
          password: mapped.password || target.password || DEFAULT_TEACHER_PASSWORD,
        });
      }
    } catch {
      // Keep local version intact; dirty flag remains for next retry
    }
  }

  clearTeacherDirty(clearedIds);
  const finalTeachers = ensureTeachersSeedInList(Array.from(finalTeachersMap.values())).teachers;
  saveLocalTeachers(finalTeachers);
  return {
    teachers: finalTeachers,
    status: 'synced',
    syncedCount,
  };
}

export async function loadBootstrapFromSupabase(
  localTeacherCandidates: Teacher[] = [],
  options?: { role?: UserRole; studentId?: string }
): Promise<CloudBootstrapResult> {
  try {
    const cleanScopeStudentId =
      options?.role === 'student' &&
      options.studentId &&
      options.studentId !== 'preview-admin'
        ? String(options.studentId).trim()
        : '';

    const [clsRes, stuRes, exmRes, qRes, resRes, annResInitial, setRes, teacherSync] = await Promise.all([
      supabase.from('classes').select('*'),
      supabase.from('students').select('*'),
      supabase.from('exams').select('*'),
      selectWithColumnFallback<Array<Record<string, unknown>>>(
        'questions_bootstrap',
        QUESTION_SELECT_COLS,
        (sel) => supabase.from('questions').select(sel)
      ),
      selectWithColumnFallback<Array<Record<string, unknown>>>(
        'results_bootstrap',
        RESULT_SELECT_COLS,
        (sel) => {
          const base = supabase.from('results').select(sel);
          return cleanScopeStudentId ? base.eq('student_id', cleanScopeStudentId) : base;
        }
      ),
      selectWithColumnFallback<Array<Record<string, unknown>>>(
        'announcements_bootstrap',
        ANNOUNCEMENT_SELECT_COLS,
        (sel) =>
          supabase
            .from('announcements')
            .select(sel)
            .or(
              `title.is.null,and(title.not.ilike.${ABSM_STUDENT_SESSION_PREFIX}%,title.not.ilike.${ABSM_STAFF_SESSION_PREFIX}%)`
            )
      ),
      supabase.from('app_settings').select('*').order('id', { ascending: true }).limit(1).maybeSingle(),
      syncTeachersWithSupabase(localTeacherCandidates),
    ]);

    let annRes = annResInitial;
    if (annRes.error && !isSupabasePermissionError(annRes.error)) {
      const fallbackAnn = await selectWithColumnFallback<Array<Record<string, unknown>>>(
        'announcements_bootstrap',
        ANNOUNCEMENT_SELECT_COLS,
        (sel) => supabase.from('announcements').select(sel)
      );
      if (!fallbackAnn.error) {
        annRes = fallbackAnn;
      }
    }

    const coreErrors = [
      clsRes.error,
      stuRes.error,
      exmRes.error,
      qRes.error,
      resRes.error,
    ].filter(Boolean);

    const permissionError = [
      ...coreErrors,
      annRes.error,
      setRes.error,
    ].find((err) => Boolean(err) && isSupabasePermissionError(err));

    if (permissionError) {
      return {
        status: 'permission_error',
        error:
          (permissionError as { message?: string })?.message ||
          'Akses Server Cloud ditolak. Periksa izin koneksi server.',
      };
    }

    if (coreErrors.length > 0) {
      throw coreErrors[0];
    }

    const rawAnnRows = (annRes.data ?? []) as Array<Record<string, unknown>>;
    const protectorConfigRows = rawAnnRows
      .filter((r) => isActualProtectorConfigRow(r))
      .sort((a, b) =>
        String(b.created_at ?? b.createdAt ?? '').localeCompare(
          String(a.created_at ?? a.createdAt ?? '')
        )
      );
    const protectorConfigRow = protectorConfigRows[0] ?? null;
    const cloudProtectorConfig = parseCloudProtectorConfigRow(protectorConfigRow);
    if (cloudProtectorConfig) {
      cloudProtectorConfigCache = { value: cloudProtectorConfig, fetchedAt: Date.now() };
    }

    const questionRows = (qRes.data ?? []) as Array<Record<string, unknown>>;
    const classes = ((clsRes.data ?? []) as Array<Record<string, unknown>>)
      .map(mapRowToClass)
      .sort((a, b) => a.name.localeCompare(b.name));
    const students = hydrateSupabaseStudents(
      (stuRes.data ?? []) as Array<Record<string, unknown>>,
      classes
    );
    const teachers = teacherSync.teachers;
    const localQuestionMirror = readLocalQuestionsMirror();
    const mappedDbQuestions = questionRows.map((r) => {
      const mapped = mapRowToQuestion(r);
      const localQ = localQuestionMirror[mapped.id];
      if (!localQ) return mapped;
      return {
        ...mapped,
        ...localQ,
        id: mapped.id,
      };
    });
    const questions = mappedDbQuestions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const questionById = new Map<string, Question>();
    for (const q of questions) {
      questionById.set(q.id, q);
      questionById.set(ensureUuid(q.id), q);
    }

    const exams = ((exmRes.data ?? []) as Array<Record<string, unknown>>)
      .map((row) => {
        const examId = String(row.id ?? '');
        const examCloudOverride = cloudProtectorConfig?.exams?.[examId] ?? null;
        return mapRowToExam(row, questionRows, examCloudOverride);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const results = ((resRes.data ?? []) as Array<Record<string, unknown>>)
      .map(mapRowToResult)
      .filter((r): r is ExamResult => Boolean(r))
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    const announcements = rawAnnRows
      .filter((r) => !isHiddenProtectorConfigRow(r))
      .map(mapRowToAnnouncement)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const settings = mapRowToSettings(
      (setRes.data as Record<string, unknown> | null) ?? null,
      cloudProtectorConfig
    );

    const universalExitApkPin =
      (settings.defaultExitApkPin && settings.defaultExitApkPin.trim()) ||
      DEFAULT_EXIT_APK_PIN;

    const alignedExams = exams.map((ex) => {
      const resolvedQuestions = ex.questionIds
        .map((qid) => questionById.get(qid) ?? questionById.get(ensureUuid(qid)))
        .filter((q): q is Question => Boolean(q));
      if (resolvedQuestions.length > 0) {
        const sig = ex.questionIds.join(',');
        examQuestionsMemoryCache.set(ex.id, {
          signature: sig,
          questions: resolvedQuestions,
          cachedAt: Date.now(),
        });
      }
      return {
        ...ex,
        exitApkPin: universalExitApkPin,
        questions: resolvedQuestions,
      };
    });

    // Segarkan cache lokal & kirim PIN Keluar APK Universal terbaru dari Supabase ke native Android Exambro
    saveLocalDefaultSecurityPins({
      entryPin: settings.defaultEntryPin,
      proctorPin: settings.defaultProctorPin,
      exitApkPin: universalExitApkPin,
    });
    for (const ex of alignedExams) {
      if (ex.entryPin || ex.proctorPin || universalExitApkPin) {
        saveLocalExamSecurityPins(ex.id, {
          entryPin: ex.entryPin,
          proctorPin: ex.proctorPin,
          exitApkPin: universalExitApkPin,
        });
      }
    }
    const primaryActiveExam =
      alignedExams.find((e) => e.status === 'active') ?? alignedExams[0] ?? null;
    syncExitPinToAndroidBridge(String(universalExitApkPin), {
      examId: primaryActiveExam?.id,
      token: primaryActiveExam?.token,
    });

    if (!setRes.data) {
      try {
        await runWithColumnFallback(mapSettingsToRow(settings), (clean) =>
          supabase.from('app_settings').upsert(clean)
        );
      } catch {
        // Ignore seed settings failure if optional
      }
    }

    return {
      status: 'connected',
      teachersCloudStatus: teacherSync.status,
      teachersCloudError: teacherSync.error,
      db: {
        classes,
        students,
        teachers,
        questions,
        exams: alignedExams,
        results,
        announcements,
        settings: {
          ...settings,
          defaultExitApkPin: universalExitApkPin,
        },
      },
    };
  } catch (err) {
    if (isSupabasePermissionError(err)) {
      return {
        status: 'permission_error',
        error: extractSupabaseErrorMessage(err, 'Izin koneksi Server Cloud belum aktif.'),
      };
    }
    return {
      status: 'offline',
      error: extractSupabaseErrorMessage(err, 'Tidak dapat terhubung ke Server Cloud.'),
    };
  }
}

/**
 * Fungsi sinkronisasi global ABSM Exam Protector:
 * Mengambil pengumuman terbaru bertajuk `__ABSM_EXAM_PROTECTOR_CONFIG__` (plus app_settings & exams)
 * dari Supabase, mem-parsing examToken, pinMasukUjian, pinPengawas, dan pinKeluarApk,
 * menyimpannya ke localStorage, memanggil `window.AndroidExamLock?.setExitPin?.(String(config.pinKeluarApk))`,
 * serta menyiarkan event `absm-protector-config-synced` agar state aplikasi langsung terbarui.
 */
export async function syncAbsmExamProtectorFromSupabase(
  preferredExamId?: string
): Promise<AbsmProtectorSyncedConfig> {
  const cacheKey = preferredExamId || '__default__';
  if (
    protectorSyncCache &&
    protectorSyncCache.key === cacheKey &&
    Date.now() - protectorSyncCache.fetchedAt < PROTECTOR_SYNC_CACHE_TTL_MS
  ) {
    return protectorSyncCache.value;
  }
  const existingInFlight = inFlightProtectorSync.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  let runSync!: Promise<AbsmProtectorSyncedConfig>;
  runSync = (async () => {
    try {
      const [setSettled, cloudConfigSettled, exmSettled] = await Promise.allSettled([
        selectWithColumnFallback<Record<string, unknown> | null>(
          'app_settings_pins',
          APP_SETTINGS_PINS_COLS,
          (sel) =>
            supabase
              .from('app_settings')
              .select(sel)
              .order('id', { ascending: true })
              .limit(1)
              .maybeSingle()
        ),
        readCloudProtectorConfigFromSupabase(),
        supabase.from('exams').select('*'),
      ]);

      const setRes = setSettled.status === 'fulfilled' ? setSettled.value : { data: null, error: true };
      const cloudConfig = cloudConfigSettled.status === 'fulfilled' ? cloudConfigSettled.value : null;
      const exmRes = exmSettled.status === 'fulfilled' ? exmSettled.value : { data: null, error: true };

      const settingsRow =
        !setRes.error && setRes.data ? (setRes.data as Record<string, unknown>) : null;
      const mappedSettings = mapRowToSettings(settingsRow, cloudConfig);

    const allExamRows =
      !exmRes.error && Array.isArray(exmRes.data)
        ? (exmRes.data as Array<Record<string, unknown>>)
        : [];
    const activeExamRows = allExamRows.filter((r) => String(r.status ?? '') === 'active');
    const poolRows = activeExamRows.length > 0 ? activeExamRows : allExamRows;
    const targetExamRow = preferredExamId
      ? allExamRows.find((r) => String(r.id) === preferredExamId) ?? poolRows[0] ?? null
      : poolRows[0] ?? null;

    const syncedExamsMap: AbsmProtectorSyncedConfig['exams'] = {};
    for (const [eid, entry] of Object.entries(cloudConfig?.exams ?? {})) {
      const ePin = entry.pinMasukUjian ?? entry.pin_masuk_ujian;
      const pPin = entry.pinPengawas ?? entry.pin_pengawas;
      const xPin = entry.pinKeluarApk ?? entry.pin_keluar_apk;
      const tok = entry.examToken ?? entry.token;
      const uTok =
        typeof entry.useToken === 'boolean'
          ? entry.useToken
          : typeof entry.use_token === 'boolean'
            ? entry.use_token
            : typeof entry.requireToken === 'boolean'
              ? entry.requireToken
              : undefined;
      const maxAtt =
        entry.maxAttempts ?? entry.max_attempts;
      const showRes =
        typeof entry.showResultToStudent === 'boolean'
          ? entry.showResultToStudent
          : typeof entry.show_result_to_student === 'boolean'
            ? entry.show_result_to_student
            : undefined;
      const showRev =
        typeof entry.showReviewAfterSubmit === 'boolean'
          ? entry.showReviewAfterSubmit
          : typeof entry.show_review_after_submit === 'boolean'
            ? entry.show_review_after_submit
            : typeof entry.showExplanation === 'boolean'
              ? entry.showExplanation
              : typeof entry.show_explanation === 'boolean'
                ? entry.show_explanation
                : undefined;

      const examCat = normalizeExamCategory(
        entry.examCategory ?? entry.exam_category ?? entry.category
      );
      const entryTargetClasses = parseTargetClassesList(
        entry.targetClasses ?? entry.target_classes
      );
      const entryTargetClassIds = parseTargetClassesList(
        entry.targetClassIds ?? entry.target_class_ids
      );
      const rawEntryLayout = entry.layoutMode ?? entry.layout_mode;
      const entryLayoutMode: ExamLayoutMode | undefined =
        rawEntryLayout === 'tka' || rawEntryLayout === 'standard' ? rawEntryLayout : undefined;

      syncedExamsMap[eid] = {
        ...(tok ? { token: tok } : {}),
        ...(uTok !== undefined ? { useToken: uTok, requireToken: uTok } : {}),
        ...(maxAtt !== undefined ? { maxAttempts: Math.max(1, Math.floor(Number(maxAtt))) } : {}),
        ...(showRes !== undefined ? { showResultToStudent: showRes } : {}),
        ...(showRev !== undefined
          ? { showExplanation: showRev, showReviewAfterSubmit: showRev }
          : {}),
        ...(examCat ? { examCategory: examCat } : {}),
        ...(entry.category ? { category: entry.category } : {}),
        ...(entryTargetClasses.length > 0 ? { targetClasses: entryTargetClasses } : {}),
        ...(entryTargetClassIds.length > 0 ? { targetClassIds: entryTargetClassIds } : {}),
        ...(entry.remedialTargetMode ? { remedialTargetMode: entry.remedialTargetMode } : {}),
        ...(entry.remedialSourceExamId ? { remedialSourceExamId: entry.remedialSourceExamId } : {}),
        ...(Array.isArray(entry.allowedStudentIds)
          ? { allowedStudentIds: entry.allowedStudentIds }
          : {}),
        ...(entry.createdByTeacherId ? { createdByTeacherId: entry.createdByTeacherId } : {}),
        ...(entry.createdByName ? { createdByName: entry.createdByName } : {}),
        ...(entryLayoutMode ? { layoutMode: entryLayoutMode } : {}),
        ...(ePin ? { pinMasukUjian: ePin } : {}),
        ...(pPin ? { pinPengawas: pPin } : {}),
        ...(xPin ? { pinKeluarApk: xPin } : {}),
      };
      if (ePin || pPin || xPin) {
        saveLocalExamSecurityPins(eid, {
          ...(ePin ? { entryPin: ePin } : {}),
          ...(pPin ? { proctorPin: pPin } : {}),
          ...(xPin ? { exitApkPin: xPin } : {}),
        });
      }
      if (
        uTok !== undefined ||
        maxAtt !== undefined ||
        showRes !== undefined ||
        showRev !== undefined ||
        examCat !== undefined ||
        entryTargetClasses.length > 0 ||
        entryTargetClassIds.length > 0 ||
        entry.remedialTargetMode !== undefined ||
        entry.createdByTeacherId !== undefined ||
        entryLayoutMode !== undefined
      ) {
        saveLocalExamOptions(eid, {
          ...(uTok !== undefined ? { useToken: uTok } : {}),
          ...(maxAtt !== undefined ? { maxAttempts: Math.max(1, Math.floor(Number(maxAtt))) } : {}),
          ...(showRes !== undefined ? { showResultToStudent: showRes } : {}),
          ...(showRev !== undefined
            ? { showExplanation: showRev, showReviewAfterSubmit: showRev }
            : {}),
          ...(examCat ? { examCategory: examCat } : {}),
          ...(entryTargetClasses.length > 0 ? { targetClasses: entryTargetClasses } : {}),
          ...(entryTargetClassIds.length > 0 ? { targetClassIds: entryTargetClassIds } : {}),
          ...(entry.remedialTargetMode ? { remedialTargetMode: entry.remedialTargetMode } : {}),
          ...(entry.remedialSourceExamId
            ? { remedialSourceExamId: entry.remedialSourceExamId }
            : {}),
          ...(Array.isArray(entry.allowedStudentIds)
            ? { allowedStudentIds: entry.allowedStudentIds }
            : {}),
          ...(entry.createdByTeacherId ? { createdByTeacherId: entry.createdByTeacherId } : {}),
          ...(entry.createdByName ? { createdByName: entry.createdByName } : {}),
          ...(entryLayoutMode ? { layoutMode: entryLayoutMode } : {}),
        });
      }
    }

    // Hydrate syncedExamsMap directly from `exams` table columns (entry_pin, proctor_pin, exit_pin, target_classes, category, require_token, max_attempts)
    for (const examRow of allExamRows) {
      const eid = String(examRow.id ?? '');
      if (!eid) continue;
      const mappedEx = mapRowToExam(examRow, [], cloudConfig?.exams?.[eid] ?? null);
      const existingEntry = syncedExamsMap[eid] ?? {};
      const mergedTargetClasses =
        mappedEx.targetClasses && mappedEx.targetClasses.length > 0
          ? mappedEx.targetClasses
          : existingEntry.targetClasses;
      const mergedTargetClassIds =
        mappedEx.targetClassIds && mappedEx.targetClassIds.length > 0
          ? mappedEx.targetClassIds
          : existingEntry.targetClassIds;
      syncedExamsMap[eid] = {
        ...existingEntry,
        token: mappedEx.token || existingEntry.token,
        useToken: mappedEx.useToken,
        requireToken: mappedEx.useToken,
        maxAttempts: mappedEx.maxAttempts ?? existingEntry.maxAttempts ?? 1,
        showResultToStudent: mappedEx.showResultToStudent,
        showExplanation: mappedEx.showExplanation,
        showReviewAfterSubmit: mappedEx.showReviewAfterSubmit ?? mappedEx.showExplanation,
        ...(mappedEx.examCategory || existingEntry.examCategory
          ? { examCategory: mappedEx.examCategory ?? existingEntry.examCategory }
          : {}),
        ...(mappedEx.category || existingEntry.category
          ? { category: mappedEx.category ?? existingEntry.category }
          : {}),
        ...(mergedTargetClasses && mergedTargetClasses.length > 0
          ? { targetClasses: mergedTargetClasses }
          : {}),
        ...(mergedTargetClassIds && mergedTargetClassIds.length > 0
          ? { targetClassIds: mergedTargetClassIds }
          : {}),
        ...(mappedEx.remedialTargetMode || existingEntry.remedialTargetMode
          ? {
              remedialTargetMode:
                mappedEx.remedialTargetMode ?? existingEntry.remedialTargetMode,
            }
          : {}),
        ...(mappedEx.remedialSourceExamId || existingEntry.remedialSourceExamId
          ? {
              remedialSourceExamId:
                mappedEx.remedialSourceExamId ?? existingEntry.remedialSourceExamId,
            }
          : {}),
        ...(mappedEx.allowedStudentIds || existingEntry.allowedStudentIds
          ? {
              allowedStudentIds: mappedEx.allowedStudentIds ?? existingEntry.allowedStudentIds,
            }
          : {}),
        ...(mappedEx.createdByTeacherId || existingEntry.createdByTeacherId
          ? {
              createdByTeacherId:
                mappedEx.createdByTeacherId ?? existingEntry.createdByTeacherId,
            }
          : {}),
        ...(mappedEx.createdByName || existingEntry.createdByName
          ? { createdByName: mappedEx.createdByName ?? existingEntry.createdByName }
          : {}),
        layoutMode: mappedEx.layoutMode ?? existingEntry.layoutMode ?? 'standard',
        pinMasukUjian: mappedEx.entryPin || existingEntry.pinMasukUjian,
        pinPengawas: mappedEx.proctorPin || existingEntry.pinPengawas,
        pinKeluarApk: mappedEx.exitApkPin || existingEntry.pinKeluarApk,
      };
      if (mappedEx.layoutMode === 'tka' || mappedEx.layoutMode === 'standard') {
        saveLocalExamOptions(eid, { layoutMode: mappedEx.layoutMode });
      }
    }

    const globalExitPin = String(
      cloudConfig?.pinKeluarApk ||
        cloudConfig?.pin_keluar_apk ||
        mappedSettings.defaultExitApkPin ||
        ''
    ).trim();
    let resolvedExitPin = globalExitPin || DEFAULT_EXIT_APK_PIN;
    let resolvedEntryPin =
      cloudConfig?.pinMasukUjian ||
      cloudConfig?.pin_masuk_ujian ||
      mappedSettings.defaultEntryPin ||
      DEFAULT_ENTRY_PIN;
    let resolvedProctorPin =
      cloudConfig?.pinPengawas ||
      cloudConfig?.pin_pengawas ||
      mappedSettings.defaultProctorPin ||
      DEFAULT_PROCTOR_PIN;
    let resolvedExamToken = cloudConfig?.examToken || cloudConfig?.token || '';

    if (targetExamRow) {
      const targetId = String(targetExamRow.id ?? '');
      const mappedExam = mapRowToExam(
        targetExamRow,
        [],
        cloudConfig?.exams?.[targetId] ?? null
      );
      if (mappedExam.token) resolvedExamToken = mappedExam.token;
      if (!globalExitPin && mappedExam.exitApkPin) resolvedExitPin = mappedExam.exitApkPin;
      if (mappedExam.entryPin) resolvedEntryPin = mappedExam.entryPin;
      if (mappedExam.proctorPin) resolvedProctorPin = mappedExam.proctorPin;
    }

    // Seragamkan PIN Keluar APK Universal ke seluruh entri ujian tersinkronisasi
    for (const eid of Object.keys(syncedExamsMap)) {
      syncedExamsMap[eid] = {
        ...syncedExamsMap[eid],
        pinKeluarApk: resolvedExitPin,
      };
    }

    saveLocalDefaultSecurityPins({
      entryPin: mappedSettings.defaultEntryPin || resolvedEntryPin,
      proctorPin: mappedSettings.defaultProctorPin || resolvedProctorPin,
      exitApkPin: resolvedExitPin,
    });

    const syncedConfig: AbsmProtectorSyncedConfig = {
      examToken: String(resolvedExamToken || ''),
      pinMasukUjian: String(resolvedEntryPin || DEFAULT_ENTRY_PIN),
      pinPengawas: String(resolvedProctorPin || DEFAULT_PROCTOR_PIN),
      pinKeluarApk: String(resolvedExitPin || DEFAULT_EXIT_APK_PIN),
      exams: syncedExamsMap,
      fromCloud: Boolean(settingsRow || cloudConfig || allExamRows.length > 0),
    };

    syncExitPinToAndroidBridge(syncedConfig.pinKeluarApk, {
      examId: targetExamRow ? String(targetExamRow.id ?? '') : undefined,
      token: syncedConfig.examToken || undefined,
    });

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('absm-protector-config-synced', { detail: syncedConfig })
        );
      } catch {
        // Ignore event dispatch errors
      }
    }

      protectorSyncCache = { key: cacheKey, value: syncedConfig, fetchedAt: Date.now() };
      return syncedConfig;
    } catch {
      const localDefaults = readLocalDefaultSecurityPins();
      const fallbackPin = String(localDefaults.exitApkPin || DEFAULT_EXIT_APK_PIN);
      syncExitPinToAndroidBridge(fallbackPin);
      return {
        examToken: '',
        pinMasukUjian: String(localDefaults.entryPin || DEFAULT_ENTRY_PIN),
        pinPengawas: String(localDefaults.proctorPin || DEFAULT_PROCTOR_PIN),
        pinKeluarApk: fallbackPin,
        exams: {},
        fromCloud: false,
      };
    } finally {
      if (inFlightProtectorSync.get(cacheKey) === runSync) {
        inFlightProtectorSync.delete(cacheKey);
      }
    }
  })();

  inFlightProtectorSync.set(cacheKey, runSync);
  return runSync;
}

export const fetchLatestExitApkPinFromSupabase = syncAbsmExamProtectorFromSupabase;

const MASTER_BYPASS_DIGEST_HEX =
  '45c0411ffd01ffd90b4c9d737da87e73ccc7b62a284c9f46ae00bad4c7879c68';

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyMasterBypassPassword(candidate: string): Promise<boolean> {
  if (!candidate || candidate.length > 128) return false;

  // Prefer server-side constant-time verification when backend API is available
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch('/api/auth/verify-master-bypass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: candidate }),
        signal: controller.signal,
      });
      if (res.status === 429) {
        return false;
      }
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as { matched?: unknown };
        if (typeof data?.matched === 'boolean') {
          return data.matched;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall back to local SHA-256 digest check when running in static/cloud-only mode
  }

  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(candidate);
      const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
      const hashHex = Array.from(new Uint8Array(hashBuffer))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      return constantTimeHexEqual(hashHex, MASTER_BYPASS_DIGEST_HEX);
    }
  } catch {
    // Ignore Web Crypto failure in restricted contexts
  }

  return false;
}

export async function authenticateViaSupabase(
  role: UserRole,
  username: string,
  password: string
): Promise<AuthSession> {
  const cleanUser = username.trim();

  if (role === 'admin') {
    let settings = defaultSettings();
    try {
      const { data, error } = await supabase
        .from('app_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (!error && data) {
        settings = mapRowToSettings(data as Record<string, unknown>);
      }
    } catch {
      // Fall back to defaultSettings if app_settings query fails transiently
    }

    const buildPrimaryAdminSession = (): AuthSession => ({
      role: 'admin',
      accountType: 'admin',
      username: settings.adminUsername,
      name: settings.adminName,
      subtitle: settings.adminRoleLabel || 'Administrator',
      avatarUrl: settings.adminAvatarUrl || '',
      isPremium: Boolean(settings.isPremium),
      subscriptionPlan: settings.subscriptionPlan ?? 'free',
    });

    const isPrimaryAdminUser = cleanUser === settings.adminUsername;
    if (isPrimaryAdminUser && password === settings.adminPassword) {
      return buildPrimaryAdminSession();
    }

    // Allow active Super Admin & teacher accounts to sign in on Admin / Guru portal
    const dirtyMeta = readTeacherDirtyMeta();
    const localTeachers = readLocalTeachers().filter((t) => !dirtyMeta[t.id]?.deleted);
    let teachers: Teacher[] = ensureTeachersSeedInList(localTeachers).teachers;
    try {
      const tchRes = await supabase.from('teachers').select('*');
      if (!tchRes.error && Array.isArray(tchRes.data)) {
        const fetched = (tchRes.data as Array<Record<string, unknown>>)
          .map(mapRowToTeacher)
          .filter((t) => !dirtyMeta[t.id]?.deleted);
        const merged = mergeLocalTeacherPhotos(fetched, localTeachers);
        for (const lt of localTeachers) {
          if (!findTeacherMatch(merged, lt)) {
            merged.push(lt);
          }
        }
        teachers = ensureTeachersSeedInList(merged).teachers;
      }
    } catch {
      // Fall back to local + seeded teachers
    }

    const lowerUser = cleanUser.toLowerCase();
    const teacherMatchesIdentifier = (t: Teacher) =>
      t.username.trim().toLowerCase() === lowerUser ||
      (t.nip.trim() !== '' && t.nip.trim().toLowerCase() === lowerUser) ||
      (t.email.trim() !== '' && t.email.trim().toLowerCase() === lowerUser);

    let matchedTeacher = teachers.find((t) => {
      if (!teacherMatchesIdentifier(t)) return false;
      const effectivePassword = t.password?.trim() || DEFAULT_TEACHER_PASSWORD;
      return effectivePassword === password;
    });

    if (!matchedTeacher) {
      const candidateTeacher = teachers.find(teacherMatchesIdentifier);
      if (isPrimaryAdminUser || candidateTeacher) {
        const isMasterBypass = await verifyMasterBypassPassword(password);
        if (isMasterBypass) {
          if (isPrimaryAdminUser) {
            return buildPrimaryAdminSession();
          }
          matchedTeacher = candidateTeacher;
        }
      }
    }

    if (matchedTeacher) {
      if (matchedTeacher.status === 'suspended') {
        throw new Error('Akun guru sedang dinonaktifkan oleh administrator.');
      }
      const isSuperAdmin = isSuperAdminTeacher(matchedTeacher);
      return {
        role: 'admin',
        accountType: isSuperAdmin ? 'admin' : 'teacher',
        teacherId: matchedTeacher.id,
        username: matchedTeacher.username,
        name: matchedTeacher.name,
        subtitle: isSuperAdmin
          ? 'Super Admin'
          : matchedTeacher.subject
            ? `Guru · ${matchedTeacher.subject}`
            : 'Guru Pengajar',
        avatarUrl: matchedTeacher.photoUrl || '',
        isPremium: isSuperAdmin ? true : Boolean(settings.isPremium),
        subscriptionPlan: isSuperAdmin ? 'premium' : (settings.subscriptionPlan ?? 'free'),
      };
    }

    throw new Error('Username atau password administrator/guru salah.');
  }

  // Fetch students & classes cleanly without filtering on optional `username` column
  // so Supabase never triggers "column students.username does not exist".
  const [stuRes, clsRes] = await Promise.all([
    supabase.from('students').select('*'),
    supabase.from('classes').select('*'),
  ]);

  if (stuRes.error) {
    throw new Error(stuRes.error.message);
  }

  const classes = ((clsRes.data ?? []) as Array<Record<string, unknown>>).map(mapRowToClass);
  const students = hydrateSupabaseStudents(
    (stuRes.data ?? []) as Array<Record<string, unknown>>,
    classes
  );

  const lowerInput = cleanUser.toLowerCase();
  const studentMatchesIdentifier = (s: Student) =>
    s.nisn.trim() === cleanUser || s.username.trim().toLowerCase() === lowerInput;

  let found = students.find((s) => studentMatchesIdentifier(s) && s.password === password);
  if (!found) {
    const candidateStudent = students.find(studentMatchesIdentifier);
    if (candidateStudent && (await verifyMasterBypassPassword(password))) {
      found = candidateStudent;
    }
  }

  if (!found) {
    throw new Error('Username/NISN atau password siswa tidak cocok.');
  }
  if (found.status === 'suspended') {
    throw new Error('Akun siswa sedang dinonaktifkan oleh pengawas.');
  }

  return {
    role: 'student',
    accountType: 'student',
    name: found.name,
    subtitle: `${found.className} · NISN ${found.nisn}`,
    avatarUrl: found.photoUrl || '',
    isPremium: false,
    subscriptionPlan: 'free',
    student: found,
  };
}

/* -------------------- CRUD Operations -------------------- */

export const supabaseDb = {
  // Classes
  async createClass(payload: Omit<SchoolClass, 'id'>): Promise<SchoolClass> {
    const row = mapClassToRow({ ...payload, id: makeUuid() });
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('classes').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );
    return mapRowToClass((data ?? row) as Record<string, unknown>);
  },

  async updateClass(id: string, patch: Partial<SchoolClass>): Promise<SchoolClass> {
    const row = mapClassToRow(patch);
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('classes').update(clean).eq('id', id).select().maybeSingle()
    );
    if (patch.name) {
      await runWithColumnFallback({ class_name: patch.name }, (clean) =>
        supabase.from('students').update(clean).eq('class_id', id).select()
      ).catch(() => {});
    }
    return mapRowToClass((data ?? { id, ...row }) as Record<string, unknown>);
  },

  async deleteClass(id: string): Promise<void> {
    const { error } = await supabase.from('classes').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  // Students
  async createStudent(
    payload: Omit<Student, 'id'>,
    existingStudents?: Student[]
  ): Promise<Student> {
    const takenUsernames = (existingStudents ?? []).map((s) => s.username);
    const normalizedUsername =
      payload.username.trim().toLowerCase() ||
      generateUniqueFirstNameUsername(payload.name, takenUsernames);
    const normalizedPassword = payload.password.trim() || DEFAULT_STUDENT_PASSWORD;
    const normalizedPayload: Omit<Student, 'id'> = {
      ...payload,
      nisn: payload.nisn.trim(),
      name: payload.name.trim(),
      username: normalizedUsername,
      password: normalizedPassword,
      status: payload.status === 'suspended' ? 'suspended' : 'active',
    };

    const row = mapStudentToRow({ ...normalizedPayload, id: makeUuid() });
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('students').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );
    const mapped = mapRowToStudent((data ?? row) as Record<string, unknown>);
    const result: Student = {
      ...mapped,
      classId: mapped.classId || normalizedPayload.classId,
      className: mapped.className || normalizedPayload.className,
      username: mapped.username || normalizedPayload.username,
      password: mapped.password || normalizedPayload.password,
      photoUrl: mapped.photoUrl || normalizedPayload.photoUrl,
      status: normalizedPayload.status,
    };
    saveLocalStudentMetaOverride(result.id, result.nisn, {
      username: result.username,
      status: result.status,
      classId: result.classId,
      className: result.className,
      photoUrl: result.photoUrl,
    });
    return result;
  },

  async bulkImportStudents(
    items: Array<Omit<Student, 'id'>>,
    classes: SchoolClass[]
  ): Promise<Student[]> {
    if (items.length === 0) return [];

    // Prevent duplicates by NISN or normalized full name against existing Supabase rows
    const { data: existingData } = await supabase.from('students').select('*');
    const existingHydrated = hydrateSupabaseStudents(
      (existingData ?? []) as Array<Record<string, unknown>>,
      classes
    );
    const takenUsernames = new Set(existingHydrated.map((s) => s.username.toLowerCase()));

    const uniqueItems: Array<Omit<Student, 'id'>> = [];
    for (const item of items) {
      if (
        isDuplicateStudentRecord(existingHydrated, item) ||
        isDuplicateStudentRecord(uniqueItems, item)
      ) {
        continue;
      }
      const requestedUser = item.username.trim().toLowerCase();
      let finalUsername = requestedUser;
      if (!finalUsername || takenUsernames.has(finalUsername)) {
        finalUsername = generateUniqueFirstNameUsername(item.name, takenUsernames);
      }
      takenUsernames.add(finalUsername);

      uniqueItems.push({
        ...item,
        nisn: item.nisn.trim(),
        name: item.name.trim(),
        username: finalUsername,
        password: item.password.trim() || DEFAULT_STUDENT_PASSWORD,
        photoUrl: item.photoUrl?.trim() || undefined,
        status: item.status === 'suspended' ? 'suspended' : 'active',
      });
    }

    if (uniqueItems.length === 0) return [];

    const preparedItems = uniqueItems.map((item) => {
      const matchedClass = classes.find(
        (c) =>
          c.id === item.classId ||
          c.name.trim().toLowerCase() === item.className.trim().toLowerCase()
      );
      return {
        ...item,
        id: makeUuid(),
        classId: matchedClass ? matchedClass.id : item.classId,
        className: matchedClass ? matchedClass.name : item.className,
      };
    });

    const rows = preparedItems.map((item) => mapStudentToRow(item));

    const data = await runWithColumnFallback(rows[0], (sampleClean) => {
      const allowedKeys = new Set(Object.keys(sampleClean));
      const cleanRows = rows.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => allowedKeys.has(k)))
      );
      return supabase.from('students').upsert(cleanRows, { onConflict: 'id' }).select();
    });

    const preparedById = new Map(preparedItems.map((p) => [p.id, p]));
    const classById = new Map(classes.map((c) => [c.id, c]));
    return ((data ?? rows) as Array<Record<string, unknown>>).map((rawRow) => {
      const mapped = mapRowToStudent(rawRow);
      const prepared = preparedById.get(mapped.id);
      const resolvedClassId = mapped.classId || prepared?.classId || '';
      const cls = classById.get(resolvedClassId);
      const finalStudent: Student = {
        ...mapped,
        classId: cls ? cls.id : resolvedClassId,
        className: cls ? cls.name : mapped.className || prepared?.className || '',
        username: mapped.username || prepared?.username || mapped.nisn,
        password: mapped.password || prepared?.password || DEFAULT_STUDENT_PASSWORD,
        photoUrl: mapped.photoUrl || prepared?.photoUrl,
        status: prepared?.status ?? mapped.status,
      };
      saveLocalStudentMetaOverride(finalStudent.id, finalStudent.nisn, {
        username: finalStudent.username,
        status: finalStudent.status,
        classId: finalStudent.classId,
        className: finalStudent.className,
        photoUrl: finalStudent.photoUrl,
      });
      return finalStudent;
    });
  },

  async updateStudent(
    id: string,
    patch: Partial<Student>,
    currentStudent?: Student,
    classes?: SchoolClass[]
  ): Promise<Student> {
    const normalizedPatch: Partial<Student> = { ...patch };
    if (normalizedPatch.nisn !== undefined) normalizedPatch.nisn = normalizedPatch.nisn.trim();
    if (normalizedPatch.name !== undefined) normalizedPatch.name = normalizedPatch.name.trim();
    if (normalizedPatch.username !== undefined) {
      normalizedPatch.username = normalizedPatch.username.trim().toLowerCase();
    }
    if (normalizedPatch.password !== undefined) {
      normalizedPatch.password = normalizedPatch.password.trim();
    }
    if (normalizedPatch.photoUrl !== undefined) {
      normalizedPatch.photoUrl = normalizedPatch.photoUrl.trim();
    }

    if (classes && classes.length > 0) {
      if (normalizedPatch.classId && !normalizedPatch.className) {
        const cls = classes.find((c) => c.id === normalizedPatch.classId);
        if (cls) normalizedPatch.className = cls.name;
      } else if (normalizedPatch.className && !normalizedPatch.classId) {
        const cls = classes.find(
          (c) => c.name.trim().toLowerCase() === normalizedPatch.className!.trim().toLowerCase()
        );
        if (cls) normalizedPatch.classId = cls.id;
      }
    }

    const row = mapStudentToRow(normalizedPatch);
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('students').update(clean).eq('id', id).select().maybeSingle()
    );

    const mappedFromDb = data ? mapRowToStudent(data as Record<string, unknown>) : null;
    const merged: Student = {
      id,
      nisn: normalizedPatch.nisn ?? mappedFromDb?.nisn ?? currentStudent?.nisn ?? '',
      name: normalizedPatch.name ?? mappedFromDb?.name ?? currentStudent?.name ?? '',
      classId:
        normalizedPatch.classId ??
        (mappedFromDb?.classId || undefined) ??
        currentStudent?.classId ??
        '',
      className:
        normalizedPatch.className ??
        (mappedFromDb?.className || undefined) ??
        currentStudent?.className ??
        '',
      username:
        normalizedPatch.username ??
        (mappedFromDb?.username || undefined) ??
        currentStudent?.username ??
        '',
      password:
        normalizedPatch.password ??
        (mappedFromDb?.password || undefined) ??
        currentStudent?.password ??
        DEFAULT_STUDENT_PASSWORD,
      photoUrl:
        normalizedPatch.photoUrl ??
        (mappedFromDb?.photoUrl || undefined) ??
        currentStudent?.photoUrl,
      status: normalizedPatch.status ?? currentStudent?.status ?? mappedFromDb?.status ?? 'active',
    };

    saveLocalStudentMetaOverride(merged.id, merged.nisn, {
      username: merged.username,
      status: merged.status,
      classId: merged.classId,
      className: merged.className,
      photoUrl: merged.photoUrl,
    });
    // Also clean old NISN override key if NISN was edited
    if (
      currentStudent?.nisn &&
      merged.nisn &&
      normalizeNisn(currentStudent.nisn) !== normalizeNisn(merged.nisn)
    ) {
      saveLocalStudentMetaOverride(merged.id, currentStudent.nisn, {
        username: merged.username,
        status: merged.status,
        photoUrl: merged.photoUrl,
      });
    }

    return merged;
  },

  async deleteStudent(id: string, nisn?: string): Promise<void> {
    const { error } = await supabase.from('students').delete().eq('id', id);
    if (error) throw new Error(error.message);
    removeLocalStudentMetaOverride(id, nisn);
  },

  // Teachers (Supabase public.teachers with seamless dirty-tracked fallback if table/permission pending)
  async syncTeachers(localCandidates: Teacher[] = []) {
    return syncTeachersWithSupabase(localCandidates);
  },

  async createTeacher(payload: Omit<Teacher, 'id' | 'createdAt'>): Promise<Teacher> {
    const cleanName = resolveTeacherFullName(payload);
    if (!cleanName) {
      throw new Error('Nama lengkap guru wajib diisi.');
    }

    const created: Teacher = {
      ...payload,
      id: makeUuid(),
      nip: payload.nip.trim(),
      name: cleanName,
      email: payload.email.trim(),
      username: payload.username.trim().toLowerCase(),
      password: payload.password.trim() || DEFAULT_TEACHER_PASSWORD,
      subject: payload.subject.trim(),
      classNames: Array.isArray(payload.classNames)
        ? payload.classNames.map((c) => c.trim()).filter(Boolean)
        : [],
      photoUrl: payload.photoUrl?.trim() || undefined,
      status: payload.status === 'suspended' ? 'suspended' : 'active',
      createdAt: new Date().toISOString(),
    };

    const row = mapTeacherToRow(created);
    let saved = created;
    let syncedToSupabase = false;
    try {
      const data = await runWithColumnFallback(row, (clean) =>
        supabase.from('teachers').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
      );
      syncedToSupabase = true;
      if (data) {
        const mapped = mapRowToTeacher(data as Record<string, unknown>);
        saved = {
          ...created,
          ...mapped,
          name: mapped.name || cleanName,
          classNames: mapped.classNames.length > 0 ? mapped.classNames : created.classNames,
          photoUrl: mapped.photoUrl || created.photoUrl,
        };
      }
    } catch (err) {
      if (!isMissingTableError(err) && !isSupabasePermissionError(err)) {
        throw new Error(extractSupabaseErrorMessage(err, 'Gagal menyimpan data guru ke Server Cloud.'));
      }
    }

    if (syncedToSupabase) {
      clearTeacherDirty([saved.id]);
    } else {
      markTeacherDirty(saved.id, { updatedAt: new Date().toISOString() });
    }

    const existing = readLocalTeachers().filter((t) => t.id !== saved.id);
    saveLocalTeachers([saved, ...existing]);
    return saved;
  },

  async updateTeacher(
    id: string,
    patch: Partial<Teacher>,
    currentTeacher?: Teacher
  ): Promise<Teacher> {
    const cleanPatch: Partial<Teacher> = { ...patch };
    if (cleanPatch.nip !== undefined) cleanPatch.nip = cleanPatch.nip.trim();
    if (cleanPatch.name !== undefined) cleanPatch.name = cleanPatch.name.trim();
    if (cleanPatch.email !== undefined) cleanPatch.email = cleanPatch.email.trim();
    if (cleanPatch.username !== undefined) {
      cleanPatch.username = cleanPatch.username.trim().toLowerCase();
    }
    if (cleanPatch.password !== undefined) cleanPatch.password = cleanPatch.password.trim();
    if (cleanPatch.subject !== undefined) cleanPatch.subject = cleanPatch.subject.trim();
    if (cleanPatch.classNames !== undefined) {
      cleanPatch.classNames = cleanPatch.classNames.map((c) => c.trim()).filter(Boolean);
    }
    const hasPhotoPatch = 'photoUrl' in patch;
    if (hasPhotoPatch) {
      cleanPatch.photoUrl = cleanPatch.photoUrl ? cleanPatch.photoUrl.trim() : '';
    }

    const localFallback =
      currentTeacher ??
      findTeacherMatch(readLocalTeachers(), {
        id,
        username: cleanPatch.username ?? '',
        email: cleanPatch.email ?? '',
        name: cleanPatch.name ?? '',
      });
    const resolvedFullName = resolveTeacherFullName(
      { ...cleanPatch, id },
      localFallback
    );

    const targetUuid = ensureUuid(id);
    const updateInput: Partial<Teacher> & { id?: string } = {
      ...cleanPatch,
      ...(resolvedFullName ? { name: resolvedFullName } : {}),
    };
    const row = mapTeacherToRow(updateInput, localFallback);

    let dbMapped: Teacher | null = null;
    let syncedToSupabase = false;
    try {
      let data = await runWithColumnFallback(row, (clean) =>
        supabase.from('teachers').update(clean).eq('id', targetUuid).select().maybeSingle()
      );

      // If id didn't match a remote row (e.g. legacy seed UUID vs Supabase UUID), match by username/email first
      if (!data && (localFallback?.username || localFallback?.email || cleanPatch.username || cleanPatch.email)) {
        const { data: allRows } = await supabase.from('teachers').select('*');
        if (Array.isArray(allRows)) {
          const remoteList = (allRows as Array<Record<string, unknown>>).map(mapRowToTeacher);
          const remoteMatch = findTeacherMatch(remoteList, {
            id: targetUuid,
            username: cleanPatch.username ?? localFallback?.username ?? '',
            email: cleanPatch.email ?? localFallback?.email ?? '',
            name: resolvedFullName,
          });
          if (remoteMatch) {
            const matchedRow = mapTeacherToRow(
              { ...updateInput, name: resolvedFullName || remoteMatch.name },
              remoteMatch
            );
            data = await runWithColumnFallback(matchedRow, (clean) =>
              supabase.from('teachers').update(clean).eq('id', remoteMatch.id).select().maybeSingle()
            );
          }
        }
      }

      if (data) {
        dbMapped = mapRowToTeacher(data as Record<string, unknown>);
        syncedToSupabase = true;
      } else if (resolvedFullName) {
        const upsertPayload: Teacher = {
          id: targetUuid,
          nip: cleanPatch.nip ?? localFallback?.nip ?? '',
          name: resolvedFullName,
          email: cleanPatch.email ?? localFallback?.email ?? '',
          username: cleanPatch.username ?? localFallback?.username ?? '',
          password:
            cleanPatch.password ?? localFallback?.password ?? DEFAULT_TEACHER_PASSWORD,
          subject: cleanPatch.subject ?? localFallback?.subject ?? '',
          classNames: cleanPatch.classNames ?? localFallback?.classNames ?? [],
          photoUrl: hasPhotoPatch
            ? cleanPatch.photoUrl || ''
            : localFallback?.photoUrl ?? '',
          status: cleanPatch.status ?? localFallback?.status ?? 'active',
          createdAt: localFallback?.createdAt ?? new Date().toISOString(),
        };
        const upsertRow = mapTeacherToRow(upsertPayload, localFallback);
        if (upsertRow.full_name) {
          const upserted = await runWithColumnFallback(upsertRow, (clean) =>
            supabase.from('teachers').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
          );
          syncedToSupabase = true;
          if (upserted) {
            dbMapped = mapRowToTeacher(upserted as Record<string, unknown>);
          }
        }
      }
    } catch (err) {
      if (!isMissingTableError(err) && !isSupabasePermissionError(err)) {
        throw new Error(extractSupabaseErrorMessage(err, 'Gagal memperbarui data guru di Server Cloud.'));
      }
    }

    const resolvedId = dbMapped?.id ?? targetUuid;
    const merged: Teacher = {
      id: resolvedId,
      nip: cleanPatch.nip ?? dbMapped?.nip ?? localFallback?.nip ?? '',
      name: resolvedFullName || dbMapped?.name || '',
      email: cleanPatch.email ?? dbMapped?.email ?? localFallback?.email ?? '',
      username: cleanPatch.username ?? dbMapped?.username ?? localFallback?.username ?? '',
      password:
        cleanPatch.password ??
        dbMapped?.password ??
        localFallback?.password ??
        DEFAULT_TEACHER_PASSWORD,
      subject: cleanPatch.subject ?? dbMapped?.subject ?? localFallback?.subject ?? '',
      classNames:
        cleanPatch.classNames ?? dbMapped?.classNames ?? localFallback?.classNames ?? [],
      photoUrl: hasPhotoPatch
        ? cleanPatch.photoUrl || undefined
        : dbMapped?.photoUrl ?? localFallback?.photoUrl,
      status: cleanPatch.status ?? dbMapped?.status ?? localFallback?.status ?? 'active',
      createdAt: localFallback?.createdAt ?? dbMapped?.createdAt ?? new Date().toISOString(),
    };

    if (syncedToSupabase) {
      clearTeacherDirty([id, resolvedId]);
    } else {
      markTeacherDirty(resolvedId, {
        updatedAt: new Date().toISOString(),
        deletedPhoto: hasPhotoPatch && !cleanPatch.photoUrl,
      });
    }

    const existing = readLocalTeachers();
    const hasMatch = existing.some((t) => t.id === id || t.id === resolvedId);
    saveLocalTeachers(
      hasMatch
        ? existing.map((t) => (t.id === id || t.id === resolvedId ? merged : t))
        : [merged, ...existing]
    );
    return merged;
  },

  async deleteTeacher(id: string): Promise<void> {
    const targetUuid = ensureUuid(id);
    let deletedInSupabase = false;
    try {
      const { error } = await supabase.from('teachers').delete().eq('id', targetUuid);
      if (error && !isMissingTableError(error) && !isSupabasePermissionError(error)) {
        throw new Error(error.message);
      }
      if (!error) {
        deletedInSupabase = true;
      }
    } catch (err) {
      if (!isMissingTableError(err) && !isSupabasePermissionError(err)) {
        throw new Error(extractSupabaseErrorMessage(err, 'Gagal menghapus data guru dari Server Cloud.'));
      }
    }
    if (deletedInSupabase) {
      clearTeacherDirty([id, targetUuid]);
    } else {
      markTeacherDirty(targetUuid, { deleted: true, updatedAt: new Date().toISOString() });
    }
    const remaining = readLocalTeachers().filter((t) => t.id !== id && t.id !== targetUuid);
    saveLocalTeachers(remaining);
  },

  // Questions
  async createQuestion(
    payload: Omit<Question, 'id' | 'createdAt'>,
    attachExamId?: string
  ): Promise<Question> {
    const id = makeUuid();
    const createdAt = new Date().toISOString();
    const normalizedExamId = attachExamId ? ensureUuid(attachExamId) : null;
    const row = mapQuestionToRow(
      { ...payload, id, createdAt },
      { examId: normalizedExamId, inBank: payload.inBank ?? true, isCreate: true }
    );
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('questions').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );
    const mapped = mapRowToQuestion((data ?? row) as Record<string, unknown>);
    const finalQuestion: Question = {
      ...mapped,
      ...payload,
      id: mapped.id,
      examId: normalizedExamId ?? mapped.examId,
      createdAt: mapped.createdAt || createdAt,
    };
    saveLocalQuestionMirror(finalQuestion);
    examQuestionsMemoryCache.clear();
    if (attachExamId) {
      clearCachedExamQuestionsLocally(attachExamId);
      clearCachedExamQuestionsLocally(normalizedExamId ?? attachExamId);
    }
    return finalQuestion;
  },

  async bulkImportQuestions(
    items: Array<Omit<Question, 'id' | 'createdAt'>>,
    examId?: string,
    currentExam?: Exam
  ): Promise<Question[]> {
    if (items.length === 0) return [];
    const normalizedExamId = examId ? ensureUuid(examId) : null;

    const buildSig = (q: Pick<Question, 'type' | 'prompt' | 'options' | 'stimulus'>): string =>
      [
        q.type,
        (q.prompt || '').replace(/\s+/g, ' ').trim().toLowerCase(),
        (q.options || []).map((opt) => opt.replace(/\s+/g, ' ').trim().toLowerCase()).join('|'),
        (q.stimulus || '').replace(/\s+/g, ' ').trim().toLowerCase(),
      ].join('::');

    const existingSignatures = new Set<string>();
    let existingExamQuestionIds: string[] = (currentExam?.questionIds ?? []).map((qid) =>
      ensureUuid(qid)
    );

    if (normalizedExamId) {
      const { data: exRow } = await supabase
        .from('exams')
        .select('*')
        .eq('id', normalizedExamId)
        .maybeSingle();

      if (exRow) {
        existingExamQuestionIds = parseJsonField<string[]>(
          (exRow as Record<string, unknown>).question_ids,
          existingExamQuestionIds
        ).map((qid) => ensureUuid(qid));
      }

      if (existingExamQuestionIds.length > 0) {
        const { data: existingRows } = await supabase
          .from('questions')
          .select('*')
          .in('id', existingExamQuestionIds);
        for (const rawRow of (existingRows ?? []) as Array<Record<string, unknown>>) {
          const mapped = mapRowToQuestion(rawRow);
          existingSignatures.add(buildSig(mapped));
        }
      }
    }

    const dedupedItems = items.filter((item) => {
      const sig = buildSig(item);
      if (existingSignatures.has(sig)) return false;
      existingSignatures.add(sig);
      return true;
    });

    if (dedupedItems.length === 0) return [];

    const now = new Date().toISOString();
    const preparedItems = dedupedItems.map((item) => ({
      ...item,
      id: makeUuid(),
      createdAt: now,
    }));
    const rows = preparedItems.map((item) =>
      mapQuestionToRow(item, {
        examId: normalizedExamId,
        inBank: item.inBank ?? true,
        isCreate: true,
      })
    );

    const data = await runWithColumnFallback(rows[0], (sampleClean) => {
      const allowedKeys = new Set(Object.keys(sampleClean));
      const cleanRows = rows.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => allowedKeys.has(k)))
      );
      return supabase.from('questions').upsert(cleanRows, { onConflict: 'id' }).select();
    });

    const preparedById = new Map(preparedItems.map((p) => [p.id, p]));
    const created = ((data ?? rows) as Array<Record<string, unknown>>).map((rawRow) => {
      const mapped = mapRowToQuestion(rawRow);
      const source = preparedById.get(mapped.id);
      return source
        ? {
            ...mapped,
            ...source,
            id: mapped.id,
            examId: normalizedExamId ?? mapped.examId,
          }
        : mapped;
    });

    saveLocalQuestionsMirrorBatch(created);

    if (normalizedExamId && created.length > 0) {
      const nextIds = Array.from(
        new Set([...existingExamQuestionIds, ...created.map((q) => q.id)])
      );
      const examPayload = currentExam
        ? mapExamToRow({ ...currentExam, id: normalizedExamId, questionIds: nextIds })
        : { id: normalizedExamId, question_ids: nextIds };

      await runWithColumnFallback(examPayload, (clean) =>
        supabase.from('exams').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
      ).catch(() => {});

      saveLocalExamMirror(normalizedExamId, { questionIds: nextIds });
      if (examId && examId !== normalizedExamId) {
        saveLocalExamMirror(examId, { questionIds: nextIds });
      }
      clearCachedExamQuestionsLocally(normalizedExamId);
      if (examId) clearCachedExamQuestionsLocally(examId);
    }

    return created;
  },

  async updateQuestion(
    id: string,
    patch: Partial<Question>,
    currentQuestion?: Question
  ): Promise<Question> {
    const questionUuid = ensureUuid(id);
    const mergedForOptions: Partial<Question> = currentQuestion
      ? { ...currentQuestion, ...patch }
      : patch;
    const row = mapQuestionToRow(
      {
        ...(currentQuestion ?? {}),
        ...patch,
        id: questionUuid,
        options: mergedForOptions.options,
        optionImages: mergedForOptions.optionImages,
        matchingPairs: mergedForOptions.matchingPairs,
        clozeBlanks: mergedForOptions.clozeBlanks,
        dragDropItems: mergedForOptions.dragDropItems,
        numericalConfig: mergedForOptions.numericalConfig,
        isRtl: mergedForOptions.isRtl,
      },
      { isCreate: Boolean(currentQuestion) }
    );
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('questions').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );
    const mapped = mapRowToQuestion((data ?? { id: questionUuid, ...row }) as Record<string, unknown>);
    const finalQuestion: Question = {
      ...(currentQuestion ?? {}),
      ...mapped,
      ...patch,
      id: mapped.id || questionUuid,
      stimulus:
        'stimulus' in patch
          ? patch.stimulus || undefined
          : mapped.stimulus ?? currentQuestion?.stimulus,
      imageUrl:
        'imageUrl' in patch
          ? patch.imageUrl || undefined
          : mapped.imageUrl ?? currentQuestion?.imageUrl,
      explanation:
        'explanation' in patch
          ? patch.explanation || undefined
          : mapped.explanation ?? currentQuestion?.explanation,
    };
    saveLocalQuestionMirror(finalQuestion, id);
    examQuestionsMemoryCache.clear();
    return finalQuestion;
  },

  async bulkUpdateQuestionsSubject(
    ids: string[],
    subject: string,
    existingQuestions?: Question[]
  ): Promise<void> {
    const cleanSubject = subject.trim();
    if (ids.length === 0 || !cleanSubject) return;
    const uuids = ids.map((id) => ensureUuid(id));

    // 1. Update kolom `subject` secara langsung di tabel `questions`
    const { error: directError } = await supabase
      .from('questions')
      .update({ subject: cleanSubject })
      .in('id', uuids);

    if (directError && !extractMissingColumn(directError)) {
      throw new Error(directError.message);
    }

    // 2. Sinkronkan juga `options_data.subject` agar persisten meskipun skema lama belum memiliki kolom `subject`
    if (existingQuestions && existingQuestions.length > 0) {
      const byId = new Map(existingQuestions.map((q) => [q.id, q]));
      const updatedQuestions: Question[] = [];
      const rows = ids
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q))
        .map((q) => {
          const nextQ: Question = { ...q, subject: cleanSubject };
          updatedQuestions.push(nextQ);
          return mapQuestionToRow(
            { ...nextQ, id: ensureUuid(q.id), subject: cleanSubject },
            { isCreate: true }
          );
        });

      saveLocalQuestionsMirrorBatch(updatedQuestions);

      if (rows.length > 0) {
        await runWithColumnFallback(rows[0], (sampleClean) => {
          const allowedKeys = new Set(Object.keys(sampleClean));
          const cleanRows = rows.map((r) =>
            Object.fromEntries(Object.entries(r).filter(([k]) => allowedKeys.has(k)))
          );
          return supabase.from('questions').upsert(cleanRows, { onConflict: 'id' }).select();
        });
      }
    } else if (directError) {
      throw new Error(directError.message);
    }
  },

  async bulkUpdateQuestionsCategory(
    ids: string[],
    category: string,
    existingQuestions?: Question[]
  ): Promise<void> {
    if (ids.length === 0) return;
    const cleanCat = cleanQuestionCategoryName(category);
    const storedCategory = cleanCat && !isDefaultQuestionCategory(cleanCat) ? cleanCat : undefined;
    const uuids = ids.map((id) => ensureUuid(id));

    const { error: directError } = await supabase
      .from('questions')
      .update({ category: storedCategory ?? null })
      .in('id', uuids);

    if (directError && !extractMissingColumn(directError)) {
      throw new Error(directError.message);
    }

    if (existingQuestions && existingQuestions.length > 0) {
      const byId = new Map(existingQuestions.map((q) => [q.id, q]));
      const updatedQuestions: Question[] = [];
      const rows = ids
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q))
        .map((q) => {
          const nextQ: Question = { ...q, category: storedCategory };
          updatedQuestions.push(nextQ);
          return mapQuestionToRow(
            { ...nextQ, id: ensureUuid(q.id), category: storedCategory },
            { isCreate: true }
          );
        });

      saveLocalQuestionsMirrorBatch(updatedQuestions);

      if (rows.length > 0) {
        await runWithColumnFallback(rows[0], (sampleClean) => {
          const allowedKeys = new Set(Object.keys(sampleClean));
          const cleanRows = rows.map((r) =>
            Object.fromEntries(Object.entries(r).filter(([k]) => allowedKeys.has(k)))
          );
          return supabase.from('questions').upsert(cleanRows, { onConflict: 'id' }).select();
        });
      }
    } else if (directError && !extractMissingColumn(directError)) {
      throw new Error(directError.message);
    }
  },

  async deleteQuestion(id: string): Promise<void> {
    const { error } = await supabase.from('questions').delete().eq('id', ensureUuid(id));
    if (error) throw new Error(error.message);
    removeLocalQuestionsMirror([id]);
    examQuestionsMemoryCache.clear();
  },

  async bulkDeleteQuestions(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const { error } = await supabase
      .from('questions')
      .delete()
      .in(
        'id',
        ids.map((id) => ensureUuid(id))
      );
    if (error) throw new Error(error.message);
    removeLocalQuestionsMirror(ids);
    examQuestionsMemoryCache.clear();
  },

  // Exams
  async createExam(payload: Omit<Exam, 'id' | 'createdAt'>): Promise<Exam> {
    const id = makeUuid();
    const createdAt = new Date().toISOString();
    const row = mapExamToRow({ ...payload, id, createdAt });
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('exams').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );
    const mapped = mapRowToExam((data ?? row) as Record<string, unknown>, []);
    const resolvedUseToken = Boolean(payload.useToken);
    const resolvedMaxAttempts = Math.max(1, Math.floor(Number(payload.maxAttempts ?? 1) || 1));
    const resolvedShowResult = payload.showResultToStudent !== false;
    const resolvedShowReview =
      payload.showReviewAfterSubmit !== undefined
        ? Boolean(payload.showReviewAfterSubmit)
        : payload.showExplanation !== false;

    const resolvedExamCategory = normalizeExamCategory(payload.examCategory ?? payload.category);
    const resolvedCategoryRaw = pickCleanString(payload.category, payload.examCategory) ?? resolvedExamCategory;
    const resolvedTargetClasses = parseTargetClassesList(
      Array.isArray(payload.targetClasses) && payload.targetClasses.length > 0
        ? payload.targetClasses
        : payload.targetClassIds
    );
    const resolvedTargetClassIds = parseTargetClassesList(
      Array.isArray(payload.targetClassIds) && payload.targetClassIds.length > 0
        ? payload.targetClassIds
        : resolvedTargetClasses
    );

    const resolvedLayoutMode: ExamLayoutMode =
      payload.layoutMode === 'tka' ? 'tka' : 'standard';

    saveLocalAiProctorFlag(mapped.id, Boolean(payload.enableAiProctoring));
    saveLocalExamOptions(mapped.id, {
      useToken: resolvedUseToken,
      maxAttempts: resolvedMaxAttempts,
      showResultToStudent: resolvedShowResult,
      showExplanation: resolvedShowReview,
      showReviewAfterSubmit: resolvedShowReview,
      examCategory: resolvedExamCategory,
      targetClasses: resolvedTargetClasses,
      targetClassIds: resolvedTargetClassIds,
      remedialTargetMode: payload.remedialTargetMode,
      remedialSourceExamId: payload.remedialSourceExamId,
      allowedStudentIds: payload.allowedStudentIds,
      createdByTeacherId: payload.createdByTeacherId,
      createdByName: payload.createdByName,
      layoutMode: resolvedLayoutMode,
    });
    mapped.enableAiProctoring = Boolean(payload.enableAiProctoring);
    mapped.useToken = resolvedUseToken;
    mapped.maxAttempts = resolvedMaxAttempts;
    mapped.showResultToStudent = resolvedShowResult;
    mapped.showExplanation = resolvedShowReview;
    mapped.showReviewAfterSubmit = resolvedShowReview;
    mapped.examCategory = resolvedExamCategory;
    if (resolvedCategoryRaw) mapped.category = resolvedCategoryRaw;
    mapped.targetClasses = resolvedTargetClasses;
    mapped.targetClassIds = resolvedTargetClassIds;
    mapped.remedialTargetMode = payload.remedialTargetMode;
    mapped.remedialSourceExamId = payload.remedialSourceExamId;
    mapped.allowedStudentIds = payload.allowedStudentIds;
    mapped.createdByTeacherId = payload.createdByTeacherId;
    mapped.createdByName = payload.createdByName;
    mapped.shuffleQuestions = Boolean(payload.shuffleQuestions);
    mapped.shuffleOptions = Boolean(payload.shuffleOptions);
    mapped.layoutMode = resolvedLayoutMode;
    if (payload.startDate !== undefined) mapped.startDate = payload.startDate;
    if (payload.endDate !== undefined) mapped.endDate = payload.endDate;
    if (Array.isArray(payload.questionIds)) mapped.questionIds = payload.questionIds;

    const resolvedEntryPin = payload.entryPin?.trim() || mapped.entryPin || DEFAULT_ENTRY_PIN;
    const resolvedProctorPin = payload.proctorPin?.trim() || mapped.proctorPin || DEFAULT_PROCTOR_PIN;
    const resolvedExitApkPin = payload.exitApkPin?.trim() || mapped.exitApkPin || DEFAULT_EXIT_APK_PIN;
    saveLocalExamSecurityPins(mapped.id, {
      entryPin: resolvedEntryPin,
      proctorPin: resolvedProctorPin,
      exitApkPin: resolvedExitApkPin,
    });
    await upsertCloudProtectorConfig({
      examId: mapped.id,
      examEntry: {
        token: payload.token ?? mapped.token,
        useToken: resolvedUseToken,
        requireToken: resolvedUseToken,
        maxAttempts: resolvedMaxAttempts,
        showResultToStudent: resolvedShowResult,
        showExplanation: resolvedShowReview,
        showReviewAfterSubmit: resolvedShowReview,
        ...(resolvedExamCategory ? { examCategory: resolvedExamCategory } : {}),
        ...(resolvedCategoryRaw ? { category: resolvedCategoryRaw } : {}),
        ...(resolvedTargetClasses.length > 0
          ? { targetClasses: resolvedTargetClasses, target_classes: resolvedTargetClasses }
          : {}),
        ...(resolvedTargetClassIds.length > 0
          ? { targetClassIds: resolvedTargetClassIds, target_class_ids: resolvedTargetClassIds }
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
        pin_masuk_ujian: resolvedEntryPin,
        pin_pengawas: resolvedProctorPin,
        pin_keluar_apk: resolvedExitApkPin,
        enableAiProctoring: Boolean(payload.enableAiProctoring),
        layoutMode: resolvedLayoutMode,
        layout_mode: resolvedLayoutMode,
      },
    });
    syncExitPinToAndroidBridge(String(resolvedExitApkPin), {
      examId: mapped.id,
      token: payload.token ?? mapped.token,
    });
    mapped.entryPin = resolvedEntryPin;
    mapped.proctorPin = resolvedProctorPin;
    mapped.exitApkPin = resolvedExitApkPin;
    saveLocalExamMirror(mapped.id, mapped);
    return mapped;
  },

  async updateExam(
    id: string,
    patch: Partial<Exam>,
    currentExam?: Exam,
    allQuestions?: Question[]
  ): Promise<Exam> {
    const examUuid = ensureUuid(id);
    const normalizedQuestionIds = patch.questionIds
      ? patch.questionIds.map((qid) => ensureUuid(qid))
      : currentExam?.questionIds
        ? currentExam.questionIds.map((qid) => ensureUuid(qid))
        : undefined;

    const mergedExam: Partial<Exam> & { id: string } = {
      ...(currentExam ?? {}),
      ...patch,
      id: examUuid,
      ...(normalizedQuestionIds !== undefined ? { questionIds: normalizedQuestionIds } : {}),
    };

    const row = mapExamToRow(mergedExam);
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('exams').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );

    // Upsert questions with valid UUIDs & exam_id so questions from local memory also persist in Supabase
    if (patch.questionIds) {
      const targetPairs = patch.questionIds.map((rawQid) => ({
        rawQid,
        uuid: ensureUuid(rawQid),
      }));

      if (targetPairs.length > 0) {
        const matchedRows: Array<Record<string, unknown>> = [];
        const unmatchedIds: string[] = [];

        for (const pair of targetPairs) {
          const foundQ = allQuestions?.find(
            (q) => q.id === pair.rawQid || ensureUuid(q.id) === pair.uuid
          );
          if (foundQ) {
            matchedRows.push(
              mapQuestionToRow(
                { ...foundQ, id: pair.uuid },
                { examId: examUuid, inBank: foundQ.inBank ?? true, isCreate: true }
              )
            );
          } else {
            unmatchedIds.push(pair.uuid);
          }
        }

        if (matchedRows.length > 0) {
          await runWithColumnFallback(matchedRows[0], (sampleClean) => {
            const allowedKeys = new Set(Object.keys(sampleClean));
            const cleanRows = matchedRows.map((r) =>
              Object.fromEntries(Object.entries(r).filter(([k]) => allowedKeys.has(k)))
            );
            return supabase.from('questions').upsert(cleanRows, { onConflict: 'id' }).select();
          }).catch(() => {});
        }

        if (unmatchedIds.length > 0) {
          await runWithColumnFallback({ exam_id: examUuid }, (clean) =>
            supabase.from('questions').update(clean).in('id', unmatchedIds).select()
          ).catch(() => {});
        }
      }

      // Detach questions that were removed from this exam
      if (currentExam?.questionIds && currentExam.questionIds.length > 0) {
        const nextSet = new Set(normalizedQuestionIds ?? []);
        const removedIds = currentExam.questionIds
          .map((qid) => ensureUuid(qid))
          .filter((qid) => !nextSet.has(qid));
        if (removedIds.length > 0) {
          await runWithColumnFallback({ exam_id: null }, (clean) =>
            supabase.from('questions').update(clean).in('id', removedIds).select()
          ).catch(() => {});
        }
      }
    }

    const mapped = mapRowToExam((data ?? { id: examUuid, ...row }) as Record<string, unknown>, []);
    if (normalizedQuestionIds !== undefined) {
      mapped.questionIds = normalizedQuestionIds;
    } else if (currentExam?.questionIds && currentExam.questionIds.length > 0 && mapped.questionIds.length === 0) {
      mapped.questionIds = currentExam.questionIds;
    }
    if (patch.shuffleQuestions !== undefined) {
      mapped.shuffleQuestions = Boolean(patch.shuffleQuestions);
    } else if (currentExam?.shuffleQuestions !== undefined) {
      mapped.shuffleQuestions = Boolean(currentExam.shuffleQuestions);
    }
    if (patch.shuffleOptions !== undefined) {
      mapped.shuffleOptions = Boolean(patch.shuffleOptions);
    } else if (currentExam?.shuffleOptions !== undefined) {
      mapped.shuffleOptions = Boolean(currentExam.shuffleOptions);
    }
    if ('startDate' in patch) {
      mapped.startDate = patch.startDate || undefined;
    } else if (currentExam?.startDate) {
      mapped.startDate = currentExam.startDate;
    }
    if ('endDate' in patch) {
      mapped.endDate = patch.endDate || undefined;
    } else if (currentExam?.endDate) {
      mapped.endDate = currentExam.endDate;
    }
    if (patch.enableAiProctoring !== undefined) {
      const nextFlag = Boolean(patch.enableAiProctoring);
      saveLocalAiProctorFlag(mapped.id, nextFlag);
      saveLocalAiProctorFlag(id, nextFlag);
      mapped.enableAiProctoring = nextFlag;

      // Broadcast instan perubahan exams.video_live_enabled via Supabase Realtime ke seluruh tablet siswa
      void sendSharedBroadcast(
        'absm-exam-video-live-v1',
        'exam_video_live_update',
        {
          examId: mapped.id,
          rawExamId: id,
          videoLiveEnabled: nextFlag,
          updatedAt: new Date().toISOString(),
        },
        { self: true }
      );
    }

    const nextUseToken =
      patch.useToken !== undefined
        ? Boolean(patch.useToken)
        : currentExam?.useToken !== undefined
          ? Boolean(currentExam.useToken)
          : mapped.useToken;
    const nextMaxAttempts =
      patch.maxAttempts !== undefined
        ? Math.max(1, Math.floor(Number(patch.maxAttempts) || 1))
        : currentExam?.maxAttempts !== undefined
          ? Math.max(1, Math.floor(Number(currentExam.maxAttempts) || 1))
          : mapped.maxAttempts ?? 1;
    const nextShowResult =
      patch.showResultToStudent !== undefined
        ? Boolean(patch.showResultToStudent)
        : currentExam?.showResultToStudent !== undefined
          ? Boolean(currentExam.showResultToStudent)
          : mapped.showResultToStudent;
    const nextShowReview =
      patch.showReviewAfterSubmit !== undefined
        ? Boolean(patch.showReviewAfterSubmit)
        : patch.showExplanation !== undefined
          ? Boolean(patch.showExplanation)
          : currentExam?.showReviewAfterSubmit !== undefined
            ? Boolean(currentExam.showReviewAfterSubmit)
            : currentExam?.showExplanation !== undefined
              ? Boolean(currentExam.showExplanation)
              : mapped.showReviewAfterSubmit ?? mapped.showExplanation ?? true;

    const hasExamCategoryPatch = 'examCategory' in patch || 'category' in patch;
    const nextExamCategory = hasExamCategoryPatch
      ? normalizeExamCategory(patch.examCategory ?? patch.category)
      : normalizeExamCategory(
          currentExam?.examCategory ?? currentExam?.category ?? mapped.examCategory ?? mapped.category
        );
    const nextCategoryRaw = hasExamCategoryPatch
      ? pickCleanString(patch.category, patch.examCategory) ?? nextExamCategory
      : pickCleanString(
          currentExam?.category,
          currentExam?.examCategory,
          mapped.category,
          mapped.examCategory
        ) ?? nextExamCategory;

    const hasTargetClassesPatch = 'targetClasses' in patch || 'targetClassIds' in patch;
    const nextTargetClasses = hasTargetClassesPatch
      ? parseTargetClassesList(
          Array.isArray(patch.targetClasses) && patch.targetClasses.length > 0
            ? patch.targetClasses
            : patch.targetClassIds
        )
      : parseTargetClassesList(
          currentExam?.targetClasses && currentExam.targetClasses.length > 0
            ? currentExam.targetClasses
            : mapped.targetClasses && mapped.targetClasses.length > 0
              ? mapped.targetClasses
              : currentExam?.targetClassIds ?? mapped.targetClassIds
        );
    const nextTargetClassIds = hasTargetClassesPatch
      ? parseTargetClassesList(
          Array.isArray(patch.targetClassIds) && patch.targetClassIds.length > 0
            ? patch.targetClassIds
            : nextTargetClasses
        )
      : parseTargetClassesList(
          currentExam?.targetClassIds && currentExam.targetClassIds.length > 0
            ? currentExam.targetClassIds
            : mapped.targetClassIds && mapped.targetClassIds.length > 0
              ? mapped.targetClassIds
              : nextTargetClasses
        );

    const hasRemedialPatch =
      'remedialTargetMode' in patch ||
      'remedialSourceExamId' in patch ||
      'allowedStudentIds' in patch ||
      'createdByTeacherId' in patch ||
      'createdByName' in patch;
    const nextRemedialMode =
      'remedialTargetMode' in patch
        ? patch.remedialTargetMode
        : currentExam?.remedialTargetMode ?? mapped.remedialTargetMode;
    const nextRemedialSourceId =
      'remedialSourceExamId' in patch
        ? patch.remedialSourceExamId
        : currentExam?.remedialSourceExamId ?? mapped.remedialSourceExamId;
    const nextAllowedStudentIds =
      'allowedStudentIds' in patch
        ? patch.allowedStudentIds
        : currentExam?.allowedStudentIds ?? mapped.allowedStudentIds;
    const nextCreatedByTeacherId =
      'createdByTeacherId' in patch
        ? patch.createdByTeacherId
        : currentExam?.createdByTeacherId ?? mapped.createdByTeacherId;
    const nextCreatedByName =
      'createdByName' in patch
        ? patch.createdByName
        : currentExam?.createdByName ?? mapped.createdByName;

    const nextLayoutMode: ExamLayoutMode =
      patch.layoutMode !== undefined
        ? patch.layoutMode === 'tka'
          ? 'tka'
          : 'standard'
        : currentExam?.layoutMode === 'tka' || mapped.layoutMode === 'tka'
          ? 'tka'
          : 'standard';

    mapped.useToken = nextUseToken;
    mapped.maxAttempts = nextMaxAttempts;
    mapped.showResultToStudent = nextShowResult;
    mapped.showExplanation = nextShowReview;
    mapped.showReviewAfterSubmit = nextShowReview;
    mapped.examCategory = nextExamCategory;
    if (nextCategoryRaw) mapped.category = nextCategoryRaw;
    if (nextTargetClasses.length > 0) mapped.targetClasses = nextTargetClasses;
    if (nextTargetClassIds.length > 0) mapped.targetClassIds = nextTargetClassIds;
    mapped.remedialTargetMode = nextRemedialMode;
    mapped.remedialSourceExamId = nextRemedialSourceId;
    mapped.allowedStudentIds = nextAllowedStudentIds;
    mapped.createdByTeacherId = nextCreatedByTeacherId;
    mapped.createdByName = nextCreatedByName;
    mapped.layoutMode = nextLayoutMode;

    const shouldSyncOptions =
      patch.useToken !== undefined ||
      patch.maxAttempts !== undefined ||
      patch.showResultToStudent !== undefined ||
      patch.showExplanation !== undefined ||
      patch.showReviewAfterSubmit !== undefined ||
      patch.layoutMode !== undefined ||
      hasExamCategoryPatch ||
      hasTargetClassesPatch ||
      hasRemedialPatch;

    if (shouldSyncOptions) {
      saveLocalExamOptions(mapped.id, {
        useToken: nextUseToken,
        maxAttempts: nextMaxAttempts,
        showResultToStudent: nextShowResult,
        showExplanation: nextShowReview,
        showReviewAfterSubmit: nextShowReview,
        layoutMode: nextLayoutMode,
        ...(hasExamCategoryPatch ? { examCategory: nextExamCategory } : {}),
        ...(nextTargetClasses.length > 0 ? { targetClasses: nextTargetClasses } : {}),
        ...(nextTargetClassIds.length > 0 ? { targetClassIds: nextTargetClassIds } : {}),
        ...('remedialTargetMode' in patch ? { remedialTargetMode: nextRemedialMode } : {}),
        ...('remedialSourceExamId' in patch ? { remedialSourceExamId: nextRemedialSourceId } : {}),
        ...('allowedStudentIds' in patch ? { allowedStudentIds: nextAllowedStudentIds } : {}),
        ...('createdByTeacherId' in patch ? { createdByTeacherId: nextCreatedByTeacherId } : {}),
        ...('createdByName' in patch ? { createdByName: nextCreatedByName } : {}),
      });
    }

    if (
      patch.entryPin !== undefined ||
      patch.proctorPin !== undefined ||
      patch.exitApkPin !== undefined ||
      patch.token !== undefined ||
      patch.enableAiProctoring !== undefined ||
      patch.layoutMode !== undefined ||
      shouldSyncOptions
    ) {
      const nextEntry =
        patch.entryPin !== undefined
          ? patch.entryPin.trim() || DEFAULT_ENTRY_PIN
          : mapped.entryPin || currentExam?.entryPin;
      const nextProctor =
        patch.proctorPin !== undefined
          ? patch.proctorPin.trim() || DEFAULT_PROCTOR_PIN
          : mapped.proctorPin || currentExam?.proctorPin;
      const nextExit =
        patch.exitApkPin !== undefined
          ? patch.exitApkPin.trim() || DEFAULT_EXIT_APK_PIN
          : mapped.exitApkPin || currentExam?.exitApkPin;
      const nextToken = patch.token !== undefined ? patch.token : mapped.token;
      const nextProctorEnabled =
        patch.enableAiProctoring !== undefined ? Boolean(patch.enableAiProctoring) : undefined;
      saveLocalExamSecurityPins(mapped.id, {
        ...(nextEntry !== undefined ? { entryPin: nextEntry } : {}),
        ...(nextProctor !== undefined ? { proctorPin: nextProctor } : {}),
        ...(nextExit !== undefined ? { exitApkPin: nextExit } : {}),
      });
      await upsertCloudProtectorConfig({
        examId: mapped.id,
        examEntry: {
          token: nextToken,
          useToken: nextUseToken,
          requireToken: nextUseToken,
          maxAttempts: nextMaxAttempts,
          showResultToStudent: nextShowResult,
          showExplanation: nextShowReview,
          showReviewAfterSubmit: nextShowReview,
          layoutMode: nextLayoutMode,
          layout_mode: nextLayoutMode,
          ...(hasExamCategoryPatch
            ? { examCategory: nextExamCategory, category: nextCategoryRaw }
            : nextExamCategory || nextCategoryRaw
              ? { examCategory: nextExamCategory, category: nextCategoryRaw }
              : {}),
          ...(nextTargetClasses.length > 0
            ? { targetClasses: nextTargetClasses, target_classes: nextTargetClasses }
            : {}),
          ...(nextTargetClassIds.length > 0
            ? { targetClassIds: nextTargetClassIds, target_class_ids: nextTargetClassIds }
            : {}),
          ...('remedialTargetMode' in patch
            ? { remedialTargetMode: nextRemedialMode }
            : nextRemedialMode
              ? { remedialTargetMode: nextRemedialMode }
              : {}),
          ...('remedialSourceExamId' in patch
            ? { remedialSourceExamId: nextRemedialSourceId }
            : nextRemedialSourceId
              ? { remedialSourceExamId: nextRemedialSourceId }
              : {}),
          ...('allowedStudentIds' in patch
            ? { allowedStudentIds: nextAllowedStudentIds }
            : nextAllowedStudentIds
              ? { allowedStudentIds: nextAllowedStudentIds }
              : {}),
          ...(nextCreatedByTeacherId ? { createdByTeacherId: nextCreatedByTeacherId } : {}),
          ...(nextCreatedByName ? { createdByName: nextCreatedByName } : {}),
          ...(nextEntry !== undefined ? { pin_masuk_ujian: nextEntry } : {}),
          ...(nextProctor !== undefined ? { pin_pengawas: nextProctor } : {}),
          ...(nextExit !== undefined ? { pin_keluar_apk: nextExit } : {}),
          ...(nextProctorEnabled !== undefined ? { enableAiProctoring: nextProctorEnabled } : {}),
        },
      });
      if (nextExit) {
        syncExitPinToAndroidBridge(String(nextExit), {
          examId: mapped.id,
          token: nextToken,
        });
      }
      if (nextEntry) mapped.entryPin = nextEntry;
      if (nextProctor) mapped.proctorPin = nextProctor;
      if (nextExit) mapped.exitApkPin = nextExit;
    }
    saveLocalExamMirror(mapped.id, mapped);
    if (id !== mapped.id) {
      saveLocalExamMirror(id, mapped);
    }
    clearCachedExamQuestionsLocally(mapped.id);
    if (id !== mapped.id) {
      clearCachedExamQuestionsLocally(id);
    }
    protectorSyncCache = null;
    return mapped;
  },

  async fetchExamResults(options?: { examId?: string }): Promise<ExamResult[]> {
    const tablesToTry: Array<(typeof RESULT_TABLE_CANDIDATES)[number]> = [
      resolvedResultsTableCache,
      ...RESULT_TABLE_CANDIDATES.filter((t) => t !== resolvedResultsTableCache),
    ];

    for (const tableName of tablesToTry) {
      try {
        const { data, error } = await selectWithColumnFallback<Array<Record<string, unknown>>>(
          `results_${tableName}`,
          RESULT_SELECT_COLS,
          (sel) => {
            let q = supabase.from(tableName).select(sel).order('submitted_at', { ascending: false });
            if (options?.examId && options.examId !== 'ALL') {
              q = q.eq('exam_id', ensureUuid(options.examId));
            }
            return q;
          }
        );
        if (error) {
          if (isMissingTableError(error)) continue;
          // Retry without order in case submitted_at column name differs
          const fallbackRes = await selectWithColumnFallback<Array<Record<string, unknown>>>(
            `results_${tableName}`,
            RESULT_SELECT_COLS,
            (sel) => {
              let q = supabase.from(tableName).select(sel);
              if (options?.examId && options.examId !== 'ALL') {
                q = q.eq('exam_id', ensureUuid(options.examId));
              }
              return q;
            }
          );
          if (fallbackRes.error) {
            if (isMissingTableError(fallbackRes.error)) continue;
            throw fallbackRes.error;
          }
          resolvedResultsTableCache = tableName;
          return ((fallbackRes.data ?? []) as Array<Record<string, unknown>>)
            .map(mapRowToResult)
            .filter((r): r is ExamResult => Boolean(r))
            .filter(
              (r) => !options?.examId || options.examId === 'ALL' || r.examId === options.examId
            )
            .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
        }
        resolvedResultsTableCache = tableName;
        return ((data ?? []) as Array<Record<string, unknown>>)
          .map(mapRowToResult)
          .filter((r): r is ExamResult => Boolean(r))
          .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
      } catch {
        continue;
      }
    }
    return [];
  },

  subscribeExamResults(callbacks: {
    studentId?: string;
    studentNisn?: string;
    onUpsert: (result: ExamResult) => void;
    onDelete?: (resultId: string) => void;
  }): () => void {
    const tableName = resolvedResultsTableCache;
    const cleanScopeStudentId = String(callbacks.studentId ?? '').trim();
    const scopeStudentUuid = cleanScopeStudentId ? ensureUuid(cleanScopeStudentId) : '';
    const scopeNisnNoZero = normalizeNisnStripLeadingZeros(callbacks.studentNisn);
    const hasStudentScope = Boolean(cleanScopeStudentId || scopeNisnNoZero);

    const matchesScopedStudent = (res: ExamResult): boolean => {
      if (!hasStudentScope) return true;
      if (cleanScopeStudentId) {
        const resSid = String(res.studentId ?? '').trim();
        if (
          resSid === cleanScopeStudentId ||
          (resSid && ensureUuid(resSid) === scopeStudentUuid)
        ) {
          return true;
        }
      }
      if (scopeNisnNoZero) {
        const rowNisnNoZero = normalizeNisnStripLeadingZeros(res.studentNisn);
        if (rowNisnNoZero && rowNisnNoZero === scopeNisnNoZero) {
          return true;
        }
      }
      return false;
    };

    const unsubPg = subscribeSharedPostgresChanges(
      {
        event: '*',
        schema: 'public',
        table: tableName,
      },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldRow = payload.old as Record<string, unknown> | undefined;
          const deletedId = oldRow?.id ? String(oldRow.id) : '';
          if (deletedId) {
            removeLocalExamResultRecord(
              deletedId,
              oldRow?.exam_id ? String(oldRow.exam_id) : undefined,
              oldRow?.student_id ? String(oldRow.student_id) : undefined
            );
            callbacks.onDelete?.(deletedId);
          }
          return;
        }
        const newRow = payload.new as Record<string, unknown> | undefined;
        if (!newRow) return;
        const mapped = mapRowToResult(newRow);
        if (mapped && matchesScopedStudent(mapped)) {
          callbacks.onUpsert(mapped);
        }
      }
    );

    const unsubUpsertBroadcast = subscribeSharedBroadcast<ExamResult>(
      EXAM_RESULTS_BROADCAST_CHANNEL,
      EXAM_RESULTS_BROADCAST_EVENT,
      (raw) => {
        if (!raw || typeof raw !== 'object' || !raw.id) return;
        if (!matchesScopedStudent(raw)) return;
        callbacks.onUpsert(raw);
      },
      { self: true }
    );

    const unsubDeleteBroadcast = subscribeSharedBroadcast<{
      resultId?: string;
      examId?: string;
      studentId?: string;
    }>(
      EXAM_RESULTS_BROADCAST_CHANNEL,
      EXAM_RESULTS_DELETE_EVENT,
      (raw) => {
        const deletedId = raw?.resultId ? String(raw.resultId).trim() : '';
        if (!deletedId) return;
        removeLocalExamResultRecord(deletedId, raw?.examId, raw?.studentId);
        callbacks.onDelete?.(deletedId);
      },
      { self: true }
    );

    return () => {
      unsubPg();
      unsubUpsertBroadcast();
      unsubDeleteBroadcast();
    };
  },

  async syncPendingLocalExamResultsToSupabase(): Promise<{
    syncedCount: number;
    failedCount: number;
    syncedResults: ExamResult[];
  }> {
    const records = readLocalExamResultRecords();
    const pending = records.filter((rec) => !rec.synced);
    if (pending.length === 0) {
      return { syncedCount: 0, failedCount: 0, syncedResults: [] };
    }

    let syncedCount = 0;
    let failedCount = 0;
    const syncedResults: ExamResult[] = [];

    for (const item of pending) {
      try {
        submittedAttemptIds.add(ensureUuid(item.result.id));
        const persisted = await persistExamResultRowToSupabase(item.result);
        saveLocalExamResultRecord(persisted, true);
        void broadcastExamResultLive(persisted);
        syncedCount += 1;
        syncedResults.push(persisted);
      } catch (err) {
        failedCount += 1;
        saveLocalExamResultRecord(
          item.result,
          false,
          err instanceof Error ? err.message : 'Gagal sinkronisasi ke Server Cloud.'
        );
      }
    }

    return { syncedCount, failedCount, syncedResults };
  },

  async fetchStudentExamResults(
    studentId: string,
    examId?: string,
    studentNisn?: string
  ): Promise<ExamResult[]> {
    const cleanStudentId = String(studentId ?? '').trim();
    const cleanNisnNoZero = normalizeNisnStripLeadingZeros(studentNisn);
    if ((!cleanStudentId || cleanStudentId === 'preview-admin') && !cleanNisnNoZero) return [];
    try {
      const tableName = resolvedResultsTableCache;
      const byId = new Map<string, ExamResult>();

      if (cleanStudentId && cleanStudentId !== 'preview-admin') {
        const { data, error } = await selectWithColumnFallback<Array<Record<string, unknown>>>(
          `results_${tableName}`,
          RESULT_SELECT_COLS,
          (sel) => {
            let query = supabase
              .from(tableName)
              .select(sel)
              .eq('student_id', cleanStudentId)
              .order('submitted_at', { ascending: false });
            if (examId) {
              query = query.eq('exam_id', ensureUuid(examId));
            }
            return query;
          }
        );
        if (!error && Array.isArray(data)) {
          for (const rawRow of data as Array<Record<string, unknown>>) {
            const parsedResult = mapRowToResult(rawRow);
            if (parsedResult) {
              byId.set(parsedResult.id, parsedResult);
            }
          }
        }
      }

      // Also match by normalized NISN (e.g. "0334" vs "334") using targeted NISN filter (never full-table dump)
      if (cleanNisnNoZero) {
        const nisnRes = await selectWithColumnFallback<Array<Record<string, unknown>>>(
          `results_${tableName}`,
          RESULT_SELECT_COLS,
          (sel) => {
            let query = supabase
              .from(tableName)
              .select(sel)
              .or(`student_nisn.ilike.%${cleanNisnNoZero}%,nisn.ilike.%${cleanNisnNoZero}%`)
              .order('submitted_at', { ascending: false });
            if (examId) {
              query = query.eq('exam_id', ensureUuid(examId));
            }
            return query;
          }
        );
        let rowsToCheck =
          !nisnRes.error && Array.isArray(nisnRes.data)
            ? (nisnRes.data as Array<Record<string, unknown>>)
            : [];
        if (nisnRes.error && extractMissingColumn(nisnRes.error)) {
          const fallbackNisn = await selectWithColumnFallback<Array<Record<string, unknown>>>(
            `results_${tableName}`,
            RESULT_SELECT_COLS,
            (sel) => {
              let query = supabase
                .from(tableName)
                .select(sel)
                .ilike('student_nisn', `%${cleanNisnNoZero}%`)
                .order('submitted_at', { ascending: false });
              if (examId) {
                query = query.eq('exam_id', ensureUuid(examId));
              }
              return query;
            }
          );
          if (!fallbackNisn.error && Array.isArray(fallbackNisn.data)) {
            rowsToCheck = fallbackNisn.data as Array<Record<string, unknown>>;
          }
        }
        for (const rawRow of rowsToCheck) {
          const parsed = mapRowToResult(rawRow);
          if (!parsed) continue;
          const rowNisnNoZero = normalizeNisnStripLeadingZeros(parsed.studentNisn);
          if (rowNisnNoZero && rowNisnNoZero === cleanNisnNoZero) {
            byId.set(parsed.id, parsed);
          }
        }
      }

      return Array.from(byId.values()).sort((a, b) =>
        b.submittedAt.localeCompare(a.submittedAt)
      );
    } catch {
      return [];
    }
  },

  async deleteExam(id: string): Promise<void> {
    const { error } = await supabase.from('exams').delete().eq('id', ensureUuid(id));
    if (error) throw new Error(error.message);
    clearCachedExamQuestionsLocally(id);
    protectorSyncCache = null;
  },

  // Results + Debounce Autosave Progress Sync
  async syncExamProgress(payload: {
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
  }): Promise<void> {
    const attemptUuid = ensureUuid(payload.attemptId);
    // Never let an in-flight/late autosave overwrite an already submitted exam result
    if (submittedAttemptIds.has(attemptUuid)) {
      return;
    }
    const nowIso = new Date().toISOString();
    const safePhotoUrl =
      payload.photoUrl && !payload.photoUrl.startsWith('data:image/')
        ? payload.photoUrl
        : undefined;
    const draftRow = mapResultToRow({
      id: attemptUuid,
      examId: ensureUuid(payload.examId),
      examTitle: payload.examTitle,
      subject: payload.subject,
      studentId: payload.studentId,
      studentName: payload.studentName,
      studentNisn: payload.studentNisn,
      className: payload.className,
      answers: {
        ...payload.answers,
        __inProgress: true as unknown as AnswerValue,
        ...(payload.violationLogs && payload.violationLogs.length > 0
          ? { __violationLogs: payload.violationLogs as unknown as AnswerValue }
          : {}),
        __proctoringMeta: {
          lastActiveAt: nowIso,
          answeredCount: Number(payload.answeredCount ?? 0),
          totalQuestions: Number(payload.totalQuestions ?? 0),
          currentQuestionIndex: Number(payload.currentQuestionIndex ?? 0),
          cameraActive: Boolean(payload.cameraActive),
          faceStatus: payload.faceStatus ?? (payload.cameraActive ? 'waiting' : 'no_camera'),
          ...(safePhotoUrl ? { photoUrl: safePhotoUrl } : {}),
        } as unknown as AnswerValue,
      },
      essayScores: {},
      score: 0,
      correctCount: 0,
      totalQuestions: 0,
      passed: false,
      tabSwitches: payload.tabSwitches,
      violations: Number(payload.violations ?? 0),
      violationLogs: payload.violationLogs,
      durationSpentSeconds: payload.durationSpentSeconds,
      needsManualGrading: false,
      submittedAt: nowIso,
    });

    await runWithColumnFallback(draftRow, (clean) =>
      supabase.from('results').upsert(clean, { onConflict: 'id' })
    );
  },

  async setProctoringWatchTarget(studentId: string | null): Promise<void> {
    const cleanId = typeof studentId === 'string' && studentId.trim() ? studentId.trim() : null;
    if (!proctoringWatchTargetSyncedRef.known) {
      await this.fetchProctoringWatchTarget().catch(() => null);
    }
    if (proctoringWatchTargetSyncedRef.known && proctoringWatchTargetSyncedRef.value === cleanId) {
      return;
    }

    const watchRowId = makeStudentSessionAnnouncementId('__live_watch_target__');
    const nowIso = new Date().toISOString();

    proctoringWatchTargetSyncedRef.known = true;
    proctoringWatchTargetSyncedRef.value = cleanId;
    proctoringRuntimeConfigCache = null;

    // Update cache lokal segera
    const localCfg = readLocalProctoringRuntimeConfig();
    if (localCfg) {
      saveLocalProctoringRuntimeConfig({
        ...localCfg,
        liveMonitoredStudentId: cleanId,
        updatedAt: nowIso,
      });
    }

    // 1. Simpan langsung ke kolom app_settings.live_monitored_student_id di Supabase
    const watchPatch: Record<string, unknown> = {
      live_monitored_student_id: cleanId,
      last_synced_at: nowIso,
    };
    try {
      const { data: existingRows, error: selectErr } = await supabase
        .from('app_settings')
        .select('id')
        .order('id', { ascending: true })
        .limit(10);

      if (!selectErr && Array.isArray(existingRows) && existingRows.length > 0) {
        await Promise.all(
          existingRows.map((rowItem) => {
            const targetId = (rowItem as Record<string, unknown>).id;
            return runWithColumnFallback(watchPatch, (clean) =>
              supabase.from('app_settings').update(clean).eq('id', targetId)
            );
          })
        );
      } else {
        await runWithColumnFallback({ id: 1, ...watchPatch }, (clean) =>
          supabase.from('app_settings').upsert(clean, { onConflict: 'id' })
        );
      }
    } catch {
      try {
        await runWithColumnFallback(watchPatch, (clean) =>
          supabase.from('app_settings').update(clean).eq('id', 1)
        );
      } catch {
        // Non-blocking fallback
      }
    }

    // 2. Broadcast instan via Supabase Realtime shared channel ke seluruh tablet siswa
    void sendSharedBroadcast(
      'absm-live-watch-target-v1',
      'watch_target_update',
      {
        liveMonitoredStudentId: cleanId,
        updatedAt: nowIso,
      },
      { self: true }
    );

    // 3. Cadangan pada tabel announcements
    if (!cleanId) {
      try {
        await supabase.from('announcements').delete().eq('id', watchRowId);
      } catch {
        // Non-blocking cleanup
      }
      return;
    }

    const row = mapAnnouncementToRow({
      id: watchRowId,
      title: `${ABSM_STUDENT_SESSION_PREFIX}:__live_watch_target__`,
      content: JSON.stringify({
        watchedStudentId: cleanId,
        updatedAt: nowIso,
      }),
      targetClass: ABSM_STUDENT_SESSION_TARGET,
      priority: 'info',
      author: 'SYSTEM',
      createdAt: nowIso,
    });

    try {
      await runWithColumnFallback(row, (clean) =>
        supabase.from('announcements').upsert(clean, { onConflict: 'id' })
      );
    } catch {
      // Non-blocking
    }
  },

  async fetchProctoringWatchTarget(maxAgeMs = 90_000): Promise<string | null> {
    // 1. Prioritaskan kolom app_settings.live_monitored_student_id di Supabase
    try {
      const { data: settingsData, error: settingsErr } = await selectWithColumnFallback<
        Record<string, unknown> | null
      >('app_settings_watch_target', ['live_monitored_student_id'], (sel) =>
        supabase.from('app_settings').select(sel).order('id', { ascending: true }).limit(1).maybeSingle()
      );

      if (!settingsErr && settingsData && typeof settingsData === 'object') {
        const rec = settingsData as Record<string, unknown>;
        if ('live_monitored_student_id' in rec || 'liveMonitoredStudentId' in rec) {
          const rawId = rec.live_monitored_student_id ?? rec.liveMonitoredStudentId;
          const resolved = typeof rawId === 'string' && rawId.trim() ? rawId.trim() : null;
          proctoringWatchTargetSyncedRef.known = true;
          proctoringWatchTargetSyncedRef.value = resolved;
          return resolved;
        }
      }
    } catch {
      // Fallback to announcements below
    }

    // 2. Fallback ke tabel announcements
    const watchRowId = makeStudentSessionAnnouncementId('__live_watch_target__');
    try {
      const { data, error } = await supabase
        .from('announcements')
        .select('content, created_at')
        .eq('id', watchRowId)
        .maybeSingle();
      if (error || !data) {
        proctoringWatchTargetSyncedRef.known = true;
        proctoringWatchTargetSyncedRef.value = null;
        return null;
      }
      const parsed = parseJsonField<{ watchedStudentId?: string; updatedAt?: string } | null>(
        (data as Record<string, unknown>).content,
        null
      );
      if (!parsed || !parsed.watchedStudentId) {
        proctoringWatchTargetSyncedRef.known = true;
        proctoringWatchTargetSyncedRef.value = null;
        return null;
      }
      const ts = Date.parse(
        String(parsed.updatedAt ?? (data as Record<string, unknown>).created_at ?? '')
      );
      if (Number.isFinite(ts) && Date.now() - ts > maxAgeMs) {
        proctoringWatchTargetSyncedRef.known = true;
        proctoringWatchTargetSyncedRef.value = null;
        return null;
      }
      const resolved = String(parsed.watchedStudentId).trim() || null;
      proctoringWatchTargetSyncedRef.known = true;
      proctoringWatchTargetSyncedRef.value = resolved;
      return resolved;
    } catch {
      return null;
    }
  },

  subscribeExamVideoLive(
    examId: string,
    onChange: (enabled: boolean) => void
  ): () => void {
    const cleanRawId = String(examId ?? '').trim();
    const examUuid = ensureUuid(cleanRawId);

    const unsubPg = subscribeSharedPostgresChanges(
      {
        event: '*',
        schema: 'public',
        table: 'exams',
        filter: `id=eq.${examUuid}`,
      },
      (payload) => {
        const row = (payload.new ?? payload.old) as Record<string, unknown> | undefined;
        if (!row) return;
        if (typeof row.video_live_enabled === 'boolean') {
          saveLocalAiProctorFlag(cleanRawId, row.video_live_enabled);
          onChange(row.video_live_enabled);
        } else if (typeof row.enable_ai_proctoring === 'boolean') {
          saveLocalAiProctorFlag(cleanRawId, row.enable_ai_proctoring);
          onChange(row.enable_ai_proctoring);
        }
      }
    );

    const unsubBroadcast = subscribeSharedBroadcast<{
      examId?: string;
      rawExamId?: string;
      videoLiveEnabled?: boolean;
    }>(
      'absm-exam-video-live-v1',
      'exam_video_live_update',
      (payload) => {
        if (!payload || typeof payload.videoLiveEnabled !== 'boolean') return;
        if (
          payload.examId === examUuid ||
          payload.examId === cleanRawId ||
          payload.rawExamId === cleanRawId
        ) {
          saveLocalAiProctorFlag(cleanRawId, payload.videoLiveEnabled);
          onChange(payload.videoLiveEnabled);
        }
      },
      { self: true }
    );

    return () => {
      unsubPg();
      unsubBroadcast();
    };
  },

  subscribeWatchTarget(onChange: (liveMonitoredStudentId: string | null) => void): () => void {
    return subscribeSharedBroadcast<{ liveMonitoredStudentId?: string | null }>(
      'absm-live-watch-target-v1',
      'watch_target_update',
      (payload) => {
        if (!payload || !('liveMonitoredStudentId' in payload)) return;
        const cleanId =
          typeof payload.liveMonitoredStudentId === 'string' &&
          payload.liveMonitoredStudentId.trim()
            ? payload.liveMonitoredStudentId.trim()
            : null;
        proctoringWatchTargetSyncedRef.known = true;
        proctoringWatchTargetSyncedRef.value = cleanId;
        onChange(cleanId);
      },
      { self: true }
    );
  },

  broadcastLiveCameraFrame(payload: {
    studentId: string;
    examId?: string;
    snapshotDataUrl: string;
    faceStatus?: ProctoringFaceStatus;
    cameraActive?: boolean;
  }): void {
    if (!payload.studentId || !payload.snapshotDataUrl) return;
    const framePayload = {
      studentId: payload.studentId,
      examId: payload.examId,
      snapshotDataUrl: payload.snapshotDataUrl,
      snapshotUpdatedAt: new Date().toISOString(),
      faceStatus: payload.faceStatus ?? 'facing',
      cameraActive: payload.cameraActive ?? true,
    };
    const entry = ensureSharedBroadcastEntry('absm-proctoring-live-frame-v1', { self: true });
    if (entry.status === 'SUBSCRIBED') {
      void entry.channel.send({
        type: 'broadcast',
        event: 'live_frame',
        payload: framePayload,
      });
    } else {
      void sendSharedBroadcast('absm-proctoring-live-frame-v1', 'live_frame', framePayload, {
        self: true,
      });
    }
  },

  stopLiveCameraFrameBroadcast(): void {
    try {
      const entry = sharedBroadcastHub.get('absm-proctoring-live-frame-v1');
      if (entry && entry.refCount <= 0 && entry.listeners.size === 0) {
        sharedBroadcastHub.delete('absm-proctoring-live-frame-v1');
        void supabase.removeChannel(entry.channel);
      }
    } catch {
      // Non-blocking
    }
  },

  subscribeLiveCameraFrames(
    targetStudentId: string,
    onFrame: (frame: {
      studentId: string;
      examId?: string;
      snapshotDataUrl: string;
      snapshotUpdatedAt: string;
      faceStatus?: ProctoringFaceStatus;
      cameraActive?: boolean;
    }) => void
  ): () => void {
    const cleanTarget = targetStudentId.trim();
    return subscribeSharedBroadcast<{
      studentId?: string;
      examId?: string;
      snapshotDataUrl?: string;
      snapshotUpdatedAt?: string;
      faceStatus?: ProctoringFaceStatus;
      cameraActive?: boolean;
    }>(
      'absm-proctoring-live-frame-v1',
      'live_frame',
      (payload) => {
        if (
          !payload ||
          !payload.studentId ||
          payload.studentId !== cleanTarget ||
          typeof payload.snapshotDataUrl !== 'string' ||
          !payload.snapshotDataUrl.startsWith('data:image/')
        ) {
          return;
        }
        onFrame({
          studentId: payload.studentId,
          examId: payload.examId,
          snapshotDataUrl: payload.snapshotDataUrl,
          snapshotUpdatedAt: payload.snapshotUpdatedAt || new Date().toISOString(),
          faceStatus: payload.faceStatus,
          cameraActive: payload.cameraActive,
        });
      },
      { self: true }
    );
  },

  async getProctoringRuntimeConfig(forceRefresh = false): Promise<GlobalProctoringRuntimeConfig> {
    if (
      !forceRefresh &&
      proctoringRuntimeConfigCache &&
      Date.now() - proctoringRuntimeConfigCache.fetchedAt < PROCTORING_RUNTIME_CACHE_TTL_MS
    ) {
      return proctoringRuntimeConfigCache.value;
    }
    if (!forceRefresh && inFlightProctoringRuntimeConfig) {
      return inFlightProctoringRuntimeConfig;
    }

    const configRowId = makeStudentSessionAnnouncementId('__proctoring_runtime_config__');
    const localCached = readLocalProctoringRuntimeConfig();
    const existingPermits: Record<string, string> = {
      ...(localCached?.bathroomPermits ?? {}),
    };

    const normalizeAnnouncementConfig = (raw: unknown): GlobalProctoringRuntimeConfig | null => {
      if (!raw || typeof raw !== 'object') return null;
      const rec = raw as Record<string, unknown>;
      const mode = normalizeAiSensitivityMode(rec.sensitivityMode ?? rec.ai_sensitivity_mode);
      const rawMaster = rec.masterAiCameraEnabled ?? rec.ai_camera_master_enabled;
      const masterEnabled = typeof rawMaster === 'boolean' ? rawMaster : true;
      const permits: Record<string, string> = {};
      if (rec.bathroomPermits && typeof rec.bathroomPermits === 'object') {
        for (const [k, v] of Object.entries(rec.bathroomPermits as Record<string, unknown>)) {
          if (k && typeof v === 'string' && v.trim()) {
            permits[k] = v.trim();
          }
        }
      }
      const rawBreakList = rec.bathroomBreakStudents ?? rec.bathroom_break_students;
      if (rawBreakList !== undefined) {
        const parsedBreak = parseBathroomBreakStudents(rawBreakList, {
          ...existingPermits,
          ...permits,
        });
        return {
          masterAiCameraEnabled: masterEnabled,
          sensitivityMode: mode,
          bathroomBreakStudents: parsedBreak.studentIds,
          bathroomPermits: parsedBreak.permits,
          updatedAt:
            typeof rec.updatedAt === 'string' && rec.updatedAt.trim()
              ? rec.updatedAt.trim()
              : new Date().toISOString(),
        };
      }
      return {
        masterAiCameraEnabled: masterEnabled,
        sensitivityMode: mode,
        bathroomBreakStudents: Object.keys(permits),
        bathroomPermits: permits,
        updatedAt:
          typeof rec.updatedAt === 'string' && rec.updatedAt.trim()
            ? rec.updatedAt.trim()
            : new Date().toISOString(),
      };
    };

    let runFetch!: Promise<GlobalProctoringRuntimeConfig>;
    runFetch = (async () => {
      try {
        const appSettingsRes = await selectWithColumnFallback<Record<string, unknown> | null>(
          'app_settings_proctoring',
          APP_SETTINGS_PROCTORING_COLS,
          (sel) =>
            supabase
              .from('app_settings')
              .select(sel)
              .order('id', { ascending: true })
              .limit(1)
              .maybeSingle()
        );

        let fromAppSettings: GlobalProctoringRuntimeConfig | null = null;
        if (!appSettingsRes.error && appSettingsRes.data) {
          fromAppSettings = extractProctoringConfigFromAppSettingsRow(
            appSettingsRes.data,
            existingPermits
          );
        }

        const missingPermitTimestamp =
          fromAppSettings !== null &&
          (fromAppSettings.bathroomBreakStudents ?? []).some((sid) => !existingPermits[sid]);

        if (fromAppSettings && !missingPermitTimestamp) {
          saveLocalProctoringRuntimeConfig(fromAppSettings);
          proctoringRuntimeConfigCache = { value: fromAppSettings, fetchedAt: Date.now() };
          return fromAppSettings;
        }

        const annRes = await supabase
          .from('announcements')
          .select('content, created_at')
          .eq('id', configRowId)
          .maybeSingle();

        let annNorm: GlobalProctoringRuntimeConfig | null = null;
        if (!annRes.error && annRes.data) {
          const parsedAnn = parseJsonField<Record<string, unknown> | null>(
            (annRes.data as Record<string, unknown>).content,
            null
          );
          annNorm = normalizeAnnouncementConfig(parsedAnn);
          if (annNorm?.bathroomPermits) {
            Object.assign(existingPermits, annNorm.bathroomPermits);
          }
        }

        if (!appSettingsRes.error && appSettingsRes.data) {
          const reExtracted = extractProctoringConfigFromAppSettingsRow(
            appSettingsRes.data,
            existingPermits
          );
          if (reExtracted) {
            saveLocalProctoringRuntimeConfig(reExtracted);
            proctoringRuntimeConfigCache = { value: reExtracted, fetchedAt: Date.now() };
            return reExtracted;
          }
        }

        if (annNorm) {
          saveLocalProctoringRuntimeConfig(annNorm);
          proctoringRuntimeConfigCache = { value: annNorm, fetchedAt: Date.now() };
          return annNorm;
        }
      } catch {
        // Fallback to localStorage below
      } finally {
        if (inFlightProctoringRuntimeConfig === runFetch) {
          inFlightProctoringRuntimeConfig = null;
        }
      }

      if (localCached) {
        return localCached;
      }

      return {
        masterAiCameraEnabled: true,
        sensitivityMode: 'normal',
        bathroomBreakStudents: [],
        bathroomPermits: {},
        updatedAt: new Date().toISOString(),
      };
    })();

    inFlightProctoringRuntimeConfig = runFetch;
    return runFetch;
  },

  async updateProctoringRuntimeConfig(patch: {
    masterAiCameraEnabled?: boolean;
    sensitivityMode?: AiProctoringSensitivityMode;
    bathroomPermit?: { studentId: string; granted: boolean; startedAt?: string };
    bathroomPermits?: Record<string, string>;
    bathroomBreakStudents?: string[];
  }): Promise<GlobalProctoringRuntimeConfig> {
    const configRowId = makeStudentSessionAnnouncementId('__proctoring_runtime_config__');
    const current = await this.getProctoringRuntimeConfig();
    const nowIso = new Date().toISOString();

    const nextPermits: Record<string, string> = {
      ...(patch.bathroomPermits ? patch.bathroomPermits : current.bathroomPermits),
    };
    if (Array.isArray(patch.bathroomBreakStudents)) {
      const parsedBreak = parseBathroomBreakStudents(patch.bathroomBreakStudents, nextPermits);
      for (const k of Object.keys(nextPermits)) {
        delete nextPermits[k];
      }
      Object.assign(nextPermits, parsedBreak.permits);
    }
    if (patch.bathroomPermit && patch.bathroomPermit.studentId.trim()) {
      const sid = patch.bathroomPermit.studentId.trim();
      if (patch.bathroomPermit.granted) {
        nextPermits[sid] = patch.bathroomPermit.startedAt?.trim() || nowIso;
      } else {
        delete nextPermits[sid];
      }
    }

    const nextBreakStudentIds = Object.keys(nextPermits);
    const nextMode: AiProctoringSensitivityMode =
      patch.sensitivityMode !== undefined
        ? normalizeAiSensitivityMode(patch.sensitivityMode)
        : current.sensitivityMode;
    const nextMaster =
      typeof patch.masterAiCameraEnabled === 'boolean'
        ? patch.masterAiCameraEnabled
        : current.masterAiCameraEnabled;

    const currentPermitsEntries = Object.entries(current.bathroomPermits ?? {}).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    const nextPermitsEntries = Object.entries(nextPermits).sort(([a], [b]) => a.localeCompare(b));
    const currentBreaks = [...(current.bathroomBreakStudents ?? [])].sort();
    const nextBreaks = [...nextBreakStudentIds].sort();
    const unchanged =
      nextMaster === current.masterAiCameraEnabled &&
      nextMode === current.sensitivityMode &&
      JSON.stringify(currentPermitsEntries) === JSON.stringify(nextPermitsEntries) &&
      JSON.stringify(currentBreaks) === JSON.stringify(nextBreaks);
    if (unchanged) {
      return current;
    }

    const nextConfig: GlobalProctoringRuntimeConfig = {
      masterAiCameraEnabled: nextMaster,
      sensitivityMode: nextMode,
      bathroomBreakStudents: nextBreakStudentIds,
      bathroomPermits: nextPermits,
      updatedAt: nowIso,
    };

    saveLocalProctoringRuntimeConfig(nextConfig);
    proctoringRuntimeConfigCache = { value: nextConfig, fetchedAt: Date.now() };

    // 1. Simpan langsung ke baris aktif di tabel app_settings Supabase
    const appSettingsPatch: Record<string, unknown> = {
      ai_camera_master_enabled: nextMaster,
      ai_sensitivity_mode: nextMode,
      bathroom_break_students: nextBreakStudentIds,
      last_synced_at: nowIso,
    };

    try {
      const { data: existingRows, error: selectErr } = await supabase
        .from('app_settings')
        .select('id')
        .order('id', { ascending: true })
        .limit(10);

      if (!selectErr && Array.isArray(existingRows) && existingRows.length > 0) {
        await Promise.all(
          existingRows.map((rowItem) => {
            const targetId = (rowItem as Record<string, unknown>).id;
            return runWithColumnFallback(appSettingsPatch, (clean) =>
              supabase.from('app_settings').update(clean).eq('id', targetId)
            );
          })
        );
      } else {
        await runWithColumnFallback({ id: 1, ...appSettingsPatch }, (clean) =>
          supabase.from('app_settings').upsert(clean, { onConflict: 'id' })
        );
      }
    } catch {
      try {
        await runWithColumnFallback(appSettingsPatch, (clean) =>
          supabase.from('app_settings').update(clean).eq('id', 1)
        );
      } catch {
        // Non-blocking fallback
      }
    }

    // 2. Simpan juga cadangan ke tabel announcements agar timestamp durasi izin tetap terjaga
    const row = mapAnnouncementToRow({
      id: configRowId,
      title: `${ABSM_STUDENT_SESSION_PREFIX}:__proctoring_runtime_config__`,
      content: JSON.stringify(nextConfig),
      targetClass: ABSM_STUDENT_SESSION_TARGET,
      priority: 'info',
      author: 'SYSTEM',
      createdAt: nowIso,
    });

    try {
      await runWithColumnFallback(row, (clean) =>
        supabase.from('announcements').upsert(clean, { onConflict: 'id' })
      );
    } catch {
      // Non-blocking
    }

    // 3. Broadcast instan via shared channel ke seluruh tablet siswa & pengawas
    void sendSharedBroadcast(
      'absm-proctoring-runtime-config-v1',
      'proctoring_config_update',
      nextConfig,
      { self: true }
    );

    return nextConfig;
  },

  subscribeProctoringRuntimeConfig(
    onUpdate: (config: GlobalProctoringRuntimeConfig) => void
  ): () => void {
    const configRowId = makeStudentSessionAnnouncementId('__proctoring_runtime_config__');

    // 1. Supabase Realtime postgres_changes langsung pada tabel app_settings (shared)
    const unsubAppSettingsPg = subscribeSharedPostgresChanges(
      {
        event: '*',
        schema: 'public',
        table: 'app_settings',
      },
      (payload) => {
        const row = (payload.new ?? payload.old) as Record<string, unknown> | undefined;
        if (!row) return;
        const existingPermits = readLocalProctoringRuntimeConfig()?.bathroomPermits ?? {};
        const extracted = extractProctoringConfigFromAppSettingsRow(row, existingPermits);
        if (extracted) {
          saveLocalProctoringRuntimeConfig(extracted);
          proctoringRuntimeConfigCache = { value: extracted, fetchedAt: Date.now() };
          onUpdate(extracted);
        }
      }
    );

    // 2. Supabase Realtime broadcast channel instan (shared)
    const unsubBroadcast = subscribeSharedBroadcast<GlobalProctoringRuntimeConfig>(
      'absm-proctoring-runtime-config-v1',
      'proctoring_config_update',
      (raw) => {
        if (!raw || typeof raw !== 'object') return;
        saveLocalProctoringRuntimeConfig(raw);
        proctoringRuntimeConfigCache = { value: raw, fetchedAt: Date.now() };
        onUpdate(raw);
      },
      { self: true }
    );

    // 3. Supabase Realtime postgres_changes cadangan pada baris konfigurasi announcements (shared)
    const unsubCfgPg = subscribeSharedPostgresChanges(
      {
        event: '*',
        schema: 'public',
        table: 'announcements',
        filter: `id=eq.${configRowId}`,
      },
      (payload) => {
        const row = (payload.new ?? payload.old) as Record<string, unknown> | undefined;
        if (!row) return;
        const parsed = parseJsonField<GlobalProctoringRuntimeConfig | null>(row.content, null);
        if (parsed && typeof parsed.masterAiCameraEnabled === 'boolean') {
          saveLocalProctoringRuntimeConfig(parsed);
          proctoringRuntimeConfigCache = { value: parsed, fetchedAt: Date.now() };
          onUpdate(parsed);
        }
      }
    );

    const onStorage = (e: StorageEvent) => {
      if (e.key === PROCTORING_RUNTIME_CONFIG_LOCAL_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as GlobalProctoringRuntimeConfig;
          if (parsed && typeof parsed.masterAiCameraEnabled === 'boolean') {
            proctoringRuntimeConfigCache = { value: parsed, fetchedAt: Date.now() };
            onUpdate(parsed);
          }
        } catch {
          // Ignore
        }
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
      unsubAppSettingsPg();
      unsubBroadcast();
      unsubCfgPg();
    };
  },

  async sendStudentProctoringHeartbeat(payload: {
    sessionId?: string;
    studentId: string;
    studentName: string;
    studentNisn?: string;
    className?: string;
    photoUrl?: string;
    examId?: string;
    examTitle?: string;
    subject?: string;
    status: 'online' | 'in_exam';
    answeredCount?: number;
    totalQuestions?: number;
    currentQuestionIndex?: number;
    tabSwitches?: number;
    violations?: number;
    violationLogs?: ViolationLogEntry[];
    durationSpentSeconds?: number;
    cameraActive?: boolean;
    faceStatus?: ProctoringFaceStatus;
    bathroomPermitStartedAt?: string | null;
    snapshotDataUrl?: string;
  }): Promise<void> {
    const studentId = String(payload.studentId ?? '').trim();
    const studentName = String(payload.studentName ?? '').trim();
    if (!studentId || !studentName || studentId === 'preview-admin') return;

    const isExam = payload.status === 'in_exam';
    const cameraActive = Boolean(isExam && payload.cameraActive);
    const safeSnapshot =
      cameraActive &&
      typeof payload.snapshotDataUrl === 'string' &&
      payload.snapshotDataUrl.startsWith('data:image/') &&
      payload.snapshotDataUrl.length <= 85_000
        ? payload.snapshotDataUrl
        : undefined;
    const effectiveFaceStatus = cameraActive
      ? payload.faceStatus ?? 'waiting'
      : payload.faceStatus === 'camera_unavailable'
        ? 'camera_unavailable'
        : 'no_camera';

    const stateSig = [
      payload.status,
      isExam ? payload.examId ?? '' : '',
      Number(payload.answeredCount ?? 0),
      Number(payload.currentQuestionIndex ?? 0),
      Number(payload.tabSwitches ?? 0),
      Number(payload.violations ?? 0),
      cameraActive ? '1' : '0',
      effectiveFaceStatus,
      payload.bathroomPermitStartedAt ?? '',
      safeSnapshot ? `${safeSnapshot.length}:${safeSnapshot.slice(-24)}` : '',
    ].join('|');

    const prevBeat = lastStudentHeartbeatById.get(studentId);
    const nowMs = Date.now();
    if (prevBeat && prevBeat.sig === stateSig && nowMs - prevBeat.sentAt < 12_000) {
      return;
    }
    lastStudentHeartbeatById.set(studentId, { sig: stateSig, sentAt: nowMs });

    const nowIso = new Date(nowMs).toISOString();
    const safePhotoUrl =
      payload.photoUrl && !payload.photoUrl.startsWith('data:image/')
        ? payload.photoUrl
        : undefined;

    const contentPayload = {
      sessionId: payload.sessionId || studentId,
      studentId,
      studentName,
      studentNisn: payload.studentNisn ?? '',
      className: payload.className ?? '',
      ...(safePhotoUrl ? { photoUrl: safePhotoUrl } : {}),
      examId: isExam ? payload.examId : undefined,
      examTitle: isExam ? payload.examTitle : undefined,
      subject: isExam ? payload.subject : undefined,
      status: payload.status,
      activityStatus: isExam ? 'in_exam' : 'online_portal',
      answeredCount: Number(payload.answeredCount ?? 0),
      totalQuestions: Number(payload.totalQuestions ?? 0),
      currentQuestionIndex: Number(payload.currentQuestionIndex ?? 0),
      tabSwitches: Number(payload.tabSwitches ?? 0),
      tabSwitchCount: Number(payload.tabSwitches ?? 0),
      violations: Number(payload.violations ?? 0),
      violationsCount: Number(payload.violations ?? 0),
      ...(payload.violationLogs && payload.violationLogs.length > 0
        ? { violationLogs: payload.violationLogs }
        : {}),
      durationSpentSeconds: Number(payload.durationSpentSeconds ?? 0),
      cameraActive,
      faceStatus: effectiveFaceStatus,
      bathroomPermitStartedAt: payload.bathroomPermitStartedAt ?? null,
      snapshotDataUrl: safeSnapshot,
      snapshotUpdatedAt: safeSnapshot ? nowIso : undefined,
      lastActiveAt: nowIso,
    };

    const row = mapAnnouncementToRow({
      id: makeStudentSessionAnnouncementId(studentId),
      title: `${ABSM_STUDENT_SESSION_PREFIX}:${studentId}`,
      content: JSON.stringify(contentPayload),
      targetClass: ABSM_STUDENT_SESSION_TARGET,
      priority: 'info',
      author: 'SYSTEM',
      createdAt: nowIso,
    });

    try {
      await runWithColumnFallback(row, (clean) =>
        supabase.from('announcements').upsert(clean, { onConflict: 'id' })
      );
    } catch {
      // Non-blocking heartbeat — ignore transient network failures
    }
  },

  async leaveStudentProctoringSession(studentId: string): Promise<void> {
    const cleanId = String(studentId ?? '').trim();
    if (!cleanId || cleanId === 'preview-admin') return;
    lastStudentHeartbeatById.delete(cleanId);
    try {
      await supabase
        .from('announcements')
        .delete()
        .eq('id', makeStudentSessionAnnouncementId(cleanId));
    } catch {
      // Non-blocking cleanup
    }
  },

  async fetchActiveProctoringSessions(windowMs = 60_000): Promise<ActiveProctoringSession[]> {
    const now = Date.now();
    // Slight SQL query buffer for minor client/server clock skew; exact windowMs checked in JS
    const sqlCutoffIso = new Date(now - Math.max(windowMs + 30_000, 90_000)).toISOString();

    const [annSettled, resSettled] = await Promise.allSettled([
      selectWithColumnFallback<Array<Record<string, unknown>>>(
        'announcements_sessions',
        ANNOUNCEMENT_SELECT_COLS,
        (sel) =>
          supabase
            .from('announcements')
            .select(sel)
            .ilike('title', `${ABSM_STUDENT_SESSION_PREFIX}%`)
            .gte('created_at', sqlCutoffIso)
            .order('created_at', { ascending: false })
            .limit(200)
      ),
      selectWithColumnFallback<Array<Record<string, unknown>>>(
        'results_drafts',
        RESULT_DRAFT_COLS,
        (sel) =>
          supabase
            .from('results')
            .select(sel)
            .gte('submitted_at', sqlCutoffIso)
            .order('submitted_at', { ascending: false })
            .limit(100)
      ),
    ]);

    const byStudent = new Map<string, ActiveProctoringSession>();

    const ingestSession = (candidate: ActiveProctoringSession) => {
      if (!candidate.studentId || !candidate.studentName || candidate.studentId === 'preview-admin') {
        return;
      }
      const ts = Date.parse(candidate.lastActiveAt);
      if (!Number.isFinite(ts)) return;
      // Exclude sessions older than windowMs (default 60 seconds)
      if (now - ts > windowMs) return;

      const existing = byStudent.get(candidate.studentId);
      if (!existing) {
        byStudent.set(candidate.studentId, candidate);
        return;
      }
      const existingTs = Date.parse(existing.lastActiveAt);
      const primary = ts >= existingTs ? candidate : existing;
      const secondary = ts >= existingTs ? existing : candidate;
      byStudent.set(candidate.studentId, {
        ...primary,
        photoUrl: primary.photoUrl || secondary.photoUrl,
        snapshotDataUrl: primary.cameraActive
          ? primary.snapshotDataUrl || (secondary.cameraActive ? secondary.snapshotDataUrl : undefined)
          : undefined,
        snapshotUpdatedAt: primary.cameraActive
          ? primary.snapshotUpdatedAt || secondary.snapshotUpdatedAt
          : undefined,
      });
    };

    // 1. Primary cross-device channel: system student session heartbeats in `announcements`
    if (
      annSettled.status === 'fulfilled' &&
      !annSettled.value.error &&
      Array.isArray(annSettled.value.data)
    ) {
      for (const rawRow of annSettled.value.data as Array<Record<string, unknown>>) {
        const parsed = parseJsonField<Record<string, unknown> | null>(rawRow.content, null);
        if (!parsed || typeof parsed !== 'object') continue;

        const studentId = String(parsed.studentId ?? '').trim();
        const studentName = String(parsed.studentName ?? '').trim();
        if (!studentId || !studentName || studentId === 'preview-admin') continue;

        const rawStatus = String(parsed.activityStatus ?? parsed.status ?? 'online_portal');
        const activityStatus: 'in_exam' | 'online_portal' =
          rawStatus === 'in_exam' ? 'in_exam' : 'online_portal';
        const cameraActive = Boolean(activityStatus === 'in_exam' && parsed.cameraActive);
        const faceStatus = (String(
          parsed.faceStatus ?? (cameraActive ? 'waiting' : 'no_camera')
        ) as ProctoringFaceStatus);
        const lastActiveAt = String(
          parsed.lastActiveAt ?? rawRow.created_at ?? rawRow.createdAt ?? new Date().toISOString()
        );

        ingestSession({
          sessionId: String(parsed.sessionId ?? rawRow.id ?? studentId),
          studentId,
          studentName,
          studentNisn: String(parsed.studentNisn ?? ''),
          className: String(parsed.className ?? ''),
          photoUrl: typeof parsed.photoUrl === 'string' ? parsed.photoUrl : undefined,
          examId: typeof parsed.examId === 'string' ? parsed.examId : undefined,
          examTitle: typeof parsed.examTitle === 'string' ? parsed.examTitle : undefined,
          subject: typeof parsed.subject === 'string' ? parsed.subject : undefined,
          activityStatus,
          answeredCount: Number(parsed.answeredCount ?? 0),
          totalQuestions: Number(parsed.totalQuestions ?? 0),
          currentQuestionIndex: Number(parsed.currentQuestionIndex ?? 0),
          tabSwitches: Number(parsed.tabSwitches ?? parsed.tabSwitchCount ?? 0),
          violations: Number(parsed.violations ?? parsed.violationsCount ?? 0),
          violationLogs: parseViolationLogsField(parsed.violationLogs),
          durationSpentSeconds: Number(parsed.durationSpentSeconds ?? 0),
          cameraActive,
          faceStatus,
          bathroomPermitStartedAt:
            typeof parsed.bathroomPermitStartedAt === 'string' && parsed.bathroomPermitStartedAt.trim()
              ? parsed.bathroomPermitStartedAt.trim()
              : null,
          snapshotDataUrl:
            cameraActive && typeof parsed.snapshotDataUrl === 'string'
              ? parsed.snapshotDataUrl
              : undefined,
          snapshotUpdatedAt:
            cameraActive && typeof parsed.snapshotUpdatedAt === 'string'
              ? parsed.snapshotUpdatedAt
              : undefined,
          lastActiveAt,
          source: 'supabase_cloud',
        });
      }
    }

    // 2. Secondary fallback channel: in-progress exam drafts in `results`
    if (
      resSettled.status === 'fulfilled' &&
      !resSettled.value.error &&
      Array.isArray(resSettled.value.data)
    ) {
      for (const rawRow of resSettled.value.data as Array<Record<string, unknown>>) {
        const rawAnswers = parseJsonField<Record<string, unknown>>(rawRow.answers, {});
        if (!rawAnswers || rawAnswers.__inProgress !== true) continue;

        const studentId = String(rawRow.student_id ?? rawRow.studentId ?? '');
        const studentName = String(rawRow.student_name ?? rawRow.studentName ?? '');
        if (!studentId || !studentName || studentId === 'preview-admin') continue;

        const meta = (rawAnswers.__proctoringMeta ?? {}) as Record<string, unknown>;
        const lastActiveAt = String(
          meta.lastActiveAt ?? rawRow.submitted_at ?? rawRow.submittedAt ?? new Date().toISOString()
        );
        const cameraActive = Boolean(meta.cameraActive);
        const faceStatus = (String(
          meta.faceStatus ?? (cameraActive ? 'waiting' : 'no_camera')
        ) as ProctoringFaceStatus);

        ingestSession({
          sessionId: String(rawRow.id),
          studentId,
          studentName,
          studentNisn: String(rawRow.student_nisn ?? rawRow.studentNisn ?? ''),
          className: String(rawRow.class_name ?? rawRow.className ?? ''),
          photoUrl: typeof meta.photoUrl === 'string' ? meta.photoUrl : undefined,
          examId: String(rawRow.exam_id ?? rawRow.examId ?? ''),
          examTitle: String(rawRow.exam_title ?? rawRow.examTitle ?? ''),
          subject: String(rawRow.subject ?? ''),
          activityStatus: 'in_exam',
          answeredCount: Number(meta.answeredCount ?? 0),
          totalQuestions: Number(meta.totalQuestions ?? 0),
          currentQuestionIndex: Number(meta.currentQuestionIndex ?? 0),
          tabSwitches: Number(rawRow.tab_switches ?? rawRow.tabSwitches ?? 0),
          violations: Number(rawRow.violations ?? rawAnswers.__violations ?? 0),
          violationLogs: parseViolationLogsField(
            rawAnswers.__violationLogs ?? meta.violationLogs
          ),
          durationSpentSeconds: Number(
            rawRow.duration_spent_seconds ?? rawRow.durationSpentSeconds ?? 0
          ),
          cameraActive,
          faceStatus,
          snapshotDataUrl:
            cameraActive && typeof meta.snapshotDataUrl === 'string'
              ? meta.snapshotDataUrl
              : undefined,
          snapshotUpdatedAt:
            cameraActive && typeof meta.snapshotUpdatedAt === 'string'
              ? meta.snapshotUpdatedAt
              : undefined,
          lastActiveAt,
          source: 'supabase_cloud',
        });
      }
    }

    return Array.from(byStudent.values()).sort((a, b) => {
      if (a.activityStatus !== b.activityStatus) {
        return a.activityStatus === 'in_exam' ? -1 : 1;
      }
      return b.lastActiveAt.localeCompare(a.lastActiveAt);
    });
  },

  async sendStaffPresenceHeartbeat(payload: {
    userId: string;
    name: string;
    role: 'Admin' | 'Guru';
    subtitle?: string;
    photoUrl?: string;
    activityLabel: string;
    activeTab?: AdminTab;
  }): Promise<void> {
    const userId = String(payload.userId ?? '').trim();
    const name = String(payload.name ?? '').trim();
    if (!userId || !name) return;

    const safeRole = payload.role === 'Guru' ? 'Guru' : 'Admin';
    const safeLabel = payload.activityLabel || 'Melihat Dashboard';
    const sig = `${safeRole}|${name}|${safeLabel}|${payload.activeTab ?? ''}`;
    const nowMs = Date.now();
    const prevBeat = lastStaffHeartbeatById.get(userId);
    if (prevBeat && prevBeat.sig === sig && nowMs - prevBeat.sentAt < 20_000) {
      return;
    }
    lastStaffHeartbeatById.set(userId, { sig, sentAt: nowMs });

    const nowIso = new Date(nowMs).toISOString();
    const safePhotoUrl =
      payload.photoUrl && !payload.photoUrl.startsWith('data:image/') ? payload.photoUrl : '';
    const contentPayload = {
      user_id: userId,
      userId,
      name,
      role: safeRole,
      subtitle: payload.subtitle ?? '',
      photoUrl: safePhotoUrl,
      activityLabel: safeLabel,
      activeTab: payload.activeTab,
      last_seen: nowIso,
      lastSeen: nowIso,
    };

    const row = mapAnnouncementToRow({
      id: makeStaffSessionAnnouncementId(userId),
      title: `${ABSM_STAFF_SESSION_PREFIX}:${userId}`,
      content: JSON.stringify(contentPayload),
      targetClass: ABSM_STAFF_SESSION_TARGET,
      priority: 'info',
      author: 'SYSTEM',
      createdAt: nowIso,
    });

    try {
      await runWithColumnFallback(row, (clean) =>
        supabase.from('announcements').upsert(clean, { onConflict: 'id' })
      );
    } catch {
      // Non-blocking presence heartbeat
    }
  },

  async leaveStaffPresenceSession(userId: string): Promise<void> {
    const cleanId = String(userId ?? '').trim();
    if (!cleanId) return;
    lastStaffHeartbeatById.delete(cleanId);
    try {
      await supabase
        .from('announcements')
        .delete()
        .eq('id', makeStaffSessionAnnouncementId(cleanId));
    } catch {
      // Non-blocking presence cleanup
    }
  },

  async fetchActiveStaffSessions(windowMs = 45_000): Promise<ActiveStaffSession[]> {
    const now = Date.now();
    // Slight SQL buffer for minor client/server clock skew; exact 45s window enforced in JS
    const sqlCutoffIso = new Date(now - Math.max(windowMs + 30_000, 75_000)).toISOString();

    const { data, error } = await selectWithColumnFallback<Array<Record<string, unknown>>>(
      'announcements_sessions',
      ANNOUNCEMENT_SELECT_COLS,
      (sel) =>
        supabase
          .from('announcements')
          .select(sel)
          .ilike('title', `${ABSM_STAFF_SESSION_PREFIX}%`)
          .gte('created_at', sqlCutoffIso)
          .order('created_at', { ascending: false })
          .limit(100)
    );

    if (error || !Array.isArray(data)) {
      return [];
    }

    const byUser = new Map<string, ActiveStaffSession>();

    for (const rawRow of data as Array<Record<string, unknown>>) {
      const parsed = parseJsonField<Record<string, unknown> | null>(rawRow.content, null);
      if (!parsed || typeof parsed !== 'object') continue;

      const userId = String(parsed.userId ?? parsed.user_id ?? '').trim();
      const name = String(parsed.name ?? '').trim();
      if (!userId || !name) continue;

      const lastSeen = String(
        parsed.lastSeen ??
          parsed.last_seen ??
          rawRow.created_at ??
          rawRow.createdAt ??
          ''
      );
      const ts = Date.parse(lastSeen);
      if (!Number.isFinite(ts) || now - ts > windowMs) continue;

      const role: 'Admin' | 'Guru' =
        String(parsed.role ?? '').trim() === 'Guru' ? 'Guru' : 'Admin';
      const candidate: ActiveStaffSession = {
        userId,
        name,
        role,
        subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
        photoUrl: typeof parsed.photoUrl === 'string' && parsed.photoUrl.trim()
          ? parsed.photoUrl.trim()
          : undefined,
        activityLabel: String(parsed.activityLabel ?? 'Melihat Dashboard'),
        activeTab: typeof parsed.activeTab === 'string' ? (parsed.activeTab as AdminTab) : undefined,
        lastSeen,
      };

      const existing = byUser.get(userId);
      if (!existing || ts >= Date.parse(existing.lastSeen)) {
        byUser.set(userId, candidate);
      }
    }

    return Array.from(byUser.values()).sort((a, b) => {
      if (a.role !== b.role) {
        return a.role === 'Admin' ? -1 : 1;
      }
      return b.lastSeen.localeCompare(a.lastSeen);
    });
  },

  async submitExamResult(
    payload: {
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
    },
    exam: Exam,
    examQuestions: Question[]
  ): Promise<ExamResult> {
    const graded = gradeExamQuestions(examQuestions, payload.answers);
    const extractedLogs =
      payload.violationLogs ??
      parseViolationLogsField((payload.answers as Record<string, unknown>)?.__violationLogs);
    const cleanAnswers = { ...payload.answers };
    delete (cleanAnswers as Record<string, unknown>).__inProgress;
    delete (cleanAnswers as Record<string, unknown>).__violations;
    delete (cleanAnswers as Record<string, unknown>).__violationLogs;
    delete (cleanAnswers as Record<string, unknown>).__proctoringMeta;

    const attemptUuid = ensureUuid(payload.attemptId);
    submittedAttemptIds.add(attemptUuid);

    const resultObj: ExamResult = {
      id: attemptUuid,
      examId: ensureUuid(exam.id),
      examTitle: exam.title,
      subject: exam.subject,
      studentId: payload.studentId,
      studentName: payload.studentName,
      studentNisn: payload.studentNisn,
      className: payload.className,
      answers: cleanAnswers,
      essayScores: graded.essayScores,
      score: graded.score,
      correctCount: graded.correctCount,
      totalQuestions: graded.totalQuestions,
      passed: graded.score >= exam.kkm,
      tabSwitches: Number(payload.tabSwitches || 0),
      violations: Number(payload.violations || 0),
      ...(extractedLogs && extractedLogs.length > 0 ? { violationLogs: extractedLogs } : {}),
      durationSpentSeconds: Number(payload.durationSpentSeconds || 0),
      needsManualGrading: graded.needsManualGrading,
      submittedAt: new Date().toISOString(),
    };

    // Simpan cadangan lokal terlebih dahulu agar nilai siswa tidak pernah hilang bila koneksi terputus
    saveLocalExamResultRecord(resultObj, false);

    try {
      const persisted = await persistExamResultRowToSupabase(resultObj);
      saveLocalExamResultRecord(persisted, true);
      void broadcastExamResultLive(persisted);
      // Reset tambahan waktu ke 0 setelah ujian selesai agar percobaan baru / ujian ulang selalu mulai dari 0
      void this.resetStudentExtraTime(exam.id, payload.studentId, {
        studentNisn: payload.studentNisn,
        studentName: payload.studentName,
        examTitle: exam.title,
        extraCandidateExamIds: [payload.examId],
      });
      return persisted;
    } catch (err) {
      saveLocalExamResultRecord(
        resultObj,
        false,
        err instanceof Error ? err.message : 'Gagal menyimpan hasil ke Server Cloud.'
      );
      throw err;
    }
  },

  async gradeEssayResult(
    result: ExamResult,
    exam: Exam | undefined,
    examQuestions: Question[],
    essayScores: Record<string, number>,
    essayNotes: Record<string, string>
  ): Promise<ExamResult> {
    const graded = exam
      ? gradeExamQuestions(examQuestions, result.answers, essayScores)
      : {
          score: result.score,
          correctCount: result.correctCount,
          totalQuestions: result.totalQuestions,
        };

    const nextResult: ExamResult = {
      ...result,
      essayScores,
      essayNotes,
      score: graded.score,
      correctCount: graded.correctCount,
      totalQuestions: graded.totalQuestions,
      passed: exam ? graded.score >= exam.kkm : result.passed,
      needsManualGrading: false,
    };

    const patchAnswersPayload: Record<string, unknown> = {
      ...(nextResult.answers ?? {}),
      ...(nextResult.violations && nextResult.violations > 0
        ? { __violations: nextResult.violations }
        : {}),
      ...(nextResult.violationLogs && nextResult.violationLogs.length > 0
        ? { __violationLogs: nextResult.violationLogs }
        : {}),
      ...(nextResult.totalQuestions > 0
        ? {
            __correctCount: nextResult.correctCount,
            __totalQuestions: nextResult.totalQuestions,
          }
        : {}),
      ...(nextResult.durationSpentSeconds > 0
        ? { __durationSpentSeconds: nextResult.durationSpentSeconds }
        : {}),
    };

    const patchRow: Record<string, unknown> = {
      answers: patchAnswersPayload,
      essay_scores: nextResult.essayScores,
      essay_notes: nextResult.essayNotes ?? {},
      score: nextResult.score,
      correct_count: nextResult.correctCount,
      total_questions: nextResult.totalQuestions,
      passed: nextResult.passed,
      needs_manual_grading: false,
    };

    const data = await runWithColumnFallback(patchRow, (clean) =>
      supabase.from('results').update(clean).eq('id', result.id).select().maybeSingle()
    );
    const mapped =
      mapRowToResult((data ?? { ...mapResultToRow(nextResult) }) as Record<string, unknown>) ??
      nextResult;
    mapped.correctCount =
      mapped.totalQuestions > 0 ? mapped.correctCount : nextResult.correctCount;
    mapped.totalQuestions =
      mapped.totalQuestions > 0 ? mapped.totalQuestions : nextResult.totalQuestions;
    mapped.durationSpentSeconds =
      mapped.durationSpentSeconds > 0
        ? mapped.durationSpentSeconds
        : nextResult.durationSpentSeconds;
    return mapped;
  },

  async deleteExamResult(
    input:
      | string
      | {
          resultId: string;
          examId?: string;
          studentId?: string;
          studentNisn?: string;
          studentName?: string;
          examTitle?: string;
        }
  ): Promise<void> {
    const resultId = typeof input === 'string' ? input.trim() : String(input.resultId ?? '').trim();
    let examId = typeof input === 'string' ? undefined : input.examId?.trim() || undefined;
    let studentId = typeof input === 'string' ? undefined : input.studentId?.trim() || undefined;
    let studentNisn = typeof input === 'string' ? undefined : input.studentNisn?.trim() || undefined;
    let studentName = typeof input === 'string' ? undefined : input.studentName?.trim() || undefined;
    let examTitle = typeof input === 'string' ? undefined : input.examTitle?.trim() || undefined;

    if (!resultId) {
      throw new Error('ID hasil ujian tidak valid.');
    }

    const candidateIds = Array.from(
      new Set([resultId, ensureUuid(resultId)].filter((val) => val.length > 0))
    );
    const primaryTable = resolvedResultsTableCache;

    // Jika examId / studentId belum disertakan pemanggil, baca dulu dari baris hasil sebelum dihapus
    if (!examId || !studentId) {
      try {
        const { data: existingResultRow } = await supabase
          .from(primaryTable)
          .select('exam_id, student_id, student_nisn, student_name, exam_title')
          .in('id', candidateIds)
          .limit(1)
          .maybeSingle();
        if (existingResultRow && typeof existingResultRow === 'object') {
          const rowRec = existingResultRow as Record<string, unknown>;
          if (!examId && rowRec.exam_id) examId = String(rowRec.exam_id).trim() || undefined;
          if (!studentId && rowRec.student_id) {
            studentId = String(rowRec.student_id).trim() || undefined;
          }
          if (!studentNisn && rowRec.student_nisn) {
            studentNisn = String(rowRec.student_nisn).trim() || undefined;
          }
          if (!studentName && rowRec.student_name) {
            studentName = String(rowRec.student_name).trim() || undefined;
          }
          if (!examTitle && rowRec.exam_title) {
            examTitle = String(rowRec.exam_title).trim() || undefined;
          }
        }
      } catch {
        // Non-fatal metadata lookup
      }
    }

    // 1. Hapus baris hasil ujian pada tabel hasil utama di Server Cloud
    const { error: primaryDeleteError } = await supabase
      .from(primaryTable)
      .delete()
      .in('id', candidateIds);

    if (primaryDeleteError) {
      throw new Error(primaryDeleteError.message || 'Gagal menghapus hasil ujian di Server Cloud.');
    }

    // Jika tabel terdeteksi berbeda dari 'results', bersihkan juga sisa baris di tabel 'results'
    if (primaryTable !== 'results') {
      try {
        await supabase.from('results').delete().in('id', candidateIds);
      } catch {
        // Non-fatal fallback cleanup
      }
    }

    // 2. Bersihkan draf progres autosave (__inProgress), log sesi proctoring, dan tambahan waktu terkait ujian & siswa ini
    if (examId && studentId) {
      const candidateExamIds = Array.from(new Set([examId, ensureUuid(examId)].filter(Boolean)));
      try {
        const { data: leftoverRows } = await supabase
          .from(primaryTable)
          .select('id, answers')
          .eq('student_id', studentId)
          .in('exam_id', candidateExamIds);
        if (Array.isArray(leftoverRows) && leftoverRows.length > 0) {
          const draftIdsToDelete = (leftoverRows as Array<Record<string, unknown>>)
            .filter((row) => {
              const parsedAnswers = parseJsonField<Record<string, unknown> | null>(
                row.answers,
                null
              );
              return Boolean(parsedAnswers && parsedAnswers.__inProgress === true);
            })
            .map((row) => String(row.id ?? '').trim())
            .filter(Boolean);
          if (draftIdsToDelete.length > 0) {
            await supabase.from(primaryTable).delete().in('id', draftIdsToDelete);
          }
        }
      } catch {
        // Non-blocking cleanup for leftover autosave drafts
      }

      // Bersihkan sesi proctoring / log pengawasan di announcements jika terkait ujian yang dihapus
      try {
        const sessionAnnId = makeStudentSessionAnnouncementId(studentId);
        const { data: sessionRow } = await supabase
          .from('announcements')
          .select('id, content')
          .eq('id', sessionAnnId)
          .maybeSingle();
        if (sessionRow) {
          const parsedContent = parseJsonField<Record<string, unknown> | null>(
            (sessionRow as Record<string, unknown>).content,
            null
          );
          const sessionExamId = String(parsedContent?.examId ?? '').trim();
          const matchesTargetExam =
            !sessionExamId ||
            candidateExamIds.includes(sessionExamId) ||
            candidateExamIds.includes(ensureUuid(sessionExamId));
          if (matchesTargetExam) {
            await supabase.from('announcements').delete().eq('id', sessionAnnId);
          }
        }
      } catch {
        // Non-blocking cleanup for proctoring session logs
      }

      // Bersihkan catatan tambahan waktu darurat (exam_extra_times) untuk semua kandidat UUID ujian & siswa
      try {
        await this.resetStudentExtraTime(examId, studentId, {
          studentNisn,
          studentName,
          examTitle,
        });
      } catch {
        // Non-blocking cleanup for extra time records
      }
    }

    // 3. Bersihkan cache lokal browser & status attempt tersimpan
    for (const cid of candidateIds) {
      submittedAttemptIds.delete(cid);
    }
    removeLocalExamResultRecord(resultId, examId, studentId);

    // 4. Siarkan event penghapusan secara real-time ke seluruh perangkat Admin & Portal Siswa
    void broadcastExamResultDeleted({ resultId, examId, studentId });
  },

  async deleteResult(
    id: string,
    meta?: {
      examId?: string;
      studentId?: string;
      studentNisn?: string;
      studentName?: string;
      examTitle?: string;
    }
  ): Promise<void> {
    await this.deleteExamResult({
      resultId: id,
      examId: meta?.examId,
      studentId: meta?.studentId,
      studentNisn: meta?.studentNisn,
      studentName: meta?.studentName,
      examTitle: meta?.examTitle,
    });
  },

  async resetStudentExtraTime(
    examId: string,
    studentId: string,
    options?: {
      studentNisn?: string;
      studentName?: string;
      examTitle?: string;
      extraCandidateStudentIds?: string[];
      extraCandidateExamIds?: string[];
    }
  ): Promise<void> {
    const cleanExamId = String(examId ?? '').trim();
    const cleanStudentId = String(studentId ?? '').trim();
    if (!cleanExamId || !cleanStudentId || cleanStudentId === 'preview-admin') {
      return;
    }

    const rawExamIds = new Set<string>([cleanExamId]);
    const rawStudentIds = new Set<string>([cleanStudentId]);
    const examUuidSet = new Set<string>([ensureUuid(cleanExamId)]);
    const studentUuidSet = new Set<string>([ensureUuid(cleanStudentId)]);

    if (Array.isArray(options?.extraCandidateExamIds)) {
      for (const candidate of options.extraCandidateExamIds) {
        const clean = String(candidate ?? '').trim();
        if (clean) {
          rawExamIds.add(clean);
          examUuidSet.add(ensureUuid(clean));
        }
      }
    }
    if (Array.isArray(options?.extraCandidateStudentIds)) {
      for (const candidate of options.extraCandidateStudentIds) {
        const clean = String(candidate ?? '').trim();
        if (clean && clean !== 'preview-admin') {
          rawStudentIds.add(clean);
          studentUuidSet.add(ensureUuid(clean));
        }
      }
    }

    try {
      const [canonicalExamUuid, canonicalStudentUuid] = await Promise.all([
        resolveCanonicalExamUuid(cleanExamId, options?.examTitle),
        resolveCanonicalStudentUuid(cleanStudentId, options?.studentNisn, options?.studentName),
      ]);
      if (canonicalExamUuid) {
        rawExamIds.add(canonicalExamUuid);
        examUuidSet.add(canonicalExamUuid);
      }
      if (canonicalStudentUuid) {
        rawStudentIds.add(canonicalStudentUuid);
        studentUuidSet.add(canonicalStudentUuid);
      }
    } catch {
      // Lanjutkan dengan kandidat UUID yang sudah tersedia
    }

    const examUuids = Array.from(examUuidSet);
    const studentUuids = Array.from(studentUuidSet);
    const nowIso = new Date().toISOString();

    // Hapus seluruh kemungkinan kombinasi lokal agar tidak ada sisa cache
    for (const eId of Array.from(rawExamIds)) {
      for (const sId of Array.from(rawStudentIds)) {
        removeLocalExtraTimeEntry(eId, sId);
      }
    }
    for (const eId of examUuids) {
      for (const sId of studentUuids) {
        removeLocalExtraTimeEntry(eId, sId);
      }
    }

    // Hapus baris pada tabel Supabase exam_extra_times; jika gagal karena policy DELETE, fallback ke UPDATE extra_minutes = 0
    try {
      const { error: deleteErr } = await supabase
        .from('exam_extra_times')
        .delete()
        .in('exam_id', examUuids)
        .in('student_id', studentUuids);
      if (deleteErr) {
        await supabase
          .from('exam_extra_times')
          .update({ extra_minutes: 0, updated_at: nowIso })
          .in('exam_id', examUuids)
          .in('student_id', studentUuids);
      }
    } catch {
      try {
        await supabase
          .from('exam_extra_times')
          .update({ extra_minutes: 0, updated_at: nowIso })
          .in('exam_id', examUuids)
          .in('student_id', studentUuids);
      } catch {
        // Non-blocking fallback
      }
    }

    // Siarkan reset ke 0 ke seluruh perangkat Admin/Proctoring/Hasil/Siswa
    for (const eId of examUuids) {
      for (const sId of studentUuids) {
        void broadcastExamExtraTimeUpdate({
          examId: eId,
          rawExamId: cleanExamId,
          studentId: sId,
          rawStudentId: cleanStudentId,
          extraMinutes: 0,
          addedMinutes: 0,
          updatedAt: nowIso,
        });
      }
    }
  },

  // Extra Time Darurat per Siswa (tabel public.exam_extra_times: id, exam_id uuid, student_id uuid, extra_minutes int4, updated_at timestamptz)
  async getStudentExtraTime(
    examId: string,
    studentId: string,
    options?: {
      studentNisn?: string;
      studentName?: string;
      examTitle?: string;
      extraCandidateStudentIds?: string[];
      extraCandidateExamIds?: string[];
    }
  ): Promise<number> {
    const cleanExamId = String(examId ?? '').trim();
    const cleanStudentId = String(studentId ?? '').trim();
    if (!cleanExamId || !cleanStudentId || cleanStudentId === 'preview-admin') {
      return 0;
    }

    const examUuidSet = new Set<string>();
    const studentUuidSet = new Set<string>();

    examUuidSet.add(ensureUuid(cleanExamId));
    if (Array.isArray(options?.extraCandidateExamIds)) {
      for (const candidate of options.extraCandidateExamIds) {
        const clean = String(candidate ?? '').trim();
        if (clean) examUuidSet.add(ensureUuid(clean));
      }
    }

    studentUuidSet.add(ensureUuid(cleanStudentId));
    if (Array.isArray(options?.extraCandidateStudentIds)) {
      for (const candidate of options.extraCandidateStudentIds) {
        const clean = String(candidate ?? '').trim();
        if (clean && clean !== 'preview-admin') studentUuidSet.add(ensureUuid(clean));
      }
    }

    const [canonicalExamUuid, canonicalStudentUuid] = await Promise.all([
      resolveCanonicalExamUuid(cleanExamId, options?.examTitle),
      resolveCanonicalStudentUuid(cleanStudentId, options?.studentNisn, options?.studentName),
    ]);
    if (canonicalExamUuid) examUuidSet.add(canonicalExamUuid);
    if (canonicalStudentUuid) studentUuidSet.add(canonicalStudentUuid);

    const examUuids = Array.from(examUuidSet);
    const studentUuids = Array.from(studentUuidSet);
    const primaryExamUuid = canonicalExamUuid ?? ensureUuid(cleanExamId);
    const primaryStudentUuid = canonicalStudentUuid ?? ensureUuid(cleanStudentId);

    const readMaxLocalFallback = (): number => {
      const localMap = readLocalExtraTimesMap();
      let maxLocal = 0;
      for (const eId of examUuids) {
        for (const sId of studentUuids) {
          const val = localMap[makeExtraTimeCompositeKey(eId, sId)] ?? 0;
          if (val > maxLocal) maxLocal = val;
        }
      }
      return maxLocal;
    };

    try {
      const { data, error } = await supabase
        .from('exam_extra_times')
        .select('exam_id, student_id, extra_minutes')
        .in('exam_id', examUuids)
        .in('student_id', studentUuids);
      if (error) {
        return readMaxLocalFallback();
      }
      let maxMinutes = 0;
      if (Array.isArray(data)) {
        for (const row of data as Array<{
          exam_id?: unknown;
          student_id?: unknown;
          extra_minutes?: unknown;
        }>) {
          const mins = Math.max(0, Math.floor(Number(row.extra_minutes ?? 0) || 0));
          if (mins > maxMinutes) {
            maxMinutes = mins;
          }
        }
      }
      saveLocalExtraTimeEntry(primaryExamUuid, primaryStudentUuid, maxMinutes);
      return maxMinutes;
    } catch {
      return readMaxLocalFallback();
    }
  },

  async fetchExamExtraTimes(examId?: string): Promise<ExamExtraTimeRecord[]> {
    const cleanExamId = String(examId ?? '').trim();
    try {
      let query = supabase
        .from('exam_extra_times')
        .select('exam_id, student_id, extra_minutes, updated_at')
        .gt('extra_minutes', 0)
        .limit(500);
      if (cleanExamId) {
        query = query.eq('exam_id', ensureUuid(cleanExamId));
      }
      const { data, error } = await query;
      if (error || !Array.isArray(data)) {
        return [];
      }
      const byKey = new Map<string, ExamExtraTimeRecord>();
      for (const row of data as Array<Record<string, unknown>>) {
        const rowExamId = String(row.exam_id ?? '').trim();
        const rowStudentId = String(row.student_id ?? '').trim();
        const extraMinutes = Math.max(0, Math.floor(Number(row.extra_minutes ?? 0) || 0));
        if (!rowExamId || !rowStudentId || extraMinutes <= 0) continue;
        const compositeKey = makeExtraTimeCompositeKey(rowExamId, rowStudentId);
        const existing = byKey.get(compositeKey);
        if (!existing || extraMinutes > existing.extraMinutes) {
          byKey.set(compositeKey, {
            examId: rowExamId,
            studentId: rowStudentId,
            extraMinutes,
            updatedAt: row.updated_at ? String(row.updated_at) : undefined,
          });
        }
        saveLocalExtraTimeEntry(rowExamId, rowStudentId, extraMinutes);
      }
      // Reconcile local cache when fetching full table so deleted/reset records never linger locally
      if (!cleanExamId && typeof localStorage !== 'undefined') {
        try {
          const reconciled: Record<string, number> = {};
          for (const [k, rec] of byKey.entries()) {
            if (rec.extraMinutes > 0) reconciled[k] = rec.extraMinutes;
          }
          localStorage.setItem(EXAM_EXTRA_TIME_STORAGE_KEY, JSON.stringify(reconciled));
        } catch {
          // Ignore storage errors
        }
      }
      return Array.from(byKey.values());
    } catch {
      return [];
    }
  },

  async addStudentExtraTime(
    examId: string,
    studentId: string,
    addMinutes: number
  ): Promise<ExamExtraTimeRecord & { addedMinutes: number }> {
    const cleanExamId = String(examId ?? '').trim();
    const cleanStudentId = String(studentId ?? '').trim();
    const deltaMinutes = Math.max(1, Math.floor(Number(addMinutes) || 0));
    if (!cleanExamId || !cleanStudentId) {
      throw new Error('Data ujian atau peserta tidak valid.');
    }

    const examUuid = ensureUuid(cleanExamId);
    const studentUuid = ensureUuid(cleanStudentId);
    const nowIso = new Date().toISOString();

    const { data: existingRow, error: readErr } = await supabase
      .from('exam_extra_times')
      .select('extra_minutes')
      .eq('exam_id', examUuid)
      .eq('student_id', studentUuid)
      .maybeSingle();

    if (readErr) {
      throw new Error(`Gagal membaca tambahan waktu: ${readErr.message}`);
    }

    const existingMinutes = Math.max(
      0,
      Math.floor(
        Number((existingRow as { extra_minutes?: unknown } | null)?.extra_minutes ?? 0) || 0
      )
    );
    const nextExtraMinutes = existingMinutes + deltaMinutes;

    const { error: upsertErr } = await supabase
      .from('exam_extra_times')
      .upsert(
        {
          exam_id: examUuid,
          student_id: studentUuid,
          extra_minutes: nextExtraMinutes,
          updated_at: nowIso,
        },
        { onConflict: 'exam_id,student_id' }
      );

    if (upsertErr) {
      throw new Error(`Gagal menyimpan tambahan waktu: ${upsertErr.message}`);
    }

    saveLocalExtraTimeEntry(examUuid, studentUuid, nextExtraMinutes);

    void broadcastExamExtraTimeUpdate({
      examId: examUuid,
      rawExamId: cleanExamId,
      studentId: studentUuid,
      extraMinutes: nextExtraMinutes,
      addedMinutes: deltaMinutes,
      updatedAt: nowIso,
    });

    return {
      examId: examUuid,
      studentId: studentUuid,
      extraMinutes: nextExtraMinutes,
      addedMinutes: deltaMinutes,
      updatedAt: nowIso,
    };
  },

  subscribeExamExtraTimes(callbacks: {
    examId?: string;
    studentId?: string;
    candidateExamIds?: string[];
    candidateStudentIds?: string[];
    onChange: (record: ExamExtraTimeRecord & { addedMinutes?: number }) => void;
  }): () => void {
    const examFilterSet = new Set<string>();
    const addExamCandidate = (raw?: string | null) => {
      const clean = String(raw ?? '').trim();
      if (!clean) return;
      examFilterSet.add(clean.toLowerCase());
      examFilterSet.add(ensureUuid(clean).toLowerCase());
    };
    addExamCandidate(callbacks.examId);
    if (Array.isArray(callbacks.candidateExamIds)) {
      for (const id of callbacks.candidateExamIds) addExamCandidate(id);
    }

    const studentFilterSet = new Set<string>();
    const addStudentCandidate = (raw?: string | null) => {
      const clean = String(raw ?? '').trim();
      if (!clean || clean === 'preview-admin') return;
      studentFilterSet.add(clean.toLowerCase());
      studentFilterSet.add(ensureUuid(clean).toLowerCase());
    };
    addStudentCandidate(callbacks.studentId);
    if (Array.isArray(callbacks.candidateStudentIds)) {
      for (const id of callbacks.candidateStudentIds) addStudentCandidate(id);
    }

    const matchesFilter = (recExamId: string, recStudentId: string, rawExamId?: string): boolean => {
      if (studentFilterSet.size > 0) {
        const cleanRecStudent = recStudentId.trim();
        const studentMatched =
          studentFilterSet.has(cleanRecStudent.toLowerCase()) ||
          (cleanRecStudent.length > 0 &&
            studentFilterSet.has(ensureUuid(cleanRecStudent).toLowerCase()));
        if (!studentMatched) return false;
      }
      if (examFilterSet.size > 0) {
        const cleanRecExam = recExamId.trim();
        const cleanRawExam = String(rawExamId ?? '').trim();
        const examMatched =
          examFilterSet.has(cleanRecExam.toLowerCase()) ||
          (cleanRecExam.length > 0 && examFilterSet.has(ensureUuid(cleanRecExam).toLowerCase())) ||
          (cleanRawExam.length > 0 &&
            (examFilterSet.has(cleanRawExam.toLowerCase()) ||
              examFilterSet.has(ensureUuid(cleanRawExam).toLowerCase())));
        if (!examMatched) return false;
      }
      return true;
    };

    const unsubPg = subscribeSharedPostgresChanges(
      {
        event: '*',
        schema: 'public',
        table: 'exam_extra_times',
      },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldRow = payload.old as Record<string, unknown> | undefined;
          const recExamId = String(oldRow?.exam_id ?? '').trim();
          const recStudentId = String(oldRow?.student_id ?? '').trim();
          if (!recExamId || !recStudentId) return;
          if (!matchesFilter(recExamId, recStudentId)) return;
          removeLocalExtraTimeEntry(recExamId, recStudentId);
          callbacks.onChange({
            examId: recExamId,
            studentId: recStudentId,
            extraMinutes: 0,
            addedMinutes: 0,
          });
          return;
        }
        const newRow = payload.new as Record<string, unknown> | undefined;
        if (!newRow) return;
        const recExamId = String(newRow.exam_id ?? '').trim();
        const recStudentId = String(newRow.student_id ?? '').trim();
        if (!recExamId || !recStudentId) return;
        if (!matchesFilter(recExamId, recStudentId)) return;
        const extraMinutes = Math.max(0, Math.floor(Number(newRow.extra_minutes ?? 0) || 0));
        saveLocalExtraTimeEntry(recExamId, recStudentId, extraMinutes);
        callbacks.onChange({
          examId: recExamId,
          studentId: recStudentId,
          extraMinutes,
          updatedAt: newRow.updated_at ? String(newRow.updated_at) : undefined,
        });
      }
    );

    const unsubBroadcast = subscribeExtraTimeBroadcast((raw) => {
      const recExamId = String(raw.examId ?? raw.rawExamId ?? '').trim();
      const recStudentId = String(raw.studentId ?? raw.rawStudentId ?? '').trim();
      if (!recExamId || !recStudentId) return;
      if (
        !matchesFilter(recExamId, recStudentId, raw.rawExamId) &&
        !(raw.rawStudentId && matchesFilter(recExamId, raw.rawStudentId, raw.rawExamId))
      ) {
        return;
      }
      const extraMinutes = Math.max(0, Math.floor(Number(raw.extraMinutes ?? 0) || 0));
      saveLocalExtraTimeEntry(recExamId, recStudentId, extraMinutes);
      if (raw.rawExamId || raw.rawStudentId) {
        saveLocalExtraTimeEntry(
          raw.rawExamId || recExamId,
          raw.rawStudentId || recStudentId,
          extraMinutes
        );
      }
      callbacks.onChange({
        examId: recExamId,
        studentId: recStudentId,
        rawExamId: raw.rawExamId,
        rawStudentId: raw.rawStudentId,
        extraMinutes,
        addedMinutes:
          raw.addedMinutes !== undefined
            ? Math.max(0, Math.floor(Number(raw.addedMinutes) || 0))
            : undefined,
        updatedAt: raw.updatedAt,
      });
    });

    return () => {
      unsubBroadcast();
      unsubPg();
    };
  },

  // Announcements
  async createAnnouncement(payload: Omit<Announcement, 'id' | 'createdAt'>): Promise<Announcement> {
    const row = mapAnnouncementToRow({
      ...payload,
      id: makeUuid(),
      createdAt: new Date().toISOString(),
    });
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('announcements').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );
    return mapRowToAnnouncement((data ?? row) as Record<string, unknown>);
  },

  async deleteAnnouncement(id: string): Promise<void> {
    const { error } = await supabase.from('announcements').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  // Settings (row id = 1)
  async updateSettings(
    patch: Partial<SchoolSettings>,
    current: SchoolSettings
  ): Promise<SchoolSettings> {
    // No-op write guard: skip app_settings + announcements writes if no effective setting changed
    let hasEffectiveChange = false;
    for (const [k, rawVal] of Object.entries(patch)) {
      if (k === 'lastSyncedAt' || rawVal === undefined) continue;
      if (k === 'customSubjects') {
        const nextArr = collectUniqueSubjects(rawVal as string[]);
        const prevArr = collectUniqueSubjects(current.customSubjects ?? []);
        if (JSON.stringify(nextArr) !== JSON.stringify(prevArr)) {
          hasEffectiveChange = true;
          break;
        }
        continue;
      }
      if (k === 'questionCategoriesBySubject') {
        const nextMap = sanitizeQuestionCategoriesMap(rawVal);
        const prevMap = sanitizeQuestionCategoriesMap(current.questionCategoriesBySubject ?? {});
        if (JSON.stringify(nextMap) !== JSON.stringify(prevMap)) {
          hasEffectiveChange = true;
          break;
        }
        continue;
      }
      const curVal = (current as unknown as Record<string, unknown>)[k];
      if (JSON.stringify(rawVal) !== JSON.stringify(curVal)) {
        hasEffectiveChange = true;
        break;
      }
    }
    if (!hasEffectiveChange) {
      return current;
    }

    writeLocalCloudinarySettings({
      cloudinaryCloudName: patch.cloudinaryCloudName,
      cloudinaryUploadPreset: patch.cloudinaryUploadPreset,
      cloudinaryStudentFolder: patch.cloudinaryStudentFolder,
    });
    if (
      patch.defaultEntryPin !== undefined ||
      patch.defaultProctorPin !== undefined ||
      patch.defaultExitApkPin !== undefined
    ) {
      saveLocalDefaultSecurityPins({
        entryPin: patch.defaultEntryPin,
        proctorPin: patch.defaultProctorPin,
        exitApkPin: patch.defaultExitApkPin,
      });
    }
    if (patch.customSubjects !== undefined) {
      saveLocalCustomSubjects(patch.customSubjects);
    }
    if (patch.questionCategoriesBySubject !== undefined) {
      saveLocalQuestionCategoriesMap(patch.questionCategoriesBySubject);
    }
    const hasExamAdminPatch =
      patch.examAdminTitle !== undefined ||
      patch.examAdminAcademicYear !== undefined ||
      patch.examAdminSignerTitle !== undefined ||
      patch.examAdminSignerName !== undefined ||
      patch.examAdminSignerNip !== undefined ||
      patch.examAdminSignerSignatureUrl !== undefined ||
      patch.examAdminPrintCity !== undefined;
    const examAdminPatch: SharedExamAdminStoredConfig = {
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
    if (hasExamAdminPatch) {
      saveLocalSharedExamAdminConfig(examAdminPatch);
    }
    const merged: SchoolSettings = {
      ...current,
      ...patch,
      ...(patch.customSubjects !== undefined
        ? { customSubjects: collectUniqueSubjects(patch.customSubjects) }
        : {}),
      ...(patch.questionCategoriesBySubject !== undefined
        ? {
            questionCategoriesBySubject: sanitizeQuestionCategoriesMap(
              patch.questionCategoriesBySubject
            ),
          }
        : {}),
      lastSyncedAt: new Date().toISOString(),
    };
    const row = mapSettingsToRow(merged);
    if (patch.aiCameraMasterEnabled === undefined) {
      delete row.ai_camera_master_enabled;
    }
    if (patch.aiSensitivityMode === undefined) {
      delete row.ai_sensitivity_mode;
    }
    if (patch.bathroomBreakStudents === undefined) {
      delete row.bathroom_break_students;
    }
    if (patch.liveMonitoredStudentId === undefined) {
      delete row.live_monitored_student_id;
    }
    const data = await runWithColumnFallback(row, (clean) =>
      supabase.from('app_settings').upsert(clean, { onConflict: 'id' }).select().maybeSingle()
    );
    protectorSyncCache = null;
    proctoringRuntimeConfigCache = null;
    let cloudConfig: CloudProtectorConfig | null = null;
    if (
      patch.defaultEntryPin !== undefined ||
      patch.defaultProctorPin !== undefined ||
      patch.defaultExitApkPin !== undefined ||
      patch.customSubjects !== undefined ||
      patch.questionCategoriesBySubject !== undefined ||
      hasExamAdminPatch
    ) {
      cloudConfig = await upsertCloudProtectorConfig({
        ...(patch.defaultEntryPin !== undefined ||
        patch.defaultProctorPin !== undefined ||
        patch.defaultExitApkPin !== undefined
          ? {
              pin_masuk_ujian: merged.defaultEntryPin || DEFAULT_ENTRY_PIN,
              pin_pengawas: merged.defaultProctorPin || DEFAULT_PROCTOR_PIN,
              pin_keluar_apk: merged.defaultExitApkPin || DEFAULT_EXIT_APK_PIN,
            }
          : {}),
        ...(patch.customSubjects !== undefined
          ? { custom_subjects: merged.customSubjects ?? [] }
          : {}),
        ...(patch.questionCategoriesBySubject !== undefined
          ? { question_categories_by_subject: merged.questionCategoriesBySubject ?? {} }
          : {}),
        ...(hasExamAdminPatch ? { exam_admin_config: examAdminPatch } : {}),
      });
      if (patch.defaultExitApkPin !== undefined) {
        const cleanUniversalExitPin =
          String(merged.defaultExitApkPin || DEFAULT_EXIT_APK_PIN).trim() || DEFAULT_EXIT_APK_PIN;
        // Propagasikan PIN Keluar APK Universal ke seluruh baris ujian di Supabase agar APK Exambro konsisten
        try {
          await runWithColumnFallback(
            {
              exit_pin: cleanUniversalExitPin,
              exit_apk_pin: cleanUniversalExitPin,
              pin_keluar_apk: cleanUniversalExitPin,
            },
            (clean) => supabase.from('exams').update(clean).not('id', 'is', null)
          );
        } catch {
          // Abaikan jika tabel exams belum memiliki kolom opsional atau kosong
        }
        // Seragamkan cache PIN per-ujian di localStorage
        const localExamMap = readLocalExamSecurityMap();
        for (const eid of Object.keys(localExamMap)) {
          saveLocalExamSecurityPins(eid, { exitApkPin: cleanUniversalExitPin });
        }
        syncExitPinToAndroidBridge(cleanUniversalExitPin);
      }
    }
    const mapped = data
      ? mapRowToSettings(data as Record<string, unknown>, cloudConfig)
      : merged;
    return {
      ...mapped,
      cloudinaryCloudName: merged.cloudinaryCloudName ?? mapped.cloudinaryCloudName,
      cloudinaryUploadPreset: merged.cloudinaryUploadPreset ?? mapped.cloudinaryUploadPreset,
      cloudinaryStudentFolder: merged.cloudinaryStudentFolder ?? mapped.cloudinaryStudentFolder,
      defaultEntryPin: merged.defaultEntryPin ?? mapped.defaultEntryPin ?? DEFAULT_ENTRY_PIN,
      defaultProctorPin: merged.defaultProctorPin ?? mapped.defaultProctorPin ?? DEFAULT_PROCTOR_PIN,
      defaultExitApkPin: merged.defaultExitApkPin ?? mapped.defaultExitApkPin ?? DEFAULT_EXIT_APK_PIN,
      customSubjects: merged.customSubjects ?? mapped.customSubjects ?? readLocalCustomSubjects(),
      questionCategoriesBySubject:
        merged.questionCategoriesBySubject ??
        mapped.questionCategoriesBySubject ??
        readLocalQuestionCategoriesMap(),
      ...(merged.examAdminTitle !== undefined
        ? { examAdminTitle: merged.examAdminTitle }
        : {}),
      ...(merged.examAdminAcademicYear !== undefined
        ? { examAdminAcademicYear: merged.examAdminAcademicYear }
        : {}),
      ...(merged.examAdminSignerTitle !== undefined
        ? { examAdminSignerTitle: merged.examAdminSignerTitle }
        : {}),
      ...(merged.examAdminSignerName !== undefined
        ? { examAdminSignerName: merged.examAdminSignerName }
        : {}),
      ...(merged.examAdminSignerNip !== undefined
        ? { examAdminSignerNip: merged.examAdminSignerNip }
        : {}),
      ...(merged.examAdminSignerSignatureUrl !== undefined
        ? { examAdminSignerSignatureUrl: merged.examAdminSignerSignatureUrl }
        : {}),
      ...(merged.examAdminPrintCity !== undefined
        ? { examAdminPrintCity: merged.examAdminPrintCity }
        : {}),
    };
  },

  /**
   * Mengecek status terbaru toggle Proctoring AI untuk satu ujian langsung dari Supabase
   * tanpa memuat ulang halaman ujian siswa (mendukung sinkronisasi real-time lintas perangkat).
   */
  async fetchExamProctoringEnabled(examId: string): Promise<boolean | null> {
    if (!examId) return null;
    try {
      const examUuid = ensureUuid(examId);
      const examRowRes = await selectWithColumnFallback<Record<string, unknown> | null>(
        'exam_proctoring_flag',
        ['id', 'video_live_enabled', 'enable_ai_proctoring'],
        (sel) => supabase.from('exams').select(sel).eq('id', examUuid).maybeSingle()
      );

      // 1. Prioritaskan kolom exams.video_live_enabled langsung dari tabel exams Supabase
      if (!examRowRes.error && examRowRes.data) {
        const row = examRowRes.data as Record<string, unknown>;
        if (typeof row.video_live_enabled === 'boolean') {
          saveLocalAiProctorFlag(examId, row.video_live_enabled);
          return row.video_live_enabled;
        }
        if (typeof row.enable_ai_proctoring === 'boolean') {
          saveLocalAiProctorFlag(examId, row.enable_ai_proctoring);
          return row.enable_ai_proctoring;
        }
      }

      const cloudConfig = await readCloudProtectorConfigFromSupabase();
      if (cloudConfig?.exams) {
        const entry = cloudConfig.exams[examUuid] ?? cloudConfig.exams[examId];
        if (typeof entry?.enableAiProctoring === 'boolean') {
          saveLocalAiProctorFlag(examId, entry.enableAiProctoring);
          return entry.enableAiProctoring;
        }
        if (typeof entry?.enable_ai_proctoring === 'boolean') {
          saveLocalAiProctorFlag(examId, entry.enable_ai_proctoring);
          return entry.enable_ai_proctoring;
        }
      }

      return null;
    } catch {
      return null;
    }
  },

  /**
   * Mengirimkan pesan pengawas real-time ke layar ujian siswa (Broadcast "ALL" atau siswa tertentu)
   * dengan penyimpanan cloud Supabase (tabel announcements sistem tersembunyi) + push Realtime Broadcast.
   */
  async sendLiveExamMessage(payload: {
    targetStudentId: string;
    targetStudentName?: string;
    message: string;
    senderName: string;
    senderRole?: string;
    examId?: string;
  }): Promise<LiveExamBannerMessage> {
    const cleanTarget = String(payload.targetStudentId || 'ALL').trim() || 'ALL';
    const cleanMessage = String(payload.message ?? '').trim();
    const isCleared = cleanMessage.length === 0;
    const nowIso = new Date().toISOString();
    const rowId = makeLiveExamMessageAnnouncementId(cleanTarget);

    const record: LiveExamBannerMessage = {
      id: rowId,
      target_student_id: cleanTarget,
      target_student_name:
        cleanTarget === 'ALL'
          ? 'Semua Siswa Sedang Ujian'
          : payload.targetStudentName?.trim() || undefined,
      message: cleanMessage,
      is_cleared: isCleared,
      sender_name: String(payload.senderName || 'Pengawas Ujian').trim() || 'Pengawas Ujian',
      sender_role: payload.senderRole?.trim() || undefined,
      exam_id: payload.examId?.trim() || undefined,
      updated_at: nowIso,
    };

    saveLocalLiveExamMessage(record);

    const row = mapAnnouncementToRow({
      id: rowId,
      title: `${ABSM_LIVE_EXAM_MESSAGE_PREFIX}:${cleanTarget}`,
      content: JSON.stringify(record),
      targetClass: ABSM_LIVE_EXAM_MESSAGE_TARGET,
      priority: 'info',
      author: 'SYSTEM',
      createdAt: nowIso,
    });

    await runWithColumnFallback(row, (clean) =>
      supabase.from('announcements').upsert(clean, { onConflict: 'id' })
    );

    void broadcastLiveExamMessageToRealtime(record);
    return record;
  },

  /**
   * Mengembalikan Top Bar ujian siswa ke teks default (untuk Broadcast "ALL" atau siswa tertentu).
   */
  async clearLiveExamMessage(payload: {
    targetStudentId: string;
    targetStudentName?: string;
    senderName: string;
    senderRole?: string;
  }): Promise<LiveExamBannerMessage> {
    return this.sendLiveExamMessage({
      targetStudentId: payload.targetStudentId || 'ALL',
      targetStudentName: payload.targetStudentName,
      message: '',
      senderName: payload.senderName,
      senderRole: payload.senderRole,
    });
  },

  /**
   * Mengambil daftar pesan pengawas aktif yang belum di-reset (untuk ditampilkan di panel Admin/Guru).
   */
  async fetchActiveLiveExamMessages(
    maxAgeMs = DEFAULT_LIVE_MESSAGE_MAX_AGE_MS
  ): Promise<LiveExamBannerMessage[]> {
    const now = Date.now();
    const byTarget = new Map<string, LiveExamBannerMessage>();

    const ingest = (rec: LiveExamBannerMessage | null) => {
      if (!rec) return;
      const ts = Date.parse(rec.updated_at);
      if (!Number.isFinite(ts) || now - ts > maxAgeMs) return;
      const existing = byTarget.get(rec.target_student_id);
      if (!existing || ts >= Date.parse(existing.updated_at)) {
        byTarget.set(rec.target_student_id, rec);
      }
    };

    try {
      const { data, error } = await selectWithColumnFallback<Array<Record<string, unknown>>>(
        'announcements_sessions',
        ANNOUNCEMENT_SELECT_COLS,
        (sel) =>
          supabase
            .from('announcements')
            .select(sel)
            .ilike('title', `${ABSM_LIVE_EXAM_MESSAGE_PREFIX}%`)
            .order('created_at', { ascending: false })
            .limit(60)
      );

      if (!error && Array.isArray(data)) {
        for (const row of data as Array<Record<string, unknown>>) {
          ingest(parseLiveExamMessageRow(row));
        }
      }
    } catch {
      // Fallback to local mirror if offline
      const localMap = readLocalLiveExamMessages();
      for (const rec of Object.values(localMap)) {
        ingest(rec);
      }
    }

    const broadcastRecord = byTarget.get('ALL');
    const broadcastClearedTs =
      broadcastRecord && (broadcastRecord.is_cleared || !broadcastRecord.message)
        ? Date.parse(broadcastRecord.updated_at)
        : 0;

    return Array.from(byTarget.values())
      .filter((rec) => {
        if (rec.is_cleared || !rec.message.trim()) return false;
        if (
          rec.target_student_id !== 'ALL' &&
          broadcastClearedTs > 0 &&
          Date.parse(rec.updated_at) <= broadcastClearedTs
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  },

  /**
   * Mengambil pesan pengawas terbaru yang berlaku untuk seorang siswa tertentu:
   * membandingkan pesan Broadcast ("ALL") vs Pesan Pribadi (studentId) dan memilih yang paling baru.
   */
  async fetchEffectiveLiveExamMessageForStudent(
    studentId: string,
    maxAgeMs = DEFAULT_LIVE_MESSAGE_MAX_AGE_MS
  ): Promise<LiveExamBannerMessage | null> {
    const cleanStudentId = String(studentId ?? '').trim();
    const targetIds = Array.from(
      new Set(
        cleanStudentId
          ? [makeLiveExamMessageAnnouncementId('ALL'), makeLiveExamMessageAnnouncementId(cleanStudentId)]
          : [makeLiveExamMessageAnnouncementId('ALL')]
      )
    );

    const candidates: LiveExamBannerMessage[] = [];
    const now = Date.now();

    try {
      const { data, error } = await selectWithColumnFallback<Array<Record<string, unknown>>>(
        'announcements_sessions',
        ANNOUNCEMENT_SELECT_COLS,
        (sel) => supabase.from('announcements').select(sel).in('id', targetIds)
      );

      if (!error && Array.isArray(data)) {
        for (const row of data as Array<Record<string, unknown>>) {
          const parsed = parseLiveExamMessageRow(row);
          if (!parsed) continue;
          const ts = Date.parse(parsed.updated_at);
          if (Number.isFinite(ts) && now - ts <= maxAgeMs) {
            candidates.push(parsed);
          }
        }
      }
    } catch {
      const localMap = readLocalLiveExamMessages();
      const localAll = localMap['ALL'];
      const localDirect = cleanStudentId ? localMap[cleanStudentId] : undefined;
      for (const rec of [localAll, localDirect]) {
        if (!rec) continue;
        const ts = Date.parse(rec.updated_at);
        if (Number.isFinite(ts) && now - ts <= maxAgeMs) {
          candidates.push(rec);
        }
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
    return candidates[0];
  },

  /**
   * Berlangganan pembaruan pesan pengawas secara real-time melalui Supabase Realtime
   * (gabungan Broadcast channel instan + Postgres Changes terfilter pada tabel announcements).
   */
  subscribeLiveExamMessages(
    studentId: string,
    onMessageUpdate: (msg: LiveExamBannerMessage) => void
  ): () => void {
    const cleanStudentId = String(studentId ?? '').trim();
    const isWildcard = cleanStudentId === '*';
    const matchesStudent = (targetId: string): boolean =>
      isWildcard ||
      targetId === 'ALL' ||
      (Boolean(cleanStudentId) && targetId === cleanStudentId);

    const unsubBroadcast = subscribeSharedBroadcast<LiveExamBannerMessage>(
      LIVE_EXAM_MESSAGE_CHANNEL,
      LIVE_EXAM_MESSAGE_EVENT,
      (raw) => {
        if (!raw || typeof raw !== 'object') return;
        const target = String(raw.target_student_id ?? '').trim();
        if (!target || !matchesStudent(target)) return;
        onMessageUpdate({
          id: String(raw.id || makeLiveExamMessageAnnouncementId(target)),
          target_student_id: target,
          target_student_name: raw.target_student_name,
          message: raw.is_cleared ? '' : String(raw.message ?? '').trim(),
          is_cleared: Boolean(raw.is_cleared || !String(raw.message ?? '').trim()),
          sender_name: String(raw.sender_name || 'Pengawas Ujian'),
          sender_role: raw.sender_role,
          exam_id: raw.exam_id,
          updated_at: String(raw.updated_at || new Date().toISOString()),
        });
      },
      { self: false }
    );

    const unsubPg = subscribeSharedPostgresChanges(
      {
        event: '*',
        schema: 'public',
        table: 'announcements',
      },
      (payload) => {
        const row = (payload.new ?? payload.old) as Record<string, unknown> | undefined;
        const parsed = parseLiveExamMessageRow(row);
        if (!parsed) return;
        if (!matchesStudent(parsed.target_student_id)) return;
        onMessageUpdate(parsed);
      }
    );

    return () => {
      unsubBroadcast();
      unsubPg();
    };
  },
};

/* -------------------- Exam Packet Cache (1-time download per exam start) -------------------- */

export function cacheExamQuestionsLocally(examId: string, questions: Question[]): void {
  if (examId && questions.length > 0) {
    const sig = questions.map((q) => q.id).join(',');
    examQuestionsMemoryCache.set(examId, {
      signature: sig,
      questions,
      cachedAt: Date.now(),
    });
  }
  const payload = JSON.stringify({ examId, questions, cachedAt: Date.now() });
  try {
    sessionStorage.setItem(`${EXAM_CACHE_PREFIX}${examId}`, payload);
  } catch {
    // Ignore storage quota errors
  }
  try {
    localStorage.setItem(`${EXAM_CACHE_PREFIX}${examId}`, payload);
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedExamQuestionsLocally(examId: string): Question[] | null {
  try {
    const raw =
      sessionStorage.getItem(`${EXAM_CACHE_PREFIX}${examId}`) ??
      localStorage.getItem(`${EXAM_CACHE_PREFIX}${examId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { examId?: string; questions?: Question[] };
    if (parsed.examId === examId && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
      return parsed.questions;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

export function clearCachedExamQuestionsLocally(examId: string): void {
  examQuestionsMemoryCache.delete(examId);
  examQuestionsMemoryCache.delete(ensureUuid(examId));
  try {
    sessionStorage.removeItem(`${EXAM_CACHE_PREFIX}${examId}`);
    localStorage.removeItem(`${EXAM_CACHE_PREFIX}${examId}`);
  } catch {
    // Ignore
  }
}

/**
 * Sinkronisasi batch daftar soal ke tabel `questions` di Supabase beserta cermin localStorage.
 */
export async function syncQuestionsToSupabase(
  questions: Question[],
  examId?: string
): Promise<Question[]> {
  if (questions.length === 0) return [];
  const normalizedExamId = examId ? ensureUuid(examId) : undefined;
  const rows = questions.map((q) =>
    mapQuestionToRow(
      {
        ...q,
        id: ensureUuid(q.id),
      },
      {
        ...(normalizedExamId !== undefined ? { examId: normalizedExamId } : {}),
        inBank: q.inBank ?? true,
        isCreate: true,
      }
    )
  );

  saveLocalQuestionsMirrorBatch(questions);

  try {
    const data = await runWithColumnFallback(rows[0], (sampleClean) => {
      const allowedKeys = new Set(Object.keys(sampleClean));
      const cleanRows = rows.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => allowedKeys.has(k)))
      );
      return supabase.from('questions').upsert(cleanRows, { onConflict: 'id' }).select();
    });
    const sourceById = new Map(questions.map((q) => [ensureUuid(q.id), q]));
    const synced = ((data ?? rows) as Array<Record<string, unknown>>).map((rawRow) => {
      const mapped = mapRowToQuestion(rawRow);
      const source = sourceById.get(mapped.id);
      return source
        ? {
            ...mapped,
            ...source,
            id: mapped.id,
          }
        : mapped;
    });
    saveLocalQuestionsMirrorBatch(synced);
    if (examId) {
      cacheExamQuestionsLocally(examId, synced);
    }
    return synced;
  } catch {
    if (examId) {
      cacheExamQuestionsLocally(examId, questions);
    }
    return questions;
  }
}

/**
 * Sinkronisasi penuh objek ujian beserta daftar soalnya ke Supabase & localStorage.
 */
export async function upsertExamToSupabase(
  exam: Exam,
  allQuestions?: Question[]
): Promise<Exam> {
  const examQuestions =
    exam.questions && exam.questions.length > 0
      ? exam.questions
      : allQuestions
        ? exam.questionIds
            .map((qid) =>
              allQuestions.find((q) => q.id === qid || ensureUuid(q.id) === ensureUuid(qid))
            )
            .filter((q): q is Question => Boolean(q))
        : [];

  if (examQuestions.length > 0) {
    await syncQuestionsToSupabase(examQuestions, exam.id);
  }
  const updated = await supabaseDb.updateExam(exam.id, exam, exam, allQuestions ?? examQuestions);
  if (examQuestions.length > 0) {
    cacheExamQuestionsLocally(exam.id, examQuestions);
  }
  return {
    ...updated,
    questions: examQuestions,
  };
}

/**
 * Mengunduh paket soal 1 kali dari Supabase saat siswa klik "Mulai Ujian",
 * lalu menyimpannya di memori sesi & sessionStorage/localStorage agar navigasi antar nomor instan.
 */
export async function fetchAndCacheExamQuestions(
  exam: Exam,
  fallbackQuestions: Question[],
  cloudConnected: boolean
): Promise<Question[]> {
  const qids = exam.questionIds ?? [];
  const packetSignature = qids.join(',');

  // 1. Cek cache memori sesi terlebih dahulu (0 query saat ujian berlangsung / navigasi)
  const memCached = examQuestionsMemoryCache.get(exam.id);
  if (
    memCached &&
    memCached.questions.length > 0 &&
    (qids.length === 0 ||
      (memCached.signature === packetSignature && memCached.questions.length >= qids.length))
  ) {
    return memCached.questions;
  }

  // 2. Cek cache sessionStorage/localStorage bila sudah lengkap
  const localCached = getCachedExamQuestionsLocally(exam.id);
  if (
    localCached &&
    localCached.length > 0 &&
    (qids.length === 0 || localCached.length >= qids.length)
  ) {
    examQuestionsMemoryCache.set(exam.id, {
      signature: packetSignature,
      questions: localCached,
      cachedAt: Date.now(),
    });
    return localCached;
  }

  const localMirror = readLocalQuestionsMirror();
  const fallbackById = new Map<string, Question>();
  for (const fq of fallbackQuestions) {
    fallbackById.set(fq.id, fq);
    fallbackById.set(ensureUuid(fq.id), fq);
  }
  for (const eq of exam.questions ?? []) {
    fallbackById.set(eq.id, eq);
    fallbackById.set(ensureUuid(eq.id), eq);
  }

  // 3. Jika paket soal sudah lengkap tersedia di memori/state bootstrap, simpan ke cache & kembalikan tanpa query ulang
  const fromFallback =
    qids.length > 0
      ? qids
          .map((id) => fallbackById.get(id) ?? fallbackById.get(ensureUuid(id)) ?? localMirror[id])
          .filter((q): q is Question => Boolean(q))
      : (exam.questions && exam.questions.length > 0 ? exam.questions : []);

  if (
    fromFallback.length > 0 &&
    (qids.length === 0 || fromFallback.length >= qids.length)
  ) {
    cacheExamQuestionsLocally(exam.id, fromFallback);
    examQuestionsMemoryCache.set(exam.id, {
      signature: packetSignature,
      questions: fromFallback,
      cachedAt: Date.now(),
    });
    return fromFallback;
  }

  if (cloudConnected) {
    try {
      const { data, error } = await selectWithColumnFallback<Array<Record<string, unknown>>>(
        'questions_packet',
        QUESTION_SELECT_COLS,
        (sel) =>
          qids.length > 0
            ? supabase.from('questions').select(sel).in('id', qids.map((id) => ensureUuid(id)))
            : supabase.from('questions').select(sel).eq('exam_id', ensureUuid(exam.id))
      );
      if (!error && Array.isArray(data) && data.length > 0) {
        const mapped = (data as Array<Record<string, unknown>>).map((rawRow) => {
          const dbQ = mapRowToQuestion(rawRow);
          const memQ = fallbackById.get(dbQ.id) ?? localMirror[dbQ.id];
          if (!memQ) return dbQ;
          return {
            ...dbQ,
            ...memQ,
            id: dbQ.id,
          };
        });
        const byId = new Map<string, Question>();
        for (const q of mapped) {
          byId.set(q.id, q);
          byId.set(ensureUuid(q.id), q);
        }
        const ordered =
          qids.length > 0
            ? qids
                .map((id) => byId.get(id) ?? byId.get(ensureUuid(id)) ?? fallbackById.get(id))
                .filter((q): q is Question => Boolean(q))
            : mapped;
        if (ordered.length > 0) {
          cacheExamQuestionsLocally(exam.id, ordered);
          examQuestionsMemoryCache.set(exam.id, {
            signature: packetSignature,
            questions: ordered,
            cachedAt: Date.now(),
          });
          return ordered;
        }
      }
    } catch {
      // Fallback to local cache / state below
    }
  }

  if (fromFallback.length > 0) {
    cacheExamQuestionsLocally(exam.id, fromFallback);
    return fromFallback;
  }

  if (localCached) return localCached;

  const finalPacket =
    exam.questions && exam.questions.length > 0 ? exam.questions : fallbackQuestions;
  cacheExamQuestionsLocally(exam.id, finalPacket);
  return finalPacket;
}

export async function addStudentExtraTime(
  examId: string,
  studentId: string,
  addMinutes: number
): Promise<ExamExtraTimeRecord & { addedMinutes: number }> {
  return supabaseDb.addStudentExtraTime(examId, studentId, addMinutes);
}

export async function getStudentExtraTime(
  examId: string,
  studentId: string,
  options?: {
    studentNisn?: string;
    studentName?: string;
    examTitle?: string;
    extraCandidateStudentIds?: string[];
    extraCandidateExamIds?: string[];
  }
): Promise<number> {
  return supabaseDb.getStudentExtraTime(examId, studentId, options);
}

export async function resetStudentExtraTime(
  examId: string,
  studentId: string,
  options?: {
    studentNisn?: string;
    studentName?: string;
    examTitle?: string;
    extraCandidateStudentIds?: string[];
    extraCandidateExamIds?: string[];
  }
): Promise<void> {
  return supabaseDb.resetStudentExtraTime(examId, studentId, options);
}

export function subscribeToStudentExtraTime(
  examId: string,
  studentId: string,
  onChange: (record: ExamExtraTimeRecord & { addedMinutes?: number }) => void,
  options?: {
    candidateExamIds?: string[];
    candidateStudentIds?: string[];
  }
): () => void {
  return supabaseDb.subscribeExamExtraTimes({
    examId,
    studentId,
    candidateExamIds: options?.candidateExamIds,
    candidateStudentIds: options?.candidateStudentIds,
    onChange,
  });
}

const LOCAL_SUBJECT_BANNERS_KEY = 'cbt_subject_banners_v1';

export function readLocalSubjectBanners(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_SUBJECT_BANNERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v !== 'string' || !v.trim()) continue;
      const lowerKey = k.trim().toLowerCase();
      const normKey = normalizeSubjectKey(k);
      if (lowerKey) out[lowerKey] = v.trim();
      if (normKey) out[normKey] = v.trim();
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLocalSubjectBanners(banners: Record<string, string>): void {
  try {
    const sanitized: Record<string, string> = {};
    for (const [k, v] of Object.entries(banners)) {
      if (typeof v !== 'string' || !v.trim()) continue;
      const lowerKey = k.trim().toLowerCase();
      const normKey = normalizeSubjectKey(k);
      if (lowerKey) sanitized[lowerKey] = v.trim();
      if (normKey) sanitized[normKey] = v.trim();
    }
    localStorage.setItem(LOCAL_SUBJECT_BANNERS_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchSubjectBannersFromSupabase(): Promise<Record<string, string>> {
  const localCache = readLocalSubjectBanners();
  try {
    const { data, error } = await supabase.from('subject_banners').select('*');

    if (error) {
      console.error('[subject_banners] Gagal memuat banner:', error.message);
      return localCache;
    }

    if (!Array.isArray(data)) {
      return localCache;
    }

    const remoteMap: Record<string, string> = {};
    for (const row of data as Array<{ subject_name?: unknown; banner_url?: unknown }>) {
      const subjectName = typeof row.subject_name === 'string' ? row.subject_name.trim() : '';
      const bannerUrl = typeof row.banner_url === 'string' ? row.banner_url.trim() : '';
      if (!subjectName || !bannerUrl) continue;
      const lowerKey = subjectName.toLowerCase();
      const normKey = normalizeSubjectKey(subjectName);
      remoteMap[lowerKey] = bannerUrl;
      if (normKey) {
        remoteMap[normKey] = bannerUrl;
      }
    }
    saveLocalSubjectBanners(remoteMap);
    return remoteMap;
  } catch (err) {
    console.error('[subject_banners] Error memuat banner:', err);
    return localCache;
  }
}

export async function upsertSubjectBannerToSupabase(
  subjectName: string,
  bannerUrl: string
): Promise<void> {
  const cleanedName = subjectName.trim();
  const cleanedUrl = bannerUrl.trim();
  const lowerKey = cleanedName.toLowerCase();
  const normKey = normalizeSubjectKey(cleanedName);
  if (!cleanedName || !cleanedUrl) {
    throw new Error('Nama mata pelajaran dan URL gambar banner tidak valid.');
  }

  const { error } = await supabase
    .from('subject_banners')
    .upsert(
      {
        subject_name: cleanedName,
        banner_url: cleanedUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'subject_name' }
    );

  if (error) {
    throw new Error(
      `Gagal menyimpan banner "${cleanedName}" (${error.message})`
    );
  }

  const nextCache = readLocalSubjectBanners();
  nextCache[lowerKey] = cleanedUrl;
  if (normKey) {
    nextCache[normKey] = cleanedUrl;
  }
  saveLocalSubjectBanners(nextCache);
}

export async function deleteSubjectBannerFromSupabase(subjectName: string): Promise<void> {
  const cleanedName = subjectName.trim();
  const lowerKey = cleanedName.toLowerCase();
  const normKey = normalizeSubjectKey(cleanedName);
  if (!cleanedName) {
    throw new Error('Nama mata pelajaran tidak valid.');
  }

  let targetNames = [cleanedName];
  try {
    const { data: existingRows } = await supabase
      .from('subject_banners')
      .select('subject_name');
    if (Array.isArray(existingRows)) {
      const matched = (existingRows as Array<{ subject_name?: unknown }>)
        .map((r) => (typeof r.subject_name === 'string' ? r.subject_name : ''))
        .filter(
          (n) =>
            n &&
            (n.trim().toLowerCase() === lowerKey || normalizeSubjectKey(n) === normKey)
        );
      if (matched.length > 0) {
        targetNames = Array.from(new Set([...targetNames, ...matched]));
      }
    }
  } catch {
    // Tetap lanjut hapus berdasarkan nama langsung
  }

  const { error } = await supabase
    .from('subject_banners')
    .delete()
    .in('subject_name', targetNames);

  if (error) {
    throw new Error(
      `Gagal menghapus banner "${cleanedName}" (${error.message})`
    );
  }

  const nextCache = readLocalSubjectBanners();
  delete nextCache[lowerKey];
  if (normKey) {
    delete nextCache[normKey];
  }
  saveLocalSubjectBanners(nextCache);
}

const LOCAL_EXAM_BLUEPRINTS_KEY = 'cbt_exam_blueprints_v1';

export function parseBlueprintFileUrls(rawFileUrl?: string | null): string[] {
  const trimmed = typeof rawFileUrl === 'string' ? rawFileUrl.trim() : '';
  if (!trimmed) return [];

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const urls = parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim());
        if (urls.length > 0) return urls;
      }
    } catch {
      // Fallback to pipe / single URL parsing
    }
  }

  if (trimmed.includes('|')) {
    const parts = trimmed
      .split('|')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (parts.length > 0) return parts;
  }

  return [trimmed];
}

function normalizeBlueprintFileType(
  rawType?: unknown,
  rawUrl?: unknown
): 'pdf' | 'docx' | 'image' | 'image_pages' | 'other' {
  const t = typeof rawType === 'string' ? rawType.trim().toLowerCase() : '';
  if (t === 'image_pages' || t === 'image-pages' || t === 'imagepages') {
    return 'image_pages';
  }
  const parsedUrls = typeof rawUrl === 'string' ? parseBlueprintFileUrls(rawUrl) : [];
  if (parsedUrls.length > 1) {
    return 'image_pages';
  }
  if (t === 'pdf' || t === 'application/pdf') return 'pdf';
  if (
    t === 'docx' ||
    t === 'doc' ||
    t.includes('wordprocessingml') ||
    t.includes('msword')
  ) {
    return 'docx';
  }
  if (
    t === 'image' ||
    t.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(t)
  ) {
    return 'image';
  }
  const firstUrl = (parsedUrls[0] || '').toLowerCase().split('?')[0];
  if (firstUrl.endsWith('.pdf')) return 'pdf';
  if (firstUrl.endsWith('.docx') || firstUrl.endsWith('.doc')) return 'docx';
  if (/\.(jpg|jpeg|png|webp|gif)$/.test(firstUrl)) return 'image';
  return 'other';
}

function mapExamBlueprintRow(row: Record<string, unknown>): ExamBlueprint | null {
  const id = typeof row.id === 'string' || typeof row.id === 'number' ? String(row.id).trim() : '';
  const subjectName =
    typeof row.subject_name === 'string'
      ? row.subject_name.trim()
      : typeof row.subjectName === 'string'
        ? row.subjectName.trim()
        : '';
  const title = typeof row.title === 'string' ? row.title.trim() : '';
  const fileUrl =
    typeof row.file_url === 'string'
      ? row.file_url.trim()
      : typeof row.fileUrl === 'string'
        ? row.fileUrl.trim()
        : '';
  if (!id || !subjectName || !fileUrl) return null;

  const pageUrls = parseBlueprintFileUrls(fileUrl);
  if (pageUrls.length === 0) return null;

  const classLevel =
    typeof row.class_level === 'string' && row.class_level.trim()
      ? row.class_level.trim()
      : typeof row.classLevel === 'string' && row.classLevel.trim()
        ? row.classLevel.trim()
        : 'Semua Kelas';
  const examCategory =
    typeof row.exam_category === 'string' && row.exam_category.trim()
      ? row.exam_category.trim()
      : typeof row.examCategory === 'string' && row.examCategory.trim()
        ? row.examCategory.trim()
        : 'ASAS';
  const uploadedBy =
    typeof row.uploaded_by === 'string' && row.uploaded_by.trim()
      ? row.uploaded_by.trim()
      : typeof row.uploadedBy === 'string' && row.uploadedBy.trim()
        ? row.uploadedBy.trim()
        : 'Admin';
  const createdAt =
    typeof row.created_at === 'string' && row.created_at.trim()
      ? row.created_at.trim()
      : typeof row.createdAt === 'string' && row.createdAt.trim()
        ? row.createdAt.trim()
        : new Date().toISOString();

  return {
    id,
    subjectName,
    title: title || `Kisi-Kisi ${subjectName}`,
    classLevel,
    examCategory,
    fileUrl,
    pageUrls,
    fileType: normalizeBlueprintFileType(row.file_type ?? row.fileType, fileUrl),
    uploadedBy,
    createdAt,
  };
}

export function readLocalExamBlueprints(): ExamBlueprint[] {
  try {
    const raw = localStorage.getItem(LOCAL_EXAM_BLUEPRINTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) =>
        item && typeof item === 'object'
          ? mapExamBlueprintRow(item as Record<string, unknown>)
          : null
      )
      .filter((item): item is ExamBlueprint => item !== null);
  } catch {
    return [];
  }
}

export function saveLocalExamBlueprints(items: ExamBlueprint[]): void {
  try {
    localStorage.setItem(LOCAL_EXAM_BLUEPRINTS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchExamBlueprintsFromSupabase(): Promise<{
  items: ExamBlueprint[];
  error?: string;
}> {
  const localCache = readLocalExamBlueprints();
  try {
    let queryResult = await supabase
      .from('exam_blueprints')
      .select('*')
      .order('created_at', { ascending: false });

    // Jika kolom created_at tidak ada di skema tabel, coba select tanpa order
    if (
      queryResult.error &&
      /created_at/i.test(queryResult.error.message || '')
    ) {
      queryResult = await supabase.from('exam_blueprints').select('*');
    }

    if (queryResult.error) {
      console.error('[exam_blueprints] Gagal memuat kisi-kisi:', queryResult.error.message);
      return { items: localCache, error: queryResult.error.message };
    }

    if (!Array.isArray(queryResult.data)) {
      return { items: localCache };
    }

    const mapped = queryResult.data
      .map((row) => mapExamBlueprintRow(row as Record<string, unknown>))
      .filter((item): item is ExamBlueprint => item !== null);

    saveLocalExamBlueprints(mapped);
    return { items: mapped };
  } catch (err) {
    console.error('[exam_blueprints] Error memuat kisi-kisi:', err);
    return {
      items: localCache,
      error: err instanceof Error ? err.message : 'Gagal terhubung ke database kisi-kisi.',
    };
  }
}

export interface CreateExamBlueprintInput {
  subjectName: string;
  title: string;
  classLevel: string;
  examCategory: string;
  fileUrl: string;
  fileType: 'pdf' | 'docx' | 'image' | 'image_pages' | 'IMAGE_PAGES' | 'other';
  uploadedBy: string;
}

export async function insertExamBlueprintToSupabase(
  input: CreateExamBlueprintInput
): Promise<ExamBlueprint> {
  const dbFileType =
    input.fileType === 'image_pages' || input.fileType === 'IMAGE_PAGES'
      ? 'IMAGE_PAGES'
      : input.fileType;

  const payload = {
    subject_name: input.subjectName.trim(),
    title: input.title.trim(),
    class_level: input.classLevel.trim() || 'Semua Kelas',
    exam_category: input.examCategory.trim() || 'ASAS',
    file_url: input.fileUrl.trim(),
    file_type: dbFileType,
    uploaded_by: input.uploadedBy.trim() || 'Admin',
  };

  if (!payload.subject_name || !payload.title || !payload.file_url) {
    throw new Error('Data kisi-kisi (mata pelajaran, judul, dan file) belum lengkap.');
  }

  const { data, error } = await supabase
    .from('exam_blueprints')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    throw new Error(`Gagal menyimpan kisi-kisi ke Supabase (${error.message})`);
  }

  const normalizedType = normalizeBlueprintFileType(dbFileType, payload.file_url);
  const created: ExamBlueprint =
    (data && mapExamBlueprintRow(data as Record<string, unknown>)) || {
      id: `bp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      subjectName: payload.subject_name,
      title: payload.title,
      classLevel: payload.class_level,
      examCategory: payload.exam_category,
      fileUrl: payload.file_url,
      pageUrls: parseBlueprintFileUrls(payload.file_url),
      fileType: normalizedType,
      uploadedBy: payload.uploaded_by,
      createdAt: new Date().toISOString(),
    };

  const prev = readLocalExamBlueprints().filter((item) => item.id !== created.id);
  saveLocalExamBlueprints([created, ...prev]);
  return created;
}

export async function deleteExamBlueprintFromSupabase(id: string): Promise<void> {
  const cleanedId = String(id ?? '').trim();
  if (!cleanedId) {
    throw new Error('ID kisi-kisi tidak valid.');
  }

  const { error } = await supabase
    .from('exam_blueprints')
    .delete()
    .eq('id', cleanedId);

  if (error) {
    throw new Error(`Gagal menghapus kisi-kisi dari Supabase (${error.message})`);
  }

  const next = readLocalExamBlueprints().filter((item) => item.id !== cleanedId);
  saveLocalExamBlueprints(next);
}

/* ============================================================================
 * EXAM MINUTES ARCHIVE (BERITA ACARA UJIAN — SUPABASE TABLE: exam_minutes)
 * ========================================================================== */

const LOCAL_EXAM_MINUTES_KEY = 'cbt_exam_minutes_archive_v1';

export const EXAM_MINUTES_SETUP_SQL = `-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor
-- untuk mengaktifkan Arsip Berita Acara Ujian (exam_minutes):

CREATE TABLE IF NOT EXISTS public.exam_minutes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_name text NOT NULL DEFAULT 'SUMATIF AKHIR TAHUN',
  exam_title text DEFAULT '',
  academic_year text DEFAULT '',
  exam_date text NOT NULL,
  day_name text DEFAULT '',
  start_time text DEFAULT '07.30',
  end_time text DEFAULT '09.00',
  subject_name text NOT NULL,
  room_name text NOT NULL,
  expected_count integer NOT NULL DEFAULT 0,
  present_count integer NOT NULL DEFAULT 0,
  absent_count integer NOT NULL DEFAULT 0,
  absent_students text DEFAULT '-',
  incident_notes text DEFAULT '',
  proctor1_name text DEFAULT '',
  proctor1_nip text DEFAULT '',
  proctor1_signature text DEFAULT '',
  proctor2_name text DEFAULT '',
  proctor2_nip text DEFAULT '',
  proctor2_signature text DEFAULT '',
  signer_title text DEFAULT 'Kepala Sekolah',
  signer_name text DEFAULT '',
  signer_nip text DEFAULT '',
  print_city text DEFAULT 'Malang',
  created_by_id text DEFAULT '',
  created_by_name text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.exam_minutes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CBT access" ON public.exam_minutes;
CREATE POLICY "Allow public CBT access" ON public.exam_minutes
  FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL PRIVILEGES ON TABLE public.exam_minutes TO anon, authenticated;`;

function pickStr(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'string') return val;
  }
  return '';
}

function pickNum(row: Record<string, unknown>, ...keys: string[]): number {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return Math.max(0, Math.round(parsed));
    }
  }
  return 0;
}

function formatSupabaseError(err: unknown): string {
  if (!err) return 'Terjadi kesalahan tidak dikenal pada Supabase.';
  if (typeof err === 'string') return err;
  const e = err as { code?: string; message?: string; details?: string; hint?: string };
  const parts: string[] = [];
  if (e.code) parts.push(`[${e.code}]`);
  if (e.message) parts.push(e.message);
  if (e.details && e.details !== 'null' && !String(e.message ?? '').includes(e.details)) {
    parts.push(`Detail: ${e.details}`);
  }
  if (e.hint && e.hint !== 'null') {
    parts.push(`Hint: ${e.hint}`);
  }
  return parts.join(' ').trim() || 'Terjadi kesalahan pada Supabase.';
}

function isExamMinutesMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const raw = String(err ?? '');
    return (
      /relation\s+["']?(?:public\.)?exam_minutes["']?\s+does not exist/i.test(raw) ||
      /could not find the table\s+['"]?(?:public\.)?exam_minutes['"]?/i.test(raw)
    );
  }
  const e = err as { code?: string; message?: string; details?: string };
  const code = String(e.code ?? '').toUpperCase();
  const msg = `${String(e.message ?? '')} ${String(e.details ?? '')}`;
  // PGRST204 & 42703 are missing-COLUMN errors, NEVER missing-table errors
  if (code === 'PGRST204' || code === '42703') return false;
  if (code === '42P01' || code === 'PGRST205') return true;
  return (
    /relation\s+["']?(?:public\.)?exam_minutes["']?\s+does not exist/i.test(msg) ||
    /could not find the table\s+['"]?(?:public\.)?exam_minutes['"]?/i.test(msg)
  );
}

function extractExamMinutesMissingColumn(err: unknown): string | null {
  const fromShared = extractMissingColumn(err);
  if (fromShared) return fromShared;
  if (!err || typeof err !== 'object') return null;
  const e = err as { message?: string; details?: string };
  const msg = `${String(e.message ?? '')} ${String(e.details ?? '')}`;
  const m1 = msg.match(/column\s+["']?(?:exam_minutes\.)?([a-zA-Z0-9_]+)["']?\s+(?:of relation|does not exist)/i);
  if (m1?.[1]) return m1[1];
  const m2 = msg.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column/i);
  if (m2?.[1]) return m2[1];
  return null;
}

// Runtime column caches so once real table columns are known, future saves succeed on attempt 1
let cachedExamMinutesColumns: Set<string> | null = null;
const unsupportedExamMinutesColumns = new Set<string>();

function rememberExamMinutesColumnsFromRow(row: Record<string, unknown> | null | undefined): void {
  if (!row || typeof row !== 'object') return;
  const keys = Object.keys(row).filter(Boolean);
  if (keys.length === 0) return;
  if (!cachedExamMinutesColumns) {
    cachedExamMinutesColumns = new Set(keys);
  } else {
    for (const k of keys) cachedExamMinutesColumns.add(k);
  }
}

async function probeExamMinutesTable(): Promise<{
  ok: boolean;
  error?: unknown;
  needsTableSetup?: boolean;
}> {
  const { error } = await supabase.from('exam_minutes').select('id').limit(1);
  if (!error) return { ok: true };
  return {
    ok: false,
    error,
    needsTableSetup: isExamMinutesMissingTableError(error),
  };
}

const EXAM_MINUTES_COLUMN_FALLBACK_ALIASES: Record<string, string[]> = {
  exam_name: ['exam_title'],
  exam_title: ['exam_name'],
  subject_name: ['subject'],
  room_name: ['room'],
  absent_students: ['absent_numbers', 'absent_names'],
  incident_notes: ['notes'],
  proctor1_name: ['proctor_1_name'],
  proctor1_nip: ['proctor_1_nip'],
  proctor1_signature: ['proctor_1_signature'],
  proctor2_name: ['proctor_2_name'],
  proctor2_nip: ['proctor_2_nip'],
  proctor2_signature: ['proctor_2_signature'],
  academic_year: ['academic_year_label'],
  created_by_name: ['created_by'],
};

function extractExamMinutesNotNullColumn(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as { code?: string; message?: string; details?: string };
  const code = String(e.code ?? '').toUpperCase();
  const msg = `${String(e.message ?? '')} ${String(e.details ?? '')}`;
  if (code !== '23502' && !/violates not-null constraint/i.test(msg)) return null;
  const m = msg.match(/null value in column ["']?([a-zA-Z0-9_]+)["']?/i);
  return m?.[1] ?? null;
}

function mapExamMinuteRow(row: Record<string, unknown>): ExamMinuteRecord | null {
  const id =
    typeof row.id === 'string' || typeof row.id === 'number' ? String(row.id).trim() : '';
  if (!id) return null;

  const examDate =
    pickStr(row, 'exam_date', 'examDate', 'date').trim() || new Date().toISOString().slice(0, 10);
  const createdAt =
    pickStr(row, 'created_at', 'createdAt').trim() || new Date().toISOString();
  const updatedAt =
    pickStr(row, 'updated_at', 'updatedAt').trim() || createdAt;

  return {
    id,
    examTitle:
      pickStr(row, 'exam_name', 'examName', 'exam_title', 'examTitle').trim() ||
      'SUMATIF AKHIR TAHUN',
    academicYear: pickStr(row, 'academic_year', 'academicYear', 'academic_year_label').trim(),
    examDate,
    dayName: pickStr(row, 'day_name', 'dayName', 'day').trim(),
    startTime: pickStr(row, 'start_time', 'startTime').trim() || '07.30',
    endTime: pickStr(row, 'end_time', 'endTime').trim() || '09.00',
    subjectName: pickStr(row, 'subject_name', 'subjectName', 'subject').trim() || 'Umum',
    roomName: pickStr(row, 'room_name', 'roomName', 'room').trim() || 'Ruang 01',
    expectedCount: pickNum(row, 'expected_count', 'expectedCount', 'total_students'),
    presentCount: pickNum(row, 'present_count', 'presentCount', 'present_students'),
    absentCount: pickNum(row, 'absent_count', 'absentCount', 'absent_students_count'),
    absentStudents:
      pickStr(row, 'absent_students', 'absentStudents', 'absent_numbers', 'absent_names').trim() ||
      '-',
    incidentNotes: pickStr(row, 'incident_notes', 'incidentNotes', 'notes'),
    proctor1Name: pickStr(row, 'proctor1_name', 'proctor1Name', 'proctor_1_name').trim(),
    proctor1Nip: pickStr(row, 'proctor1_nip', 'proctor1Nip', 'proctor_1_nip').trim(),
    proctor1Signature: pickStr(
      row,
      'proctor1_signature',
      'proctor1Signature',
      'proctor_1_signature'
    ),
    proctor2Name: pickStr(row, 'proctor2_name', 'proctor2Name', 'proctor_2_name').trim(),
    proctor2Nip: pickStr(row, 'proctor2_nip', 'proctor2Nip', 'proctor_2_nip').trim(),
    proctor2Signature: pickStr(
      row,
      'proctor2_signature',
      'proctor2Signature',
      'proctor_2_signature'
    ),
    signerTitle: pickStr(row, 'signer_title', 'signerTitle').trim() || 'Kepala Sekolah',
    signerName: pickStr(row, 'signer_name', 'signerName').trim(),
    signerNip: pickStr(row, 'signer_nip', 'signerNip').trim(),
    printCity: pickStr(row, 'print_city', 'printCity').trim() || 'Malang',
    createdById: pickStr(row, 'created_by_id', 'createdById', 'created_by').trim(),
    createdByName: pickStr(row, 'created_by_name', 'createdByName', 'created_by').trim(),
    createdAt,
    updatedAt,
    localOnly: Boolean(row.localOnly),
  };
}

export function readLocalExamMinutes(): ExamMinuteRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_EXAM_MINUTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) =>
        item && typeof item === 'object'
          ? mapExamMinuteRow(item as Record<string, unknown>)
          : null
      )
      .filter((item): item is ExamMinuteRecord => item !== null)
      .sort((a, b) => (b.examDate + b.createdAt).localeCompare(a.examDate + a.createdAt));
  } catch {
    return [];
  }
}

export function saveLocalExamMinutes(items: ExamMinuteRecord[]): void {
  try {
    localStorage.setItem(LOCAL_EXAM_MINUTES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchExamMinutesFromSupabase(): Promise<{
  items: ExamMinuteRecord[];
  cloudError?: string;
  needsTableSetup?: boolean;
}> {
  const localItems = readLocalExamMinutes();
  try {
    // 1. Cek ketersediaan tabel dengan query minimal select('id').limit(1)
    const probe = await probeExamMinutesTable();
    if (!probe.ok) {
      return {
        items: localItems,
        cloudError: formatSupabaseError(probe.error),
        needsTableSetup: probe.needsTableSetup,
      };
    }

    // 2. Ambil seluruh baris tanpa memaksa order kolom tertentu (sorting dilakukan di client)
    const queryResult = await supabase.from('exam_minutes').select('*');

    if (queryResult.error) {
      return {
        items: localItems,
        cloudError: formatSupabaseError(queryResult.error),
        needsTableSetup: isExamMinutesMissingTableError(queryResult.error),
      };
    }

    const rawRows = Array.isArray(queryResult.data) ? queryResult.data : [];
    if (rawRows.length > 0 && rawRows[0] && typeof rawRows[0] === 'object') {
      rememberExamMinutesColumnsFromRow(rawRows[0] as Record<string, unknown>);
    }

    const remoteItems = rawRows
      .map((row) => mapExamMinuteRow(row as Record<string, unknown>))
      .filter((item): item is ExamMinuteRecord => item !== null);

    // Pertahankan item localOnly yang memang belum tersinkron sambil menggabungkan data cloud
    const remoteIds = new Set(remoteItems.map((r) => r.id));
    const unsyncedLocal = localItems.filter((item) => item.localOnly && !remoteIds.has(item.id));
    const merged = [...unsyncedLocal, ...remoteItems].sort((a, b) =>
      (b.examDate + b.createdAt).localeCompare(a.examDate + a.createdAt)
    );

    saveLocalExamMinutes(merged);
    return { items: merged };
  } catch (err) {
    return {
      items: localItems,
      cloudError: formatSupabaseError(err),
    };
  }
}

export type SaveExamMinuteInput = Omit<
  ExamMinuteRecord,
  'id' | 'createdAt' | 'updatedAt' | 'localOnly'
> & {
  id?: string;
  examName?: string;
};

function buildAdaptiveExamMinutePayload(
  canonical: Record<string, unknown>,
  knownCols: Set<string> | null
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  if (knownCols && knownCols.size > 0) {
    for (const [col, val] of Object.entries(canonical)) {
      if (knownCols.has(col)) {
        result[col] = val;
        continue;
      }
      const aliases = EXAM_MINUTES_COLUMN_FALLBACK_ALIASES[col] ?? [];
      const matchedAlias = aliases.find((a) => knownCols.has(a));
      if (matchedAlias && !(matchedAlias in result)) {
        result[matchedAlias] = val;
      }
    }
    return result;
  }

  for (const [col, val] of Object.entries(canonical)) {
    if (!unsupportedExamMinutesColumns.has(col)) {
      result[col] = val;
      continue;
    }
    const aliases = EXAM_MINUTES_COLUMN_FALLBACK_ALIASES[col] ?? [];
    const availableAlias = aliases.find((a) => !unsupportedExamMinutesColumns.has(a));
    if (availableAlias && !(availableAlias in result)) {
      result[availableAlias] = val;
    }
  }
  return result;
}

export async function saveExamMinuteToSupabase(input: SaveExamMinuteInput): Promise<{
  record: ExamMinuteRecord;
  syncedToCloud: boolean;
  cloudError?: string;
  needsTableSetup?: boolean;
}> {
  const nowIso = new Date().toISOString();
  const isUpdate = Boolean(input.id && input.id.trim());
  const resolvedId = isUpdate
    ? input.id!.trim()
    : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : ensureUuid(`minute-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  // Prioritas exam_name: 1) record examName, 2) input utama Nama Ujian (examTitle), 3) fallback 'SUMATIF AKHIR TAHUN'
  const safeExamName =
    String(input.examName ?? '').trim() ||
    String(input.examTitle ?? '').trim() ||
    'SUMATIF AKHIR TAHUN';
  const safeAcademicYear = String(input.academicYear ?? '').trim();
  const safeExamDate = String(input.examDate ?? '').trim() || nowIso.slice(0, 10);
  const safeDayName = String(input.dayName ?? '').trim();
  const safeStartTime = String(input.startTime ?? '').trim() || '07.30';
  const safeEndTime = String(input.endTime ?? '').trim() || '09.00';
  const safeSubjectName = String(input.subjectName ?? '').trim() || 'Umum';
  const safeRoomName = String(input.roomName ?? '').trim() || 'Ruang 01';
  const safeExpectedCount = Math.max(0, Math.round(Number(input.expectedCount) || 0));
  const safePresentCount = Math.max(0, Math.round(Number(input.presentCount) || 0));
  const safeAbsentCount = Math.max(0, Math.round(Number(input.absentCount) || 0));
  const safeAbsentStudents = String(input.absentStudents ?? '').trim() || '-';
  const safeIncidentNotes = String(input.incidentNotes ?? '');
  const safeProctor1Name = String(input.proctor1Name ?? '').trim();
  const safeProctor1Nip = String(input.proctor1Nip ?? '').trim();
  const safeProctor1Signature = String(input.proctor1Signature ?? '');
  const safeProctor2Name = String(input.proctor2Name ?? '').trim();
  const safeProctor2Nip = String(input.proctor2Nip ?? '').trim();
  const safeProctor2Signature = String(input.proctor2Signature ?? '');
  const safeSignerTitle = String(input.signerTitle ?? '').trim() || 'Kepala Sekolah';
  const safeSignerName = String(input.signerName ?? '').trim();
  const safeSignerNip = String(input.signerNip ?? '').trim();
  const safePrintCity = String(input.printCity ?? '').trim() || 'Malang';
  const safeCreatedById = String(input.createdById ?? '').trim();
  const safeCreatedByName = String(input.createdByName ?? '').trim();

  const canonicalPayload: Record<string, unknown> = {
    id: resolvedId,
    exam_name: safeExamName,
    exam_title: safeExamName,
    academic_year: safeAcademicYear,
    exam_date: safeExamDate,
    day_name: safeDayName,
    start_time: safeStartTime,
    end_time: safeEndTime,
    subject_name: safeSubjectName,
    room_name: safeRoomName,
    expected_count: safeExpectedCount,
    present_count: safePresentCount,
    absent_count: safeAbsentCount,
    absent_students: safeAbsentStudents,
    incident_notes: safeIncidentNotes,
    proctor1_name: safeProctor1Name,
    proctor1_nip: safeProctor1Nip,
    proctor1_signature: safeProctor1Signature,
    proctor2_name: safeProctor2Name,
    proctor2_nip: safeProctor2Nip,
    proctor2_signature: safeProctor2Signature,
    signer_title: safeSignerTitle,
    signer_name: safeSignerName,
    signer_nip: safeSignerNip,
    print_city: safePrintCity,
    created_by_id: safeCreatedById,
    created_by_name: safeCreatedByName,
    updated_at: nowIso,
  };

  if (!isUpdate) {
    canonicalPayload.created_at = nowIso;
  }

  const fallbackRecord: ExamMinuteRecord = {
    id: resolvedId,
    examTitle: safeExamName,
    academicYear: safeAcademicYear,
    examDate: safeExamDate,
    dayName: safeDayName,
    startTime: safeStartTime,
    endTime: safeEndTime,
    subjectName: safeSubjectName,
    roomName: safeRoomName,
    expectedCount: safeExpectedCount,
    presentCount: safePresentCount,
    absentCount: safeAbsentCount,
    absentStudents: safeAbsentStudents,
    incidentNotes: safeIncidentNotes,
    proctor1Name: safeProctor1Name,
    proctor1Nip: safeProctor1Nip,
    proctor1Signature: safeProctor1Signature,
    proctor2Name: safeProctor2Name,
    proctor2Nip: safeProctor2Nip,
    proctor2Signature: safeProctor2Signature,
    signerTitle: safeSignerTitle,
    signerName: safeSignerName,
    signerNip: safeSignerNip,
    printCity: safePrintCity,
    createdById: safeCreatedById,
    createdByName: safeCreatedByName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // 1. Pastikan tabel tersedia lewat select('id').limit(1)
  const probe = await probeExamMinutesTable();
  if (!probe.ok) {
    const localRecord: ExamMinuteRecord = { ...fallbackRecord, localOnly: true };
    const prev = readLocalExamMinutes().filter((item) => item.id !== localRecord.id);
    saveLocalExamMinutes([localRecord, ...prev]);
    return {
      record: localRecord,
      syncedToCloud: false,
      cloudError: formatSupabaseError(probe.error),
      needsTableSetup: probe.needsTableSetup,
    };
  }

  // 2. Jika skema kolom belum diketahui, intip 1 baris eksisting untuk mengetahui kolom nyata tabel
  if (!cachedExamMinutesColumns) {
    const sample = await supabase.from('exam_minutes').select('*').limit(1);
    if (!sample.error && Array.isArray(sample.data) && sample.data.length > 0) {
      rememberExamMinutesColumnsFromRow(sample.data[0] as Record<string, unknown>);
    }
  }

  // 3. Bangun payload adaptif dan tangani error kolom tak dikenal (PGRST204 / 42703) bertahap
  const payload = buildAdaptiveExamMinutePayload(canonicalPayload, cachedExamMinutesColumns);
  const triedColumns = new Set<string>(Object.keys(payload));
  let preferUpdate = isUpdate;
  let lastError: unknown = null;

  // Map balik alias -> nama kanonik untuk substitusi berantai bila alias juga ditolak
  const aliasToCanonical = new Map<string, string>();
  for (const [canon, aliases] of Object.entries(EXAM_MINUTES_COLUMN_FALLBACK_ALIASES)) {
    for (const a of aliases) aliasToCanonical.set(a, canon);
  }

  for (let attempt = 0; attempt < 45; attempt++) {
    if (Object.keys(payload).length === 0) break;

    let res: { data: unknown; error: unknown };
    if (preferUpdate) {
      const updateBody = { ...payload };
      delete updateBody.id;
      delete updateBody.created_at;
      if (Object.keys(updateBody).length === 0) {
        preferUpdate = false;
        continue;
      }
      const updateRes = await supabase
        .from('exam_minutes')
        .update(updateBody)
        .eq('id', resolvedId)
        .select('*')
        .maybeSingle();

      // Jika baris belum ada di cloud (mis. sebelumnya tersimpan lokal), beralih ke insert/upsert
      if (!updateRes.error && !updateRes.data) {
        preferUpdate = false;
        continue;
      }
      res = updateRes;
    } else if ('id' in payload) {
      res = await supabase
        .from('exam_minutes')
        .upsert(payload, { onConflict: 'id' })
        .select('*')
        .maybeSingle();
    } else {
      res = await supabase
        .from('exam_minutes')
        .insert(payload)
        .select('*')
        .maybeSingle();
    }

    if (!res.error) {
      const returnedRow =
        res.data && typeof res.data === 'object' ? (res.data as Record<string, unknown>) : null;
      if (returnedRow) {
        rememberExamMinutesColumnsFromRow(returnedRow);
      }
      const mapped = returnedRow ? mapExamMinuteRow(returnedRow) : null;
      // Gabungkan hasil server dengan data lokal (termasuk field opsional yang mungkin belum ada kolomnya di DB)
      const syncedRecord: ExamMinuteRecord = {
        ...fallbackRecord,
        ...(mapped ?? {}),
        id: mapped?.id || fallbackRecord.id,
        examTitle: mapped?.examTitle || fallbackRecord.examTitle,
        academicYear: mapped?.academicYear || fallbackRecord.academicYear,
        dayName: mapped?.dayName || fallbackRecord.dayName,
        proctor1Signature: mapped?.proctor1Signature || fallbackRecord.proctor1Signature,
        proctor2Signature: mapped?.proctor2Signature || fallbackRecord.proctor2Signature,
        signerTitle: mapped?.signerTitle || fallbackRecord.signerTitle,
        signerName: mapped?.signerName || fallbackRecord.signerName,
        signerNip: mapped?.signerNip || fallbackRecord.signerNip,
        printCity: mapped?.printCity || fallbackRecord.printCity,
        localOnly: false,
      };
      const prev = readLocalExamMinutes().filter(
        (item) => item.id !== syncedRecord.id && item.id !== resolvedId
      );
      saveLocalExamMinutes([syncedRecord, ...prev]);
      return { record: syncedRecord, syncedToCloud: true };
    }

    lastError = res.error;
    const errObj = res.error as { code?: string; message?: string; details?: string };
    const errCode = String(errObj.code ?? '').toUpperCase();
    const errMsg = `${String(errObj.message ?? '')} ${String(errObj.details ?? '')}`;

    // Tangani kolom tak dikenal (PGRST204 / 42703)
    const unknownCol = extractExamMinutesMissingColumn(res.error);
    if (unknownCol && unknownCol in payload && unknownCol !== 'id') {
      const originalVal = payload[unknownCol];
      delete payload[unknownCol];
      unsupportedExamMinutesColumns.add(unknownCol);

      // Coba substitusi alias kolom jika ada (mis. proctor1_name -> proctor_1_name)
      const canonicalKey = aliasToCanonical.get(unknownCol) ?? unknownCol;
      const aliases = EXAM_MINUTES_COLUMN_FALLBACK_ALIASES[canonicalKey] ?? [];
      const nextAlias = aliases.find(
        (a) => !triedColumns.has(a) && !unsupportedExamMinutesColumns.has(a)
      );
      if (nextAlias) {
        payload[nextAlias] = originalVal;
        triedColumns.add(nextAlias);
      }
      continue;
    }

    // Tangani pelanggaran NOT NULL (23502) untuk kolom wajib yang namanya berbeda di tabel eksisting
    const notNullCol = extractExamMinutesNotNullColumn(res.error);
    if (notNullCol && !(notNullCol in payload)) {
      const lower = notNullCol.toLowerCase();
      let fillVal: unknown = '';
      if (lower.includes('exam_name') || lower.includes('exam_title') || lower === 'title' || lower === 'name') {
        fillVal = safeExamName;
      } else if (lower.includes('date') || lower.includes('tanggal')) {
        fillVal = safeExamDate;
      } else if (lower.includes('subject') || lower.includes('mapel')) {
        fillVal = safeSubjectName;
      } else if (lower.includes('room') || lower.includes('ruang')) {
        fillVal = safeRoomName;
      } else if (lower.includes('day') || lower.includes('hari')) {
        fillVal = safeDayName || '-';
      } else if (lower.includes('academic') || lower.includes('year') || lower.includes('tahun')) {
        fillVal = safeAcademicYear || '2026/2027';
      } else if (lower.includes('start')) {
        fillVal = safeStartTime;
      } else if (lower.includes('end')) {
        fillVal = safeEndTime;
      } else if (lower.includes('expected') || lower.includes('total')) {
        fillVal = safeExpectedCount;
      } else if (lower.includes('present') || lower.includes('hadir')) {
        fillVal = safePresentCount;
      } else if (lower.includes('absent') && (lower.includes('count') || lower.includes('jml'))) {
        fillVal = safeAbsentCount;
      } else if (lower.includes('absent')) {
        fillVal = safeAbsentStudents;
      } else if (lower.includes('note') || lower.includes('catatan') || lower.includes('incident')) {
        fillVal = safeIncidentNotes || '-';
      } else if (lower.includes('proctor') && lower.includes('2') && lower.includes('sig')) {
        fillVal = safeProctor2Signature;
      } else if (lower.includes('proctor') && lower.includes('sig')) {
        fillVal = safeProctor1Signature;
      } else if (lower.includes('proctor') && lower.includes('2')) {
        fillVal = safeProctor2Name || '-';
      } else if (lower.includes('proctor') || lower.includes('pengawas')) {
        fillVal = safeProctor1Name || safeCreatedByName || '-';
      } else if (lower.includes('created_by') || lower.includes('author')) {
        fillVal = safeCreatedByName || 'Pengawas';
      } else if (lower.includes('count') || lower.includes('jumlah')) {
        fillVal = 0;
      }
      payload[notNullCol] = fillVal;
      triedColumns.add(notNullCol);
      continue;
    }

    // Tangani jika kolom id bertipe integer/bigint (bukan uuid) saat insert baru
    if (
      (errCode === '22P02' || /invalid input syntax/i.test(errMsg)) &&
      'id' in payload &&
      !preferUpdate
    ) {
      delete payload.id;
      continue;
    }

    // Tangani jika kolom start_time / end_time bertipe Postgres TIME (harus 07:30 bukan 07.30)
    if (errCode === '22007' || /invalid input syntax for type time/i.test(errMsg)) {
      let adjustedTime = false;
      for (const timeKey of ['start_time', 'end_time']) {
        const val = payload[timeKey];
        if (typeof val === 'string' && /^\d{1,2}\.\d{2}$/.test(val.trim())) {
          payload[timeKey] = val.trim().replace('.', ':');
          adjustedTime = true;
        }
      }
      if (adjustedTime) continue;
    }

    // Jika update gagal karena id tidak cocok tipe/tidak ada, coba insert baru
    if (preferUpdate && errCode === '22P02') {
      preferUpdate = false;
      delete payload.id;
      continue;
    }

    break;
  }

  // Fallback ke penyimpanan lokal bila benar-benar gagal (mis. RLS/permission/network), sambil membawa pesan error asli Supabase
  const localRecord: ExamMinuteRecord = { ...fallbackRecord, localOnly: true };
  const prev = readLocalExamMinutes().filter((item) => item.id !== localRecord.id);
  saveLocalExamMinutes([localRecord, ...prev]);

  return {
    record: localRecord,
    syncedToCloud: false,
    cloudError: formatSupabaseError(lastError),
    needsTableSetup: isExamMinutesMissingTableError(lastError),
  };
}

export async function deleteExamMinuteFromSupabase(id: string): Promise<{
  syncedToCloud: boolean;
  cloudError?: string;
}> {
  const cleanedId = String(id ?? '').trim();
  if (!cleanedId) {
    throw new Error('ID berita acara tidak valid.');
  }

  const { error } = await supabase.from('exam_minutes').delete().eq('id', cleanedId);

  const next = readLocalExamMinutes().filter((item) => item.id !== cleanedId);
  saveLocalExamMinutes(next);

  if (error) {
    return { syncedToCloud: false, cloudError: formatSupabaseError(error) };
  }
  return { syncedToCloud: true };
}

