import type { AdminTab, Exam, ExamCategory, Teacher } from '../types';

export interface ExamCategoryMeta {
  id: ExamCategory;
  adminTab: AdminTab;
  label: string;
  shortLabel: string;
  description: string;
}

export const EXAM_CATEGORIES: readonly ExamCategoryMeta[] = [
  {
    id: 'ulangan_harian',
    adminTab: 'cat_ulangan_harian',
    label: 'Ulangan Harian',
    shortLabel: 'UH',
    description: 'Evaluasi harian dan kuis per bab atau kompetensi dasar.',
  },
  {
    id: 'asas',
    adminTab: 'cat_asas',
    label: 'ASAS',
    shortLabel: 'ASAS',
    description: 'Asesmen Sumatif Akhir Semester.',
  },
  {
    id: 'pas',
    adminTab: 'cat_pas',
    label: 'PAS',
    shortLabel: 'PAS',
    description: 'Penilaian Akhir Semester.',
  },
  {
    id: 'uas',
    adminTab: 'cat_uas',
    label: 'UAS',
    shortLabel: 'UAS',
    description: 'Ujian Akhir Semester.',
  },
  {
    id: 'asat',
    adminTab: 'cat_asat',
    label: 'ASAT',
    shortLabel: 'ASAT',
    description: 'Asesmen Sumatif Akhir Tahun.',
  },
  {
    id: 'remedial_test',
    adminTab: 'cat_remedial_test',
    label: 'Remedial Test',
    shortLabel: 'Remedial',
    description: 'Ujian perbaikan bagi siswa yang belum mencapai nilai KKM.',
  },
] as const;

const VALID_CATEGORY_SET = new Set<string>(EXAM_CATEGORIES.map((c) => c.id));

export function getExamCategoryFromAdminTab(tab: AdminTab): ExamCategory | null {
  return EXAM_CATEGORIES.find((c) => c.adminTab === tab)?.id ?? null;
}

export function getAdminTabFromExamCategory(category: ExamCategory): AdminTab {
  return EXAM_CATEGORIES.find((c) => c.id === category)?.adminTab ?? 'exams';
}

export function normalizeExamCategory(raw?: unknown): ExamCategory | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_CATEGORY_SET.has(cleaned)) {
    return cleaned as ExamCategory;
  }
  if (cleaned === 'uh' || cleaned === 'ph' || cleaned === 'penilaian_harian') {
    return 'ulangan_harian';
  }
  if (
    cleaned === 'remedial' ||
    cleaned === 'remidi' ||
    cleaned === 'perbaikan' ||
    cleaned === 'ujian_remedial' ||
    cleaned === 'tes_remedial'
  ) {
    return 'remedial_test';
  }
  return undefined;
}

function detectCategoryFromText(rawText: string): ExamCategory | null {
  const text = rawText.trim();
  if (!text) return null;

  if (
    /\bremedial\b/i.test(text) ||
    /\bremidi\b/i.test(text) ||
    /ujian\s+perbaikan/i.test(text) ||
    /tes\s+perbaikan/i.test(text)
  ) {
    return 'remedial_test';
  }
  if (/\basas\b/i.test(text) || /asesmen\s+sumatif\s+akhir\s+semester/i.test(text)) {
    return 'asas';
  }
  if (/\basat\b/i.test(text) || /asesmen\s+sumatif\s+akhir\s+tahun/i.test(text)) {
    return 'asat';
  }
  if (/\bpas\b/i.test(text) || /penilaian\s+akhir\s+semester/i.test(text)) {
    return 'pas';
  }
  if (/\buas\b/i.test(text) || /ujian\s+akhir\s+semester/i.test(text)) {
    return 'uas';
  }
  if (
    /ulangan\s+harian/i.test(text) ||
    /penilaian\s+harian/i.test(text) ||
    /\buh\s*\d*\b/i.test(text) ||
    /\bph\s*\d*\b/i.test(text) ||
    /\bkuis\b/i.test(text) ||
    /\bquiz\b/i.test(text)
  ) {
    return 'ulangan_harian';
  }

  return null;
}

export function detectExamCategory(
  exam: Pick<Exam, 'examCategory' | 'title' | 'description' | 'subject'>
): ExamCategory | null {
  const explicit = normalizeExamCategory(exam.examCategory);
  if (explicit) return explicit;

  const fromTitle = detectCategoryFromText(exam.title ?? '');
  if (fromTitle) return fromTitle;

  const fromDescription = detectCategoryFromText(exam.description ?? '');
  if (fromDescription) return fromDescription;

  return null;
}

