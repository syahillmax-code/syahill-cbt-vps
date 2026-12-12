import type { Exam, ExamCategory, ExamLayoutMode, RemedialTargetMode, SchoolSettings } from '../types';

export const DEFAULT_ENTRY_PIN = '1234';
export const DEFAULT_PROCTOR_PIN = '1212';
export const DEFAULT_EXIT_APK_PIN = '1111';

export const LOCAL_EXIT_PIN_KEY = 'absm_exam_protector_exit_pin_v1';
export const LOCAL_EXIT_PIN_LEGACY_KEY = 'cbt_android_exit_pin';
export const LOCAL_EXAM_SECURITY_MAP_KEY = 'absm_exam_protector_exam_pins_v1';
export const LOCAL_EXAM_OPTIONS_MAP_KEY = 'absm_exam_protector_exam_options_v1';
export const LOCAL_SETTINGS_SECURITY_KEY = 'absm_exam_protector_default_pins_v1';

export const ABSM_PROTECTOR_CONFIG_TITLE = '__ABSM_EXAM_PROTECTOR_CONFIG__';
export const ABSM_PROTECTOR_SYSTEM_TARGET = '__ABSM_SYSTEM_CONFIG__';
export const ABSM_STUDENT_SESSION_PREFIX = '__ABSM_STUDENT_SESSION__';
export const ABSM_STUDENT_SESSION_TARGET = '__ABSM_SYSTEM_SESSION__';
export const ABSM_STAFF_SESSION_PREFIX = '__ABSM_STAFF_SESSION__';
export const ABSM_STAFF_SESSION_TARGET = '__ABSM_SYSTEM_STAFF__';
export const ABSM_LIVE_EXAM_MESSAGE_PREFIX = '__ABSM_LIVE_EXAM_MESSAGE__';
export const ABSM_LIVE_EXAM_MESSAGE_TARGET = '__ABSM_SYSTEM_LIVE_MSG__';

export interface LiveExamBannerMessage {
  id: string;
  target_student_id: string;
  target_student_name?: string;
  message: string;
  is_cleared?: boolean;
  sender_name: string;
  sender_role?: string;
  exam_id?: string;
  updated_at: string;
}

export interface ExamSecurityPins {
  entryPin: string;
  proctorPin: string;
  exitApkPin: string;
}

export interface ExamLocalOptions {
  useToken?: boolean;
  maxAttempts?: number;
  showResultToStudent?: boolean;
  showExplanation?: boolean;
  showReviewAfterSubmit?: boolean;
  examCategory?: ExamCategory;
  targetClassIds?: string[];
  targetClasses?: string[];
  remedialTargetMode?: RemedialTargetMode;
  remedialSourceExamId?: string;
  allowedStudentIds?: string[];
  createdByTeacherId?: string;
  createdByName?: string;
  layoutMode?: ExamLayoutMode;
}

export interface AbsmProtectorSyncedConfig {
  examToken: string;
  pinMasukUjian: string;
  pinPengawas: string;
  pinKeluarApk: string;
  exams: Record<
    string,
    {
      token?: string;
      useToken?: boolean;
      requireToken?: boolean;
      maxAttempts?: number;
      showResultToStudent?: boolean;
      showExplanation?: boolean;
      showReviewAfterSubmit?: boolean;
      examCategory?: ExamCategory;
      category?: string;
      targetClassIds?: string[];
      targetClasses?: string[];
      remedialTargetMode?: RemedialTargetMode;
      remedialSourceExamId?: string;
      allowedStudentIds?: string[];
      createdByTeacherId?: string;
      createdByName?: string;
      pinMasukUjian?: string;
      pinPengawas?: string;
      pinKeluarApk?: string;
      layoutMode?: ExamLayoutMode;
    }
  >;
  fromCloud: boolean;
}

/**
 * Mengembalikan true jika pengumuman adalah payload sistem internal ABSM
 * (konfigurasi Exam Protector, heartbeat sesi siswa, atau kehadiran online Admin/Guru)
 * yang WAJIB disembunyikan dari tampilan Pengumuman Sekolah siswa maupun admin.
 */
