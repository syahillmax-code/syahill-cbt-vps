import { isSuperAdminTeacher } from '../data/teachersSeed';
import type { AuthSession, Exam, Question, SchoolSettings, Teacher } from '../types';

export const AI_ACCESS_DENIED_MESSAGE =
  'Fitur Premium Khusus Administrator — Hubungi Super Admin untuk mengakses Generator Soal AI.';

export function isPremiumSessionOrSettings(
  session?: AuthSession | null,
  settings?: SchoolSettings | null
): boolean {
  if (session?.isPremium === true || session?.subscriptionPlan === 'premium') {
    return true;
  }
  if (
    session?.student?.isPremium === true ||
    session?.student?.subscriptionPlan === 'premium'
  ) {
    return true;
  }
  if (
    session &&
    (session.role as string) !== 'student' &&
    (settings?.isPremium === true || settings?.subscriptionPlan === 'premium')
  ) {
    return true;
  }
  return false;
}

export const AI_CAMERA_ACCESS_DENIED_MESSAGE =
  'Akses ditolak: Fitur Proctoring AI dan pantauan wajah siswa hanya tersedia untuk akun Pengawas (Super Admin & Guru). Siswa dan Simulasi Portal Siswa tidak diperbolehkan mengakses halaman ini.';

export function isSuperAdminSession(session?: AuthSession | null): boolean {
  if (!session || session.role !== 'admin') return false;
  if (session.accountType === 'teacher' || session.accountType === 'student') {
    return false;
  }
  return Boolean(
    typeof session.subtitle === 'string' &&
      session.subtitle.trim().toLowerCase().includes('super admin')
  );
}

export function isAdminAccountSession(
  session?: AuthSession | null,
  isStudentPreview = false
): boolean {
  if (!session || isStudentPreview) return false;
  if (session.role !== 'admin') return false;
  if (session.accountType === 'teacher' || session.accountType === 'student') {
    return false;
  }
  if (isSuperAdminSession(session)) {
    return true;
  }
  if (
    !session.accountType &&
    typeof session.subtitle === 'string' &&
    session.subtitle.trim().toLowerCase().startsWith('guru')
  ) {
    return false;
  }
  return true;
}

export function hasSuperAdminPrivileges(
  session?: AuthSession | null,
  teachers?: Teacher[] | null
): boolean {
  if (!session || session.role !== 'admin') return false;
  if (session.accountType === 'student') return false;
  if (isSuperAdminSession(session)) return true;

  const matchedTeacher = resolveSessionTeacher(session, teachers);
  if (matchedTeacher) {
    return isSuperAdminTeacher(matchedTeacher);
  }

  if (session.accountType === 'teacher') {
    return false;
  }
  if (
    !session.accountType &&
    typeof session.subtitle === 'string' &&
    session.subtitle.trim().toLowerCase().startsWith('guru')
  ) {
    return false;
  }
  return true;
}

export function canUseAiQuestionGenerator(
  session?: AuthSession | null,
  _settings?: SchoolSettings | null,
  teachers?: Teacher[] | null
): boolean {
  return hasSuperAdminPrivileges(session, teachers);
}

export function canUseAiCameraProctoring(
  session?: AuthSession | null,
  _settings?: SchoolSettings | null,
  isStudentPreview = false
): boolean {
  if (!session || isStudentPreview) return false;
  if (session.role !== 'admin') return false;
  if (session.accountType === 'student') return false;
  return true;
}

export function resolveSessionTeacher(
  session?: AuthSession | null,
  teachers?: Teacher[] | null
): Teacher | undefined {
  if (!session || session.role !== 'admin' || !Array.isArray(teachers) || teachers.length === 0) {
    return undefined;
  }
  if (session.teacherId) {
    const byId = teachers.find((t) => t.id === session.teacherId);
    if (byId) return byId;
  }
  const sUser = session.username?.trim().toLowerCase();
  if (sUser) {
    const byUsername = teachers.find((t) => t.username.trim().toLowerCase() === sUser);
    if (byUsername) return byUsername;
  }
  const sName = session.name?.trim().toLowerCase();
  if (sName) {
    const byName = teachers.find(
      (t) =>
        t.name.trim().toLowerCase() === sName ||
        (t.email.trim() !== '' && t.email.trim().toLowerCase() === sName)
    );
    if (byName) return byName;
  }
  return undefined;
}