export function getExamCategoryLabel(category?: ExamCategory | null): string {
  if (!category) return 'Ujian Umum';
  return EXAM_CATEGORIES.find((c) => c.id === category)?.label ?? 'Ujian Umum';
}

function normalizeSubjectTokens(raw?: string): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(bahasa|bhs|mapel|mata|pelajaran|pendidikan|pend|ilmu)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Menentukan apakah sebuah ujian termasuk cakupan guru yang sedang login.
 * Super Admin / Admin utama selalu melihat seluruh ujian; akun Guru melihat ujian buatannya sendiri
 * atau ujian yang sesuai dengan mata pelajaran yang diampunya.
 */
export function isExamScopedToTeacher(
  exam: Pick<Exam, 'subject' | 'title' | 'createdByTeacherId' | 'createdByName'>,
  teacher?: Teacher | null
): boolean {
  if (!teacher) return true;

  if (exam.createdByTeacherId && exam.createdByTeacherId === teacher.id) {
    return true;
  }

  const teacherNameNorm = teacher.name.trim().toLowerCase();
  if (
    exam.createdByName &&
    teacherNameNorm &&
    exam.createdByName.trim().toLowerCase() === teacherNameNorm
  ) {
    return true;
  }

  const teacherSubjectRaw = migrateLegacySubjectListString(teacher.subject).trim().toLowerCase();
  const examSubjectRaw = migrateLegacySubjectName(exam.subject).trim().toLowerCase();
  const examTitleRaw = (exam.title ?? '').trim().toLowerCase();

  if (!teacherSubjectRaw) return true;
  if (
    examSubjectRaw === teacherSubjectRaw ||
    examSubjectRaw.includes(teacherSubjectRaw) ||
    teacherSubjectRaw.includes(examSubjectRaw)
  ) {
    return examSubjectRaw.length > 0;
  }

  const teacherCore = normalizeSubjectTokens(teacher.subject);
  const examSubjectCore = normalizeSubjectTokens(exam.subject);
  const examTitleCore = normalizeSubjectTokens(exam.title);

  if (teacherCore.length >= 3) {
    if (
      examSubjectCore.includes(teacherCore) ||
      teacherCore.includes(examSubjectCore && examSubjectCore.length >= 3 ? examSubjectCore : '___') ||
      examTitleCore.includes(teacherCore) ||
      examTitleRaw.includes(teacherSubjectRaw)
    ) {
      return true;
    }
  }

  return false;
}

export const LOCAL_CUSTOM_SUBJECTS_KEY = 'syahill_custom_subjects_v1';

export const DEFAULT_SMP_SUBJECTS: readonly string[] = [
  'Al-Islam',
  'Pendidikan Pancasila',
  'Bahasa Indonesia',
  'Matematika',
  'IPA',
  'IPS',
  'Bahasa Inggris',
  'Informatika',
  'PJOK',
  'Seni Budaya',
  'Sirah Nabawiyah',
  'Bahasa Arab',
  'Tahfidz',
] as const;

const LEGACY_SUBJECT_RENAMES: Record<string, string> = {
  'bahasa jawa': 'Sirah Nabawiyah',
  'bhs jawa': 'Sirah Nabawiyah',
  'bhs. jawa': 'Sirah Nabawiyah',
  'al-islam & kemuhammadiyahan (pai)': 'Al-Islam',
  'al-islam dan kemuhammadiyahan (pai)': 'Al-Islam',
  'al-islam & kemuhammadiyahan': 'Al-Islam',
  'al-islam dan kemuhammadiyahan': 'Al-Islam',
  'al islam & kemuhammadiyahan (pai)': 'Al-Islam',
  'al islam dan kemuhammadiyahan (pai)': 'Al-Islam',
  'al islam & kemuhammadiyahan': 'Al-Islam',
  'al islam dan kemuhammadiyahan': 'Al-Islam',
  'al-islam (pai)': 'Al-Islam',
  'al islam (pai)': 'Al-Islam',
  'al islam': 'Al-Islam',
};

export function migrateLegacySubjectName(raw?: string | null): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const mapped = LEGACY_SUBJECT_RENAMES[cleaned.toLowerCase()];
  return mapped ?? cleaned;
}

export function migrateLegacySubjectListString(raw?: string | null): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (!/[,;]/.test(cleaned)) {
    return migrateLegacySubjectName(cleaned);
  }
  const parts = cleaned
    .split(/[,;]+/)
    .map((part) => migrateLegacySubjectName(part))
    .filter(Boolean);
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(part);
    }
  }
  return deduped.join(', ');
}