export function isSystemProtectorAnnouncement(ann?: {
  title?: unknown;
  targetClass?: unknown;
  target_class?: unknown;
  author?: unknown;
} | null): boolean {
  if (!ann) return false;
  const title = String(ann.title ?? '').trim().toUpperCase();
  const target = String(ann.targetClass ?? ann.target_class ?? '').trim().toUpperCase();
  const author = String(ann.author ?? '').trim().toUpperCase();
  if (title.includes(ABSM_PROTECTOR_CONFIG_TITLE)) return true;
  if (title.includes(ABSM_STUDENT_SESSION_PREFIX)) return true;
  if (title.includes(ABSM_STAFF_SESSION_PREFIX)) return true;
  if (title.includes(ABSM_LIVE_EXAM_MESSAGE_PREFIX)) return true;
  if (target.includes(ABSM_PROTECTOR_SYSTEM_TARGET)) return true;
  if (target.includes(ABSM_STUDENT_SESSION_TARGET)) return true;
  if (target.includes(ABSM_STAFF_SESSION_TARGET)) return true;
  if (target.includes(ABSM_LIVE_EXAM_MESSAGE_TARGET)) return true;
  if (author === 'SYSTEM' && title.startsWith('__ABSM_')) return true;
  return false;
}

export interface AndroidExamLockBridge {
  updateExitPin?: (pin: string) => void;
  setExitPin?: (pin: string) => void;
  setExamMode?: (active: boolean) => void;
  setExamLock?: (locked: boolean) => void;
  setBannerMessage?: (message: string) => void;
  clearBannerMessage?: () => void;
  playAlarm?: () => void;
  isExitDialogOpen?: () => boolean;
  isExitDialogShowing?: () => boolean;
  isPromptingExitPin?: () => boolean;
}

interface ExamProtectorWindow extends Window {
  AndroidExamLock?: AndroidExamLockBridge;
  AndroidBridge?: AndroidExamLockBridge;
  AndroidCBT?: AndroidExamLockBridge;
  Android?: AndroidExamLockBridge;
  android?: AndroidExamLockBridge;
  __ABSM_EXAM_EXIT_PIN__?: string;
  __SYAHILL_CBT_EXAM_ACTIVE__?: boolean;
  __ABSM_EXIT_DIALOG_OPEN__?: boolean;
  __SYAHILL_EXIT_DIALOG_ACTIVE__?: boolean;
  setAndroidExitDialogOpen?: (open: boolean) => void;
  onAndroidExitDialogState?: (open: boolean) => void;
  pauseExamAntiCheat?: (paused: boolean) => void;
}

const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Menghasilkan token ujian acak 6 karakter huruf kapital & angka (tanpa karakter ambigu I/O/0/1).
 */
export function generateSixCharToken(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += TOKEN_ALPHABET[Math.floor(Math.random() * TOKEN_ALPHABET.length)];
  }
  return out;
}

/**
 * Membersihkan input token menjadi maksimal 6 karakter huruf kapital & angka.
 */
export function normalizeExamToken(raw?: string | null): string {
  const cleaned = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return cleaned || generateSixCharToken();
}

/**
 * Membersihkan input PIN keamanan (bebas diubah guru/admin, umumnya 4-8 karakter angka/huruf).
 */
export function sanitizeSecurityPin(raw: string | undefined | null, fallback: string): string {
  if (raw === undefined || raw === null) return fallback;
  const trimmed = String(raw).trim();
  return trimmed || fallback;
}

