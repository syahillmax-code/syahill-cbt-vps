export type UserRole = 'admin' | 'student';

export type QuestionType =
  | 'multiple_choice'
  | 'multiple_select'
  | 'true_false'
  | 'short_answer'
  | 'essay'
  | 'matching'
  | 'ordering'
  | 'cloze_select'
  | 'drag_drop_text'
  | 'numerical'
  | 'description';

export type DifficultyLevel = 'mudah' | 'sedang' | 'sulit';

export type ExamStatus = 'draft' | 'active' | 'closed';

export type ExamCategory =
  | 'ulangan_harian'
  | 'asas'
  | 'pas'
  | 'uas'
  | 'asat'
  | 'remedial_test';

export type RemedialTargetMode = 'all_class' | 'below_kkm';

export type AdminTab =
  | 'dashboard'
  | 'schedule'
  | 'cat_ulangan_harian'
  | 'cat_asas'
  | 'cat_pas'
  | 'cat_uas'
  | 'cat_asat'
  | 'cat_remedial_test'
  | 'classes'
  | 'exams'
  | 'builder'
  | 'ai_generator'
  | 'ai_camera'
  | 'bank'
  | 'blueprints'
  | 'students'
  | 'teachers'
  | 'exam_cards'
  | 'announcements'
  | 'results'
  | 'settings'
  | 'about'
  | 'profile';

export interface SchoolClass {
  id: string;
  name: string;
  grade: string;
  homeroomTeacher: string;
  academicYear: string;
}

export interface Student {
  id: string;
  nisn: string;
  name: string;
  classId: string;
  className: string;
  username: string;
  password: string;
  photoUrl?: string;
  status: 'active' | 'suspended';
  isPremium?: boolean;
  subscriptionPlan?: 'free' | 'premium';
}

export interface Teacher {
  id: string;
  nip: string;
  name: string;
  email: string;
  username: string;
  password: string;
  subject: string;
  classNames: string[];
  photoUrl?: string;
  status: 'active' | 'suspended';
  createdAt: string;
}

export interface MatchingPair {
  left: string;
  right: string;
}

export interface ClozeBlank {
  /** 1-based placeholder index matching [[1]], [[2]], etc. */
  index: number;
  choices: string[];
  correctIndex: number;
}

export interface DragDropTextConfig {
  answers: Array<{ index: number; text: string }>;
  distractors: string[];
}

export interface NumericalConfig {
  answer: number;
  tolerance: number;
  unit?: string;
}

export interface Question {
  id: string;
  subject: string;
  /** Kategori / sub-folder paket soal di dalam mata pelajaran (mis. "ASAS Kelas 7", "Ulangan Harian") */
  category?: string;
  topic: string;
  difficulty: DifficultyLevel;
  type: QuestionType;
  stimulus?: string;
  prompt: string;
  imageUrl?: string;
  options: string[];
  /** Parallel array of base64/URL images for multiple_choice and multiple_select options */
  optionImages?: string[];
  /**
   * For multiple_choice: number (0-based index)
   * For multiple_select: number[] (sorted 0-based indices)
   * For true_false (AKM multi-statement): number[] (0 = Benar, 1 = Salah per statement index)
   * For ordering: number[] ([0, 1, 2, ...] canonical order matching options)
   * For short_answer / essay / numerical: string
   */
  correctAnswer: number | number[] | string;
  matchingPairs?: MatchingPair[];
  clozeBlanks?: ClozeBlank[];
  dragDropItems?: DragDropTextConfig;
  numericalConfig?: NumericalConfig;
  weight: number;
  explanation?: string;
  isRtl?: boolean;
  examId?: string;
  inBank?: boolean;
  createdByTeacherId?: string;
  createdByName?: string;
  createdAt: string;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  /** Kategori jenis ujian (Ulangan Harian, ASAS, PAS, UAS, ASAT, Remedial Test) — opsional, mendukung deteksi otomatis dari judul */
  examCategory?: ExamCategory;
  /** Alias kolom category pada tabel exams Supabase */
  category?: string;
  /** Khusus Remedial Test: target semua siswa di kelas target atau hanya siswa di bawah KKM */
  remedialTargetMode?: RemedialTargetMode;
  /** Khusus Remedial Test: ID ujian referensi untuk mendeteksi siswa yang nilainya di bawah KKM */
  remedialSourceExamId?: string;
  /** Daftar ID siswa khusus yang diizinkan mengikuti ujian (digunakan pada mode Remedial di bawah KKM) */
  allowedStudentIds?: string[];
  /** Identitas guru pembuat ujian untuk hak kelola per guru */
  createdByTeacherId?: string;
  createdByName?: string;
  description: string;
  targetClassIds: string[];
  /** Daftar nama/kode kelas target pada kolom target_classes tabel exams Supabase (misal ["Kelas 7"]) */
  targetClasses?: string[];
  durationMinutes: number;
  kkm: number;
  token: string;
  useToken: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  maxTabSwitches: number;
  /** Maksimal percobaan mengerjakan ujian oleh siswa (default: 1) */
  maxAttempts?: number;
  enableAiProctoring?: boolean;
  showResultToStudent: boolean;
  showExplanation: boolean;
  /** Tampilkan pembahasan & letak kesalahan jawaban setelah ujian selesai (default: true) */
  showReviewAfterSubmit?: boolean;
  startDate?: string;
  endDate?: string;
  /** ABSM Exam Protector: PIN Masuk Ujian (default: 1234) */
  entryPin?: string;
  /** ABSM Exam Protector: PIN Pengawas untuk buka kunci layar saat pelanggaran fokus/kamera */
  proctorPin?: string;
  /** ABSM Exam Protector: PIN Keluar APK Exambro di tablet */
  exitApkPin?: string;
  /** Format tampilan layar pengerjaan ujian siswa: 'standard' (1 kolom klasik) atau 'tka' (2 kolom split-screen Pusmendik) */
  layoutMode?: ExamLayoutMode;
  status: ExamStatus;
  questionIds: string[];
  questions?: Question[];
  createdAt: string;
}

