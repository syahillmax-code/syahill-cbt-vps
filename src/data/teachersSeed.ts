import type { Teacher } from '../types';

export const DEFAULT_TEACHER_PASSWORD = 'guru123';

export interface SeedTeacherEntry {
  id: string;
  nip: string;
  name: string;
  email: string;
  username: string;
  password: string;
  subject: string;
  classNames: string[];
  status: 'active';
}

export const ABSM_TEACHERS_SEED: SeedTeacherEntry[] = [
  {
    id: '10000000-0000-4000-8000-000000000100',
    nip: '',
    name: 'Sahil Muhammad Anshori, S.Pd., Gr.',
    email: 'sahil@guru.absm.sch.id',
    username: 'sahil',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Super Admin',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000101',
    nip: '',
    name: 'Heny Tri Hastutik, S.Pd., Gr',
    email: 'heny.tri@guru.absm.sch.id',
    username: 'heny.tri',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Guru Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000102',
    nip: '',
    name: 'Siti Wulandari, S. H',
    email: 'siti.wulandari@guru.absm.sch.id',
    username: 'siti.wulandari',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Guru Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000103',
    nip: '',
    name: 'Vina Suviatun, S.Pd., Gr',
    email: 'vina.suviatun@guru.absm.sch.id',
    username: 'vina.suviatun',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Guru Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000104',
    nip: '',
    name: 'Efta Sari, S.Pd., Gr',
    email: 'efta.sari@guru.absm.sch.id',
    username: 'efta.sari',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Guru Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000105',
    nip: '',
    name: 'Dian Ayu Christyarin, S.Pd',
    email: 'dian.ayu@guru.absm.sch.id',
    username: 'dian.ayu',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Guru Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000106',
    nip: '',
    name: 'M. Akmal Ferdy',
    email: 'akmal.ferdy@guru.absm.sch.id',
    username: 'akmal.ferdy',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Guru Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000107',
    nip: '',
    name: 'Anisa Maulinda, S.Pd',
    email: 'anisa.maulinda@guru.absm.sch.id',
    username: 'anisa.maulinda',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Guru Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000108',
    nip: '',
    name: "Fasihatun Nisa'",
    email: 'fasihatun.nisa@guru.absm.sch.id',
    username: 'fasihatun.nisa',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Musyriifah / Pembimbing',
    classNames: [],
    status: 'active',
  },
  {
    id: '10000000-0000-4000-8000-000000000109',
    nip: '',
    name: 'Anisa Delia S',
    email: 'anisa.delia@guru.absm.sch.id',
    username: 'anisa.delia',
    password: DEFAULT_TEACHER_PASSWORD,
    subject: 'Musyriifah / Pembimbing',
    classNames: [],
    status: 'active',
  },
];

function normalizeTeacherText(val?: string | null): string {
  return String(val ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isSuperAdminTeacher(
  teacher?: Pick<Teacher, 'subject' | 'username' | 'email'> | null
): boolean {
  if (!teacher) return false;
  const subj = normalizeTeacherText(teacher.subject);
  if (subj === 'super admin' || subj.includes('super admin')) return true;
  const uname = normalizeTeacherText(teacher.username);
  const email = normalizeTeacherText(teacher.email);
  return uname === 'sahil' && email === 'sahil@guru.absm.sch.id';
}

export function isDuplicateTeacherRecord(
  existingList: Teacher[],
  candidate: Pick<Teacher, 'id' | 'email' | 'username' | 'name'>
): boolean {
  const cId = candidate.id?.trim();
  const cEmail = normalizeTeacherText(candidate.email);
  const cUsername = normalizeTeacherText(candidate.username);
  const cName = normalizeTeacherText(candidate.name);

  return existingList.some((item) => {
    if (cId && item.id === cId) return true;
    if (cEmail && normalizeTeacherText(item.email) === cEmail) return true;
    if (cUsername && normalizeTeacherText(item.username) === cUsername) return true;
    if (cName && normalizeTeacherText(item.name) === cName) return true;
    return false;
  });
}

export function ensureTeachersSeedInList(
  existing: Teacher[],
  nowIso = new Date().toISOString()
): { teachers: Teacher[]; added: Teacher[]; changed: boolean } {
  const result: Teacher[] = [];
  let changed = false;

  for (const item of existing) {
    if (!item || !item.name?.trim()) continue;
    if (isDuplicateTeacherRecord(result, item)) {
      changed = true;
      continue;
    }
    result.push({
      ...item,
      name: item.name.trim(),
      email: item.email?.trim() ?? '',
      username: item.username?.trim().toLowerCase() ?? '',
      password: item.password?.trim() || DEFAULT_TEACHER_PASSWORD,
      subject: item.subject?.trim() ?? '',
      classNames: Array.isArray(item.classNames) ? item.classNames : [],
      status: item.status === 'suspended' ? 'suspended' : 'active',
      createdAt: item.createdAt || nowIso,
    });
  }

  const added: Teacher[] = [];
  for (const seed of ABSM_TEACHERS_SEED) {
    if (!isDuplicateTeacherRecord(result, seed)) {
      const created: Teacher = {
        ...seed,
        createdAt: nowIso,
      };
      result.push(created);
      added.push(created);
      changed = true;
    }
  }

  result.sort((a, b) => {
    const aSuper = isSuperAdminTeacher(a);
    const bSuper = isSuperAdminTeacher(b);
    if (aSuper !== bSuper) return aSuper ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return { teachers: result, added, changed };
}