export function readLocalExamOptionsMap(): Record<string, ExamLocalOptions> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_EXAM_OPTIONS_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ExamLocalOptions>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalExamOptions(examId: string, options: Partial<ExamLocalOptions>): void {
  if (!examId || typeof localStorage === 'undefined') return;
  try {
    const existing = readLocalExamOptionsMap();
    const prev = existing[examId] ?? {};
    const next: ExamLocalOptions = {
      ...prev,
      ...(typeof options.useToken === 'boolean' ? { useToken: options.useToken } : {}),
      ...(typeof options.maxAttempts === 'number' && Number.isFinite(options.maxAttempts)
        ? { maxAttempts: Math.max(1, Math.floor(options.maxAttempts)) }
        : {}),
      ...(typeof options.showResultToStudent === 'boolean'
        ? { showResultToStudent: options.showResultToStudent }
        : {}),
      ...(typeof options.showExplanation === 'boolean'
        ? { showExplanation: options.showExplanation }
        : {}),
      ...(typeof options.showReviewAfterSubmit === 'boolean'
        ? { showReviewAfterSubmit: options.showReviewAfterSubmit }
        : {}),
      ...(options.examCategory !== undefined ? { examCategory: options.examCategory } : {}),
      ...(Array.isArray(options.targetClassIds) && options.targetClassIds.length > 0
        ? { targetClassIds: options.targetClassIds }
        : {}),
      ...(Array.isArray(options.targetClasses) && options.targetClasses.length > 0
        ? { targetClasses: options.targetClasses }
        : {}),
      ...(options.remedialTargetMode !== undefined
        ? { remedialTargetMode: options.remedialTargetMode }
        : {}),
      ...(options.remedialSourceExamId !== undefined
        ? { remedialSourceExamId: options.remedialSourceExamId }
        : {}),
      ...(Array.isArray(options.allowedStudentIds)
        ? { allowedStudentIds: options.allowedStudentIds }
        : {}),
      ...(options.createdByTeacherId !== undefined
        ? { createdByTeacherId: options.createdByTeacherId }
        : {}),
      ...(options.createdByName !== undefined ? { createdByName: options.createdByName } : {}),
      ...(options.layoutMode === 'tka' || options.layoutMode === 'standard'
        ? { layoutMode: options.layoutMode }
        : {}),
    };
    if (options.examCategory === undefined && 'examCategory' in options) {
      delete next.examCategory;
    }
    if (options.remedialTargetMode === undefined && 'remedialTargetMode' in options) {
      delete next.remedialTargetMode;
    }
    if (options.remedialSourceExamId === undefined && 'remedialSourceExamId' in options) {
      delete next.remedialSourceExamId;
    }
    if (options.allowedStudentIds === undefined && 'allowedStudentIds' in options) {
      delete next.allowedStudentIds;
    }
    existing[examId] = next;
    localStorage.setItem(LOCAL_EXAM_OPTIONS_MAP_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
}

export function readLocalDefaultSecurityPins(): Partial<ExamSecurityPins> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_SETTINGS_SECURITY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<ExamSecurityPins>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalDefaultSecurityPins(patch: Partial<ExamSecurityPins>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const current = readLocalDefaultSecurityPins();
    const next: Partial<ExamSecurityPins> = {
      ...current,
      ...(patch.entryPin !== undefined ? { entryPin: patch.entryPin.trim() } : {}),
      ...(patch.proctorPin !== undefined ? { proctorPin: patch.proctorPin.trim() } : {}),
      ...(patch.exitApkPin !== undefined ? { exitApkPin: patch.exitApkPin.trim() } : {}),
    };
    localStorage.setItem(LOCAL_SETTINGS_SECURITY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function readLocalExamSecurityMap(): Record<string, Partial<ExamSecurityPins>> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_EXAM_SECURITY_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<ExamSecurityPins>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalExamSecurityPins(examId: string, pins: Partial<ExamSecurityPins>): void {
  if (typeof localStorage === 'undefined' || !examId) return;
  try {
    const map = readLocalExamSecurityMap();
    const existing = map[examId] ?? {};
    map[examId] = {
      ...existing,
      ...(pins.entryPin !== undefined ? { entryPin: pins.entryPin.trim() } : {}),
      ...(pins.proctorPin !== undefined ? { proctorPin: pins.proctorPin.trim() } : {}),
      ...(pins.exitApkPin !== undefined ? { exitApkPin: pins.exitApkPin.trim() } : {}),
    };
    localStorage.setItem(LOCAL_EXAM_SECURITY_MAP_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export const ALL_CLASSES_TARGET_TOKEN = 'ALL';

export function isExplicitAllClassesTarget(targetClassIds?: string[] | null): boolean {
  if (!Array.isArray(targetClassIds) || targetClassIds.length === 0) return false;
  return targetClassIds.some((entry) => {
    const cleaned = String(entry ?? '').trim().toLowerCase();
    return (
      cleaned === 'all' ||
      cleaned === 'semua' ||
      cleaned === 'semua kelas' ||
      cleaned === '*'
    );
  });
}

export function normalizeClassTargetLabel(raw?: string | null): string {
  let cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^(?:kelas|kls|grade|tingkat)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalisasi angka Romawi SMP (VII/VIII/IX) menjadi 7/8/9 agar fleksibel
  cleaned = cleaned
    .replace(/^viii(?=\b|[^a-z0-9]|[a-z]$)/i, '8')
    .replace(/^vii(?=\b|[^a-z0-9]|[a-z]$)/i, '7')
    .replace(/^ix(?=\b|[^a-z0-9]|[a-z]$)/i, '9');

  return cleaned.replace(/\s+/g, '');
}

export function getCombinedExamTargets(
  exam?: Pick<Exam, 'targetClassIds' | 'targetClasses'> | null
): string[] {
  if (!exam) return [];
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const list of [exam.targetClasses, exam.targetClassIds]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const cleaned = String(raw ?? '').trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(cleaned);
    }
  }
  return merged;
}

/**
 * Memetakan array target kelas (bisa berupa ID kelas maupun nama kelas seperti "Kelas 7")
 * kembali ke daftar `class.id` yang cocok pada `classes`.
 */
export function resolveClassIdsFromTargets(
  targets: string[] | undefined | null,
  classes: Array<{ id: string; name: string; grade?: string }>
): string[] {
  if (!Array.isArray(targets) || targets.length === 0) return [];
  const resolvedIds = new Set<string>();
  for (const raw of targets) {
    const token = String(raw ?? '').trim();
    if (!token) continue;
    if (isExplicitAllClassesTarget([token])) continue;

    const exactById = classes.find((c) => c.id === token);
    if (exactById) {
      resolvedIds.add(exactById.id);
      continue;
    }

    const tokenLower = token.toLowerCase().replace(/\s+/g, ' ');
    const exactByName = classes.find(
      (c) => c.name.trim().toLowerCase().replace(/\s+/g, ' ') === tokenLower
    );
    if (exactByName) {
      resolvedIds.add(exactByName.id);
      continue;
    }

    const tokenNorm = normalizeClassTargetLabel(token);
    if (tokenNorm) {
      const normMatch = classes.find(
        (c) =>
          normalizeClassTargetLabel(c.name) === tokenNorm ||
          (c.grade && normalizeClassTargetLabel(c.grade) === tokenNorm)
      );
      if (normMatch) {
        resolvedIds.add(normMatch.id);
      }
    }
  }
  return Array.from(resolvedIds);
}

/**
 * Memeriksa apakah ujian dengan `targetClassIds` / `targetClasses` berhak tampil untuk siswa yang login.
 * - Daftar kosong (`[]`) TIDAK ditampilkan ke siapa pun (harus eksplisit "ALL"/"Semua").
 * - Cocokkan ID kelas secara langsung maupun secara fleksibel (misalnya "Kelas 7" <-> "7").
 */
export function doesExamTargetMatchStudent(
  targetClassIds: string[] | undefined | null,
  student: { classId?: string; className?: string } | null | undefined,
  classes: Array<{ id: string; name: string; grade?: string }>
): boolean {
  if (!Array.isArray(targetClassIds) || targetClassIds.length === 0) {
    return false;
  }
  if (isExplicitAllClassesTarget(targetClassIds)) {
    return true;
  }

  const studentClassId = String(student?.classId ?? '').trim();
  const matchedStudentClass = studentClassId
    ? classes.find((c) => c.id === studentClassId)
    : undefined;
  const studentClassName = String(
    student?.className ?? matchedStudentClass?.name ?? ''
  ).trim();
  const studentLowerCollapsed = studentClassName.toLowerCase().replace(/\s+/g, ' ');
  const studentGradeNorm = normalizeClassTargetLabel(matchedStudentClass?.grade);
  const studentNameNorm = normalizeClassTargetLabel(studentClassName);

  if (!studentClassId && !studentNameNorm && !studentLowerCollapsed) {
    return false;
  }

  const classById = new Map(classes.map((c) => [c.id, c]));

  for (const rawTarget of targetClassIds) {
    const target = String(rawTarget ?? '').trim();
    if (!target) continue;

    // 1. Cocok langsung berdasarkan ID kelas
    if (studentClassId && target === studentClassId) {
      return true;
    }

    // 2. Resolusi nama kelas dari ID (jika ada) atau gunakan string target secara langsung
    const targetClassObj = classById.get(target);
    const targetLabel = targetClassObj ? targetClassObj.name : target;
    const targetLowerCollapsed = targetLabel.trim().toLowerCase().replace(/\s+/g, ' ');

    // 2b. Cocok langsung huruf kecil & spasi (contoh: "kelas 7" === "kelas 7")
    if (studentLowerCollapsed && targetLowerCollapsed === studentLowerCollapsed) {
      return true;
    }

    const targetNorm = normalizeClassTargetLabel(targetLabel);
    if (!targetNorm) continue;

    // 3. Cocok nama kelas fleksibel (contoh: "Kelas 7" <-> "7", "Kelas 7A" <-> "7A")
    if (studentNameNorm && targetNorm === studentNameNorm) {
      return true;
    }

    // 4. Jika target adalah tingkat angka murni (misal "Kelas 7" / "7"), cocokkan juga rombel di tingkat tersebut ("7A", grade "7")
    if (/^(7|8|9|10|11|12)$/.test(targetNorm)) {
      if (studentGradeNorm && studentGradeNorm === targetNorm) {
        return true;
      }
      if (
        studentNameNorm &&
        (studentNameNorm === targetNorm ||
          (studentNameNorm.startsWith(targetNorm) &&
            !/^\d/.test(studentNameNorm.slice(targetNorm.length))))
      ) {
        return true;
      }
    }
  }

  return false;
}

export function resolveUniversalExitApkPin(
  settings?: Partial<SchoolSettings> | null,
  fallbackExam?: Partial<Exam> | null
): string {
  const localDefaults = readLocalDefaultSecurityPins();
  const localExam = fallbackExam?.id ? readLocalExamSecurityMap()[fallbackExam.id] : undefined;
  return sanitizeSecurityPin(
    settings?.defaultExitApkPin ??
      localDefaults.exitApkPin ??
      fallbackExam?.exitApkPin ??
      localExam?.exitApkPin,
    DEFAULT_EXIT_APK_PIN
  );
}

export function resolveExamSecurityPins(
  exam?: Partial<Exam> | null,
  settings?: Partial<SchoolSettings> | null
): ExamSecurityPins {
  const localDefaults = readLocalDefaultSecurityPins();
  const localExam = exam?.id ? readLocalExamSecurityMap()[exam.id] : undefined;

  const defaultEntry = sanitizeSecurityPin(
    settings?.defaultEntryPin ?? localDefaults.entryPin,
    DEFAULT_ENTRY_PIN
  );
  const defaultProctor = sanitizeSecurityPin(
    settings?.defaultProctorPin ?? localDefaults.proctorPin,
    DEFAULT_PROCTOR_PIN
  );
  const universalExit = resolveUniversalExitApkPin(settings, exam);

  return {
    entryPin: sanitizeSecurityPin(exam?.entryPin ?? localExam?.entryPin, defaultEntry),
    proctorPin: sanitizeSecurityPin(exam?.proctorPin ?? localExam?.proctorPin, defaultProctor),
    exitApkPin: universalExit,
  };
}

/**
 * Mengirimkan PIN Keluar APK terbaru ke native Android WebView Bridge
 * melalui `window.AndroidExamLock?.setExitPin?.(String(exitPin))` sekaligus menyimpannya
 * di localStorage sebagai cadangan agar tombol KELUAR di Exambro selalu sinkron.
 */
export function syncExitPinToAndroidBridge(
  exitPin: string | undefined | null,
  meta?: { examId?: string; token?: string }
): { pin: string; nativeCalled: boolean } {
  const pinStr = String(sanitizeSecurityPin(exitPin, DEFAULT_EXIT_APK_PIN));

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_EXIT_PIN_KEY, pinStr);
      localStorage.setItem(LOCAL_EXIT_PIN_LEGACY_KEY, pinStr);
    } catch {
      // Ignore storage quota errors
    }
  }

  let nativeCalled = false;
  if (typeof window !== 'undefined') {
    const win = window as ExamProtectorWindow;
    win.__ABSM_EXAM_EXIT_PIN__ = pinStr;

    try {
      if (typeof win.AndroidExamLock?.updateExitPin === 'function') {
        win.AndroidExamLock.updateExitPin(pinStr);
        nativeCalled = true;
      }
      if (typeof win.AndroidExamLock?.setExitPin === 'function') {
        win.AndroidExamLock.setExitPin(pinStr);
        nativeCalled = true;
      }
      win.AndroidBridge?.updateExitPin?.(pinStr);
      win.AndroidBridge?.setExitPin?.(pinStr);
      win.AndroidCBT?.updateExitPin?.(pinStr);
      win.AndroidCBT?.setExitPin?.(pinStr);
      win.Android?.updateExitPin?.(pinStr);
      win.Android?.setExitPin?.(pinStr);
      win.android?.updateExitPin?.(pinStr);
      win.android?.setExitPin?.(pinStr);

      window.dispatchEvent(
        new CustomEvent('absm-exam-exit-pin-sync', {
          detail: {
            exitPin: pinStr,
            examId: meta?.examId,
            token: meta?.token,
            syncedAt: new Date().toISOString(),
          },
        })
      );
    } catch {
      // Ignore optional Android native bridge errors in web browsers
    }
  }

  return { pin: pinStr, nativeCalled };
}

/**
 * Mensinkronkan status mode pengerjaan ujian ke native Android Exambro:
 * - `true` saat siswa berada di dalam ExamRunner (ruang pengerjaan soal aktif)
 * - `false` saat berada di halaman Login, Portal Siswa, Admin Dashboard, atau selesai ujian.
 */
export function syncExamModeToAndroidBridge(active: boolean, examId?: string): void {
  if (typeof window === 'undefined') return;
  const win = window as ExamProtectorWindow;
  win.__SYAHILL_CBT_EXAM_ACTIVE__ = active;

  try {
    win.AndroidExamLock?.setExamMode?.(active);
    win.AndroidExamLock?.setExamLock?.(active);
    win.AndroidBridge?.setExamMode?.(active);
    win.AndroidBridge?.setExamLock?.(active);
    win.AndroidCBT?.setExamMode?.(active);
    win.AndroidCBT?.setExamLock?.(active);
    win.Android?.setExamMode?.(active);
    win.Android?.setExamLock?.(active);
    win.android?.setExamMode?.(active);
    win.android?.setExamLock?.(active);

    window.dispatchEvent(
      new CustomEvent('syahill-cbt-exam-lock', {
        detail: { active, examMode: active, examId },
      })
    );
  } catch {
    // Ignore optional Android native bridge errors in web browsers
  }
}

export function getStoredExitApkPin(): string {
  if (typeof localStorage === 'undefined') return DEFAULT_EXIT_APK_PIN;
  try {
    return (
      localStorage.getItem(LOCAL_EXIT_PIN_KEY) ||
      localStorage.getItem(LOCAL_EXIT_PIN_LEGACY_KEY) ||
      DEFAULT_EXIT_APK_PIN
    );
  } catch {
    return DEFAULT_EXIT_APK_PIN;
  }
}

export function isAndroidBannerMessageBridgeAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as ExamProtectorWindow;
  return (
    typeof win.AndroidExamLock?.setBannerMessage === 'function' ||
    typeof win.AndroidBridge?.setBannerMessage === 'function' ||
    typeof win.AndroidCBT?.setBannerMessage === 'function' ||
    typeof win.Android?.setBannerMessage === 'function' ||
    typeof win.android?.setBannerMessage === 'function'
  );
}

/**
 * Mengirimkan pesan pengawas real-time ke Top Bar APK Exambro Android melalui bridge native.
 */
export function sendBannerMessageToAndroidBridge(message: string): boolean {
  if (typeof window === 'undefined') return false;
  const cleanMsg = String(message ?? '').trim();
  if (!cleanMsg) return clearBannerMessageOnAndroidBridge();
  const win = window as ExamProtectorWindow;
  let called = false;
  try {
    if (typeof win.AndroidExamLock?.setBannerMessage === 'function') {
      win.AndroidExamLock.setBannerMessage(cleanMsg);
      called = true;
    }
    if (typeof win.AndroidBridge?.setBannerMessage === 'function') {
      win.AndroidBridge.setBannerMessage(cleanMsg);
      called = true;
    }
    if (typeof win.AndroidCBT?.setBannerMessage === 'function') {
      win.AndroidCBT.setBannerMessage(cleanMsg);
      called = true;
    }
    if (typeof win.Android?.setBannerMessage === 'function') {
      win.Android.setBannerMessage(cleanMsg);
      called = true;
    }
    if (typeof win.android?.setBannerMessage === 'function') {
      win.android.setBannerMessage(cleanMsg);
      called = true;
    }
    window.dispatchEvent(
      new CustomEvent('absm-exam-banner-message', {
        detail: { message: cleanMsg, cleared: false, updatedAt: new Date().toISOString() },
      })
    );
  } catch {
    // Ignore optional Android native bridge errors in web browsers
  }
  return called;
}

/**
 * Mengembalikan Top Bar APK Exambro Android ke teks default.
 */
export function clearBannerMessageOnAndroidBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as ExamProtectorWindow;
  let called = false;
  try {
    if (typeof win.AndroidExamLock?.clearBannerMessage === 'function') {
      win.AndroidExamLock.clearBannerMessage();
      called = true;
    }
    if (typeof win.AndroidBridge?.clearBannerMessage === 'function') {
      win.AndroidBridge.clearBannerMessage();
      called = true;
    }
    if (typeof win.AndroidCBT?.clearBannerMessage === 'function') {
      win.AndroidCBT.clearBannerMessage();
      called = true;
    }
    if (typeof win.Android?.clearBannerMessage === 'function') {
      win.Android.clearBannerMessage();
      called = true;
    }
    if (typeof win.android?.clearBannerMessage === 'function') {
      win.android.clearBannerMessage();
      called = true;
    }
    window.dispatchEvent(
      new CustomEvent('absm-exam-banner-message', {
        detail: { message: '', cleared: true, updatedAt: new Date().toISOString() },
      })
    );
  } catch {
    // Ignore optional Android native bridge errors in web browsers
  }
  return called;
}

export function isAndroidExamLockBridgeAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as ExamProtectorWindow;
  return (
    typeof win.AndroidExamLock?.updateExitPin === 'function' ||
    typeof win.AndroidExamLock?.setExitPin === 'function' ||
    typeof win.AndroidExamLock?.setExamMode === 'function' ||
    typeof win.AndroidExamLock?.setExamLock === 'function'
  );
}

/**
 * Mendeteksi apakah aplikasi sedang berjalan di dalam WebView Android Exambro APK.
 */
export function isAndroidExambroWebView(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAndroidExamLockBridgeAvailable()) return true;
  const win = window as ExamProtectorWindow;
  if (win.AndroidBridge || win.AndroidCBT || win.Android || win.android) {
    return true;
  }
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua) && (/;\s*wv\)/i.test(ua) || /Exambro|ABSM/i.test(ua))) {
      return true;
    }
  }
  return false;
}

/**
 * Mengembalikan true jika berjalan di perangkat Android atau WebView APK Exambro.
 */
export function isAndroidDeviceOrExambro(): boolean {
  if (isAndroidExambroWebView()) return true;
  if (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '')) {
    return true;
  }
  return false;
}

/**
 * Memeriksa apakah dialog PIN Keluar APK Android sedang terbuka / aktif.
 */