export type ExamLayoutMode = 'standard' | 'tka';

export type AnswerValue =
  | number
  | number[]
  | string
  | Record<string, number>
  | Record<string, string>
  | null;

export type ViolationLogType =
  | 'tab_switch'
  | 'ai_away'
  | 'ai_drowsy'
  | 'fullscreen_exit'
  | 'window_resize'
  | 'other';

export interface ViolationLogEntry {
  type: ViolationLogType;
  description: string;
  timestamp: string;
}

export interface ExamResult {
  id: string;
  examId: string;
  examTitle: string;
  subject: string;
  studentId: string;
  studentName: string;
  studentNisn: string;
  className: string;
  answers: Record<string, AnswerValue>;
  essayScores: Record<string, number>;
  essayNotes?: Record<string, string>;
  score: number;
  correctCount: number;
  totalQuestions: number;
  passed: boolean;
  tabSwitches: number;
  violations?: number;
  violationLogs?: ViolationLogEntry[];
  durationSpentSeconds: number;
  needsManualGrading: boolean;
  submittedAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  targetClass: string; // 'ALL' or classId
  priority: 'info' | 'important' | 'urgent';
  author: string;
  createdAt: string;
}

export interface SchoolSettings {
  schoolName: string;
  appName?: string;
  schoolLogoUrl?: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  defaultKkm: number;
  adminName: string;
  adminNip?: string;
  adminRoleLabel?: string;
  adminAvatarUrl?: string;
  adminUsername: string;
  adminPassword: string;
  cloudSyncEnabled: boolean;
  cloudWorkspaceId: string;
  lastSyncedAt: string;
  isPremium?: boolean;
  subscriptionPlan?: 'free' | 'premium';
  cloudinaryCloudName?: string;
  cloudinaryUploadPreset?: string;
  cloudinaryStudentFolder?: string;
  defaultEntryPin?: string;
  defaultProctorPin?: string;
  defaultExitApkPin?: string;
  customSubjects?: string[];
  questionCategoriesBySubject?: Record<string, string[]>;
  aiCameraMasterEnabled?: boolean;
  aiSensitivityMode?: AiProctoringSensitivityMode;
  bathroomBreakStudents?: string[];
  liveMonitoredStudentId?: string | null;
  examAdminTitle?: string;
  examAdminAcademicYear?: string;
  examAdminSignerTitle?: string;
  examAdminSignerName?: string;
  examAdminSignerNip?: string;
  examAdminSignerSignatureUrl?: string;
  examAdminPrintCity?: string;
}

export interface CbtDatabase {
  classes: SchoolClass[];
  students: Student[];
  teachers: Teacher[];
  questions: Question[];
  exams: Exam[];
  results: ExamResult[];
  announcements: Announcement[];
  settings: SchoolSettings;
}

export interface AuthSession {
  role: UserRole;
  accountType?: 'admin' | 'teacher' | 'student';
  teacherId?: string;
  username?: string;
  name: string;
  subtitle: string;
  avatarUrl?: string;
  isPremium?: boolean;
  subscriptionPlan?: 'free' | 'premium';
  student?: Student;
}

