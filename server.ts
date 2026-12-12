import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { generateQuestionsWithGemini } from './server/aiQuestionGenerator';
import { auditQuestionsWithGemini } from './server/aiQuestionAuditor';
import {
  assignUniqueStudentUsernames,
  DEFAULT_STUDENT_PASSWORD,
  ensureSchoolStudentsSeedInLocalDb,
  generateUniqueFirstNameUsername,
  isDuplicateStudentRecord,
  normalizeNisn,
} from './src/data/kelas7StudentsSeed';
import {
  ABSM_TEACHERS_SEED,
  DEFAULT_TEACHER_PASSWORD,
  ensureTeachersSeedInList,
  isSuperAdminTeacher,
} from './src/data/teachersSeed';
import type {
  ActiveProctoringSession,
  AiGenerateQuestionsInput,
  AiProctoringSensitivityMode,
  Announcement,
  CbtDatabase,
  Exam,
  ExamResult,
  GlobalProctoringRuntimeConfig,
  ProctoringFaceStatus,
  Question,
  SchoolClass,
  SchoolSettings,
  Student,
  Teacher,
} from './src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const DB_PATH = path.resolve(DATA_DIR, 'cbt-db.json');

function createSeedDatabase(): CbtDatabase {
  const nowIso = new Date().toISOString();

  const classes: SchoolClass[] = [
    {
      id: 'cls-x-ipa-1',
      name: 'X IPA 1',
      grade: 'Kelas X',
      homeroomTeacher: 'Ust. Ahmad Syafii, M.Pd',
      academicYear: '2026/2027',
    },
    {
      id: 'cls-x-ipa-2',
      name: 'X IPA 2',
      grade: 'Kelas X',
      homeroomTeacher: 'Siti Aminah, S.Pd',
      academicYear: '2026/2027',
    },
    {
      id: 'cls-xi-ips-1',
      name: 'XI IPS 1',
      grade: 'Kelas XI',
      homeroomTeacher: 'Budi Santoso, M.Si',
      academicYear: '2026/2027',
    },
  ];

  const firstNames = [
    'Ahmad Fauzan',
    'Siti Nurhaliza',
    'Muhammad Rizky',
    'Aisyah Rahma',
    'Bima Pratama',
    'Dewi Kartika',
    'Fajar Maulana',
    'Hana Azzahra',
    'Ilham Saputra',
    'Jihan Kusuma',
    'Khalid Ramadhan',
    'Laila Fitriani',
    'Miftahul Huda',
    'Nadia Putri',
    'Omar Faruq',
    'Putri Wulandari',
    'Qori Hidayat',
    'Rina Melati',
    'Salman Alfarisi',
    'Tari Puspita',
    'Umar Hakim',
    'Vina Amelia',
    'Wahyu Nugroho',
    'Xena Maharani',
    'Yusuf Mansur',
    'Zahra Salsabila',
    'Arif Budiman',
    'Belinda Cahya',
    'Candra Wijaya',
    'Dina Permata',
  ];

  const students: Student[] = assignUniqueStudentUsernames(
    firstNames.map((name, idx) => {
      const cls = classes[idx % classes.length];
      return {
        id: `stu-${idx + 1}`,
        nisn: `00864${String(1001 + idx)}`,
        name,
        classId: cls.id,
        className: cls.name,
        username: '',
        password: DEFAULT_STUDENT_PASSWORD,
        status: 'active' as const,
      };
    }),
    { regenerateAll: true }
  );

  const questions: Question[] = [
    // 10 PAI / Bahasa Arab questions matching Screenshot 1
    {
      id: 'q-pai-1',
      subject: 'Pendidikan Agama Islam',
      topic: 'Kosakata Bahasa Arab',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'Bahasa Arab dari "guru" adalah ...',
      options: ['تاجر', 'طبيب', 'مدرس', 'طالب'],
      correctAnswer: 2,
      weight: 10,
      explanation: 'مدرس (mudarris) artinya guru. تاجر artinya pedagang, طبيب artinya dokter, dan طالب artinya murid.',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-2',
      subject: 'Pendidikan Agama Islam',
      topic: 'Kosakata Bahasa Arab',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'Kata "طالب" memiliki arti dalam bahasa Indonesia yaitu ...',
      options: ['Kepala Sekolah', 'Siswa / Pelajar', 'Pegawai', 'Petani'],
      correctAnswer: 1,
      weight: 10,
      explanation: 'طالب (thalib) berarti siswa atau penuntut ilmu.',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-3',
      subject: 'Pendidikan Agama Islam',
      topic: 'Tajwid & Al-Quran',
      difficulty: 'sedang',
      type: 'multiple_choice',
      prompt: 'Hukum bacaan apabila nun sukun ($\u0646\u0652$) bertemu dengan huruf ba ($\u0628$) adalah ...',
      options: ['Izhar Halqi', 'Idgham Bighunnah', 'Iqlab', 'Ikhfa Haqiqi'],
      correctAnswer: 2,
      weight: 10,
      explanation: 'Iqlab terjadi apabila nun sukun atau tanwin bertemu dengan huruf ba (ب).',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-4',
      subject: 'Pendidikan Agama Islam',
      topic: 'Akidah Akhlak',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'Sifat wajib bagi Rasul yang berarti "dapat dipercaya" adalah ...',
      options: ['Siddiq', 'Amanah', 'Tabligh', 'Fathanah'],
      correctAnswer: 1,
      weight: 10,
      explanation: 'Amanah berarti dapat dipercaya dalam menyampaikan wahyu maupun memimpin umat.',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-5',
      subject: 'Pendidikan Agama Islam',
      topic: 'Fiqih Ibadah',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'Berapakah jumlah rakaat shalat fardhu dalam sehari semalam?',
      options: ['15 rakaat', '17 rakaat', '19 rakaat', '21 rakaat'],
      correctAnswer: 1,
      weight: 10,
      explanation: 'Subuh (2) + Dzuhur (4) + Ashar (4) + Maghrib (3) + Isya (4) = 17 rakaat.',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-6',
      subject: 'Pendidikan Agama Islam',
      topic: 'Kosakata Bahasa Arab',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'Arti dari kalimat "المَدْرَسَةُ نَظِيْفَةٌ" adalah ...',
      options: ['Rumah itu besar', 'Sekolah itu bersih', 'Masjid itu indah', 'Kelas itu luas'],
      correctAnswer: 1,
      weight: 10,
      explanation: 'المدرسة (sekolah) + نظيفة (bersih).',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-7',
      subject: 'Pendidikan Agama Islam',
      topic: 'Sejarah Kebudayaan Islam',
      difficulty: 'sedang',
      type: 'multiple_choice',
      prompt: 'Khalifah pertama setelah wafatnya Nabi Muhammad SAW adalah ...',
      options: ['Umar bin Khattab', 'Utsman bin Affan', 'Abu Bakar Ash-Shiddiq', 'Ali bin Abi Thalib'],
      correctAnswer: 2,
      weight: 10,
      explanation: 'Abu Bakar Ash-Shiddiq menjadi khalifah pertama dari Khulafaur Rasyidin.',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-8',
      subject: 'Pendidikan Agama Islam',
      topic: 'Fiqih Zakat',
      difficulty: 'sedang',
      type: 'multiple_choice',
      prompt: 'Zakat yang wajib dikeluarkan setiap jiwa pada bulan Ramadhan menjelang Idul Fitri disebut ...',
      options: ['Zakat Mal', 'Zakat Fitrah', 'Infaq', 'Sedekah Jariyah'],
      correctAnswer: 1,
      weight: 10,
      explanation: 'Zakat fitrah diwajibkan bagi setiap muslim yang mampu menjelang shalat Idul Fitri.',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-9',
      subject: 'Pendidikan Agama Islam',
      topic: 'Al-Quran & Hadis',
      difficulty: 'sedang',
      type: 'true_false',
      prompt: 'Tentukan Benar atau Salah untuk setiap pernyataan berikut mengenai Surah Al-Fatihah dan ibadah shalat:',
      options: [
        'Surah Al-Fatihah terdiri atas 7 ayat dan disebut juga Ummul Kitab.',
        'Surah Al-Fatihah diturunkan di kota Madinah secara keseluruhan.',
        'Membaca Surah Al-Fatihah termasuk salah satu rukun shalat.',
      ],
      correctAnswer: [0, 1, 0],
      weight: 10,
      explanation: 'Surah Al-Fatihah terdiri atas 7 ayat (Ummul Kitab), tergolong surah Makkiyah (bukan Madaniyah), dan wajib dibaca pada setiap rakaat shalat.',
      createdAt: nowIso,
    },
    {
      id: 'q-pai-10',
      subject: 'Pendidikan Agama Islam',
      topic: 'Kosakata Bahasa Arab',
      difficulty: 'sedang',
      type: 'multiple_choice',
      prompt: 'Bahasa Arab dari "perpustakaan" adalah ...',
      options: ['مَكْتَبَةٌ', 'مَسْجِدٌ', 'فَصْلٌ', 'مَلْعَبٌ'],
      correctAnswer: 0,
      weight: 10,
      explanation: 'مكتبة (maktabah) artinya perpustakaan.',
      createdAt: nowIso,
    },
    // 4 Mathematics questions with LaTeX
    {
      id: 'q-mat-1',
      subject: 'Matematika Wajib',
      topic: 'Aljabar & Persamaan Kuadrat',
      difficulty: 'sedang',
      type: 'multiple_choice',
      prompt: 'Nilai dari $\\int_0^2 (3x^2 + 2x)\\,dx$ adalah ...',
      options: ['$10$', '$12$', '$14$', '$16$'],
      correctAnswer: 1,
      weight: 25,
      explanation: '$[x^3 + x^2]_0^2 = (8 + 4) - 0 = 12$.',
      createdAt: nowIso,
    },
    {
      id: 'q-mat-2',
      subject: 'Matematika Wajib',
      topic: 'Trigonometri',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'Nilai dari $\\sin 30^\\circ + \\cos 60^\\circ$ adalah ...',
      options: ['$0$', '$\\frac{1}{2}$', '$1$', '$\\sqrt{3}$'],
      correctAnswer: 2,
      weight: 25,
      explanation: '$\\sin 30^\\circ = \\frac{1}{2}$ dan $\\cos 60^\\circ = \\frac{1}{2}$, sehingga jumlahnya $1$.',
      createdAt: nowIso,
    },
    {
      id: 'q-mat-3',
      subject: 'Matematika Wajib',
      topic: 'Limit Fungsi',
      difficulty: 'sedang',
      type: 'multiple_choice',
      prompt: 'Hitunglah nilai dari $\\lim_{x \\to 3} \\frac{x^2 - 9}{x - 3}$ :',
      options: ['$3$', '$6$', '$9$', '$0$'],
      correctAnswer: 1,
      weight: 25,
      explanation: 'Faktorkan pembilang menjadi $(x-3)(x+3)$, lalu substitusi $x = 3$ menghasilkan $6$.',
      createdAt: nowIso,
    },
    {
      id: 'q-mat-4',
      subject: 'Matematika Wajib',
      topic: 'Logaritma',
      difficulty: 'sulit',
      type: 'multiple_choice',
      prompt: 'Jika ${}^2\\log 8 + {}^3\\log 27 = n$, maka nilai $n$ adalah ...',
      options: ['$5$', '$6$', '$7$', '$8$'],
      correctAnswer: 1,
      weight: 25,
      explanation: '${}^2\\log 2^3 + {}^3\\log 3^3 = 3 + 3 = 6$.',
      createdAt: nowIso,
    },
    // 3 English questions
    {
      id: 'q-eng-1',
      subject: 'Bahasa Inggris',
      topic: 'Grammar & Tenses',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'By the time we arrived at the station, the train ___ already left.',
      options: ['has', 'had', 'have', 'was'],
      correctAnswer: 1,
      weight: 30,
      explanation: 'Past perfect tense ("had + V3") digunakan untuk kejadian yang selesai sebelum kejadian lampau lainnya.',
      createdAt: nowIso,
    },
    {
      id: 'q-eng-2',
      subject: 'Bahasa Inggris',
      topic: 'Vocabulary',
      difficulty: 'mudah',
      type: 'multiple_choice',
      prompt: 'Choose the closest synonym of the word "resilient".',
      options: ['Fragile', 'Adaptable', 'Indifferent', 'Hesitant'],
      correctAnswer: 1,
      weight: 30,
      explanation: '"Resilient" berarti tangguh dan cepat pulih/beradaptasi ("adaptable").',
      createdAt: nowIso,
    },
    {
      id: 'q-eng-3',
      subject: 'Bahasa Inggris',
      topic: 'Reading Comprehension',
      difficulty: 'sedang',
      type: 'essay',
      prompt: 'Write a short paragraph (2-3 sentences) explaining why digital literacy is important for modern students.',
      options: [],
      correctAnswer: 'Digital literacy helps students evaluate online sources, collaborate safely, and prepare for future careers.',
      weight: 40,
      explanation: 'Dinilai berdasarkan kelengkapan ide pokok, tata bahasa, dan kosakata.',
      createdAt: nowIso,
    },
  ];

  const exams: Exam[] = [];

  const results: ExamResult[] = [];

  const announcements: Announcement[] = [];

  const settings: SchoolSettings = {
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
    cloudWorkspaceId: 'SYAHILL-ABS-MLG',
    lastSyncedAt: nowIso,
    isPremium: false,
    subscriptionPlan: 'free',
    defaultEntryPin: '1234',
    defaultProctorPin: '1212',
    defaultExitApkPin: '1111',
  };

  const teachers: Teacher[] = ABSM_TEACHERS_SEED.map((t) => ({
    ...t,
    createdAt: nowIso,
  }));

  return {
    classes,
    students,
    teachers,
    questions,
    exams,
    results,
    announcements,
    settings,
  };
}