export function isAndroidExitDialogCurrentlyOpen(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as ExamProtectorWindow;
  if (win.__ABSM_EXIT_DIALOG_OPEN__ === true || win.__SYAHILL_EXIT_DIALOG_ACTIVE__ === true) {
    return true;
  }
  try {
    if (win.AndroidExamLock?.isExitDialogOpen?.() === true) return true;
    if (win.AndroidExamLock?.isExitDialogShowing?.() === true) return true;
    if (win.AndroidExamLock?.isPromptingExitPin?.() === true) return true;
    if (win.AndroidBridge?.isExitDialogOpen?.() === true) return true;
    if (win.AndroidCBT?.isExitDialogOpen?.() === true) return true;
  } catch {
    // Ignore optional native bridge method errors
  }
  return false;
}

/**
 * Mendaftarkan listener & global callback agar APK Android native dapat memberi tahu WebView
 * saat dialog PIN Keluar dibuka/ditutup sehingga anti-kecurangan tidak mencatat pelanggaran palsu.
 */
export function installAndroidExitDialogBridgeListeners(
  onDialogStateChange: (open: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as ExamProtectorWindow;

  const applyState = (open: boolean) => {
    const flag = Boolean(open);
    win.__ABSM_EXIT_DIALOG_OPEN__ = flag;
    win.__SYAHILL_EXIT_DIALOG_ACTIVE__ = flag;
    onDialogStateChange(flag);
  };

  const prevSetOpen = win.setAndroidExitDialogOpen;
  const prevOnState = win.onAndroidExitDialogState;
  const prevPause = win.pauseExamAntiCheat;

  win.setAndroidExitDialogOpen = applyState;
  win.onAndroidExitDialogState = applyState;
  win.pauseExamAntiCheat = applyState;

  const handleOpenEvt = () => applyState(true);
  const handleCloseEvt = () => applyState(false);
  const handleStateEvt = (e: Event) => {
    const detail = (e as CustomEvent<{ open?: boolean; active?: boolean; paused?: boolean }>).detail;
    const flag = Boolean(detail?.open ?? detail?.active ?? detail?.paused);
    applyState(flag);
  };

  window.addEventListener('absm-exit-dialog-open', handleOpenEvt);
  window.addEventListener('absm-exit-dialog-close', handleCloseEvt);
  window.addEventListener('absm-exit-dialog-state', handleStateEvt);
  window.addEventListener('android-exit-dialog-open', handleOpenEvt);
  window.addEventListener('android-exit-dialog-close', handleCloseEvt);

  return () => {
    win.setAndroidExitDialogOpen = prevSetOpen;
    win.onAndroidExitDialogState = prevOnState;
    win.pauseExamAntiCheat = prevPause;
    window.removeEventListener('absm-exit-dialog-open', handleOpenEvt);
    window.removeEventListener('absm-exit-dialog-close', handleCloseEvt);
    window.removeEventListener('absm-exit-dialog-state', handleStateEvt);
    window.removeEventListener('android-exit-dialog-open', handleOpenEvt);
    window.removeEventListener('android-exit-dialog-close', handleCloseEvt);
  };
}

/**
 * Mengonversi ISO string / date string ke format input `datetime-local` (YYYY-MM-DDTHH:mm).
 */
export function toDateTimeLocalInput(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Mengonversi nilai input `datetime-local` menjadi ISO string (atau undefined jika kosong).
 */
export function fromDateTimeLocalInput(localVal?: string | null): string | undefined {
  if (!localVal || !localVal.trim()) return undefined;
  const d = new Date(localVal);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}

export interface ExamScheduleStatus {
  state: 'open' | 'upcoming' | 'expired';
  label: string;
}

export function getExamScheduleStatus(exam: Pick<Exam, 'startDate' | 'endDate'>): ExamScheduleStatus {
  const now = Date.now();
  if (exam.startDate) {
    const startTs = Date.parse(exam.startDate);
    if (Number.isFinite(startTs) && now < startTs) {
      return { state: 'upcoming', label: 'Belum Dibuka' };
    }
  }
  if (exam.endDate) {
    const endTs = Date.parse(exam.endDate);
    if (Number.isFinite(endTs) && now > endTs) {
      return { state: 'expired', label: 'Jadwal Berakhir' };
    }
  }
  return { state: 'open', label: 'Sedang Dibuka' };
}

export interface ParsedExamQrPayload {
  examId?: string;
  token?: string;
  entryPin?: string;
}

export function buildExamQrPayload(
  exam: Pick<Exam, 'id' | 'token'> & { entryPin?: string },
  mode: 'token' | 'link' = 'token',
  overrideEntryPin?: string
): string {
  const cleanToken = normalizeExamToken(exam.token);
  const cleanEntryPin = sanitizeSecurityPin(
    overrideEntryPin ?? exam.entryPin,
    DEFAULT_ENTRY_PIN
  );

  if (mode === 'link' && typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('simulasi', exam.id);
    url.searchParams.set('token', cleanToken);
    url.searchParams.set('entryPin', cleanEntryPin);
    return url.toString();
  }

  return JSON.stringify({
    examId: exam.id,
    token: cleanToken,
    entryPin: cleanEntryPin,
  });
}

/**
 * Mem-parsing hasil pemindaian QR Code ujian dari format JSON terstruktur
 * (`{"examId":"...","token":"93SN48","entryPin":"1234"}`), URL, delimiter, atau token 6 karakter polos.
 */
export function parseScannedExamQrPayload(raw: string): ParsedExamQrPayload | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;

  const cleanTok = (v: unknown): string | undefined => {
    const s = String(v ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    return s.length > 0 ? s : undefined;
  };
  const cleanPin = (v: unknown): string | undefined => {
    const s = String(v ?? '').trim();
    return s.length > 0 ? s : undefined;
  };

  // 1. JSON format: {"examId":"...","token":"93SN48","entryPin":"1234"}
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const token = cleanTok(parsed.token ?? parsed.examToken ?? parsed.exam_token);
        const entryPin = cleanPin(
          parsed.entryPin ?? parsed.entry_pin ?? parsed.pinMasuk ?? parsed.pin_masuk ?? parsed.pin
        );
        const examId = cleanPin(parsed.examId ?? parsed.exam_id ?? parsed.id);
        if (token || entryPin) {
          return { examId, token, entryPin };
        }
      }
    } catch {
      // Fall through to other formats
    }
  }

  // 2. URL format: https://.../?simulasi=...&token=...&entryPin=...
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const token = cleanTok(url.searchParams.get('token'));
      const entryPin = cleanPin(
        url.searchParams.get('entryPin') ??
          url.searchParams.get('entry_pin') ??
          url.searchParams.get('pin')
      );
      const examId = cleanPin(
        url.searchParams.get('examId') ?? url.searchParams.get('simulasi')
      );
      if (token || entryPin) {
        return { examId, token, entryPin };
      }
    } catch {
      // Fall through
    }
  }

  // 3. Delimited format: TOKEN|PIN or TOKEN:PIN
  if (text.includes('|') || text.includes(':')) {
    const parts = text.split(/[|:]/).map((p) => p.trim());
    if (parts.length >= 2) {
      const token = cleanTok(parts[0]);
      const entryPin = cleanPin(parts[1]);
      if (token && entryPin) {
        return { token, entryPin };
      }
    }
  }

  // 4. Plain 6-character token fallback
  const plainToken = cleanTok(text);
  if (plainToken && plainToken.length === 6) {
    return { token: plainToken };
  }

  return null;
}