function normalizeOwnerValue(raw?: string | null): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function matchesCurrentTeacherIdentity(
  creatorTeacherId: string | undefined,
  creatorName: string | undefined,
  session?: AuthSession | null,
  matchedTeacher?: Teacher | null
): boolean {
  const teacherIds = new Set<string>(
    [matchedTeacher?.id, session?.teacherId]
      .map((v) => String(v ?? '').trim())
      .filter(Boolean)
  );
  const cleanCreatorId = String(creatorTeacherId ?? '').trim();
  if (cleanCreatorId) {
    return teacherIds.has(cleanCreatorId);
  }

  const cleanCreatorName = normalizeOwnerValue(creatorName);
  if (!cleanCreatorName) return false;

  const ownerNames = new Set<string>(
    [
      matchedTeacher?.name,
      matchedTeacher?.username,
      matchedTeacher?.email,
      session?.name,
      session?.username,
    ]
      .map((v) => normalizeOwnerValue(v))
      .filter(Boolean)
  );
  return ownerNames.has(cleanCreatorName);
}

/**
 * Menentukan apakah pengguna saat ini berhak mengelola/mengedit/menghapus ujian.
 * - Super Admin selalu memiliki akses penuh ke seluruh ujian.
 * - Guru biasa hanya dapat mengelola ujian yang dibuat oleh akunnya sendiri.
 */
export function canManageExam(
  exam?: Pick<Exam, 'createdByTeacherId' | 'createdByName'> | null,
  session?: AuthSession | null,
  teachers?: Teacher[] | null
): boolean {
  if (!exam || !session || session.role !== 'admin') return false;
  if (hasSuperAdminPrivileges(session, teachers)) return true;

  const matchedTeacher = resolveSessionTeacher(session, teachers);
  return matchesCurrentTeacherIdentity(
    exam.createdByTeacherId,
    exam.createdByName,
    session,
    matchedTeacher
  );
}

/**
 * Menentukan apakah pengguna saat ini berhak mengedit/mengubah mapel/menghapus soal.
 * - Super Admin selalu memiliki akses penuh ke seluruh soal.
 * - Guru biasa hanya dapat mengedit/menghapus soal buatannya sendiri (atau soal yang
 *   secara eksklusif terpasang pada ujian miliknya jika metadata pembuat belum tercatat).
 */
export function canManageQuestion(
  question?: Pick<Question, 'id' | 'examId' | 'createdByTeacherId' | 'createdByName'> | null,
  session?: AuthSession | null,
  teachers?: Teacher[] | null,
  exams?: Exam[] | null
): boolean {
  if (!question || !session || session.role !== 'admin') return false;
  if (hasSuperAdminPrivileges(session, teachers)) return true;

  const matchedTeacher = resolveSessionTeacher(session, teachers);
  const hasExplicitCreator = Boolean(
    String(question.createdByTeacherId ?? '').trim() ||
      String(question.createdByName ?? '').trim()
  );
  if (hasExplicitCreator) {
    return matchesCurrentTeacherIdentity(
      question.createdByTeacherId,
      question.createdByName,
      session,
      matchedTeacher
    );
  }

  // Fallback untuk soal lama tanpa metadata pembuat: cek kepemilikan ujian tempat soal berada
  if (Array.isArray(exams) && exams.length > 0) {
    if (question.examId) {
      const parentExam = exams.find((ex) => ex.id === question.examId);
      if (parentExam) {
        return canManageExam(parentExam, session, teachers);
      }
    }
    const referencingExams = exams.filter((ex) => ex.questionIds.includes(question.id));
    if (referencingExams.length > 0) {
      return referencingExams.every((ex) => canManageExam(ex, session, teachers));
    }
  }

  return false;
}