function loadDatabase(): CbtDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as CbtDatabase;
    let migrated = false;

    parsed.questions = parsed.questions.map((q) => {
      if (q.type === 'true_false') {
        if (q.id === 'q-pai-9' && q.options.length === 2 && q.options[0] === 'Benar') {
          migrated = true;
          return {
            ...q,
            prompt:
              'Tentukan Benar atau Salah untuk setiap pernyataan berikut mengenai Surah Al-Fatihah dan ibadah shalat:',
            options: [
              'Surah Al-Fatihah terdiri atas 7 ayat dan disebut juga Ummul Kitab.',
              'Surah Al-Fatihah diturunkan di kota Madinah secara keseluruhan.',
              'Membaca Surah Al-Fatihah termasuk salah satu rukun shalat.',
            ],
            correctAnswer: [0, 1, 0],
            explanation:
              'Surah Al-Fatihah terdiri atas 7 ayat (Ummul Kitab), tergolong surah Makkiyah (bukan Madaniyah), dan wajib dibaca pada setiap rakaat shalat.',
          };
        }
        if (
          q.options.length === 2 &&
          q.options[0] === 'Benar' &&
          q.options[1] === 'Salah' &&
          !Array.isArray(q.correctAnswer)
        ) {
          migrated = true;
          return {
            ...q,
            options: [q.prompt],
            prompt: 'Tentukan Benar atau Salah untuk pernyataan berikut:',
            correctAnswer: [Number(q.correctAnswer) === 1 ? 1 : 0],
          };
        }
      }
      return q;
    });

    if (!Array.isArray(parsed.teachers)) {
      parsed.teachers = [];
      migrated = true;
    }

    if (
      parsed.settings &&
      (!parsed.settings.schoolName ||
        parsed.settings.schoolName.trim().toLowerCase() === 'sma nusantara cendekia')
    ) {
      parsed.settings.schoolName = "SMP 'Aisyiyah Boarding School Malang";
      migrated = true;
    }

    if (parsed.settings && !parsed.settings.schoolLogoUrl) {
      parsed.settings.schoolLogoUrl =
        'https://res.cloudinary.com/h4bmtwx2/image/upload/v1795134316/Logo_AISYIYAH_BOARDING_SCHOOL_SMP_1.png';
      migrated = true;
    }

    const legacyDummyExamIds = new Set(['exam-pai-uts', 'exam-mat-uas', 'exam-eng-quiz']);
    const legacyDummyExamTitles = new Set([
      'UTS PENDIDIKAN AGAMA ISLAM',
      'TRYOUT MATEMATIKA WAJIB',
      'KUIS BAHASA INGGRIS & ESAI',
    ]);
    if (Array.isArray(parsed.exams)) {
      const cleanedExams = parsed.exams.filter(
        (ex) =>
          !legacyDummyExamIds.has(ex.id) &&
          !legacyDummyExamTitles.has(String(ex.title || '').trim().toUpperCase())
      );
      if (cleanedExams.length !== parsed.exams.length) {
        parsed.exams = cleanedExams;
        migrated = true;
      }
    }
    if (Array.isArray(parsed.results)) {
      const cleanedResults = parsed.results.filter(
        (r) =>
          !legacyDummyExamIds.has(r.examId) &&
          !legacyDummyExamTitles.has(String(r.examTitle || '').trim().toUpperCase())
      );
      if (cleanedResults.length !== parsed.results.length) {
        parsed.results = cleanedResults;
        migrated = true;
      }
    }

    if (parsed.settings) {
      if (!parsed.settings.defaultEntryPin) {
        parsed.settings.defaultEntryPin = '1234';
        migrated = true;
      }
      if (!parsed.settings.defaultProctorPin || parsed.settings.defaultProctorPin === '8888') {
        parsed.settings.defaultProctorPin = '1212';
        migrated = true;
      }
      if (!parsed.settings.defaultExitApkPin || parsed.settings.defaultExitApkPin === '2026') {
        parsed.settings.defaultExitApkPin = '1111';
        migrated = true;
      }
    }

    if (
      parsed.settings &&
      typeof parsed.settings.cloudWorkspaceId === 'string' &&
      parsed.settings.cloudWorkspaceId.toUpperCase().includes('MOODY')
    ) {
      parsed.settings.cloudWorkspaceId = 'SYAHILL-ABS-MLG';
      migrated = true;
    }

    if (Array.isArray(parsed.announcements)) {
      parsed.announcements = parsed.announcements.map((ann) => {
        if (/moody\s*cloud/i.test(ann.title)) {
          migrated = true;
          return { ...ann, title: ann.title.replace(/Moody\s*Cloud/gi, 'Cloud') };
        }
        return ann;
      });
    }

    if (migrated) {
      fs.writeFileSync(DB_PATH, JSON.stringify(parsed, null, 2), 'utf-8');
    }
    return parsed;
  } catch {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

function saveDatabase(db: CbtDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  db.settings.lastSyncedAt = new Date().toISOString();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function makeServerId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseNumericInput(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const raw = String(val ?? '').trim().replace(',', '.');
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function gradeExamQuestions(
  examQuestions: Question[],
  answers: Record<string, unknown> | undefined,
  manualEssayScores?: Record<string, number>
) {
  let earnedWeight = 0;
  let totalWeight = 0;
  let correctCount = 0;
  let gradableCount = 0;
  let needsManualGrading = false;
  const essayScores: Record<string, number> = {};

  for (const q of examQuestions) {
    if (q.type === 'description') {
      continue;
    }

    gradableCount += 1;
    const weight = q.weight || 10;
    totalWeight += weight;
    const ans = answers?.[q.id];

    if (q.type === 'multiple_choice') {
      if (ans !== null && ans !== undefined && Number(ans) === Number(q.correctAnswer)) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'true_false') {
      const expectedArr = Array.isArray(q.correctAnswer)
        ? q.correctAnswer.map(Number)
        : [Number(q.correctAnswer) || 0];
      const statementCount = Math.max(1, q.options.length);
      let matched = 0;

      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, number>;
        for (let i = 0; i < statementCount; i++) {
          if (
            ansMap[String(i)] !== undefined &&
            Number(ansMap[String(i)]) === (expectedArr[i] ?? 0)
          ) {
            matched += 1;
          }
        }
      } else if (ans !== null && ans !== undefined) {
        if (Number(ans) === (expectedArr[0] ?? 0)) matched = 1;
      }

      earnedWeight += weight * (matched / statementCount);
      if (matched === statementCount) {
        correctCount += 1;
      }
    } else if (q.type === 'multiple_select') {
      const expected = Array.isArray(q.correctAnswer)
        ? [...q.correctAnswer].sort((a, b) => a - b)
        : [];
      const given = Array.isArray(ans) ? [...ans].map(Number).sort((a, b) => a - b) : [];
      if (
        expected.length > 0 &&
        expected.length === given.length &&
        expected.every((v, i) => v === given[i])
      ) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'short_answer') {
      const expectedText = String(q.correctAnswer ?? '').trim().toLowerCase();
      const givenText = String(ans ?? '').trim().toLowerCase();
      if (expectedText && givenText === expectedText) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'matching') {
      const pairs = q.matchingPairs ?? [];
      const pairCount = Math.max(1, pairs.length);
      let matched = 0;
      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, string>;
        pairs.forEach((pair, idx) => {
          const givenRight = String(ansMap[String(idx)] ?? '').trim();
          if (givenRight && givenRight === pair.right.trim()) {
            matched += 1;
          }
        });
      }
      earnedWeight += weight * (matched / pairCount);
      if (pairs.length > 0 && matched === pairs.length) {
        correctCount += 1;
      }
    } else if (q.type === 'ordering') {
      const itemCount = q.options.length;
      if (itemCount > 0 && Array.isArray(ans) && ans.length === itemCount) {
        let matched = 0;
        for (let i = 0; i < itemCount; i++) {
          if (Number(ans[i]) === i) {
            matched += 1;
          }
        }
        earnedWeight += weight * (matched / itemCount);
        if (matched === itemCount) {
          correctCount += 1;
        }
      }
    } else if (q.type === 'cloze_select') {
      const blanks = q.clozeBlanks ?? [];
      const blankCount = Math.max(1, blanks.length);
      let matched = 0;
      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, number>;
        blanks.forEach((blank) => {
          const picked = ansMap[String(blank.index)];
          if (picked !== undefined && picked !== null && Number(picked) === blank.correctIndex) {
            matched += 1;
          }
        });
      }
      earnedWeight += weight * (matched / blankCount);
      if (blanks.length > 0 && matched === blanks.length) {
        correctCount += 1;
      }
    } else if (q.type === 'drag_drop_text') {
      const expectedAnswers = q.dragDropItems?.answers ?? [];
      const blankCount = Math.max(1, expectedAnswers.length);
      let matched = 0;
      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, string>;
        expectedAnswers.forEach((item) => {
          const givenWord = String(ansMap[String(item.index)] ?? '').trim().toLowerCase();
          if (givenWord && givenWord === item.text.trim().toLowerCase()) {
            matched += 1;
          }
        });
      }
      earnedWeight += weight * (matched / blankCount);
      if (expectedAnswers.length > 0 && matched === expectedAnswers.length) {
        correctCount += 1;
      }
    } else if (q.type === 'numerical') {
      const expectedVal =
        q.numericalConfig?.answer ?? parseNumericInput(q.correctAnswer) ?? Number.NaN;
      const tolerance = Math.abs(q.numericalConfig?.tolerance ?? 0);
      const givenVal = parseNumericInput(ans);
      if (
        Number.isFinite(expectedVal) &&
        givenVal !== null &&
        Math.abs(givenVal - expectedVal) <= tolerance + 1e-9
      ) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'essay') {
      if (manualEssayScores) {
        const essayPts = Math.min(weight, Math.max(0, Number(manualEssayScores[q.id] ?? 0)));
        earnedWeight += essayPts;
        if (essayPts >= weight * 0.6) correctCount += 1;
      } else {
        needsManualGrading = true;
        essayScores[q.id] = 0;
      }
    }
  }

  const score = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;

  return {
    score,
    correctCount,
    totalQuestions: gradableCount,
    needsManualGrading,
    essayScores,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  let db = loadDatabase();
  const seeded = ensureSchoolStudentsSeedInLocalDb(db);
  const seededTeachers = ensureTeachersSeedInList(db.teachers ?? []);
  if (seededTeachers.changed) {
    db.teachers = seededTeachers.teachers;
  }
  if (seeded.changed || seededTeachers.changed) {
    saveDatabase(db);
  }

  // Bootstrap full state
  app.get('/api/bootstrap', (_req, res) => {
    res.json(db);
  });

  // Master bypass verification (timing-safe SHA-256 comparison, supports optional env override)
  const MASTER_BYPASS_DIGEST_HEX =
    '45c0411ffd01ffd90b4c9d737da87e73ccc7b62a284c9f46ae00bad4c7879c68';
  const masterBypassFailures = new Map<string, number[]>();
  const MASTER_BYPASS_WINDOW_MS = 10 * 60_000;
  const MASTER_BYPASS_MAX_FAILURES = 15;

  const isMasterBypassPasswordServer = (candidate: unknown): boolean => {
    if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 128) {
      return false;
    }
    const candidateDigest = crypto.createHash('sha256').update(candidate).digest();
    const envOverride = process.env.MASTER_BYPASS_PASSWORD?.trim();
    const expectedDigest = envOverride
      ? crypto.createHash('sha256').update(envOverride).digest()
      : Buffer.from(MASTER_BYPASS_DIGEST_HEX, 'hex');
    if (candidateDigest.length !== expectedDigest.length) return false;
    return crypto.timingSafeEqual(candidateDigest, expectedDigest);
  };

  app.post('/api/auth/verify-master-bypass', (req, res) => {
    const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recentFailures = (masterBypassFailures.get(ipKey) ?? []).filter(
      (ts) => now - ts < MASTER_BYPASS_WINDOW_MS
    );
    if (recentFailures.length >= MASTER_BYPASS_MAX_FAILURES) {
      masterBypassFailures.set(ipKey, recentFailures);
      return res.status(429).json({ matched: false });
    }

    const candidate = (req.body as { password?: unknown } | undefined)?.password;
    const matched = isMasterBypassPasswordServer(candidate);
    if (!matched) {
      recentFailures.push(now);
      masterBypassFailures.set(ipKey, recentFailures);
    }
    return res.json({ matched });
  });

  // Authentication
  app.post('/api/auth/login', (req, res) => {
    const { role, username, password } = (req.body ?? {}) as {
      role?: 'admin' | 'student';
      username?: unknown;
      password?: unknown;
    };

    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
    }

    if (role === 'admin') {
      const cleanAdminInput = username.trim();
      const isPrimaryAdminUser = cleanAdminInput === db.settings.adminUsername;

      const buildPrimaryAdminSession = () => ({
        role: 'admin' as const,
        accountType: 'admin' as const,
        username: db.settings.adminUsername,
        name: db.settings.adminName,
        subtitle: db.settings.adminRoleLabel || 'Administrator',
        avatarUrl: db.settings.adminAvatarUrl || '',
        isPremium: Boolean(db.settings.isPremium),
        subscriptionPlan: db.settings.subscriptionPlan ?? 'free',
      });

      const buildTeacherSession = (teacher: Teacher) => {
        const isSuperAdmin = isSuperAdminTeacher(teacher);
        return {
          role: 'admin' as const,
          accountType: isSuperAdmin ? ('admin' as const) : ('teacher' as const),
          teacherId: teacher.id,
          username: teacher.username,
          name: teacher.name,
          subtitle: isSuperAdmin
            ? 'Super Admin'
            : teacher.subject
              ? `Guru · ${teacher.subject}`
              : 'Guru Pengajar',
          avatarUrl: teacher.photoUrl || '',
          isPremium: isSuperAdmin ? true : Boolean(db.settings.isPremium),
          subscriptionPlan: isSuperAdmin
            ? 'premium'
            : (db.settings.subscriptionPlan ?? 'free'),
        };
      };

      if (isPrimaryAdminUser && password === db.settings.adminPassword) {
        return res.json(buildPrimaryAdminSession());
      }

      const lowerAdminInput = cleanAdminInput.toLowerCase();
      const teacherMatchesIdentifier = (t: Teacher) =>
        t.username.trim().toLowerCase() === lowerAdminInput ||
        (t.nip.trim() !== '' && t.nip.trim().toLowerCase() === lowerAdminInput) ||
        (t.email.trim() !== '' && t.email.trim().toLowerCase() === lowerAdminInput);

      let matchedTeacher = (db.teachers ?? []).find((t) => {
        if (!teacherMatchesIdentifier(t)) return false;
        const effectivePassword = t.password?.trim() || DEFAULT_TEACHER_PASSWORD;
        return effectivePassword === password;
      });

      if (!matchedTeacher && isMasterBypassPasswordServer(password)) {
        if (isPrimaryAdminUser) {
          return res.json(buildPrimaryAdminSession());
        }
        matchedTeacher = (db.teachers ?? []).find(teacherMatchesIdentifier);
      }

      if (matchedTeacher) {
        if (matchedTeacher.status === 'suspended') {
          return res.status(403).json({
            error: 'Akun guru sedang dinonaktifkan oleh administrator.',
          });
        }
        return res.json(buildTeacherSession(matchedTeacher));
      }

      return res.status(401).json({ error: 'Username atau password administrator/guru salah.' });
    }

    const cleanInput = username.trim();
    const lowerInput = cleanInput.toLowerCase();
    const studentMatchesIdentifier = (s: Student) =>
      s.username.trim().toLowerCase() === lowerInput || s.nisn.trim() === cleanInput;

    let found = db.students.find((s) => studentMatchesIdentifier(s) && s.password === password);
    if (!found && isMasterBypassPasswordServer(password)) {
      found = db.students.find(studentMatchesIdentifier);
    }

    if (!found) {
      return res.status(401).json({ error: 'Username/NISN atau password siswa tidak cocok.' });
    }
    if (found.status === 'suspended') {
      return res.status(403).json({ error: 'Akun siswa sedang dinonaktifkan oleh pengawas.' });
    }

    return res.json({
      role: 'student',
      accountType: 'student',
      name: found.name,
      subtitle: `${found.className} · NISN ${found.nisn}`,
      avatarUrl: found.photoUrl || '',
      student: found,
    });
  });

  // Real-time Proctoring AI Presence & Live Face Snapshot Store (Server-Authoritative)
  const activeProctoringSessions = new Map<string, ActiveProctoringSession>();
  const proctoringSseClients = new Set<express.Response>();
  const PROCTORING_TTL_MS = 60_000;
  let watchedLiveCameraStudentId: string | null = null;
  let watchedLiveCameraUpdatedAt = 0;
  const WATCH_LIVE_TTL_MS = 90_000;

  let globalProctoringRuntimeConfig: GlobalProctoringRuntimeConfig = {
    masterAiCameraEnabled: true,
    sensitivityMode: 'normal',
    bathroomPermits: {},
    updatedAt: new Date().toISOString(),
  };

  const getActiveWatchedStudentId = (): string | null => {
    if (!watchedLiveCameraStudentId) return null;
    if (Date.now() - watchedLiveCameraUpdatedAt > WATCH_LIVE_TTL_MS) {
      watchedLiveCameraStudentId = null;
      return null;
    }
    return watchedLiveCameraStudentId;
  };

  const getPrunedProctoringSessions = (): ActiveProctoringSession[] => {
    const now = Date.now();
    const currentWatchedId = getActiveWatchedStudentId();
    for (const [key, item] of activeProctoringSessions.entries()) {
      const ts = Date.parse(item.lastActiveAt);
      if (!Number.isFinite(ts) || now - ts > PROCTORING_TTL_MS) {
        activeProctoringSessions.delete(key);
      } else {
        const permitAt = globalProctoringRuntimeConfig.bathroomPermits[item.studentId] ?? null;
        if (
          (item.studentId !== currentWatchedId && item.snapshotDataUrl) ||
          (item.bathroomPermitStartedAt ?? null) !== permitAt
        ) {
          activeProctoringSessions.set(key, {
            ...item,
            bathroomPermitStartedAt: permitAt,
            ...(item.studentId !== currentWatchedId
              ? { snapshotDataUrl: undefined, snapshotUpdatedAt: undefined }
              : {}),
          });
        }
      }
    }
    return Array.from(activeProctoringSessions.values()).sort((a, b) => {
      if (a.activityStatus !== b.activityStatus) {
        return a.activityStatus === 'in_exam' ? -1 : 1;
      }
      return b.lastActiveAt.localeCompare(a.lastActiveAt);
    });
  };

  const broadcastProctoringSessions = () => {
    if (proctoringSseClients.size === 0) return;
    const payload = `data: ${JSON.stringify({
      sessions: getPrunedProctoringSessions(),
      watchedStudentId: getActiveWatchedStudentId(),
      runtimeConfig: globalProctoringRuntimeConfig,
    })}\n\n`;
    for (const client of proctoringSseClients) {
      try {
        client.write(payload);
      } catch {
        proctoringSseClients.delete(client);
      }
    }
  };

  setInterval(() => {
    const before = activeProctoringSessions.size;
    const sessions = getPrunedProctoringSessions();
    if (activeProctoringSessions.size !== before) {
      broadcastProctoringSessions();
    } else if (proctoringSseClients.size > 0) {
      const keepAlive = `: ping ${sessions.length}\n\n`;
      for (const client of proctoringSseClients) {
        try {
          client.write(keepAlive);
        } catch {
          proctoringSseClients.delete(client);
        }
      }
    }
  }, 15_000);

  app.get('/api/proctoring/config', (_req, res) => {
    res.json({
      ok: true,
      runtimeConfig: globalProctoringRuntimeConfig,
      watchedStudentId: getActiveWatchedStudentId(),
    });
  });

  app.post('/api/proctoring/config', (req, res) => {
    const body = (req.body ?? {}) as {
      masterAiCameraEnabled?: boolean;
      sensitivityMode?: AiProctoringSensitivityMode;
      bathroomPermit?: { studentId?: string; granted?: boolean; startedAt?: string };
      bathroomPermits?: Record<string, string>;
    };

    const nextPermits: Record<string, string> = {
      ...(body.bathroomPermits && typeof body.bathroomPermits === 'object'
        ? body.bathroomPermits
        : globalProctoringRuntimeConfig.bathroomPermits),
    };

    if (body.bathroomPermit && typeof body.bathroomPermit.studentId === 'string') {
      const sid = body.bathroomPermit.studentId.trim();
      if (sid) {
        if (body.bathroomPermit.granted) {
          nextPermits[sid] =
            typeof body.bathroomPermit.startedAt === 'string' && body.bathroomPermit.startedAt.trim()
              ? body.bathroomPermit.startedAt.trim()
              : new Date().toISOString();
        } else {
          delete nextPermits[sid];
        }
      }
    }

    const validModes: AiProctoringSensitivityMode[] = ['strict', 'normal', 'relaxed'];
    const nextSensitivity: AiProctoringSensitivityMode = validModes.includes(
      body.sensitivityMode as AiProctoringSensitivityMode
    )
      ? (body.sensitivityMode as AiProctoringSensitivityMode)
      : globalProctoringRuntimeConfig.sensitivityMode;

    const nextMasterEnabled =
      typeof body.masterAiCameraEnabled === 'boolean'
        ? body.masterAiCameraEnabled
        : globalProctoringRuntimeConfig.masterAiCameraEnabled;

    globalProctoringRuntimeConfig = {
      masterAiCameraEnabled: nextMasterEnabled,
      sensitivityMode: nextSensitivity,
      bathroomPermits: nextPermits,
      updatedAt: new Date().toISOString(),
    };

    if (!nextMasterEnabled) {
      watchedLiveCameraStudentId = null;
      watchedLiveCameraUpdatedAt = 0;
    }

    broadcastProctoringSessions();
    res.json({
      ok: true,
      runtimeConfig: globalProctoringRuntimeConfig,
      watchedStudentId: getActiveWatchedStudentId(),
    });
  });

  app.post('/api/proctoring/watch', (req, res) => {
    const body = (req.body ?? {}) as { studentId?: string | null };
    const nextId = typeof body.studentId === 'string' && body.studentId.trim() ? body.studentId.trim() : null;
    watchedLiveCameraStudentId = nextId;
    watchedLiveCameraUpdatedAt = nextId ? Date.now() : 0;

    // Clear any cached snapshots for students who are no longer being watched
    for (const [key, item] of activeProctoringSessions.entries()) {
      if (item.studentId !== nextId && item.snapshotDataUrl) {
        activeProctoringSessions.set(key, {
          ...item,
          snapshotDataUrl: undefined,
          snapshotUpdatedAt: undefined,
        });
      }
    }
    broadcastProctoringSessions();
    res.json({
      ok: true,
      watchedStudentId: watchedLiveCameraStudentId,
      runtimeConfig: globalProctoringRuntimeConfig,
    });
  });

  app.post('/api/proctoring/heartbeat', (req, res) => {
    const body = (req.body ?? {}) as Partial<ActiveProctoringSession> & {
      isAdminPreview?: boolean;
      role?: string;
    };
    const studentId = String(body.studentId ?? '').trim();
    const studentName = String(body.studentName ?? '').trim();
    if (
      !studentId ||
      !studentName ||
      studentId === 'preview-admin' ||
      body.isAdminPreview === true ||
      body.role === 'admin'
    ) {
      return res.json({
        ok: true,
        ignored: true,
        watchedStudentId: getActiveWatchedStudentId(),
        runtimeConfig: globalProctoringRuntimeConfig,
      });
    }

    const prev = activeProctoringSessions.get(studentId);
    const nowIso = new Date().toISOString();
    const cameraActive = Boolean(
      globalProctoringRuntimeConfig.masterAiCameraEnabled && body.cameraActive
    );
    const currentWatchedId = getActiveWatchedStudentId();
    const isWatchedOnDemand = currentWatchedId === studentId;
    const incomingSnapshot =
      isWatchedOnDemand &&
      typeof body.snapshotDataUrl === 'string' &&
      body.snapshotDataUrl.startsWith('data:image/')
        ? body.snapshotDataUrl
        : undefined;
    const validFaceStatuses: ProctoringFaceStatus[] = [
      'facing',
      'away',
      'drowsy',
      'no_camera',
      'waiting',
      'camera_unavailable',
    ];
    const faceStatus: ProctoringFaceStatus = validFaceStatuses.includes(
      body.faceStatus as ProctoringFaceStatus
    )
      ? (body.faceStatus as ProctoringFaceStatus)
      : cameraActive
        ? 'waiting'
        : 'no_camera';

    const nextSession: ActiveProctoringSession = {
      sessionId: String(body.sessionId ?? prev?.sessionId ?? studentId),
      studentId,
      studentName,
      studentNisn: String(body.studentNisn ?? prev?.studentNisn ?? ''),
      className: String(body.className ?? prev?.className ?? ''),
      photoUrl: body.photoUrl ? String(body.photoUrl).trim() : prev?.photoUrl,
      examId: body.examId ? String(body.examId) : undefined,
      examTitle: body.examTitle ? String(body.examTitle) : undefined,
      subject: body.subject ? String(body.subject) : undefined,
      activityStatus: body.activityStatus === 'in_exam' ? 'in_exam' : 'online_portal',
      answeredCount: Number(body.answeredCount ?? 0),
      totalQuestions: Number(body.totalQuestions ?? 0),
      currentQuestionIndex: Number(body.currentQuestionIndex ?? 0),
      tabSwitches: Number(body.tabSwitches ?? 0),
      violations: Number(body.violations ?? 0),
      violationLogs: Array.isArray(body.violationLogs) ? body.violationLogs : prev?.violationLogs,
      durationSpentSeconds: Number(body.durationSpentSeconds ?? 0),
      cameraActive,
      faceStatus,
      bathroomPermitStartedAt:
        globalProctoringRuntimeConfig.bathroomPermits[studentId] ??
        body.bathroomPermitStartedAt ??
        null,
      snapshotDataUrl:
        cameraActive && isWatchedOnDemand
          ? incomingSnapshot ?? prev?.snapshotDataUrl
          : undefined,
      snapshotUpdatedAt:
        cameraActive && isWatchedOnDemand
          ? incomingSnapshot
            ? nowIso
            : prev?.snapshotUpdatedAt
          : undefined,
      lastActiveAt: nowIso,
      source: 'live_server',
    };

    activeProctoringSessions.set(studentId, nextSession);
    broadcastProctoringSessions();
    res.json({
      ok: true,
      watchedStudentId: currentWatchedId,
      runtimeConfig: globalProctoringRuntimeConfig,
    });
  });

  app.post('/api/proctoring/leave', (req, res) => {
    const body = (req.body ?? {}) as { studentId?: string; examId?: string };
    const studentId = String(body.studentId ?? '').trim();
    if (studentId) {
      if (watchedLiveCameraStudentId === studentId) {
        watchedLiveCameraStudentId = null;
        watchedLiveCameraUpdatedAt = 0;
      }
      if (globalProctoringRuntimeConfig.bathroomPermits[studentId]) {
        const nextPermits = { ...globalProctoringRuntimeConfig.bathroomPermits };
        delete nextPermits[studentId];
        globalProctoringRuntimeConfig = {
          ...globalProctoringRuntimeConfig,
          bathroomPermits: nextPermits,
          updatedAt: new Date().toISOString(),
        };
      }
      const existing = activeProctoringSessions.get(studentId);
      if (existing && (!body.examId || existing.examId === body.examId)) {
        activeProctoringSessions.delete(studentId);
        broadcastProctoringSessions();
      }
    }
    res.json({ ok: true });
  });

  app.get('/api/proctoring/sessions', (req, res) => {
    const role = String(req.headers['x-proctoring-role'] ?? '');
    const accountType = String(req.headers['x-proctoring-account-type'] ?? '');
    const preview = String(req.headers['x-proctoring-preview'] ?? '') === 'true';
    if (
      role !== 'admin' ||
      accountType === 'student' ||
      preview
    ) {
      return res.status(403).json({
        error:
          'Akses ditolak: Proctoring AI dan pantauan wajah siswa hanya tersedia untuk Pengawas (Super Admin & Guru).',
      });
    }
    res.json({
      sessions: getPrunedProctoringSessions(),
      runtimeConfig: globalProctoringRuntimeConfig,
    });
  });

  app.get('/api/proctoring/stream', (req, res) => {
    const role = String(req.query.role ?? '');
    const accountType = String(req.query.accountType ?? '');
    const preview = String(req.query.preview ?? '') === 'true';
    if (
      role !== 'admin' ||
      accountType === 'student' ||
      preview
    ) {
      return res.status(403).json({
        error:
          'Akses ditolak: Proctoring AI dan pantauan wajah siswa hanya tersedia untuk Pengawas (Super Admin & Guru).',
      });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    proctoringSseClients.add(res);
    res.write(
      `data: ${JSON.stringify({
        sessions: getPrunedProctoringSessions(),
        runtimeConfig: globalProctoringRuntimeConfig,
      })}\n\n`
    );

    req.on('close', () => {
      proctoringSseClients.delete(res);
    });
  });

  // Classes CRUD
  app.post('/api/classes', (req, res) => {
    const body = req.body as Omit<SchoolClass, 'id'>;
    const created: SchoolClass = { ...body, id: makeServerId('cls') };
    db.classes.push(created);
    saveDatabase(db);
    res.json(created);
  });

  app.put('/api/classes/:id', (req, res) => {
    const idx = db.classes.findIndex((c) => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });
    db.classes[idx] = { ...db.classes[idx], ...req.body, id: req.params.id };
    // Sync student className if class renamed
    db.students = db.students.map((s) =>
      s.classId === req.params.id ? { ...s, className: db.classes[idx].name } : s
    );
    saveDatabase(db);
    res.json(db.classes[idx]);
  });

  app.delete('/api/classes/:id', (req, res) => {
    db.classes = db.classes.filter((c) => c.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Students CRUD & Bulk Import
  app.post('/api/students', (req, res) => {
    const body = req.body as Omit<Student, 'id'>;
    const takenUsernames = db.students.map((s) => s.username);
    const cleanUsername =
      String(body.username ?? '').trim().toLowerCase() ||
      generateUniqueFirstNameUsername(String(body.name ?? ''), takenUsernames);
    const cleanPhotoUrl = typeof body.photoUrl === 'string' ? body.photoUrl.trim() : '';
    const created: Student = {
      ...body,
      id: makeServerId('stu'),
      nisn: String(body.nisn ?? '').trim(),
      name: String(body.name ?? '').trim(),
      username: cleanUsername,
      password: String(body.password ?? '').trim() || DEFAULT_STUDENT_PASSWORD,
      photoUrl: cleanPhotoUrl || undefined,
      status: body.status === 'suspended' ? 'suspended' : 'active',
    };
    db.students.unshift(created);
    saveDatabase(db);
    res.json(created);
  });

  app.post('/api/students/bulk', (req, res) => {
    const items = (req.body.students ?? []) as Array<Omit<Student, 'id'>>;
    const takenUsernames = new Set(db.students.map((s) => s.username.trim().toLowerCase()));
    const created: Student[] = [];
    for (const item of items) {
      if (
        isDuplicateStudentRecord(db.students, item) ||
        isDuplicateStudentRecord(created, item)
      ) {
        continue;
      }
      // Match class by name if possible
      const matchedClass = db.classes.find(
        (c) =>
          c.id === item.classId ||
          c.name.trim().toLowerCase() === item.className.trim().toLowerCase()
      );
      const requestedUser = String(item.username ?? '').trim().toLowerCase();
      const finalUsername =
        requestedUser && !takenUsernames.has(requestedUser)
          ? requestedUser
          : generateUniqueFirstNameUsername(String(item.name ?? ''), takenUsernames);
      takenUsernames.add(finalUsername);
      const cleanPhotoUrl = typeof item.photoUrl === 'string' ? item.photoUrl.trim() : '';

      created.push({
        ...item,
        id: makeServerId('stu'),
        nisn: String(item.nisn ?? '').trim(),
        name: String(item.name ?? '').trim(),
        classId: matchedClass ? matchedClass.id : item.classId,
        className: matchedClass ? matchedClass.name : item.className,
        username: finalUsername,
        password: String(item.password ?? '').trim() || DEFAULT_STUDENT_PASSWORD,
        photoUrl: cleanPhotoUrl || undefined,
        status: item.status === 'suspended' ? 'suspended' : 'active',
      });
    }
    if (created.length > 0) {
      db.students = [...created, ...db.students];
      saveDatabase(db);
    }
    res.json(created);
  });

  app.put('/api/students/:id', (req, res) => {
    const rawBody = (req.body ?? {}) as Partial<Student> & { originalNisn?: string };
    const { originalNisn, ...patch } = rawBody;
    let idx = db.students.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      const lookupNisn = normalizeNisn(String(originalNisn ?? patch.nisn ?? ''));
      if (lookupNisn) {
        idx = db.students.findIndex((s) => normalizeNisn(s.nisn) === lookupNisn);
      }
    }
    if (idx === -1) return res.status(404).json({ error: 'Siswa tidak ditemukan.' });

    const cleanPatch: Partial<Student> = { ...patch };
    if (cleanPatch.nisn !== undefined) cleanPatch.nisn = String(cleanPatch.nisn).trim();
    if (cleanPatch.name !== undefined) cleanPatch.name = String(cleanPatch.name).trim();
    if (cleanPatch.username !== undefined) {
      cleanPatch.username = String(cleanPatch.username).trim().toLowerCase();
    }
    if (cleanPatch.password !== undefined) {
      cleanPatch.password = String(cleanPatch.password).trim() || DEFAULT_STUDENT_PASSWORD;
    }
    if (cleanPatch.photoUrl !== undefined) {
      const trimmedPhoto = String(cleanPatch.photoUrl).trim();
      cleanPatch.photoUrl = trimmedPhoto || undefined;
    }
    if (cleanPatch.classId && !cleanPatch.className) {
      const cls = db.classes.find((c) => c.id === cleanPatch.classId);
      if (cls) cleanPatch.className = cls.name;
    } else if (cleanPatch.className && !cleanPatch.classId) {
      const cls = db.classes.find(
        (c) => c.name.trim().toLowerCase() === cleanPatch.className!.trim().toLowerCase()
      );
      if (cls) cleanPatch.classId = cls.id;
    }

    db.students[idx] = { ...db.students[idx], ...cleanPatch, id: db.students[idx].id };
    saveDatabase(db);
    res.json(db.students[idx]);
  });

  app.delete('/api/students/:id', (req, res) => {
    db.students = db.students.filter((s) => s.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Teachers CRUD
  app.get('/api/teachers', (_req, res) => {
    res.json(db.teachers ?? []);
  });

  app.post('/api/teachers', (req, res) => {
    const body = (req.body ?? {}) as Omit<Teacher, 'id' | 'createdAt'>;
    if (!Array.isArray(db.teachers)) db.teachers = [];
    const created: Teacher = {
      id: makeServerId('tch'),
      nip: String(body.nip ?? '').trim(),
      name: String(body.name ?? '').trim(),
      email: String(body.email ?? '').trim(),
      username: String(body.username ?? '').trim().toLowerCase(),
      password: String(body.password ?? '').trim() || DEFAULT_TEACHER_PASSWORD,
      subject: String(body.subject ?? '').trim(),
      classNames: Array.isArray(body.classNames)
        ? body.classNames.map((c) => String(c).trim()).filter(Boolean)
        : [],
      photoUrl: body.photoUrl ? String(body.photoUrl).trim() : undefined,
      status: body.status === 'suspended' ? 'suspended' : 'active',
      createdAt: new Date().toISOString(),
    };
    db.teachers.unshift(created);
    saveDatabase(db);
    res.json(created);
  });

  app.put('/api/teachers/:id', (req, res) => {
    if (!Array.isArray(db.teachers)) db.teachers = [];
    const body = (req.body ?? {}) as Partial<Teacher> & { originalUsername?: string };
    const { originalUsername, ...patch } = body;
    let idx = db.teachers.findIndex((t) => t.id === req.params.id);
    if (idx === -1 && originalUsername) {
      idx = db.teachers.findIndex(
        (t) => t.username.trim().toLowerCase() === originalUsername.trim().toLowerCase()
      );
    }
    if (idx === -1) return res.status(404).json({ error: 'Data guru tidak ditemukan.' });
    const cleanPatch: Partial<Teacher> = { ...patch };
    if (cleanPatch.nip !== undefined) cleanPatch.nip = String(cleanPatch.nip).trim();
    if (cleanPatch.name !== undefined) cleanPatch.name = String(cleanPatch.name).trim();
    if (cleanPatch.email !== undefined) cleanPatch.email = String(cleanPatch.email).trim();
    if (cleanPatch.username !== undefined) {
      cleanPatch.username = String(cleanPatch.username).trim().toLowerCase();
    }
    if (cleanPatch.password !== undefined) {
      cleanPatch.password = String(cleanPatch.password).trim() || DEFAULT_TEACHER_PASSWORD;
    }
    if (cleanPatch.subject !== undefined) cleanPatch.subject = String(cleanPatch.subject).trim();
    if (cleanPatch.classNames !== undefined) {
      cleanPatch.classNames = Array.isArray(cleanPatch.classNames)
        ? cleanPatch.classNames.map((c) => String(c).trim()).filter(Boolean)
        : [];
    }
    if ('photoUrl' in cleanPatch) {
      cleanPatch.photoUrl = cleanPatch.photoUrl ? String(cleanPatch.photoUrl).trim() : undefined;
    }
    db.teachers[idx] = { ...db.teachers[idx], ...cleanPatch, id: db.teachers[idx].id };
    saveDatabase(db);
    res.json(db.teachers[idx]);
  });

  app.delete('/api/teachers/:id', (req, res) => {
    if (!Array.isArray(db.teachers)) db.teachers = [];
    db.teachers = db.teachers.filter((t) => t.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Questions CRUD & Bulk Import
  app.post('/api/questions', (req, res) => {
    const body = req.body as Omit<Question, 'id' | 'createdAt'>;
    const created: Question = {
      ...body,
      id: makeServerId('q'),
      createdAt: new Date().toISOString(),
    };
    db.questions.unshift(created);
    saveDatabase(db);
    res.json(created);
  });

  app.post('/api/questions/bulk', (req, res) => {
    const items = (req.body.questions ?? []) as Array<Omit<Question, 'id' | 'createdAt'>>;
    const examId = req.body.examId as string | undefined;
    const now = new Date().toISOString();
    const created: Question[] = items.map((item) => ({
      ...item,
      id: makeServerId('q'),
      createdAt: now,
    }));
    db.questions = [...created, ...db.questions];

    if (examId) {
      const exam = db.exams.find((e) => e.id === examId);
      if (exam) {
        exam.questionIds = [...exam.questionIds, ...created.map((q) => q.id)];
      }
    }

    saveDatabase(db);
    res.json(created);
  });

  app.put('/api/questions/:id', (req, res) => {
    const idx = db.questions.findIndex((q) => q.id === req.params.id);
    if (idx === -1) {
      const createdQuestion = {
        subject: 'Umum',
        topic: 'Umum',
        difficulty: 'sedang',
        type: 'multiple_choice',
        prompt: '',
        options: [],
        correctAnswer: 0,
        weight: 10,
        createdAt: new Date().toISOString(),
        ...req.body,
        id: req.params.id,
      };
      if ('imageUrl' in req.body && (!req.body.imageUrl || !String(req.body.imageUrl).trim())) {
        delete createdQuestion.imageUrl;
      }
      db.questions.push(createdQuestion);
      saveDatabase(db);
      return res.json(createdQuestion);
    }
    const nextQuestion = { ...db.questions[idx], ...req.body, id: req.params.id };
    if ('imageUrl' in req.body && (!req.body.imageUrl || !String(req.body.imageUrl).trim())) {
      delete nextQuestion.imageUrl;
    }
    db.questions[idx] = nextQuestion;
    saveDatabase(db);
    res.json(db.questions[idx]);
  });

  app.delete('/api/questions/:id', (req, res) => {
    db.questions = db.questions.filter((q) => q.id !== req.params.id);
    db.exams = db.exams.map((e) => ({
      ...e,
      questionIds: e.questionIds.filter((qid) => qid !== req.params.id),
    }));
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/questions/bulk-delete', (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? (req.body.ids as unknown[]).filter((v): v is string => typeof v === 'string')
      : [];
    const idSet = new Set(ids);
    if (idSet.size === 0) {
      return res.json({ ok: true, deletedCount: 0 });
    }
    const beforeCount = db.questions.length;
    db.questions = db.questions.filter((q) => !idSet.has(q.id));
    db.exams = db.exams.map((e) => ({
      ...e,
      questionIds: e.questionIds.filter((qid) => !idSet.has(qid)),
    }));
    saveDatabase(db);
    res.json({ ok: true, deletedCount: beforeCount - db.questions.length });
  });

  app.post('/api/questions/bulk-subject', (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? (req.body.ids as unknown[]).filter((v): v is string => typeof v === 'string')
      : [];
    const subject = String(req.body?.subject ?? '').trim();
    const idSet = new Set(ids);
    if (idSet.size === 0 || !subject) {
      return res.json({ ok: true, updatedCount: 0 });
    }
    let updatedCount = 0;
    db.questions = db.questions.map((q) => {
      if (!idSet.has(q.id)) return q;
      updatedCount += 1;
      return { ...q, subject };
    });
    saveDatabase(db);
    res.json({ ok: true, updatedCount });
  });

  app.post('/api/questions/bulk-category', (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? (req.body.ids as unknown[]).filter((v): v is string => typeof v === 'string')
      : [];
    const category = String(req.body?.category ?? '').trim();
    const idSet = new Set(ids);
    if (idSet.size === 0) {
      return res.json({ ok: true, updatedCount: 0 });
    }
    let updatedCount = 0;
    db.questions = db.questions.map((q) => {
      if (!idSet.has(q.id)) return q;
      updatedCount += 1;
      return { ...q, category: category || undefined };
    });
    saveDatabase(db);
    res.json({ ok: true, updatedCount });
  });

  // Exams CRUD
  app.post('/api/exams', (req, res) => {
    const body = req.body as Omit<Exam, 'id' | 'createdAt'>;
    const created: Exam = {
      ...body,
      id: makeServerId('exam'),
      createdAt: new Date().toISOString(),
    };
    db.exams.unshift(created);
    saveDatabase(db);
    res.json(created);
  });

  app.put('/api/exams/:id', (req, res) => {
    const idx = db.exams.findIndex((e) => e.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    db.exams[idx] = { ...db.exams[idx], ...req.body, id: req.params.id };
    saveDatabase(db);
    res.json(db.exams[idx]);
  });

  app.delete('/api/exams/:id', (req, res) => {
    db.exams = db.exams.filter((e) => e.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Submit Exam & Auto-Grade
  app.post('/api/results', (req, res) => {
    const {
      examId,
      studentId,
      studentName,
      studentNisn,
      className,
      answers,
      tabSwitches,
      violations,
      durationSpentSeconds,
    } = req.body;

    const exam = db.exams.find((e) => e.id === examId);
    if (!exam) return res.status(404).json({ error: 'Ujian tidak ditemukan.' });

    const examQuestions = exam.questionIds
      .map((id) => db.questions.find((q) => q.id === id))
      .filter((q): q is Question => Boolean(q));

    const graded = gradeExamQuestions(examQuestions, answers);

    const result: ExamResult = {
      id: makeServerId('res'),
      examId: exam.id,
      examTitle: exam.title,
      subject: exam.subject,
      studentId,
      studentName,
      studentNisn,
      className,
      answers: answers ?? {},
      essayScores: graded.essayScores,
      score: graded.score,
      correctCount: graded.correctCount,
      totalQuestions: graded.totalQuestions,
      passed: graded.score >= exam.kkm,
      tabSwitches: Number(tabSwitches || 0),
      violations: Number(violations || 0),
      durationSpentSeconds: Number(durationSpentSeconds || 0),
      needsManualGrading: graded.needsManualGrading,
      submittedAt: new Date().toISOString(),
    };

    db.results.unshift(result);
    saveDatabase(db);
    res.json(result);
  });

  // Manual Essay Grading
  app.put('/api/results/:id/grade', (req, res) => {
    const idx = db.results.findIndex((r) => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Hasil ujian tidak ditemukan.' });

    const result = db.results[idx];
    const exam = db.exams.find((e) => e.id === result.examId);
    const essayScores = (req.body.essayScores ?? {}) as Record<string, number>;
    const essayNotes = (req.body.essayNotes ?? {}) as Record<string, string>;

    if (exam) {
      const examQuestions = exam.questionIds
        .map((id) => db.questions.find((q) => q.id === id))
        .filter((q): q is Question => Boolean(q));

      const graded = gradeExamQuestions(examQuestions, result.answers, essayScores);

      db.results[idx] = {
        ...result,
        essayScores,
        essayNotes,
        score: graded.score,
        correctCount: graded.correctCount,
        totalQuestions: graded.totalQuestions,
        passed: graded.score >= exam.kkm,
        needsManualGrading: false,
      };
    }

    saveDatabase(db);
    res.json(db.results[idx]);
  });

  app.delete('/api/results/:id', (req, res) => {
    db.results = db.results.filter((r) => r.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Announcements
  app.post('/api/announcements', (req, res) => {
    const body = req.body as Omit<Announcement, 'id' | 'createdAt'>;
    const created: Announcement = {
      ...body,
      id: makeServerId('ann'),
      createdAt: new Date().toISOString(),
    };
    db.announcements.unshift(created);
    saveDatabase(db);
    res.json(created);
  });

  app.delete('/api/announcements/:id', (req, res) => {
    db.announcements = db.announcements.filter((a) => a.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Settings
  app.put('/api/settings', (req, res) => {
    db.settings = { ...db.settings, ...req.body };
    saveDatabase(db);
    res.json(db.settings);
  });

  // AI Question Generator (Super Admin / Administrator only)
  app.post('/api/ai/generate-questions', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Partial<AiGenerateQuestionsInput> & {
        auth?: {
          role?: string;
          accountType?: string;
          isSuperAdmin?: boolean;
          isPremium?: boolean;
          subscriptionPlan?: string;
        };
      };

      const role = body.auth?.role;
      const accountType = body.auth?.accountType;
      const isAuthorized =
        role === 'admin' &&
        accountType !== 'teacher' &&
        accountType !== 'student' &&
        body.auth?.isSuperAdmin !== false;

      if (!isAuthorized) {
        return res.status(403).json({
          error:
            'Fitur Premium Khusus Administrator — Hubungi Super Admin untuk mengakses Generator Soal AI.',
        });
      }

      const subject = String(body.subject ?? '').trim();
      const topicOrStimulus = String(body.topicOrStimulus ?? '').trim();
      if (!subject) {
        return res.status(400).json({ error: 'Mata pelajaran wajib diisi.' });
      }
      if (!topicOrStimulus) {
        return res.status(400).json({
          error: 'Topik/materi atau teks wacana wajib diisi agar AI dapat menyusun soal.',
        });
      }

      const result = await generateQuestionsWithGemini({
        subject,
        gradeLevel: String(body.gradeLevel ?? 'Umum').trim() || 'Umum',
        topicOrStimulus,
        count: Math.max(1, Math.min(50, Math.round(Number(body.count) || 5))),
        questionType: body.questionType ?? 'multiple_choice',
        difficulty: body.difficulty ?? 'sedang',
        defaultWeight: Number(body.defaultWeight) || 10,
        includeStimulus: Boolean(body.includeStimulus),
        includeExplanation: body.includeExplanation !== false,
      });

      if (!Array.isArray(result.questions) || result.questions.length === 0) {
        return res.status(502).json({
          error: `Model AI (${result.modelUsed}) tidak menghasilkan butir soal valid setelah pemetaan.`,
          model: result.modelUsed,
        });
      }

      return res.json({
        questions: result.questions,
        model: result.modelUsed,
      });
    } catch (err) {
      const typedErr = err as Error & {
        statusCode?: number;
        details?: string;
        model?: string;
      };
      const status =
        typedErr?.statusCode && typedErr.statusCode >= 400 ? typedErr.statusCode : 500;
      console.error('[API /api/ai/generate-questions] Error:', {
        status,
        model: typedErr?.model,
        message: typedErr?.message,
        details: typedErr?.details,
      });
      return res.status(status).json({
        error: typedErr?.message || 'Gagal memproses Generator Soal AI.',
        details: typedErr?.details,
        model: typedErr?.model,
      });
    }
  });

  // AI Question & Answer Key Auditor (Admin / Guru only — strictly blocked for students)
  app.post('/api/ai/audit-questions', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        examTitle?: string;
        subject?: string;
        questions?: Question[];
        auth?: {
          role?: string;
          accountType?: string;
        };
      };

      const isAuthorized =
        body.auth?.role === 'admin' && body.auth?.accountType !== 'student';
      if (!isAuthorized) {
        return res.status(403).json({
          error: 'Fitur AI Korektor Soal & Kunci hanya tersedia untuk akun Pengawas / Admin / Guru.',
        });
      }

      const questions = Array.isArray(body.questions) ? body.questions : [];
      if (questions.length === 0) {
        return res.status(400).json({
          error: 'Belum ada butir soal untuk diaudit.',
        });
      }
      if (questions.length > 100) {
        return res.status(400).json({
          error: 'Maksimal 100 butir soal dapat diaudit sekaligus.',
        });
      }

      const result = await auditQuestionsWithGemini({
        examTitle: String(body.examTitle ?? '').trim(),
        subject: String(body.subject ?? '').trim(),
        questions,
      });

      return res.json(result);
    } catch (err) {
      const typedErr = err as Error & {
        statusCode?: number;
        details?: string;
        model?: string;
      };
      const status =
        typedErr?.statusCode && typedErr.statusCode >= 400 ? typedErr.statusCode : 500;
      console.error('[API /api/ai/audit-questions] Error:', {
        status,
        model: typedErr?.model,
        message: typedErr?.message,
        details: typedErr?.details,
      });
      return res.status(status).json({
        error: typedErr?.message || 'Gagal memproses AI Korektor Soal & Kunci.',
        details: typedErr?.details,
        model: typedErr?.model,
      });
    }
  });

  // Cloud Snapshot Restore / Reset
  app.post('/api/cloud/restore', (req, res) => {
    if (req.body.resetDemo) {
      db = createSeedDatabase();
      saveDatabase(db);
      return res.json(db);
    }
    const incoming = req.body.database as CbtDatabase | undefined;
    if (!incoming || !Array.isArray(incoming.questions) || !Array.isArray(incoming.exams)) {
      return res.status(400).json({ error: 'Format snapshot backup tidak valid.' });
    }
    db = incoming;
    saveDatabase(db);
    res.json(db);
  });

  // Serve MediaPipe Tasks Vision WASM locally so AI Camera Proctoring matches exact SDK version
  const mediapipeWasmDir = path.resolve(
    __dirname,
    'node_modules/@mediapipe/tasks-vision/wasm'
  );
  if (fs.existsSync(mediapipeWasmDir)) {
    app.use(
      '/mediapipe-wasm',
      express.static(mediapipeWasmDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
          } else if (filePath.endsWith('.js')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          }
        },
      })
    );
  }

  // Ensure unmatched /api/* routes return JSON 404 instead of SPA HTML
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `Endpoint API tidak ditemukan: ${req.method} ${req.originalUrl}`,
    });
  });

  // Vite middleware for dev, static dist for prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CBT Online server running at http://localhost:${PORT}`);
  });
}

startServer();
