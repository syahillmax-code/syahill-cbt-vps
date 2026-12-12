import type {
  ActiveProctoringSession,
  AiProctoringSensitivityMode,
  Announcement,
  AuthSession,
  CbtDatabase,
  Exam,
  ExamResult,
  GlobalProctoringRuntimeConfig,
  Question,
  SchoolClass,
  SchoolSettings,
  Student,
  Teacher,
  UserRole,
} from '../types';

async function request<T>(
  url: string,
  options?: RequestInit,
  timeoutMs = 10_000
): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
      ...options,
      ...(controller && !options?.signal ? { signal: controller.signal } : {}),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Terjadi kesalahan saat menghubungi server.');
    }
    return data as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const api = {
  bootstrap: () => request<CbtDatabase>('/api/bootstrap', undefined, 2_000),

  login: (role: UserRole, username: string, password: string) =>
    request<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role, username, password }),
    }),

  createClass: (payload: Omit<SchoolClass, 'id'>) =>
    request<SchoolClass>('/api/classes', { method: 'POST', body: JSON.stringify(payload) }),
  updateClass: (id: string, payload: Partial<SchoolClass>) =>
    request<SchoolClass>(`/api/classes/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteClass: (id: string) =>
    request<{ ok: boolean }>(`/api/classes/${id}`, { method: 'DELETE' }),

  createStudent: (payload: Omit<Student, 'id'>) =>
    request<Student>('/api/students', { method: 'POST', body: JSON.stringify(payload) }),
  bulkImportStudents: (students: Array<Omit<Student, 'id'>>) =>
    request<Student[]>('/api/students/bulk', {
      method: 'POST',
      body: JSON.stringify({ students }),
    }),
  updateStudent: (id: string, payload: Partial<Student>) =>
    request<Student>(`/api/students/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteStudent: (id: string) =>
    request<{ ok: boolean }>(`/api/students/${id}`, { method: 'DELETE' }),

  createTeacher: (payload: Omit<Teacher, 'id' | 'createdAt'>) =>
    request<Teacher>('/api/teachers', { method: 'POST', body: JSON.stringify(payload) }),
  updateTeacher: (id: string, payload: Partial<Teacher>) =>
    request<Teacher>(`/api/teachers/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteTeacher: (id: string) =>
    request<{ ok: boolean }>(`/api/teachers/${id}`, { method: 'DELETE' }),

  createQuestion: (payload: Omit<Question, 'id' | 'createdAt'>) =>
    request<Question>('/api/questions', { method: 'POST', body: JSON.stringify(payload) }),
  bulkImportQuestions: (questions: Array<Omit<Question, 'id' | 'createdAt'>>, examId?: string) =>
    request<Question[]>('/api/questions/bulk', {
      method: 'POST',
      body: JSON.stringify({ questions, examId }),
    }),
  updateQuestion: (id: string, payload: Partial<Question>) =>
    request<Question>(`/api/questions/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteQuestion: (id: string) =>
    request<{ ok: boolean }>(`/api/questions/${id}`, { method: 'DELETE' }),
  bulkDeleteQuestions: (ids: string[]) =>
    request<{ ok: boolean; deletedCount: number }>('/api/questions/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  bulkUpdateQuestionsSubject: (ids: string[], subject: string) =>
    request<{ ok: boolean; updatedCount: number }>('/api/questions/bulk-subject', {
      method: 'POST',
      body: JSON.stringify({ ids, subject }),
    }),
  bulkUpdateQuestionsCategory: (ids: string[], category: string) =>
    request<{ ok: boolean; updatedCount: number }>('/api/questions/bulk-category', {
      method: 'POST',
      body: JSON.stringify({ ids, category }),
    }),

  createExam: (payload: Omit<Exam, 'id' | 'createdAt'>) =>
    request<Exam>('/api/exams', { method: 'POST', body: JSON.stringify(payload) }),
  updateExam: (id: string, payload: Partial<Exam>) =>
    request<Exam>(`/api/exams/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteExam: (id: string) =>
    request<{ ok: boolean }>(`/api/exams/${id}`, { method: 'DELETE' }),

  submitExamResult: (payload: {
    examId: string;
    studentId: string;
    studentName: string;
    studentNisn: string;
    className: string;
    answers: Record<string, unknown>;
    tabSwitches: number;
    violations?: number;
    durationSpentSeconds: number;
  }) =>
    request<ExamResult>('/api/results', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  gradeEssayResult: (
    id: string,
    essayScores: Record<string, number>,
    essayNotes: Record<string, string>
  ) =>
    request<ExamResult>(`/api/results/${id}/grade`, {
      method: 'PUT',
      body: JSON.stringify({ essayScores, essayNotes }),
    }),

  deleteResult: (id: string) =>
    request<{ ok: boolean }>(`/api/results/${id}`, { method: 'DELETE' }),

  createAnnouncement: (payload: Omit<Announcement, 'id' | 'createdAt'>) =>
    request<Announcement>('/api/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAnnouncement: (id: string) =>
    request<{ ok: boolean }>(`/api/announcements/${id}`, { method: 'DELETE' }),

  updateSettings: (payload: Partial<SchoolSettings>) =>
    request<SchoolSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),

  restoreCloudSnapshot: (database: CbtDatabase) =>
    request<CbtDatabase>('/api/cloud/restore', {
      method: 'POST',
      body: JSON.stringify({ database }),
    }),

  resetDemoDatabase: () =>
    request<CbtDatabase>('/api/cloud/restore', {
      method: 'POST',
      body: JSON.stringify({ resetDemo: true }),
    }),

  sendProctoringHeartbeat: (
    payload: Partial<ActiveProctoringSession> & {
      studentId: string;
      studentName: string;
      isAdminPreview?: boolean;
      role?: string;
    }
  ): Promise<
    | {
        ok?: boolean;
        watchedStudentId?: string | null;
        runtimeConfig?: GlobalProctoringRuntimeConfig;
      }
    | undefined
  > =>
    fetch('/api/proctoring/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              ok?: boolean;
              watchedStudentId?: string | null;
              runtimeConfig?: GlobalProctoringRuntimeConfig;
            }>)
          : undefined
      )
      .catch(() => undefined),

  getProctoringRuntimeConfig: () =>
    fetch('/api/proctoring/config')
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              ok?: boolean;
              watchedStudentId?: string | null;
              runtimeConfig?: GlobalProctoringRuntimeConfig;
            }>)
          : undefined
      )
      .catch(() => undefined),

  updateProctoringRuntimeConfig: (payload: {
    masterAiCameraEnabled?: boolean;
    sensitivityMode?: AiProctoringSensitivityMode;
    bathroomPermit?: { studentId: string; granted: boolean; startedAt?: string };
    bathroomPermits?: Record<string, string>;
  }) =>
    fetch('/api/proctoring/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              ok?: boolean;
              watchedStudentId?: string | null;
              runtimeConfig?: GlobalProctoringRuntimeConfig;
            }>)
          : undefined
      )
      .catch(() => undefined),

  setProctoringWatchStudent: (studentId: string | null) =>
    fetch('/api/proctoring/watch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId }),
    })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              ok?: boolean;
              watchedStudentId?: string | null;
              runtimeConfig?: GlobalProctoringRuntimeConfig;
            }>)
          : undefined
      )
      .catch(() => undefined),

  leaveProctoringSession: (payload: { studentId: string; examId?: string }) =>
    fetch('/api/proctoring/leave', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined),

  getActiveProctoringSessions: (session: AuthSession, isStudentPreview = false) =>
    request<{
      sessions: ActiveProctoringSession[];
      runtimeConfig?: GlobalProctoringRuntimeConfig;
    }>('/api/proctoring/sessions', {
      headers: {
        'x-proctoring-role': session.role,
        'x-proctoring-account-type':
          session.accountType ??
          (session.role === 'student'
            ? 'student'
            : session.subtitle?.trim().toLowerCase().startsWith('guru')
              ? 'teacher'
              : 'admin'),
        'x-proctoring-preview': isStudentPreview ? 'true' : 'false',
      },
    }),

  auditQuestionsWithAi: (payload: {
    examTitle?: string;
    subject?: string;
    questions: Question[];
    auth: {
      role?: string;
      accountType?: string;
    };
  }) =>
    request<import('../types').AiQuestionAuditResult>(
      '/api/ai/audit-questions',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      120_000
    ),
};
