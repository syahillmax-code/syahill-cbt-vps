import type { CbtDatabase, SchoolClass, Student } from '../types';

export const DEFAULT_STUDENT_PASSWORD = '1234';

export interface SeedStudentEntry {
  nisn: string;
  name: string;
  className: string;
  username: string;
  password: string;
  status: 'active';
}

export function normalizeStudentName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function normalizeNisn(nisn: string): string {
  return nisn.trim();
}

/**
 * Extracts the first word of a student's full name, lowercase, alphanumeric only.
 * Example: "Afiqa Ananda Khairina" -> "afiqa"
 * Example: "R.A Olivia Adelia Sakina" -> "ra"
 */
export function extractFirstNameBase(fullName: string): string {
  const tokens = fullName
    .trim()
    .split(/\s+/)
    .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  return tokens[0] || 'siswa';
}

/**
 * Generates a unique lowercase first-name username against a set of already taken usernames.
 * If the base first name is taken, appends a numeric suffix starting at 2 (e.g., "afiqa2", "afiqa3").
 */
export function generateUniqueFirstNameUsername(
  fullName: string,
  takenUsernames: Iterable<string>
): string {
  const used = new Set<string>();
  for (const u of takenUsernames) {
    const clean = String(u ?? '').trim().toLowerCase();
    if (clean) used.add(clean);
  }
  const base = extractFirstNameBase(fullName);
  if (!used.has(base)) {
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}${suffix}`)) {
    suffix += 1;
  }
  return `${base}${suffix}`;
}

export const KELAS_7_CLASS_SEED: Omit<SchoolClass, 'id'> = {
  name: 'Kelas 7',
  grade: 'Kelas 7',
  homeroomTeacher: 'Wali Kelas 7',
  academicYear: '2026/2027',
};

export const KELAS_8_CLASS_SEED: Omit<SchoolClass, 'id'> = {
  name: 'Kelas 8',
  grade: 'Kelas 8',
  homeroomTeacher: 'Wali Kelas 8',
  academicYear: '2026/2027',
};

export const KELAS_9_CLASS_SEED: Omit<SchoolClass, 'id'> = {
  name: 'Kelas 9',
  grade: 'Kelas 9',
  homeroomTeacher: 'Wali Kelas 9',
  academicYear: '2026/2027',
};

interface RawSeedStudent {
  nisn: string;
  name: string;
  className: string;
}

const RAW_KELAS_7_STUDENTS: RawSeedStudent[] = [
  { nisn: '0334', name: 'Afiqa Ananda Khairina', className: 'Kelas 7' },
  { nisn: '0335', name: 'Afiqa Avariella Anggari', className: 'Kelas 7' },
  { nisn: '0336', name: 'Azka Safiya Kusuma', className: 'Kelas 7' },
  { nisn: '0337', name: 'Faezia Maritza Elvaretta Karisma', className: 'Kelas 7' },
  { nisn: '0338', name: 'Ghibtia Tara Azahra Rusli', className: 'Kelas 7' },
  { nisn: '0339', name: 'Ghaziya Alya Hafiza', className: 'Kelas 7' },
  { nisn: '0340', name: 'Haya Zhafeera Zahy', className: 'Kelas 7' },
  { nisn: '0341', name: 'Kayla Khanza Saputri', className: 'Kelas 7' },
  { nisn: '0342', name: 'Khansa Almira Aftani', className: 'Kelas 7' },
  { nisn: '0343', name: 'Khayla Nabil Syandana', className: 'Kelas 7' },
  { nisn: '0344', name: 'Nida Ilma Hamidah', className: 'Kelas 7' },
  { nisn: '0345', name: 'Qonita Qotrunnada Salsabila Ramadhani', className: 'Kelas 7' },
  { nisn: '0346', name: 'Quinnafisa Ayla Zhafira', className: 'Kelas 7' },
  { nisn: '0347', name: 'Raisyah Alifah Attaya', className: 'Kelas 7' },
  { nisn: '0348', name: 'Rizqina Khalila Rahman', className: 'Kelas 7' },
  { nisn: '0349', name: 'Zerrin Azkadina Andriono', className: 'Kelas 7' },
];

const RAW_KELAS_8_STUDENTS: RawSeedStudent[] = [
  { nisn: '0311', name: 'Adibah Azzahra', className: 'Kelas 8' },
  { nisn: '0313', name: 'Afnan Faizah Roikhanatus Sholihah', className: 'Kelas 8' },
  { nisn: '0314', name: 'Aisyah Khansa Hasanah', className: 'Kelas 8' },
  { nisn: '0315', name: 'Ajeng Shofiyah Az Zahra', className: 'Kelas 8' },
  { nisn: '0316', name: 'Almira Tsuroya Cita Kusuma', className: 'Kelas 8' },
  { nisn: '0317', name: 'Anaya Naeswari Pamungkas', className: 'Kelas 8' },
  { nisn: '0318', name: 'Aqilla Khairiyah Lubis', className: 'Kelas 8' },
  { nisn: '0319', name: 'Asiyah', className: 'Kelas 8' },
  { nisn: '0320', name: 'Dzakiyyah Shakila Asma', className: 'Kelas 8' },
  { nisn: '0321', name: 'Ezzah Bintang Amalia Taufik', className: 'Kelas 8' },
  { nisn: '0322', name: 'Faiza Alya Zayanna', className: 'Kelas 8' },
  { nisn: '0323', name: 'Iftinah Shabiyyah Alzena', className: 'Kelas 8' },
  { nisn: '0324', name: 'Khansa Malika Sakina', className: 'Kelas 8' },
  { nisn: '0325', name: 'Kirana Areta Mashitah', className: 'Kelas 8' },
  { nisn: '0326', name: 'Layyinatus Syifa', className: 'Kelas 8' },
  { nisn: '0327', name: "Naylah An'umillah", className: 'Kelas 8' },
  { nisn: '0328', name: 'Nayra Ahya Fitri Ramadhani', className: 'Kelas 8' },
  { nisn: '0329', name: 'Sarah Mustika Arum', className: 'Kelas 8' },
  { nisn: '0330', name: 'Sauqi Filia Wikoko', className: 'Kelas 8' },
  { nisn: '0331', name: 'Syalia Maliyana Muttaqin', className: 'Kelas 8' },
  { nisn: '0332', name: 'Vienca Alifiandrie Maritza', className: 'Kelas 8' },
  { nisn: '0333', name: 'Zaenab Ramadani', className: 'Kelas 8' },
];

const RAW_KELAS_9_STUDENTS: RawSeedStudent[] = [
  { nisn: '0288', name: 'Aisha Tsania Chairuzzukhruf A.', className: 'Kelas 9' },
  { nisn: '0289', name: 'Aisyah Zahra', className: 'Kelas 9' },
  { nisn: '0290', name: 'Almira Sabrina', className: 'Kelas 9' },
  { nisn: '0291', name: 'Anandhita Gita Novitasari', className: 'Kelas 9' },
  { nisn: '0292', name: 'Annora Azma Fakhira', className: 'Kelas 9' },
  { nisn: '0293', name: 'Aurelia Nadhir Maharani', className: 'Kelas 9' },
  { nisn: '0294', name: 'Ayra Kikania Aluna', className: 'Kelas 9' },
  { nisn: '0295', name: 'Dewi Ayu Paraswati', className: 'Kelas 9' },
  { nisn: '0296', name: 'Enjelyna Agisti Ramadhani', className: 'Kelas 9' },
  { nisn: '0297', name: 'Farisa Avisania', className: 'Kelas 9' },
  { nisn: '0298', name: 'Gusti Navara Jingga', className: 'Kelas 9' },
  { nisn: '0310', name: 'Hyangreksa Heryuningtyas', className: 'Kelas 9' },
  { nisn: '0299', name: 'Janeeta Rheva Akbartha', className: 'Kelas 9' },
  { nisn: '0300', name: 'Maharani Khanza Alcallysta', className: 'Kelas 9' },
  { nisn: '0301', name: 'Naza Mirrah Madaniyah', className: 'Kelas 9' },
  { nisn: '0302', name: 'Qonita Nurrahma', className: 'Kelas 9' },
  { nisn: '0303', name: 'R.A Olivia Adelia Sakina', className: 'Kelas 9' },
  { nisn: '0309', name: 'Raihana Yasmin Aulia', className: 'Kelas 9' },
  { nisn: '0304', name: 'Rekha Callysta Sasongko', className: 'Kelas 9' },
  { nisn: '0305', name: 'Saniyahtuz Zahrah Islamiyah Hamas', className: 'Kelas 9' },
  { nisn: '0306', name: "Syaqiela Apma Septriannisa'", className: 'Kelas 9' },
  { nisn: '0307', name: 'Tabina Hanania', className: 'Kelas 9' },
  { nisn: '0308', name: 'Tahnina', className: 'Kelas 9' },
];

function buildCanonicalSeedEntries(): SeedStudentEntry[] {
  const allRaw = [
    ...RAW_KELAS_7_STUDENTS,
    ...RAW_KELAS_8_STUDENTS,
    ...RAW_KELAS_9_STUDENTS,
  ];
  const taken = new Set<string>();
  return allRaw.map((item) => {
    const username = generateUniqueFirstNameUsername(item.name, taken);
    taken.add(username);
    return {
      nisn: item.nisn,
      name: item.name,
      className: item.className,
      username,
      password: DEFAULT_STUDENT_PASSWORD,
      status: 'active',
    };
  });
}

export const ALL_SCHOOL_STUDENTS_SEED: SeedStudentEntry[] = buildCanonicalSeedEntries();

export const KELAS_7_STUDENTS_SEED: SeedStudentEntry[] = ALL_SCHOOL_STUDENTS_SEED.filter(
  (s) => s.className === 'Kelas 7'
);
export const KELAS_8_STUDENTS_SEED: SeedStudentEntry[] = ALL_SCHOOL_STUDENTS_SEED.filter(
  (s) => s.className === 'Kelas 8'
);
export const KELAS_9_STUDENTS_SEED: SeedStudentEntry[] = ALL_SCHOOL_STUDENTS_SEED.filter(
  (s) => s.className === 'Kelas 9'
);

const SEED_ORDER_BY_NISN = new Map<string, number>(
  ALL_SCHOOL_STUDENTS_SEED.map((s, idx) => [normalizeNisn(s.nisn), idx])
);

const SEED_ORDER_BY_NAME = new Map<string, number>(
  ALL_SCHOOL_STUDENTS_SEED.map((s, idx) => [normalizeStudentName(s.name), idx])
);

function getCanonicalOrderRank(student: Pick<Student, 'nisn' | 'name'>): number {
  const byNisn = SEED_ORDER_BY_NISN.get(normalizeNisn(student.nisn));
  if (byNisn !== undefined) return byNisn;
  const byName = SEED_ORDER_BY_NAME.get(normalizeStudentName(student.name));
  if (byName !== undefined) return byName;
  return Number.MAX_SAFE_INTEGER;
}

/**
 * Deterministically assigns unique first-name usernames to any list of students.
 * Preserves explicit non-empty custom usernames passed via `explicitUsernames` (e.g. from DB column or admin override).
 * Ordering is deterministic across devices so duplicate first names always get consistent suffixes (e.g. afiqa, afiqa2).
 */
export function assignUniqueStudentUsernames<
  T extends Pick<Student, 'id' | 'nisn' | 'name' | 'username'>
>(
  students: T[],
  options?: {
    /** Map of student.id (or nisn) -> explicitly saved custom username that should be preserved */
    explicitUsernames?: Map<string, string>;
    /** If true, ignores student.username and regenerates from first name unless in explicitUsernames */
    regenerateAll?: boolean;
  }
): T[] {
  const explicitMap = options?.explicitUsernames ?? new Map<string, string>();
  const regenerateAll = Boolean(options?.regenerateAll);

  // Build deterministic processing order (seed students first in canonical order, then others by NISN -> name -> id)
  const indexed = students.map((stu, originalIndex) => ({ stu, originalIndex }));
  indexed.sort((a, b) => {
    const rankA = getCanonicalOrderRank(a.stu);
    const rankB = getCanonicalOrderRank(b.stu);
    if (rankA !== rankB) return rankA - rankB;
    const nisnCmp = normalizeNisn(a.stu.nisn).localeCompare(normalizeNisn(b.stu.nisn));
    if (nisnCmp !== 0) return nisnCmp;
    const nameCmp = normalizeStudentName(a.stu.name).localeCompare(normalizeStudentName(b.stu.name));
    if (nameCmp !== 0) return nameCmp;
    return String(a.stu.id).localeCompare(String(b.stu.id));
  });

  // First reserve all explicit usernames so auto-generated usernames never collide with admin-edited ones
  const taken = new Set<string>();
  const resolvedByIndex = new Map<number, string>();

  for (const { stu, originalIndex } of indexed) {
    const explicit =
      explicitMap.get(stu.id) ??
      explicitMap.get(normalizeNisn(stu.nisn));
    const existingClean = !regenerateAll ? String(stu.username ?? '').trim().toLowerCase() : '';
    const candidate = (explicit ? explicit.trim().toLowerCase() : '') || existingClean;

    if (candidate) {
      let finalUser = candidate;
      if (taken.has(finalUser)) {
        let suffix = 2;
        while (taken.has(`${candidate}${suffix}`)) suffix += 1;
        finalUser = `${candidate}${suffix}`;
      }
      taken.add(finalUser);
      resolvedByIndex.set(originalIndex, finalUser);
    }
  }

  for (const { stu, originalIndex } of indexed) {
    if (resolvedByIndex.has(originalIndex)) continue;
    const generated = generateUniqueFirstNameUsername(stu.name, taken);
    taken.add(generated);
    resolvedByIndex.set(originalIndex, generated);
  }

  return students.map((stu, idx) => {
    const nextUsername = resolvedByIndex.get(idx) ?? stu.username;
    return nextUsername === stu.username ? stu : { ...stu, username: nextUsername };
  });
}

export function isDuplicateStudentRecord(
  existing: Array<Pick<Student, 'nisn' | 'name'>>,
  candidate: Pick<Student, 'nisn' | 'name'>
): boolean {
  const targetNisn = normalizeNisn(candidate.nisn);
  const targetName = normalizeStudentName(candidate.name);
  return existing.some(
    (s) =>
      (targetNisn !== '' && normalizeNisn(s.nisn) === targetNisn) ||
      (targetName !== '' && normalizeStudentName(s.name) === targetName)
  );
}

/**
 * Checks whether a student's username still uses a legacy format (NISN-only, dotted seed,
 * "siswa", or old concatenated name+index) that should be migrated to first-name format.
 */
function isLegacyStudentUsername(stu: Pick<Student, 'id' | 'nisn' | 'name' | 'username'>): boolean {
  const u = String(stu.username ?? '').trim().toLowerCase();
  if (!u) return true;
  if (u === normalizeNisn(stu.nisn).toLowerCase()) return true;
  if (u === 'siswa') return true;
  if (u.includes('.')) return true;
  // Legacy demo server.ts pattern: name.toLowerCase().replace(/[^a-z]/g,'').slice(0,10) + (idx+1)
  const legacyConcatPrefix = stu.name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10);
  if (
    stu.id.startsWith('stu-') &&
    legacyConcatPrefix.length > 0 &&
    u.startsWith(legacyConcatPrefix) &&
    /^\d+$/.test(u.slice(legacyConcatPrefix.length))
  ) {
    return true;
  }
  return false;
}

function ensureClassAndStudentsInLocalDb(
  db: CbtDatabase,
  classSeed: Omit<SchoolClass, 'id'>,
  classIdFallback: string,
  studentIdPrefix: string,
  entries: SeedStudentEntry[]
): { changed: boolean; addedStudents: number } {
  let changed = false;
  let targetClass = db.classes.find(
    (c) => c.name.trim().toLowerCase() === classSeed.name.toLowerCase()
  );

  if (!targetClass) {
    targetClass = {
      id: classIdFallback,
      ...classSeed,
      academicYear: db.settings?.academicYear || classSeed.academicYear,
    };
    db.classes = [...db.classes, targetClass];
    changed = true;
  }

  const toAdd: Student[] = [];
  for (const entry of entries) {
    if (isDuplicateStudentRecord(db.students, entry) || isDuplicateStudentRecord(toAdd, entry)) {
      continue;
    }
    toAdd.push({
      id: `${studentIdPrefix}-${entry.nisn}`,
      nisn: entry.nisn,
      name: entry.name,
      classId: targetClass.id,
      className: targetClass.name,
      username: entry.username,
      password: entry.password,
      status: entry.status,
    });
  }

  if (toAdd.length > 0) {
    db.students = [...toAdd, ...db.students];
    changed = true;
  }

  return { changed, addedStudents: toAdd.length };
}

export function ensureKelas7SeedInLocalDb(db: CbtDatabase): { changed: boolean; addedStudents: number } {
  return ensureClassAndStudentsInLocalDb(
    db,
    KELAS_7_CLASS_SEED,
    'cls-kelas-7',
    'stu-k7',
    KELAS_7_STUDENTS_SEED
  );
}

export function ensureKelas8SeedInLocalDb(db: CbtDatabase): { changed: boolean; addedStudents: number } {
  return ensureClassAndStudentsInLocalDb(
    db,
    KELAS_8_CLASS_SEED,
    'cls-kelas-8',
    'stu-k8',
    KELAS_8_STUDENTS_SEED
  );
}

export function ensureKelas9SeedInLocalDb(db: CbtDatabase): { changed: boolean; addedStudents: number } {
  return ensureClassAndStudentsInLocalDb(
    db,
    KELAS_9_CLASS_SEED,
    'cls-kelas-9',
    'stu-k9',
    KELAS_9_STUDENTS_SEED
  );
}

export function ensureSchoolStudentsSeedInLocalDb(db: CbtDatabase): {
  changed: boolean;
  addedStudents: number;
} {
  const r7 = ensureKelas7SeedInLocalDb(db);
  const r8 = ensureKelas8SeedInLocalDb(db);
  const r9 = ensureKelas9SeedInLocalDb(db);
  let changed = r7.changed || r8.changed || r9.changed;

  // Migrate legacy default passwords ('siswa123' / '123456') -> '1234'
  // and legacy usernames (NISN, dotted, 'siswa', legacy demo format) -> unique first-name usernames
  const explicitUsernames = new Map<string, string>();
  let needsUsernameMigration = false;

  const updatedPasswords = db.students.map((stu) => {
    let nextStu = stu;
    if (stu.password === 'siswa123' || stu.password === '123456' || !stu.password.trim()) {
      nextStu = { ...nextStu, password: DEFAULT_STUDENT_PASSWORD };
      changed = true;
    }
    if (isLegacyStudentUsername(stu)) {
      needsUsernameMigration = true;
    } else if (stu.username.trim()) {
      explicitUsernames.set(stu.id, stu.username.trim().toLowerCase());
    }
    return nextStu;
  });

  if (needsUsernameMigration) {
    const migrated = assignUniqueStudentUsernames(updatedPasswords, {
      explicitUsernames,
      regenerateAll: true,
    });
    for (let i = 0; i < migrated.length; i++) {
      if (migrated[i].username !== updatedPasswords[i].username) {
        changed = true;
      }
    }
    db.students = migrated;
  } else {
    db.students = updatedPasswords;
  }

  return {
    changed,
    addedStudents: r7.addedStudents + r8.addedStudents + r9.addedStudents,
  };
}