export type ProctoringFaceStatus =
  | 'facing'
  | 'away'
  | 'drowsy'
  | 'no_camera'
  | 'waiting'
  | 'camera_unavailable';

export type AiProctoringSensitivityMode = 'strict' | 'normal' | 'relaxed';

export interface GlobalProctoringRuntimeConfig {
  /** Saklar Master Kamera Deteksi AI Siswa (ON = true default, OFF = false) */
  masterAiCameraEnabled: boolean;
  /** Mode Tingkat Sensitivitas AI: 'strict' (Ketat), 'normal' (Normal - Default), 'relaxed' (Longgar) */
  sensitivityMode: AiProctoringSensitivityMode;
  /** Daftar ID siswa yang sedang Izin Kamar Mandi dari kolom app_settings.bathroom_break_students */
  bathroomBreakStudents?: string[];
  /** Daftar siswa yang sedang mendapatkan Izin Kamar Mandi: map studentId -> ISO timestamp mulai izin */
  bathroomPermits: Record<string, string>;
  /** ID siswa yang sedang dipantau Video Live On-Demand dari kolom app_settings.live_monitored_student_id */
  liveMonitoredStudentId?: string | null;
  updatedAt: string;
}

export interface ActiveProctoringSession {
  sessionId: string;
  studentId: string;
  studentName: string;
  studentNisn: string;
  className: string;
  photoUrl?: string;
  examId?: string;
  examTitle?: string;
  subject?: string;
  activityStatus: 'in_exam' | 'online_portal';
  answeredCount: number;
  totalQuestions: number;
  currentQuestionIndex: number;
  tabSwitches: number;
  violations: number;
  violationLogs?: ViolationLogEntry[];
  durationSpentSeconds: number;
  cameraActive: boolean;
  faceStatus: ProctoringFaceStatus;
  bathroomPermitStartedAt?: string | null;
  snapshotDataUrl?: string;
  snapshotUpdatedAt?: string;
  lastActiveAt: string;
  source?: 'live_server' | 'supabase_cloud';
}

export interface ActiveStaffSession {
  userId: string;
  name: string;
  role: 'Admin' | 'Guru';
  subtitle?: string;
  photoUrl?: string;
  activityLabel: string;
  activeTab?: AdminTab;
  lastSeen: string;
}

export type AiQuestionTypeSelection = Exclude<QuestionType, 'description'> | 'mixed';
export type AiDifficultySelection = DifficultyLevel | 'campuran';

export interface AiGenerateQuestionsInput {
  subject: string;
  gradeLevel: string;
  topicOrStimulus: string;
  count: number;
  questionType: AiQuestionTypeSelection;
  difficulty: AiDifficultySelection;
  defaultWeight?: number;
  includeStimulus?: boolean;
  includeExplanation?: boolean;
}

export type AiAuditStatus = 'ok' | 'warning' | 'error';

export interface AiQuestionAuditItem {
  questionId: string;
  questionNumber: number;
  status: AiAuditStatus;
  summary: string;
  issues: string[];
  recommendation: string;
  suggestedCorrectAnswer?: number | number[] | string;
  suggestedClozeBlanks?: ClozeBlank[];
  suggestedNumericalAnswer?: number;
  suggestedExplanation?: string;
  suggestedKeyLabel?: string;
}

export interface AiQuestionAuditResult {
  items: AiQuestionAuditItem[];
  modelUsed: string;
  auditedCount: number;
  okCount: number;
  issueCount: number;
}

export type BlueprintFileType = 'pdf' | 'docx' | 'image' | 'image_pages' | 'other';

export interface ExamBlueprint {
  id: string;
  subjectName: string;
  title: string;
  classLevel: string;
  examCategory: string;
  fileUrl: string;
  pageUrls?: string[];
  fileType: BlueprintFileType;
  uploadedBy: string;
  createdAt: string;
}

export interface ExamMinuteRecord {
  id: string;
  examTitle: string;
  academicYear: string;
  examDate: string; // YYYY-MM-DD
  dayName: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  roomName: string;
  expectedCount: number;
  presentCount: number;
  absentCount: number;
  absentStudents: string;
  incidentNotes: string;
  proctor1Name: string;
  proctor1Nip: string;
  proctor1Signature: string;
  proctor2Name: string;
  proctor2Nip: string;
  proctor2Signature: string;
  signerTitle: string;
  signerName: string;
  signerNip: string;
  printCity: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  localOnly?: boolean;
}