const IGNORED_NON_SUBJECT_ROLES = new Set([
  '-',
  'admin',
  'administrator',
  'super admin',
  'superadmin',
  'semua mapel',
  'semua mata pelajaran',
  'kepala sekolah',
  'wakil kepala sekolah',
  'wakasek',
  'waka kurikulum',
  'waka kesiswaan',
  'wali kelas',
  'walikelas',
  'guru pembimbing',
  'pembimbing',
  'musyrifah',
  'musyriifah',
  'musyrif',
  'musyriif',
  'musyrifah / pembimbing',
  'musyriifah / pembimbing',
  'musyrifah/pembimbing',
  'musyriifah/pembimbing',
  'operator',
  'staff',
  'staf',
  'tata usaha',
  'tu',
  'bk',
  'guru bk',
  'bimbingan konseling',
  'bimbingan dan konseling',
  'pengawas',
  'pengasuh',
  'guru',
  'guru pengampu',
]);

const NON_SUBJECT_ROLE_PATTERN =
  /\b(pembimbing|musyrif|musyriif|wali\s*kelas|walikelas|kepala\s*sekolah|wakil\s*kepala|wakasek|tata\s*usaha|super\s*admin|superadmin|administrator|operator|pengasuh|bimbingan\s*(?:dan\s*)?konseling)\b/i;

const NON_SUBJECT_EXACT_SHORT_PATTERN = /^(admin|bk|guru\s*bk|tu|staff?|guru|pengawas)$/i;

export function normalizeSubjectKey(raw?: string | null): string {
  return migrateLegacySubjectName(raw).toLowerCase();
}

export function cleanSubjectDisplayName(raw?: string | null): string {
  return migrateLegacySubjectName(raw);
}

export function isNonSubjectRoleLabel(raw?: string | null): boolean {
  const cleaned = cleanSubjectDisplayName(raw);
  const key = normalizeSubjectKey(cleaned);
  if (!key) return true;
  if (IGNORED_NON_SUBJECT_ROLES.has(key)) return true;
  if (NON_SUBJECT_ROLE_PATTERN.test(cleaned)) return true;
  if (NON_SUBJECT_EXACT_SHORT_PATTERN.test(cleaned)) return true;
  return false;
}

const DEFAULT_SMP_SUBJECT_KEYS = new Set(
  DEFAULT_SMP_SUBJECTS.map((sub) => normalizeSubjectKey(sub))
);

export function isDefaultSmpSubject(raw?: string | null): boolean {
  return DEFAULT_SMP_SUBJECT_KEYS.has(normalizeSubjectKey(raw));
}

export function splitTeacherSubjects(raw?: string | null): string[] {
  const cleaned = cleanSubjectDisplayName(raw);
  if (!cleaned || isNonSubjectRoleLabel(cleaned)) return [];
  return cleaned
    .split(/[,;]+/)
    .map((part) => cleanSubjectDisplayName(part))
    .filter((part) => part.length > 0 && !isNonSubjectRoleLabel(part));
}

export function readLocalCustomSubjects(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_CUSTOM_SUBJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const rawStrings = parsed.filter((item): item is string => typeof item === 'string');
    const migrated = collectUniqueSubjects(rawStrings);
    const hadLegacyRename = rawStrings.some(
      (item) =>
        item.trim().toLowerCase() !==
        migrateLegacySubjectName(item).trim().toLowerCase()
    );
    if (hadLegacyRename) {
      try {
        window.localStorage.setItem(LOCAL_CUSTOM_SUBJECTS_KEY, JSON.stringify(migrated));
      } catch {
        // Ignore storage write errors
      }
    }
    return migrated;
  } catch {
    return [];
  }
}

export function saveLocalCustomSubjects(subjects: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned = collectUniqueSubjects(subjects);
    window.localStorage.setItem(LOCAL_CUSTOM_SUBJECTS_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Mengumpulkan daftar nama mata pelajaran unik (case-insensitive & trim spasi)
 * dari berbagai sumber (daftar default SMP, folder manual, ujian, soal, dan data guru)
 * secara rapi tanpa duplikat serta menyaring jabatan non-mata pelajaran.
 */
export function collectUniqueSubjects(sources: Array<string | null | undefined>): string[] {
  const byKey = new Map<string, string>();
  for (const raw of sources) {
    const cleaned = cleanSubjectDisplayName(raw);
    if (!cleaned) continue;
    const key = normalizeSubjectKey(cleaned);
    if (!key || isNonSubjectRoleLabel(cleaned)) continue;
    if (!byKey.has(key)) {
      byKey.set(key, cleaned);
    }
  }
  return Array.from(byKey.values()).sort((a, b) =>
    a.localeCompare(b, 'id-ID', { sensitivity: 'base' })
  );
}

