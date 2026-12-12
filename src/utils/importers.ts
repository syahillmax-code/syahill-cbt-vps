import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type { DifficultyLevel, ExamResult, Question, QuestionType, Student } from '../types';
import {
  DEFAULT_STUDENT_PASSWORD,
  generateUniqueFirstNameUsername,
} from '../data/kelas7StudentsSeed';
import { uploadImageBlobToCloudinary } from '../lib/cloudinary';
import { blobToDataUrl, compressBlobForUpload } from './imageCompression';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeAnswerLetter(raw: unknown, optionCount: number): number {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return 0;
  const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
  if (s in letterMap && letterMap[s] < optionCount) {
    return letterMap[s];
  }
  const num = Number.parseInt(s, 10);
  if (!Number.isNaN(num)) {
    if (num >= 1 && num <= optionCount) return num - 1;
    if (num >= 0 && num < optionCount) return num;
  }
  return 0;
}

function normalizeQuestionType(raw: unknown): QuestionType {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('kompleks') || s.includes('multi') || s === 'mc_complex' || s === 'multiple_select') {
    return 'multiple_select';
  }
  if (s.includes('benar') || s.includes('true') || s === 'tf' || s === 'true_false') {
    return 'true_false';
  }
  if (s.includes('cocok') || s.includes('jodoh') || s.includes('match')) {
    return 'matching';
  }
  if (s.includes('urut') || s.includes('order')) {
    return 'ordering';
  }
  if (s.includes('drag') || s.includes('seret') || s === 'drag_drop_text') {
    return 'drag_drop_text';
  }
  if (s.includes('rumpang') || s.includes('cloze') || s.includes('hilang') || s === 'cloze_select') {
    return 'cloze_select';
  }
  if (s.includes('numerik') || s.includes('angka') || s.includes('numeric')) {
    return 'numerical';
  }
  if (s.includes('deskripsi') || s.includes('wacana') || s.includes('info') || s === 'description') {
    return 'description';
  }
  if (s.includes('isian') || s.includes('short')) {
    return 'short_answer';
  }
  if (s.includes('esai') || s.includes('essay') || s.includes('uraian')) {
    return 'essay';
  }
  return 'multiple_choice';
}

function normalizeDifficulty(raw: unknown): DifficultyLevel {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('sulit') || s.includes('hard')) return 'sulit';
  if (s.includes('sedang') || s.includes('medium')) return 'sedang';
  return 'mudah';
}

/**
 * Parses an uploaded Excel (.xlsx/.xls) or CSV file into CBT Question objects.
 * Supports all 11 CBT & Moodle interactive question types plus Stimulus.
 */
export async function parseQuestionsFromExcelFile(
  file: File,
  fallbackSubject = 'Umum'
): Promise<Omit<Question, 'id' | 'createdAt'>[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File Excel tidak memiliki sheet yang valid.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const questions: Omit<Question, 'id' | 'createdAt'>[] = [];

  for (const row of rows) {
    const map: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      map[k.trim().toLowerCase()] = v;
    }

    const stimulus = String(
      map['wacana'] ?? map['stimulus'] ?? map['bacaan'] ?? ''
    ).trim();

    const prompt = String(
      map['pertanyaan'] ??
        map['soal'] ??
        map['question'] ??
        map['teks soal'] ??
        map['prompt'] ??
        ''
    ).trim();

    if (!prompt && !stimulus) continue;

    const qType = normalizeQuestionType(map['tipe'] ?? map['type'] ?? map['jenis']);
    const cleanFallbackSubject = fallbackSubject.trim() || 'Umum';
    const rawExcelSubject = String(
      map['mata pelajaran'] ?? map['mapel'] ?? map['subject'] ?? ''
    ).trim();
    const subject =
      rawExcelSubject &&
      !(
        rawExcelSubject.toLowerCase() === 'umum' &&
        cleanFallbackSubject.toLowerCase() !== 'umum'
      )
        ? rawExcelSubject
        : cleanFallbackSubject;
    const topic = String(map['topik'] ?? map['materi'] ?? map['topic'] ?? 'Umum').trim() || 'Umum';
    const difficulty = normalizeDifficulty(map['tingkat'] ?? map['kesulitan'] ?? map['difficulty']);
    const weightRaw = Number(map['bobot'] ?? map['skor'] ?? map['weight'] ?? (qType === 'description' ? 0 : 10));
    const weight =
      qType === 'description'
        ? 0
        : Number.isFinite(weightRaw) && weightRaw > 0
          ? weightRaw
          : 10;
    const explanation = String(map['pembahasan'] ?? map['penjelasan'] ?? map['explanation'] ?? '').trim();

    const optA = String(map['a'] ?? map['opsi a'] ?? map['pilihan a'] ?? map['option a'] ?? '').trim();
    const optB = String(map['b'] ?? map['opsi b'] ?? map['pilihan b'] ?? map['option b'] ?? '').trim();
    const optC = String(map['c'] ?? map['opsi c'] ?? map['pilihan c'] ?? map['option c'] ?? '').trim();
    const optD = String(map['d'] ?? map['opsi d'] ?? map['pilihan d'] ?? map['option d'] ?? '').trim();
    const optE = String(map['e'] ?? map['opsi e'] ?? map['pilihan e'] ?? map['option e'] ?? '').trim();
    const rawOpts = [optA, optB, optC, optD, optE].filter((o) => o !== '');
    const rawKey = map['kunci'] ?? map['kunci jawaban'] ?? map['jawaban'] ?? map['answer'] ?? 'A';

    // Optional structured JSON column for full round-trip fidelity
    let extraJson: Record<string, unknown> | null = null;
    const rawExtra = String(map['data interaktif'] ?? map['config'] ?? '').trim();
    if (rawExtra.startsWith('{')) {
      try {
        extraJson = JSON.parse(rawExtra) as Record<string, unknown>;
      } catch {
        extraJson = null;
      }
    }

    if (qType === 'description') {
      questions.push({
        subject,
        topic,
        difficulty,
        type: 'description',
        stimulus: stimulus || undefined,
        prompt: prompt || stimulus,
        options: [],
        correctAnswer: '',
        weight: 0,
        explanation: explanation || undefined,
      });
    } else if (qType === 'numerical') {
      let answer = 0;
      let tolerance = 0;
      let unit = '';
      if (extraJson && typeof extraJson.answer === 'number') {
        answer = extraJson.answer;
        tolerance = Number(extraJson.tolerance ?? 0);
        unit = String(extraJson.unit ?? '');
      } else {
        const keyStr = String(rawKey).trim();
        const pmMatch = keyStr.match(/^(-?\d+(?:[.,]\d+)?)\s*(?:\+\/-|±)\s*(\d+(?:[.,]\d+)?)\s*(.*)$/);
        if (pmMatch) {
          answer = Number(pmMatch[1].replace(',', '.')) || 0;
          tolerance = Number(pmMatch[2].replace(',', '.')) || 0;
          unit = pmMatch[3]?.trim() ?? '';
        } else {
          answer = Number(keyStr.replace(',', '.')) || 0;
          tolerance = Number(optA.replace(',', '.')) || 0;
          unit = optB;
        }
      }
      questions.push({
        subject,
        topic,
        difficulty,
        type: 'numerical',
        stimulus: stimulus || undefined,
        prompt,
        options: [],
        correctAnswer: String(answer),
        numericalConfig: { answer, tolerance, unit: unit || undefined },
        weight,
        explanation,
      });
    } else if (qType === 'matching') {
      let pairs = Array.isArray(extraJson?.matchingPairs)
        ? (extraJson!.matchingPairs as Array<{ left: string; right: string }>)
        : [];
      if (pairs.length === 0) {
        pairs = rawOpts
          .map((entry) => {
            const parts = entry.split(/=>|::|->|\|/);
            return {
              left: (parts[0] ?? '').trim(),
              right: (parts[1] ?? '').trim(),
            };
          })
          .filter((p) => p.left && p.right);
      }
      if (pairs.length === 0) {
        pairs = [
          { left: 'Item 1', right: 'Pasangan 1' },
          { left: 'Item 2', right: 'Pasangan 2' },
        ];
      }
      questions.push({
        subject,
        topic,
        difficulty,
        type: 'matching',
        stimulus: stimulus || undefined,
        prompt,
        options: [],
        correctAnswer: '',
        matchingPairs: pairs,
        weight,
        explanation,
      });
    } else if (qType === 'ordering') {
      const steps =
        rawOpts.length >= 2 ? rawOpts : ['Langkah 1', 'Langkah 2', 'Langkah 3'];
      questions.push({
        subject,
        topic,
        difficulty,
        type: 'ordering',
        stimulus: stimulus || undefined,
        prompt,
        options: steps,
        correctAnswer: steps.map((_, i) => i),
        weight,
        explanation,
      });
    } else if (qType === 'cloze_select') {
      let blanks = Array.isArray(extraJson?.clozeBlanks)
        ? (extraJson!.clozeBlanks as Array<{ index: number; choices: string[]; correctIndex: number }>)
        : [];
      if (blanks.length === 0) {
        const keyList = String(rawKey)
          .split(/[,;]+/)
          .map((k) => k.trim())
          .filter(Boolean);
        blanks = rawOpts.map((entry, idx) => {
          const clean = entry.replace(/^\d+\s*:\s*/, '');
          const rawChoices = clean
            .split(/[|;]/)
            .map((c) => c.trim())
            .filter(Boolean);
          let correctIndex = 0;
          const choices = rawChoices.map((c, cIdx) => {
            if (c.startsWith('*')) {
              correctIndex = cIdx;
              return c.slice(1).trim();
            }
            return c;
          });
          if (keyList[idx]) {
            const matchIdx = choices.findIndex(
              (c) => c.toLowerCase() === keyList[idx].toLowerCase()
            );
            if (matchIdx >= 0) correctIndex = matchIdx;
          }
          return {
            index: idx + 1,
            choices: choices.length >= 2 ? choices : ['Opsi 1', 'Opsi 2'],
            correctIndex,
          };
        });
      }
      questions.push({
        subject,
        topic,
        difficulty,
        type: 'cloze_select',
        stimulus: stimulus || undefined,
        prompt,
        options: [],
        correctAnswer: '',
        clozeBlanks: blanks,
        weight,
        explanation,
      });
    } else if (qType === 'drag_drop_text') {
      let answers: Array<{ index: number; text: string }> = [];
      let distractors: string[] = [];
      if (extraJson && extraJson.dragDropItems) {
        const cfg = extraJson.dragDropItems as {
          answers?: Array<{ index: number; text: string }>;
          distractors?: string[];
        };
        answers = cfg.answers ?? [];
        distractors = cfg.distractors ?? [];
      } else {
        const keyParts = String(rawKey)
          .split(/[,;|]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        answers = keyParts.map((text, idx) => ({ index: idx + 1, text }));
        distractors = rawOpts
          .flatMap((o) => o.split(/[,;|]+/).map((s) => s.trim()))
          .filter(Boolean);
      }
      questions.push({
        subject,
        topic,
        difficulty,
        type: 'drag_drop_text',
        stimulus: stimulus || undefined,
        prompt,
        options: [],
        correctAnswer: '',
        dragDropItems: { answers, distractors },
        weight,
        explanation,
      });
    } else if (qType === 'true_false') {
      const statements = [optA, optB, optC, optD, optE].filter(
        (o) => o !== '' && o.toLowerCase() !== 'benar' && o.toLowerCase() !== 'salah'
      );
      const finalStatements = statements.length > 0 ? statements : [prompt];
      const finalPrompt =
        statements.length > 0
          ? prompt
          : 'Tentukan Benar atau Salah untuk pernyataan berikut:';

      const keyParts = String(rawKey)
        .split(/[,;|]+/)
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean);

      const keys = finalStatements.map((_, idx) => {
        const token = keyParts[idx] ?? keyParts[0] ?? 'benar';
        return token === 'salah' || token === 's' || token === 'false' || token === '1' ? 1 : 0;
      });

      questions.push({
        subject,
        topic,
        difficulty,
        type: 'true_false',
        stimulus: stimulus || undefined,
        prompt: finalPrompt,
        options: finalStatements,
        correctAnswer: keys,
        weight,
        explanation,
      });
    } else if (qType === 'short_answer' || qType === 'essay') {
      questions.push({
        subject,
        topic,
        difficulty,
        type: qType,
        stimulus: stimulus || undefined,
        prompt,
        options: [],
        correctAnswer: String(rawKey).trim(),
        weight,
        explanation,
      });
    } else {
      const finalOptions = rawOpts.length >= 2 ? rawOpts : ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'];

      if (qType === 'multiple_select') {
        const parts = String(rawKey)
          .split(/[,;|]+/)
          .map((p) => normalizeAnswerLetter(p, finalOptions.length));
        const unique = Array.from(new Set(parts)).sort((a, b) => a - b);
        questions.push({
          subject,
          topic,
          difficulty,
          type: 'multiple_select',
          stimulus: stimulus || undefined,
          prompt,
          options: finalOptions,
          correctAnswer: unique.length > 0 ? unique : [0],
          weight,
          explanation,
        });
      } else {
        questions.push({
          subject,
          topic,
          difficulty,
          type: 'multiple_choice',
          stimulus: stimulus || undefined,
          prompt,
          options: finalOptions,
          correctAnswer: normalizeAnswerLetter(rawKey, finalOptions.length),
          weight,
          explanation,
        });
      }
    }
  }

  return questions;
}

/**
 * Generates and downloads an Excel template for importing CBT questions.
 */
export function downloadQuestionExcelTemplate(): void {
  const sampleRows = [
    {
      'Mata Pelajaran': 'Pendidikan Agama Islam',
      Topik: 'Kosakata Bahasa Arab',
      Kesulitan: 'Mudah',
      Tipe: 'Pilihan Ganda',
      Wacana: '',
      Pertanyaan: 'Bahasa Arab dari "guru" adalah ...',
      'Opsi A': 'تاجر',
      'Opsi B': 'طبيب',
      'Opsi C': 'مدرس',
      'Opsi D': 'طالب',
      'Opsi E': '',
      Kunci: 'C',
      Bobot: 10,
      Pembahasan: 'مدرس (Mudarris) berarti guru.',
      'Data Interaktif': '',
    },
    {
      'Mata Pelajaran': 'IPA Terpadu',
      Topik: 'Fisika Dasar',
      Kesulitan: 'Mudah',
      Tipe: 'Benar / Salah',
      Wacana: '',
      Pertanyaan: 'Tentukan Benar atau Salah untuk setiap pernyataan berikut:',
      'Opsi A': 'Percepatan gravitasi bumi rata-rata sekitar 9,8 m/s^2.',
      'Opsi B': 'Air mendidih pada suhu 50 derajat Celcius di tekanan 1 atm.',
      'Opsi C': 'Satuan SI untuk gaya adalah Newton (N).',
      'Opsi D': '',
      'Opsi E': '',
      Kunci: 'Benar, Salah, Benar',
      Bobot: 15,
      Pembahasan: 'Titik didih air pada tekanan 1 atm adalah 100 derajat Celcius.',
      'Data Interaktif': '',
    },
    {
      'Mata Pelajaran': 'Ilmu Pengetahuan Sosial',
      Topik: 'Ibu Kota Negara',
      Kesulitan: 'Mudah',
      Tipe: 'Mencocokkan',
      Wacana: '',
      Pertanyaan: 'Pasangkan negara berikut dengan ibu kotanya secara tepat:',
      'Opsi A': 'Indonesia => Nusantara / Jakarta',
      'Opsi B': 'Jepang => Tokyo',
      'Opsi C': 'Korea Selatan => Seoul',
      'Opsi D': '',
      'Opsi E': '',
      Kunci: '',
      Bobot: 15,
      Pembahasan: 'Setiap pasangan bernilai proporsional.',
      'Data Interaktif': '',
    },
    {
      'Mata Pelajaran': 'Biologi',
      Topik: 'Metamorfosis',
      Kesulitan: 'Sedang',
      Tipe: 'Mengurutkan',
      Wacana: '',
      Pertanyaan: 'Urutkan tahapan metamorfosis sempurna pada kupu-kupu dari awal:',
      'Opsi A': 'Telur',
      'Opsi B': 'Larva (Ulat)',
      'Opsi C': 'Pupa (Kepompong)',
      'Opsi D': 'Imago (Kupu-kupu dewasa)',
      'Opsi E': '',
      Kunci: '1,2,3,4',
      Bobot: 10,
      Pembahasan: 'Metamorfosis sempurna melalui 4 tahap berurutan.',
      'Data Interaktif': '',
    },
    {
      'Mata Pelajaran': 'Bahasa Indonesia',
      Topik: 'Kalimat Rumpang',
      Kesulitan: 'Sedang',
      Tipe: 'Rumpang Dropdown',
      Wacana: '',
      Pertanyaan: 'Proses tumbuhan membuat makanan sendiri disebut [[1]] dengan bantuan [[2]].',
      'Opsi A': '*fotosintesis | respirasi | transpirasi',
      'Opsi B': 'oksigen | *klorofil | nitrogen',
      'Opsi C': '',
      'Opsi D': '',
      'Opsi E': '',
      Kunci: 'fotosintesis, klorofil',
      Bobot: 10,
      Pembahasan: 'Fotosintesis memerlukan klorofil dan cahaya matahari.',
      'Data Interaktif': '',
    },
    {
      'Mata Pelajaran': 'Matematika',
      Topik: 'Aritmatika',
      Kesulitan: 'Mudah',
      Tipe: 'Numerik',
      Wacana: '',
      Pertanyaan: 'Hitunglah luas lingkaran berjari-jari 10 cm (gunakan $\\pi = 3.14$).',
      'Opsi A': '0.5',
      'Opsi B': 'cm^2',
      'Opsi C': '',
      'Opsi D': '',
      'Opsi E': '',
      Kunci: '314',
      Bobot: 10,
      Pembahasan: '$L = 3.14 \\times 10^2 = 314$ cm².',
      'Data Interaktif': '',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 22 },
    { wch: 18 },
    { wch: 12 },
    { wch: 18 },
    { wch: 24 },
    { wch: 44 },
    { wch: 26 },
    { wch: 26 },
    { wch: 26 },
    { wch: 22 },
    { wch: 12 },
    { wch: 20 },
    { wch: 8 },
    { wch: 32 },
    { wch: 24 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Soal CBT');
  XLSX.writeFile(wb, 'Template_Soal_CBT_Syahill.xlsx');
}

export function exportQuestionsToExcel(questions: Question[], filename = 'Bank_Soal_CBT.xlsx'): void {
  const letters = ['A', 'B', 'C', 'D', 'E'];
  const rows = questions.map((q, index) => {
    let keyStr = '';
    let optCols = [q.options[0] ?? '', q.options[1] ?? '', q.options[2] ?? '', q.options[3] ?? '', q.options[4] ?? ''];
    let extraStr = '';

    if (q.type === 'multiple_choice') {
      keyStr = letters[Number(q.correctAnswer)] ?? 'A';
    } else if (q.type === 'true_false') {
      const arr = Array.isArray(q.correctAnswer)
        ? q.correctAnswer
        : [Number(q.correctAnswer) || 0];
      keyStr = arr.map((v) => (Number(v) === 0 ? 'Benar' : 'Salah')).join(', ');
    } else if (q.type === 'multiple_select' && Array.isArray(q.correctAnswer)) {
      keyStr = q.correctAnswer.map((i) => letters[i]).join(', ');
    } else if (q.type === 'matching' && q.matchingPairs) {
      optCols = [0, 1, 2, 3, 4].map((i) =>
        q.matchingPairs![i] ? `${q.matchingPairs![i].left} => ${q.matchingPairs![i].right}` : ''
      );
      extraStr = JSON.stringify({ matchingPairs: q.matchingPairs });
    } else if (q.type === 'ordering') {
      keyStr = q.options.map((_, i) => i + 1).join(',');
    } else if (q.type === 'cloze_select' && q.clozeBlanks) {
      optCols = [0, 1, 2, 3, 4].map((i) => {
        const b = q.clozeBlanks![i];
        if (!b) return '';
        return b.choices.map((c, cIdx) => (cIdx === b.correctIndex ? `*${c}` : c)).join(' | ');
      });
      keyStr = q.clozeBlanks.map((b) => b.choices[b.correctIndex] ?? '').join(', ');
      extraStr = JSON.stringify({ clozeBlanks: q.clozeBlanks });
    } else if (q.type === 'drag_drop_text' && q.dragDropItems) {
      keyStr = q.dragDropItems.answers.map((a) => a.text).join(', ');
      optCols = [0, 1, 2, 3, 4].map((i) => q.dragDropItems!.distractors[i] ?? '');
      extraStr = JSON.stringify({ dragDropItems: q.dragDropItems });
    } else if (q.type === 'numerical' && q.numericalConfig) {
      keyStr = String(q.numericalConfig.answer);
      optCols = [String(q.numericalConfig.tolerance ?? 0), q.numericalConfig.unit ?? '', '', '', ''];
      extraStr = JSON.stringify(q.numericalConfig);
    } else if (q.type === 'description') {
      keyStr = '-';
    } else {
      keyStr = String(q.correctAnswer ?? '');
    }

    // Guard Excel 32k cell limit
    if (extraStr.length > 30000) extraStr = '';

    return {
      No: index + 1,
      'Mata Pelajaran': q.subject,
      Topik: q.topic,
      Kesulitan: q.difficulty,
      Tipe: q.type,
      Wacana: q.stimulus ?? '',
      Pertanyaan: q.prompt,
      'Opsi A': optCols[0],
      'Opsi B': optCols[1],
      'Opsi C': optCols[2],
      'Opsi D': optCols[3],
      'Opsi E': optCols[4],
      Kunci: keyStr,
      Bobot: q.weight,
      Pembahasan: q.explanation ?? '',
      'Data Interaktif': extraStr,
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bank Soal');
  XLSX.writeFile(wb, filename);
}

/**
 * Moodle / Moody Cloud Aiken Format Parser:
 * Question text
 * A. Option 1
 * B. Option 2
 * C. Option 3
 * D. Option 4
 * ANSWER: C
 */
export function parseAikenFormat(
  rawText: string,
  subject = 'Umum',
  topic = 'Impor Aiken'
): Omit<Question, 'id' | 'createdAt'>[] {
  const blocks = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  const parsed: Omit<Question, 'id' | 'createdAt'>[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 3) continue;

    const promptLines: string[] = [];
    const options: string[] = [];
    const explanationLines: string[] = [];
    let answerIdx = 0;

    for (const line of lines) {
      if (isTeacherDiscussionSectionHeader(line)) continue;
      const teacherKeyExp = parseTeacherKeyAndExplanationLine(line);
      if (teacherKeyExp) {
        if (teacherKeyExp.key) {
          answerIdx = normalizeAnswerLetter(teacherKeyExp.key, Math.max(options.length, 4));
        }
        if (teacherKeyExp.explanation) {
          explanationLines.push(teacherKeyExp.explanation);
        }
        continue;
      }

      const optMatch = line.match(/^([A-Ea-e])[.)]\s*(.+)$/);
      const ansMatch = line.match(/^ANSWER\s*:\s*([A-Ea-e])(?:\s*(?:—|–|-|:)\s*(.+))?$/i);
      if (ansMatch) {
        answerIdx = normalizeAnswerLetter(ansMatch[1], Math.max(options.length, 4));
        if (ansMatch[2]?.trim()) {
          explanationLines.push(ansMatch[2].trim());
        }
      } else if (optMatch) {
        options.push(optMatch[2].trim());
      } else if (options.length === 0) {
        promptLines.push(line);
      }
    }

    if (promptLines.length > 0 && options.length >= 2) {
      parsed.push({
        subject,
        topic,
        difficulty: 'sedang',
        type: 'multiple_choice',
        prompt: promptLines.join(' '),
        options,
        correctAnswer: Math.min(answerIdx, options.length - 1),
        weight: 10,
        explanation: explanationLines.join('\n').trim() || '',
      });
    }
  }

  return parsed;
}

export function exportAikenFormat(questions: Question[]): string {
  const letters = ['A', 'B', 'C', 'D', 'E'];
  return questions
    .filter((q) => q.type === 'multiple_choice' && q.options.length >= 2)
    .map((q) => {
      const opts = q.options.map((o, i) => `${letters[i]}. ${o}`).join('\n');
      const ans = letters[Number(q.correctAnswer) || 0] ?? 'A';
      return `${q.prompt}\n${opts}\nANSWER: ${ans}`;
    })
    .join('\n\n');
}

/**
 * Moodle / Moody Cloud GIFT Format Parser:
 * ::Title:: Question text {=Correct ~Wrong1 ~Wrong2 ~Wrong3}
 * or True/False: Question text {T} / {TRUE} / {FALSE}
 */
export function parseGiftFormat(
  rawText: string,
  subject = 'Umum',
  topic = 'Impor GIFT'
): Omit<Question, 'id' | 'createdAt'>[] {
  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');

  const blocks = cleaned
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  const parsed: Omit<Question, 'id' | 'createdAt'>[] = [];

  for (const block of blocks) {
    const match = block.match(/^(?:::(.+?)::)?\s*([\s\S]*?)\{([\s\S]*?)\}\s*$/);
    if (!match) continue;
    const titleTopic = match[1]?.trim() || topic;
    const prompt = match[2].trim();
    const answerBlock = match[3].trim();

    if (!prompt) continue;

    if (/^(T|TRUE|F|FALSE)$/i.test(answerBlock)) {
      const isTrue = /^(T|TRUE)$/i.test(answerBlock);
      parsed.push({
        subject,
        topic: titleTopic,
        difficulty: 'mudah',
        type: 'true_false',
        prompt: 'Tentukan Benar atau Salah untuk pernyataan berikut:',
        options: [prompt],
        correctAnswer: [isTrue ? 0 : 1],
        weight: 10,
      });
      continue;
    }

    const tokens = answerBlock
      .split(/(?=[=~])/)
      .map((t) => t.trim())
      .filter(Boolean);

    const options: string[] = [];
    const correctIndices: number[] = [];

    tokens.forEach((tok) => {
      if (tok.startsWith('=')) {
        correctIndices.push(options.length);
        options.push(tok.slice(1).split('#')[0].trim());
      } else if (tok.startsWith('~')) {
        options.push(tok.slice(1).split('#')[0].trim());
      }
    });

    if (options.length >= 2) {
      parsed.push({
        subject,
        topic: titleTopic,
        difficulty: 'sedang',
        type: correctIndices.length > 1 ? 'multiple_select' : 'multiple_choice',
        prompt,
        options,
        correctAnswer:
          correctIndices.length > 1 ? correctIndices : (correctIndices[0] ?? 0),
        weight: 10,
      });
    } else if (tokens.length === 1 && tokens[0].startsWith('=')) {
      parsed.push({
        subject,
        topic: titleTopic,
        difficulty: 'sedang',
        type: 'short_answer',
        prompt,
        options: [],
        correctAnswer: tokens[0].slice(1).trim(),
        weight: 10,
      });
    }
  }

  return parsed;
}

function inferImageMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    case 'bmp':
      return 'image/bmp';
    case 'png':
    default:
      return 'image/png';
  }
}

function isSupportedImageFilename(filename: string): boolean {
  if (!filename || !filename.includes('.')) return true;
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext);
}

interface ExtractedXmlImage {
  name: string;
  path: string;
  dataUri: string;
}

function extractBase64FilesFromElement(
  el: Element | null,
  directOnly = false
): ExtractedXmlImage[] {
  if (!el) return [];
  const files: ExtractedXmlImage[] = [];
  const candidates = directOnly
    ? Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'file')
    : Array.from(el.querySelectorAll('file'));

  for (const child of candidates) {
    const encoding = (child.getAttribute('encoding') ?? '').toLowerCase();
    if (encoding !== 'base64') continue;
    const name = (child.getAttribute('name') ?? 'image.png').trim();
    const path = (child.getAttribute('path') ?? '/').trim();
    if (!isSupportedImageFilename(name)) continue;
    const b64 = (child.textContent ?? '').replace(/\s+/g, '');
    if (!b64) continue;
    const mime = inferImageMimeType(name);
    files.push({
      name,
      path,
      dataUri: `data:${mime};base64,${b64}`,
    });
  }
  return files;
}

function findMatchingXmlFile(
  rawRef: string,
  localFiles: ExtractedXmlImage[],
  fallbackFiles: ExtractedXmlImage[]
): ExtractedXmlImage | undefined {
  const cleanRef = rawRef.split('?')[0].split('#')[0].replace(/^\/+/, '');
  let decodedRef = cleanRef;
  try {
    decodedRef = decodeURIComponent(cleanRef);
  } catch {
    decodedRef = cleanRef;
  }
  const baseName = decodedRef.split('/').pop() ?? decodedRef;
  const lowerBase = baseName.toLowerCase();

  const searchIn = (list: ExtractedXmlImage[]): ExtractedXmlImage | undefined => {
    return (
      list.find((f) => {
        const full = `${f.path.replace(/^\/+|\/+$/g, '')}/${f.name}`.replace(/^\/+/, '');
        return f.name === decodedRef || f.name === cleanRef || full === decodedRef || full === cleanRef;
      }) ??
      list.find((f) => f.name === baseName) ??
      list.find((f) => f.name.toLowerCase() === lowerBase)
    );
  };

  return searchIn(localFiles) ?? searchIn(fallbackFiles);
}

function resolveMoodlePluginFiles(
  rawHtml: string,
  localFiles: ExtractedXmlImage[],
  fallbackFiles: ExtractedXmlImage[] = []
): string {
  if (!rawHtml || !rawHtml.includes('@@PLUGINFILE@@')) return rawHtml;
  return rawHtml.replace(/@@PLUGINFILE@@\/([^\s"'<>]+)/gi, (fullMatch, fileRef: string) => {
    const matched = findMatchingXmlFile(fileRef, localFiles, fallbackFiles);
    return matched ? matched.dataUri : fullMatch;
  });
}

function extractImageFromHtmlAndFiles(
  rawHtml: string,
  localFiles: ExtractedXmlImage[],
  fallbackFiles: ExtractedXmlImage[] = []
): string | undefined {
  const resolvedHtml = resolveMoodlePluginFiles(rawHtml, localFiles, fallbackFiles);

  if (resolvedHtml && /<img\b/i.test(resolvedHtml) && typeof DOMParser !== 'undefined') {
    const htmlDoc = new DOMParser().parseFromString(`<div>${resolvedHtml}</div>`, 'text/html');
    const imgs = Array.from(htmlDoc.querySelectorAll('img'));
    for (const img of imgs) {
      const src = img.getAttribute('src') ?? '';
      if (src.startsWith('data:image/')) {
        return src;
      }
      if (src.includes('@@PLUGINFILE@@/')) {
        const rawName = src.split('@@PLUGINFILE@@/').pop() ?? '';
        const matched = findMatchingXmlFile(rawName, localFiles, fallbackFiles);
        if (matched) return matched.dataUri;
      }
    }
  }
  return localFiles[0]?.dataUri;
}

function cleanMoodleHtml(rawHtml: string): string {
  if (!rawHtml) return '';

  // Normalize Moodle TeX delimiters \( ... \) and \[ ... \] to $ ... $ / $$ ... $$
  let normalized = rawHtml
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`);

  if (typeof DOMParser !== 'undefined') {
    const prepped = normalized
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
      .replace(/<li(?:\s[^>]*)?>/gi, '• ')
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<img\b[^>]*>/gi, '');

    const doc = new DOMParser().parseFromString(`<div>${prepped}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    const text = root ? (root.textContent ?? '') : prepped.replace(/<[^>]*>/g, '');
    return text
      .replace(/\u00A0/g, ' ')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return normalized
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getDirectChild(parent: Element, tagName: string): Element | null {
  const target = tagName.toLowerCase();
  for (const child of Array.from(parent.children)) {
    if (child.tagName.toLowerCase() === target) {
      return child;
    }
  }
  return null;
}

function getDirectChildren(parent: Element, tagName: string): Element[] {
  const target = tagName.toLowerCase();
  return Array.from(parent.children).filter((c) => c.tagName.toLowerCase() === target);
}

function getChildText(parent: Element | null, childTag = 'text'): string {
  if (!parent) return '';
  const el = getDirectChild(parent, childTag);
  return el?.textContent ?? '';
}

/**
 * Moodle XML (.xml) Format Parser using DOMParser:
 * Supports multichoice (single & multi-select), truefalse, matching,
 * shortanswer, numerical, essay, description, HTML cleanup, and base64 <file> images.
 */
export function parseMoodleXmlFormat(
  rawXml: string,
  subject = 'Umum',
  topic = 'Impor Moodle XML'
): Omit<Question, 'id' | 'createdAt'>[] {
  const trimmed = rawXml.trim();
  if (!trimmed) return [];

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'text/xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error(
      'Format XML tidak valid. Pastikan file merupakan ekspor Moodle XML (<quiz>...</quiz>) yang utuh.'
    );
  }

  const root = doc.documentElement;
  const questionEls =
    root && root.tagName.toLowerCase() === 'quiz'
      ? getDirectChildren(root, 'question')
      : Array.from(doc.querySelectorAll('question'));

  const parsed: Omit<Question, 'id' | 'createdAt'>[] = [];
  let activeTopic = topic;

  for (const qEl of questionEls) {
    const moodleType = (qEl.getAttribute('type') ?? '').trim().toLowerCase();

    if (moodleType === 'category') {
      const catEl = getDirectChild(qEl, 'category');
      const catRaw = getChildText(catEl, 'text').trim();
      const catLeaf = catRaw.split('/').map((s) => s.trim()).filter(Boolean).pop();
      if (catLeaf && (!topic.trim() || topic === 'Impor Bank Soal' || topic === 'Impor Moodle XML')) {
        activeTopic = catLeaf;
      }
      continue;
    }

    const questionFiles = extractBase64FilesFromElement(qEl, true);
    const qTextEl = getDirectChild(qEl, 'questiontext');
    const qRawHtml = getChildText(qTextEl, 'text');
    const qTextFiles = extractBase64FilesFromElement(qTextEl, false);
    const qResolvedHtml = resolveMoodlePluginFiles(qRawHtml, qTextFiles, questionFiles);
    const promptText = cleanMoodleHtml(qResolvedHtml);
    const imageUrl = extractImageFromHtmlAndFiles(qResolvedHtml, qTextFiles, questionFiles);

    const feedbackEl = getDirectChild(qEl, 'generalfeedback');
    const explanation = cleanMoodleHtml(getChildText(feedbackEl, 'text'));

    const defaultGradeEl = getDirectChild(qEl, 'defaultgrade');
    const rawGrade = Number((defaultGradeEl?.textContent ?? '').replace(',', '.'));
    const weight =
      moodleType === 'description'
        ? 0
        : Number.isFinite(rawGrade) && rawGrade > 0
          ? Math.round(rawGrade * 100) / 100
          : 10;

    if (moodleType === 'multichoice') {
      const singleEl = getDirectChild(qEl, 'single');
      const singleVal = (singleEl?.textContent ?? 'true').trim().toLowerCase();
      const explicitMulti = singleVal === 'false' || singleVal === '0';

      const answerEls = getDirectChildren(qEl, 'answer');
      const options: string[] = [];
      const optionImages: string[] = [];
      const positiveIndices: number[] = [];
      let bestFraction = -Infinity;
      let bestIndex = 0;

      answerEls.forEach((ansEl) => {
        const fraction = Number((ansEl.getAttribute('fraction') ?? '0').replace(',', '.')) || 0;
        const ansRawHtml = getChildText(ansEl, 'text');
        const ansFiles = extractBase64FilesFromElement(ansEl, false);
        const ansResolvedHtml = resolveMoodlePluginFiles(ansRawHtml, ansFiles, questionFiles);
        const ansText = cleanMoodleHtml(ansResolvedHtml);
        const ansImg = extractImageFromHtmlAndFiles(ansResolvedHtml, ansFiles, questionFiles);

        if (!ansText && !ansImg) return;

        const idx = options.length;
        options.push(ansText);
        optionImages.push(ansImg ?? '');

        if (fraction > 0) {
          positiveIndices.push(idx);
        }
        if (fraction > bestFraction) {
          bestFraction = fraction;
          bestIndex = idx;
        }
      });

      if (options.length === 0) continue;

      const isMultiSelect = explicitMulti || positiveIndices.length > 1;
      const hasAnyOptionImg = optionImages.some((img) => img !== '');

      parsed.push({
        subject,
        topic: activeTopic,
        difficulty: 'sedang',
        type: isMultiSelect ? 'multiple_select' : 'multiple_choice',
        prompt: promptText || (imageUrl ? 'Perhatikan gambar berikut dengan saksama:' : ''),
        imageUrl,
        options,
        optionImages: hasAnyOptionImg ? optionImages : undefined,
        correctAnswer: isMultiSelect
          ? positiveIndices.length > 0
            ? positiveIndices
            : [0]
          : bestIndex,
        weight,
        explanation,
      });
    } else if (moodleType === 'truefalse') {
      const answerEls = getDirectChildren(qEl, 'answer');
      let isTrue = true;
      let bestFraction = -Infinity;

      for (const ansEl of answerEls) {
        const fraction = Number((ansEl.getAttribute('fraction') ?? '0').replace(',', '.')) || 0;
        const ansText = cleanMoodleHtml(getChildText(ansEl, 'text')).toLowerCase();
        if (fraction > bestFraction) {
          bestFraction = fraction;
          isTrue = !(ansText === 'false' || ansText === 'salah' || ansText === 'f' || ansText === '0');
        }
      }

      if (!promptText && !imageUrl) continue;

      parsed.push({
        subject,
        topic: activeTopic,
        difficulty: 'mudah',
        type: 'true_false',
        prompt: 'Tentukan Benar atau Salah untuk pernyataan berikut:',
        imageUrl,
        options: [promptText || 'Pernyataan pada gambar'],
        correctAnswer: [isTrue ? 0 : 1],
        weight,
        explanation,
      });
    } else if (moodleType === 'matching' || moodleType === 'ddmatch') {
      const subEls = getDirectChildren(qEl, 'subquestion');
      const pairs: Array<{ left: string; right: string }> = [];

      for (const subEl of subEls) {
        const left = cleanMoodleHtml(getChildText(subEl, 'text'));
        const ansEl = getDirectChild(subEl, 'answer');
        const right = cleanMoodleHtml(getChildText(ansEl, 'text'));
        if (left && right) {
          pairs.push({ left, right });
        }
      }

      if (pairs.length === 0) continue;

      parsed.push({
        subject,
        topic: activeTopic,
        difficulty: 'sedang',
        type: 'matching',
        prompt: promptText || 'Pasangkan setiap pernyataan berikut dengan jawaban yang tepat:',
        imageUrl,
        options: [],
        correctAnswer: '',
        matchingPairs: pairs,
        weight,
        explanation,
      });
    } else if (moodleType === 'shortanswer') {
      const answerEls = getDirectChildren(qEl, 'answer');
      let bestAnswer = '';
      let bestFraction = -Infinity;

      for (const ansEl of answerEls) {
        const fraction = Number((ansEl.getAttribute('fraction') ?? '0').replace(',', '.')) || 0;
        const text = cleanMoodleHtml(getChildText(ansEl, 'text'));
        if (text && fraction > bestFraction) {
          bestFraction = fraction;
          bestAnswer = text;
        }
      }

      if (!promptText && !imageUrl) continue;

      parsed.push({
        subject,
        topic: activeTopic,
        difficulty: 'sedang',
        type: 'short_answer',
        prompt: promptText,
        imageUrl,
        options: [],
        correctAnswer: bestAnswer,
        weight,
        explanation,
      });
    } else if (moodleType === 'numerical') {
      const answerEls = getDirectChildren(qEl, 'answer');
      let bestVal = 0;
      let bestTolerance = 0;
      let bestFraction = -Infinity;

      for (const ansEl of answerEls) {
        const fraction = Number((ansEl.getAttribute('fraction') ?? '0').replace(',', '.')) || 0;
        const rawNum = cleanMoodleHtml(getChildText(ansEl, 'text')).replace(',', '.');
        const val = Number.parseFloat(rawNum);
        const tolEl = getDirectChild(ansEl, 'tolerance');
        const tol = Number.parseFloat((tolEl?.textContent ?? '0').replace(',', '.')) || 0;
        if (!Number.isNaN(val) && fraction > bestFraction) {
          bestFraction = fraction;
          bestVal = val;
          bestTolerance = Math.abs(tol);
        }
      }

      const unitsEl = getDirectChild(qEl, 'units');
      const firstUnitEl = unitsEl ? getDirectChild(unitsEl, 'unit') : null;
      const unitNameEl = firstUnitEl ? getDirectChild(firstUnitEl, 'unit_name') : null;
      const unit = unitNameEl?.textContent?.trim() || undefined;

      if (!promptText && !imageUrl) continue;

      parsed.push({
        subject,
        topic: activeTopic,
        difficulty: 'sedang',
        type: 'numerical',
        prompt: promptText,
        imageUrl,
        options: [],
        correctAnswer: String(bestVal),
        numericalConfig: {
          answer: bestVal,
          tolerance: bestTolerance,
          unit,
        },
        weight,
        explanation,
      });
    } else if (moodleType === 'essay') {
      const graderInfoEl = getDirectChild(qEl, 'graderinfo');
      const graderNote = cleanMoodleHtml(getChildText(graderInfoEl, 'text'));
      if (!promptText && !imageUrl) continue;

      parsed.push({
        subject,
        topic: activeTopic,
        difficulty: 'sulit',
        type: 'essay',
        prompt: promptText,
        imageUrl,
        options: [],
        correctAnswer: '',
        weight,
        explanation: explanation || graderNote,
      });
    } else if (moodleType === 'description') {
      if (!promptText && !imageUrl) continue;

      parsed.push({
        subject,
        topic: activeTopic,
        difficulty: 'mudah',
        type: 'description',
        prompt: promptText,
        imageUrl,
        options: [],
        correctAnswer: '',
        weight: 0,
        explanation: explanation || undefined,
      });
    }
  }

  return parsed;
}

interface DocxSegment {
  text: string;
  images: string[];
}

type DocxBlock =
  | { kind: 'line'; text: string; images: string[]; isHeading: boolean }
  | {
      kind: 'list';
      ordered: boolean;
      items: Array<{ text: string; images: string[]; subBlocks: DocxBlock[] }>;
    }
  | {
      kind: 'table';
      rows: Array<{ cells: Array<{ text: string; images: string[]; segments: DocxSegment[] }> }>;
    };

const WORD_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORD_MAIN_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function getZipEntryCaseInsensitive(zip: JSZip, targetPath: string): JSZip.JSZipObject | null {
  const direct = zip.file(targetPath);
  if (direct) return direct;
  const lowerTarget = targetPath.toLowerCase();
  const matchedKey = Object.keys(zip.files).find((k) => k.toLowerCase() === lowerTarget);
  return matchedKey ? zip.file(matchedKey) : null;
}

function normalizeWordRelTarget(rawTarget: string): string {
  const cleaned = rawTarget.replace(/\\/g, '/').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('/word/')) {
    return cleaned.slice(1);
  }
  if (cleaned.startsWith('/')) {
    return cleaned.slice(1);
  }
  if (cleaned.startsWith('../')) {
    return cleaned.replace(/^(\.\.\/)+/, '');
  }
  if (cleaned.startsWith('word/')) {
    return cleaned;
  }
  return `word/${cleaned}`;
}

function inferMimeTypeFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'bmp':
      return 'image/bmp';
    case 'svg':
      return 'image/svg+xml';
    case 'tif':
    case 'tiff':
      return 'image/tiff';
    default:
      return 'image/png';
  }
}

function isSupportedMediaPath(filePath: string): boolean {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  return ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext);
}

function getXmlAttr(el: Element, attrName: string, nsUri?: string): string {
  if (nsUri) {
    const byNs = el.getAttributeNS(nsUri, attrName);
    if (byNs) return byNs;
  }
  return (
    el.getAttribute(`r:${attrName}`) ??
    el.getAttribute(`w:${attrName}`) ??
    el.getAttribute(`o:${attrName}`) ??
    el.getAttribute(`w14:${attrName}`) ??
    el.getAttribute(attrName) ??
    ''
  );
}

function getDirectChildrenByLocalName(el: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (child.nodeType === Node.ELEMENT_NODE && (child as Element).localName === localName) {
      out.push(child as Element);
    }
  }
  return out;
}

function resolveAlternateContentBranches(altEl: Element): Element[] {
  const choices = getDirectChildrenByLocalName(altEl, 'Choice');
  const fallbacks = getDirectChildrenByLocalName(altEl, 'Fallback');
  return [...choices, ...fallbacks];
}

function collectImageRelIdsFromNode(rootEl: Element): string[] {
  const rIds: string[] = [];
  const seenInNode = new Set<string>();

  const walk = (el: Element) => {
    if (el.localName === 'AlternateContent') {
      const branches = resolveAlternateContentBranches(el);
      for (const branch of branches) {
        const beforeCount = rIds.length;
        walk(branch);
        if (rIds.length > beforeCount) break;
      }
      return;
    }
    if (el.localName === 'blip' || el.localName === 'svgBlip') {
      const id =
        getXmlAttr(el, 'embed', WORD_REL_NS) ||
        getXmlAttr(el, 'link', WORD_REL_NS) ||
        getXmlAttr(el, 'id', WORD_REL_NS);
      if (id && !seenInNode.has(id)) {
        seenInNode.add(id);
        rIds.push(id);
      }
    } else if (el.localName === 'imagedata' || el.localName === 'fill') {
      const id =
        getXmlAttr(el, 'id', WORD_REL_NS) ||
        getXmlAttr(el, 'relid') ||
        getXmlAttr(el, 'embed', WORD_REL_NS);
      if (id && !seenInNode.has(id)) {
        seenInNode.add(id);
        rIds.push(id);
      }
    }
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = el.childNodes[i];
      if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child as Element);
      }
    }
  };

  walk(rootEl);
  return rIds;
}

interface WordNumberingLevel {
  numFmt: string;
  lvlText: string;
  start: number;
}

interface WordNumberingResolver {
  resolvePrefix: (numId: string, ilvl: number, plainText: string) => string;
}

function parseWordNumberingXml(numberingXml: string | null): WordNumberingResolver {
  const abstractLevels = new Map<string, Map<number, WordNumberingLevel>>();
  const numToAbstract = new Map<string, { abstractNumId: string; startOverrides: Map<number, number> }>();

  if (numberingXml) {
    const doc = new DOMParser().parseFromString(numberingXml, 'application/xml');
    const allEls = Array.from(doc.getElementsByTagName('*'));
    for (const el of allEls) {
      if (el.localName === 'abstractNum') {
        const absId = getXmlAttr(el, 'abstractNumId', WORD_MAIN_NS);
        if (!absId) continue;
        const lvlMap = new Map<number, WordNumberingLevel>();
        for (const lvlEl of getDirectChildrenByLocalName(el, 'lvl')) {
          const ilvlStr = getXmlAttr(lvlEl, 'ilvl', WORD_MAIN_NS);
          const ilvl = Number.parseInt(ilvlStr || '0', 10);
          const startEl = getDirectChildrenByLocalName(lvlEl, 'start')[0];
          const fmtEl = getDirectChildrenByLocalName(lvlEl, 'numFmt')[0];
          const txtEl = getDirectChildrenByLocalName(lvlEl, 'lvlText')[0];
          const start = Number.parseInt(
            startEl ? getXmlAttr(startEl, 'val', WORD_MAIN_NS) || '1' : '1',
            10
          );
          const numFmt = fmtEl ? getXmlAttr(fmtEl, 'val', WORD_MAIN_NS) : 'decimal';
          const lvlText = txtEl ? getXmlAttr(txtEl, 'val', WORD_MAIN_NS) : '';
          lvlMap.set(ilvl, {
            numFmt: numFmt || 'decimal',
            lvlText: lvlText || '',
            start: Number.isFinite(start) ? start : 1,
          });
        }
        abstractLevels.set(absId, lvlMap);
      } else if (el.localName === 'num') {
        const numId = getXmlAttr(el, 'numId', WORD_MAIN_NS);
        const absRefEl = getDirectChildrenByLocalName(el, 'abstractNumId')[0];
        const absId = absRefEl ? getXmlAttr(absRefEl, 'val', WORD_MAIN_NS) : '';
        if (!numId || !absId) continue;
        const startOverrides = new Map<number, number>();
        for (const ovEl of getDirectChildrenByLocalName(el, 'lvlOverride')) {
          const ilvl = Number.parseInt(getXmlAttr(ovEl, 'ilvl', WORD_MAIN_NS) || '0', 10);
          const startOvEl = getDirectChildrenByLocalName(ovEl, 'startOverride')[0];
          const val = startOvEl ? Number.parseInt(getXmlAttr(startOvEl, 'val', WORD_MAIN_NS), 10) : NaN;
          if (Number.isFinite(val)) {
            startOverrides.set(ilvl, val);
          }
        }
        numToAbstract.set(numId, { abstractNumId: absId, startOverrides });
      }
    }
  }

  const counters = new Map<string, number>();

  return {
    resolvePrefix: (numId: string, ilvl: number, plainText: string): string => {
      if (!numId || !plainText.trim()) return '';
      const trimmed = plainText.trim();
      // Do not double-prefix if author already typed "1. ", "A. ", or checkbox
      if (
        /^\d+[.)]\s*/.test(trimmed) ||
        /^[A-Ea-e][.)]\s*/.test(trimmed) ||
        /^[☐□☑✓✔]/.test(trimmed)
      ) {
        return '';
      }

      const numDef = numToAbstract.get(numId);
      const lvlDef = numDef ? abstractLevels.get(numDef.abstractNumId)?.get(ilvl) : undefined;
      const startVal = numDef?.startOverrides.get(ilvl) ?? lvlDef?.start ?? 1;
      const counterKey = `${numId}:${ilvl}`;
      const nextVal = (counters.get(counterKey) ?? startVal - 1) + 1;
      counters.set(counterKey, nextVal);

      // Reset deeper sub-levels on the same list ID
      for (const k of Array.from(counters.keys())) {
        if (k.startsWith(`${numId}:`)) {
          const lvlNum = Number.parseInt(k.split(':')[1] ?? '0', 10);
          if (lvlNum > ilvl) counters.delete(k);
        }
      }

      const fmt = (lvlDef?.numFmt ?? 'decimal').toLowerCase();
      const lvlTxt = lvlDef?.lvlText ?? '';
      if (fmt === 'bullet') {
        if (/[☐□\u2610\u25A1\uF0A8\uF071]/.test(lvlTxt)) {
          return '☐ ';
        }
        if (/[☑✓✔\u2611\uF0FE]/.test(lvlTxt)) {
          return '☑ ';
        }
        return '• ';
      }
      if (fmt === 'upperletter' || fmt === 'lowerletter') {
        const letter = String.fromCharCode(65 + ((nextVal - 1) % 26));
        return `${letter}. `;
      }
      if (fmt === 'decimal' || fmt === 'decimalzero') {
        return `${nextVal}. `;
      }
      return '';
    },
  };
}

function extractInlineImageUrlsFromText(rawText: string): { cleanText: string; inlineImages: string[] } {
  const inlineImages: string[] = [];
  let cleanText = rawText;

  // Extract HTML <img ... src="..."> tags
  cleanText = cleanText.replace(
    /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))[^>]*>/gi,
    (_m, s1, s2, s3) => {
      const src = (s1 || s2 || s3 || '').trim();
      if (src && (/^https?:\/\//i.test(src) || /^data:image\//i.test(src))) {
        inlineImages.push(src);
      }
      return ' ';
    }
  );

  // Extract Markdown ![alt](https://...) image syntax
  cleanText = cleanText.replace(
    /!\[[^\]]*\]\((https?:\/\/[^\s)]+|data:image\/[^\s)]+)\)/gi,
    (_m, src) => {
      const url = (src || '').trim();
      if (url) inlineImages.push(url);
      return ' ';
    }
  );

  return {
    cleanText: cleanText.replace(/[ \t]+/g, ' ').trim(),
    inlineImages,
  };
}

async function parseDocxParagraphSegments(
  pEl: Element,
  resolveImageUrlByRelId: (rId: string) => Promise<string | null>,
  numbering: WordNumberingResolver
): Promise<{ segments: DocxSegment[]; isHeading: boolean }> {
  const segments: DocxSegment[] = [{ text: '', images: [] }];
  let isHeading = false;
  let numId = '';
  let ilvl = 0;

  const pPrEl = getDirectChildrenByLocalName(pEl, 'pPr')[0];
  if (pPrEl) {
    const pStyleEl = getDirectChildrenByLocalName(pPrEl, 'pStyle')[0];
    const styleVal = pStyleEl ? getXmlAttr(pStyleEl, 'val', WORD_MAIN_NS) : '';
    if (/^(?:heading|judul|title|subtitle)/i.test(styleVal)) {
      isHeading = true;
    }
    const numPrEl = getDirectChildrenByLocalName(pPrEl, 'numPr')[0];
    if (numPrEl) {
      const numIdEl = getDirectChildrenByLocalName(numPrEl, 'numId')[0];
      const ilvlEl = getDirectChildrenByLocalName(numPrEl, 'ilvl')[0];
      numId = numIdEl ? getXmlAttr(numIdEl, 'val', WORD_MAIN_NS) : '';
      ilvl = ilvlEl ? Number.parseInt(getXmlAttr(ilvlEl, 'val', WORD_MAIN_NS) || '0', 10) : 0;
    }
  }

  const appendImages = async (rIds: string[]) => {
    for (const rId of rIds) {
      const url = await resolveImageUrlByRelId(rId);
      if (url && !segments[segments.length - 1].images.includes(url)) {
        segments[segments.length - 1].images.push(url);
      }
    }
  };

  const walkRunContent = async (el: Element) => {
    for (let i = 0; i < el.childNodes.length; i++) {
      const node = el.childNodes[i];
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const child = node as Element;
      const name = child.localName;

      if (name === 'rPr' || name === 'del') continue;

      if (name === 'AlternateContent') {
        const branches = resolveAlternateContentBranches(child);
        const rIdsFromAlt = collectImageRelIdsFromNode(child);
        if (rIdsFromAlt.length > 0) {
          await appendImages(rIdsFromAlt);
        }
        if (branches[0]) {
          await walkRunContent(branches[0]);
        }
        continue;
      }

      if (name === 't' || name === 'delText') {
        segments[segments.length - 1].text += child.textContent ?? '';
        continue;
      }

      if (name === 'tab') {
        segments[segments.length - 1].text += '  ';
        continue;
      }

      if (name === 'br' || name === 'cr') {
        segments.push({ text: '', images: [] });
        continue;
      }

      if (name === 'sym') {
        const charCode = getXmlAttr(child, 'char', WORD_MAIN_NS).toUpperCase();
        if (['F0A8', '2610', '00A8', 'F071'].includes(charCode)) {
          segments[segments.length - 1].text += '☐ ';
        } else if (['F0FE', '2611', '2612'].includes(charCode)) {
          segments[segments.length - 1].text += '☑ ';
        }
        continue;
      }

      if (name === 'drawing' || name === 'pict' || name === 'object') {
        const rIds = collectImageRelIdsFromNode(child);
        await appendImages(rIds);
        continue;
      }

      await walkRunContent(child);
    }
  };

  const walkParagraphChildren = async (containerEl: Element) => {
    for (let i = 0; i < containerEl.childNodes.length; i++) {
      const node = containerEl.childNodes[i];
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const child = node as Element;
      const name = child.localName;

      if (
        name === 'pPr' ||
        name === 'del' ||
        name === 'bookmarkStart' ||
        name === 'bookmarkEnd' ||
        name === 'proofErr'
      ) {
        continue;
      }

      if (name === 'AlternateContent') {
        const branches = resolveAlternateContentBranches(child);
        const rIdsFromAlt = collectImageRelIdsFromNode(child);
        if (rIdsFromAlt.length > 0) {
          await appendImages(rIdsFromAlt);
        }
        if (branches[0]) {
          await walkParagraphChildren(branches[0]);
        }
        continue;
      }

      if (name === 'sdt') {
        const sdtPr = getDirectChildrenByLocalName(child, 'sdtPr')[0];
        if (sdtPr) {
          const cbEl = Array.from(sdtPr.getElementsByTagName('*')).find(
            (n) => n.localName === 'checkbox'
          );
          if (cbEl) {
            const checkedEl = Array.from(cbEl.getElementsByTagName('*')).find(
              (n) => n.localName === 'checked'
            );
            const isChecked =
              checkedEl && getXmlAttr(checkedEl, 'val') === '1';
            segments[segments.length - 1].text += isChecked ? '☑ ' : '☐ ';
          }
        }
        const sdtContent = getDirectChildrenByLocalName(child, 'sdtContent')[0];
        if (sdtContent) await walkParagraphChildren(sdtContent);
        continue;
      }

      if (name === 'r') {
        await walkRunContent(child);
        continue;
      }

      if (name === 'drawing' || name === 'pict' || name === 'object') {
        const rIds = collectImageRelIdsFromNode(child);
        await appendImages(rIds);
        continue;
      }

      if (name === 'hyperlink' || name === 'ins' || name === 'smartTag' || name === 'fldSimple') {
        await walkParagraphChildren(child);
        continue;
      }

      if (name === 'oMath' || name === 'oMathPara') {
        const mathText = Array.from(child.getElementsByTagName('*'))
          .filter((n) => n.localName === 't')
          .map((n) => n.textContent ?? '')
          .join('');
        if (mathText) {
          segments[segments.length - 1].text += mathText;
        }
      }
    }
  };

  await walkParagraphChildren(pEl);

  const normalized = segments
    .map((seg) => {
      const raw = seg.text.replace(/\u00A0/g, ' ').replace(/[ \t]+/g, ' ').trim();
      const { cleanText, inlineImages } = extractInlineImageUrlsFromText(raw);
      return {
        text: cleanText,
        images: [...seg.images, ...inlineImages],
      };
    })
    .filter((seg) => seg.text.length > 0 || seg.images.length > 0);

  if (numId && numId !== '0') {
    const firstTextSeg = normalized.find((s) => s.text.length > 0);
    if (firstTextSeg) {
      const prefix = numbering.resolvePrefix(numId, ilvl, firstTextSeg.text);
      if (prefix) {
        firstTextSeg.text = `${prefix}${firstTextSeg.text}`;
      }
    }
  }

  return { segments: normalized, isHeading };
}

async function parseDocxTableBlock(
  tblEl: Element,
  resolveImageUrlByRelId: (rId: string) => Promise<string | null>,
  numbering: WordNumberingResolver
): Promise<DocxBlock> {
  const rows: Array<{ cells: Array<{ text: string; images: string[]; segments: DocxSegment[] }> }> = [];

  const collectParagraphsInCell = async (containerEl: Element, outSegs: DocxSegment[]) => {
    for (let i = 0; i < containerEl.childNodes.length; i++) {
      const node = containerEl.childNodes[i];
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const child = node as Element;
      if (child.localName === 'p') {
        const { segments } = await parseDocxParagraphSegments(child, resolveImageUrlByRelId, numbering);
        outSegs.push(...segments);
      } else if (child.localName === 'sdt') {
        const sdtContent = getDirectChildrenByLocalName(child, 'sdtContent')[0];
        if (sdtContent) await collectParagraphsInCell(sdtContent, outSegs);
      } else if (child.localName === 'tbl') {
        // Flatten any nested table cells cleanly in vertical order
        const nestedRows = getDirectChildrenByLocalName(child, 'tr');
        for (const nr of nestedRows) {
          for (const nc of getDirectChildrenByLocalName(nr, 'tc')) {
            await collectParagraphsInCell(nc, outSegs);
          }
        }
      }
    }
  };

  const trEls = getDirectChildrenByLocalName(tblEl, 'tr');
  for (const tr of trEls) {
    const tcEls = getDirectChildrenByLocalName(tr, 'tc');
    const cells: Array<{ text: string; images: string[]; segments: DocxSegment[] }> = [];
    for (const tc of tcEls) {
      const segs: DocxSegment[] = [];
      await collectParagraphsInCell(tc, segs);
      cells.push({
        text: segs.map((s) => s.text).filter(Boolean).join('\n').trim(),
        images: segs.flatMap((s) => s.images),
        segments: segs,
      });
    }
    if (cells.length > 0) {
      rows.push({ cells });
    }
  }

  return { kind: 'table', rows };
}

async function parseWordXmlWithJsZip(
  file: File,
  onProgress?: (status: string) => void
): Promise<{ blocks: DocxBlock[]; uniqueImagesUploaded: number }> {
  const zip = await JSZip.loadAsync(file);

  // 1. Parse word/_rels/document.xml.rels to map rId -> word/media/... path (or external image URL)
  const relMap = new Map<string, string>();
  const externalRelMap = new Map<string, string>();
  const relsFile = getZipEntryCaseInsensitive(zip, 'word/_rels/document.xml.rels');
  if (relsFile) {
    const relsXml = await relsFile.async('text');
    const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
    const relEls = Array.from(relsDoc.getElementsByTagName('*')).filter(
      (el) => el.localName === 'Relationship'
    );
    for (const rel of relEls) {
      const id = rel.getAttribute('Id') ?? '';
      const target = rel.getAttribute('Target') ?? '';
      const targetMode = rel.getAttribute('TargetMode') ?? '';
      const relType = rel.getAttribute('Type') ?? '';
      if (!id || !target) continue;
      if (targetMode === 'External') {
        if (
          relType.includes('/image') &&
          (/^https?:\/\//i.test(target.trim()) || /^data:image\//i.test(target.trim()))
        ) {
          externalRelMap.set(id, target.trim());
        }
        continue;
      }
      const normalizedPath = normalizeWordRelTarget(target);
      if (relType.includes('/image') || isSupportedMediaPath(normalizedPath)) {
        relMap.set(id, normalizedPath);
      }
    }
  }

  // 2. Parse word/numbering.xml (optional, for auto-numbered questions/options/checkboxes)
  const numberingFile = getZipEntryCaseInsensitive(zip, 'word/numbering.xml');
  const numberingXml = numberingFile ? await numberingFile.async('text') : null;
  const numbering = parseWordNumberingXml(numberingXml);

  // 3. Sequential image extractor + Cloudinary uploader keyed by unique zip media path
  const uploadedUrlByZipPath = new Map<string, string>();
  const batchTimestamp = Date.now();
  let uniqueImagesUploaded = 0;

  const resolveImageUrlByRelId = async (rId: string): Promise<string | null> => {
    const extUrl = externalRelMap.get(rId);
    if (extUrl) return extUrl;

    const zipPath = relMap.get(rId);
    if (!zipPath || !isSupportedMediaPath(zipPath)) return null;

    const existingUrl = uploadedUrlByZipPath.get(zipPath);
    if (existingUrl) return existingUrl;

    const mediaFile = getZipEntryCaseInsensitive(zip, zipPath);
    if (!mediaFile) return null;

    const rawBlob = await mediaFile.async('blob');
    const mimeType =
      rawBlob.type && rawBlob.type !== 'application/octet-stream'
        ? rawBlob.type
        : inferMimeTypeFromPath(zipPath);
    const typedBlob = new Blob([rawBlob], { type: mimeType });

    uniqueImagesUploaded += 1;
    const seq = uniqueImagesUploaded;
    const uniqueBaseName = `soal_img_${batchTimestamp}_${seq}`;
    onProgress?.(`Memproses gambar soal #${seq}...`);

    let finalUrl: string;
    try {
      finalUrl = await uploadImageBlobToCloudinary(typedBlob, uniqueBaseName);
    } catch {
      const { blob: compressedBlob } = await compressBlobForUpload(typedBlob, uniqueBaseName);
      finalUrl = await blobToDataUrl(compressedBlob);
    }

    uploadedUrlByZipPath.set(zipPath, finalUrl);
    return finalUrl;
  };

  // 4. Parse word/document.xml top-to-bottom (<w:p> and <w:tbl>) in exact order
  const docFile = getZipEntryCaseInsensitive(zip, 'word/document.xml');
  if (!docFile) {
    throw new Error('File .docx tidak valid (word/document.xml tidak ditemukan).');
  }
  const docXml = await docFile.async('text');
  const xmlDoc = new DOMParser().parseFromString(docXml, 'application/xml');
  const bodyEl = Array.from(xmlDoc.getElementsByTagName('*')).find(
    (el) => el.localName === 'body'
  );
  if (!bodyEl) {
    return { blocks: [], uniqueImagesUploaded: 0 };
  }

  const blocks: DocxBlock[] = [];

  const walkBodyElement = async (containerEl: Element) => {
    for (let i = 0; i < containerEl.childNodes.length; i++) {
      const node = containerEl.childNodes[i];
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;

      if (el.localName === 'p') {
        const { segments, isHeading } = await parseDocxParagraphSegments(
          el,
          resolveImageUrlByRelId,
          numbering
        );
        for (const seg of segments) {
          blocks.push({
            kind: 'line',
            text: seg.text,
            images: seg.images,
            isHeading,
          });
        }
      } else if (el.localName === 'tbl') {
        const tblBlock = await parseDocxTableBlock(el, resolveImageUrlByRelId, numbering);
        blocks.push(tblBlock);
      } else if (el.localName === 'sdt') {
        const sdtContent = getDirectChildrenByLocalName(el, 'sdtContent')[0];
        if (sdtContent) {
          await walkBodyElement(sdtContent);
        }
      }
    }
  };

  await walkBodyElement(bodyEl);
  return { blocks, uniqueImagesUploaded };
}

const LEADING_TEACHER_KEY_ICONS_RE = /^(?:(?:🔑|🗝️|🗝|💡|✅|✔|📌|📝|👉|\*|•|-)\s*)+/u;

function stripLeadingTeacherIcons(text: string): string {
  return text.trim().replace(LEADING_TEACHER_KEY_ICONS_RE, '').trim();
}

function startsWithKeyIcon(text: string): boolean {
  return /^(?:🔑|🗝️|🗝|💡)/u.test(text.trim());
}

export interface ParsedTeacherKeyExplanation {
  key: string;
  explanation: string;
  targetQuestionNumber?: number;
}

function normalizeExtractedKeyPart(rawKeyPart: string): { key: string } {
  const trimmed = rawKeyPart.trim().replace(/^[:=-]+\s*/, '').trim();
  if (!trimmed) return { key: '' };

  // 1. Multiple option letters like "A, C", "A & C", "A dan C", "A, B, dan D", "Opsi A dan C"
  const multiLetterMatch = trimmed.match(
    /^(?:opsi|pilihan|jawaban)?\s*\[?\s*([A-Ea-e](?:\s*(?:,|&|\/|\+|\bdan\b|\band\b)\s*(?:dan\s+|and\s+)?[A-Ea-e])+)\s*\]?(?:\s+\([^)]+\))?\.?$/i
  );
  if (multiLetterMatch) {
    return { key: multiLetterMatch[1].trim() };
  }

  // 2. Single option letter with optional parenthesized or dotted option label:
  // e.g. "B", "B.", "Opsi B", "B (To wear a lab coat)", "B. To wear a lab coat"
  const singleLetterWithLabelMatch = trimmed.match(
    /^(?:opsi|pilihan|jawaban)?\s*([A-Ea-e])(?:\s+\([^)]+\)|\s*[.)]\s+.+)?\.?$/i
  );
  if (singleLetterWithLabelMatch) {
    return { key: singleLetterWithLabelMatch[1].toUpperCase() };
  }

  // 3. True/False key sequence or single True/False:
  // e.g. "Benar", "Salah", "True", "False", "Benar, Salah, Benar", "B, S, B"
  if (
    /^(?:(?:\d+[.)]\s*|\(\d+\)\s*)?(?:benar|salah|true|false|b|s)(?:\s*(?:,|;|\/|\||&|-|\bdan\b|\band\b)\s*|$))+$/i.test(
      trimmed
    )
  ) {
    return { key: trimmed };
  }

  return { key: trimmed };
}

function splitKeyAndExplanationPayload(payload: string): { key: string; explanation: string } {
  const trimmed = payload.trim();
  if (!trimmed) return { key: '', explanation: '' };

  // Case 1: Explicit em-dash (—), en-dash (–), spaced hyphen ( - ), or pipe ( | ) separator
  // e.g. "B — Kalimat kedua jelas menyebutkan..." or "A, C – Pernyataan 1 dan 3 benar..."
  const dashSepMatch = trimmed.match(/\s*(?:—|–|\s-\s|\s\|\s)\s*/);
  if (dashSepMatch && dashSepMatch.index !== undefined && dashSepMatch.index > 0) {
    const leftRaw = trimmed.slice(0, dashSepMatch.index).trim();
    const rightRaw = trimmed.slice(dashSepMatch.index + dashSepMatch[0].length).trim();
    const { key } = normalizeExtractedKeyPart(leftRaw);
    return {
      key: key || leftRaw,
      explanation: rightRaw,
    };
  }

  // Case 2: Multi-letter key followed by ". ", ": ", or " ("
  const multiWithExp = trimmed.match(
    /^(?:opsi\s+|pilihan\s+)?([A-Ea-e](?:\s*(?:,|&|\/|\+|\bdan\b|\band\b)\s*(?:dan\s+|and\s+)?[A-Ea-e])+)\s*(?:[.:]\s+|\()(.+)$/i
  );
  if (multiWithExp) {
    return {
      key: multiWithExp[1].trim(),
      explanation: multiWithExp[2].replace(/\)$/, '').trim(),
    };
  }

  // Case 3: True/False word followed by ". ", ": ", ", ", or " ("
  const tfWithExp = trimmed.match(/^(benar|salah|true|false)\s*(?:[.:,]\s+|\()(.+)$/i);
  if (tfWithExp) {
    return {
      key: tfWithExp[1].trim(),
      explanation: tfWithExp[2].replace(/\)$/, '').trim(),
    };
  }

  // Case 4: Single letter [A-E] followed by ": ", ". ", ", ", or " (" and explanation text
  const singleWithExp = trimmed.match(
    /^(?:opsi\s+|pilihan\s+)?([A-Ea-e])(?:\s*\(([^)]+)\)|\s*[:.,]\s+(.+))$/i
  );
  if (singleWithExp) {
    const letter = singleWithExp[1].toUpperCase();
    const expText = (singleWithExp[2] ?? singleWithExp[3] ?? '').trim();
    return {
      key: letter,
      explanation: expText,
    };
  }

  // Case 5: Pure key only
  const { key } = normalizeExtractedKeyPart(trimmed);
  return {
    key: key || trimmed,
    explanation: '',
  };
}

function extractRawNumberRangeSet(text: string): Set<number> | null {
  const rangeMatch = text.match(
    /(?:(?:soal|questions?|statements?|pernyataan|items?)\s+)?(?:soal|nomor|no\.?|questions?|statements?|pernyataan|items?|numbers?)\s*(\d+)\s*(?:-|–|—|to|until|s\.?\s*d\.?|sampai(?:\s+dengan)?|hingga)\s*(?:soal\s*|nomor\s*|no\.?\s*|questions?\s*|statements?\s*|pernyataan\s*|items?\s*|numbers?\s*)?(\d+)/i
  );
  if (rangeMatch) {
    const a = Number.parseInt(rangeMatch[1], 10);
    const b = Number.parseInt(rangeMatch[2], 10);
    if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(b - a) <= 50) {
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      const set = new Set<number>();
      for (let n = start; n <= end; n++) set.add(n);
      return set;
    }
  }

  const listMatch = text.match(
    /(?:untuk\s+(?:menjawab\s+)?|berdasarkan\s+[\w\s]+untuk\s+|for\s+(?:answering\s+)?|answer\s+(?:the\s+)?|evaluate\s+(?:the\s+)?)(?:(?:soal|questions?|statements?|pernyataan|items?)\s+)?(?:soal|nomor|no\.?|questions?|statements?|pernyataan|items?|numbers?)\s*(\d+(?:\s*,\s*\d+)*(?:\s*(?:dan|and|&)\s*\d+)?)/i
  );
  if (listMatch) {
    const nums = listMatch[1].match(/\d+/g)?.map((n) => Number.parseInt(n, 10)) ?? [];
    if (nums.length > 0) return new Set(nums);
  }

  // Shorthand on "Text 1 (1–5)" / "Teks 2 (6 - 10)"
  if (/^(?:text|teks|bacaan|passage|dialog(?:ue)?|stimulus|wacana)\s*\d+\b/i.test(text.trim())) {
    const parenRange = text.match(/\((\d+)\s*(?:-|–|—|to|s\.?\s*d\.?)\s*(\d+)\)/i);
    if (parenRange) {
      const a = Number.parseInt(parenRange[1], 10);
      const b = Number.parseInt(parenRange[2], 10);
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(b - a) <= 50) {
        const start = Math.min(a, b);
        const end = Math.max(a, b);
        const set = new Set<number>();
        for (let n = start; n <= end; n++) set.add(n);
        return set;
      }
    }
  }

  return null;
}

/**
 * Detects teacher discussion / explanation section headers or dividers such as:
 * - "🔑 Pembahasan Bagian III (Nomor 26–30) — Khusus Guru:"
 * - "Pembahasan Bagian II (Nomor 21–25) — Khusus Guru"
 * - "🔑 Kunci Jawaban & Pembahasan Bagian III:"
 */
function isTeacherDiscussionSectionHeader(text: string): boolean {
  const raw = text.trim();
  if (!raw || raw.length > 220) return false;
  const clean = stripLeadingTeacherIcons(raw);
  if (!clean) return false;

  if (
    /\b(?:khusus\s+guru|pegangan\s+guru)\b/i.test(clean) &&
    (/^(?:pembahasan|kunci|jawaban|catatan|pedoman)/i.test(clean) || startsWithKeyIcon(raw))
  ) {
    return true;
  }

  if (
    /^(?:pembahasan(?:\s*(?:&|dan)\s*kunci(?:\s*jawaban)?)?|kunci(?:\s*jawaban)?\s*(?:&|dan)\s*pembahasan|jawaban\s+guru)\s+(?:bagian|bab|part|section|romawi|(?:soal\s+)?(?:nomor|no\.?)\s*\d+\s*(?:-|–|—|s\.?\s*d\.?|sampai|hingga|to)\s*\d+)\b/i.test(
      clean
    )
  ) {
    return true;
  }

  if (
    startsWithKeyIcon(raw) &&
    /^(?:pembahasan|kunci\s*jawaban)\b/i.test(clean) &&
    /(?:soal|nomor|no\.?)\s*\d+\s*(?:-|–|—|s\.?\s*d\.?|sampai|hingga|to)\s*\d+/i.test(clean)
  ) {
    return true;
  }

  return false;
}

/**
 * Parses an inline teacher key & explanation line below a question, such as:
 * - "🔑 Jawaban Guru: B — The notice says..."
 * - "Jawaban Guru: A, C — ..."
 * - "Kunci Jawaban: D — ..."
 * - "Pembahasan: ..."
 * - "🔑 Nomor 26: Benar — ..."
 */
function parseTeacherKeyAndExplanationLine(text: string): ParsedTeacherKeyExplanation | null {
  const raw = text.trim();
  if (!raw) return null;
  if (isTeacherDiscussionSectionHeader(raw)) return null;

  // 1. Numbered teacher discussion line with explicit label/icon:
  // e.g. "🔑 Nomor 26: Benar — ...", "• Nomor 26: Benar — ...", "Pembahasan Nomor 26: Benar — ..."
  const numberedTeacherMatch = raw.match(
    /^(?:(?:🔑|🗝️|🗝|💡|✅|✔|📌|📝|👉|\*|•|-)\s*)*(?:(?:Kunci(?:\s+Jawaban)?(?:\s+Guru)?|Jawaban(?:\s+Guru)?|Pembahasan(?:\s+Guru)?|Penjelasan(?:\s+Guru)?)\s+)?(?:Soal|Nomor|No\.?|Pernyataan|Statement|Item)\s*(\d+)\s*[:=.)-]\s*(.+)$/iu
  );
  if (numberedTeacherMatch) {
    const qNum = Number.parseInt(numberedTeacherMatch[1], 10);
    const body = numberedTeacherMatch[2].trim();
    if (
      qNum > 0 &&
      (startsWithKeyIcon(raw) ||
        /^(?:(?:🔑|🗝️|🗝|💡|\*|•|-)\s*)*(?:Kunci|Jawaban|Pembahasan|Penjelasan|Nomor|No\.?|Pernyataan)/iu.test(
          raw
        )) &&
      (/^(?:benar|salah|true|false|[A-Ea-e])\b/i.test(body) || /\s(?:—|–|-)\s/.test(body))
    ) {
      const { key, explanation } = splitKeyAndExplanationPayload(body);
      return { key, explanation, targetQuestionNumber: qNum };
    }
  }

  // 2. Key + optional explanation line: "🔑 Jawaban Guru: B — ...", "Kunci Jawaban: C — ...", "Kunci: B", "Jawaban: A, C"
  const keyPrefixMatch = raw.match(
    /^(?:(?:🔑|🗝️|🗝|💡|✅|✔|📌|📝|👉|\*|•|-)\s*)*(?:Kunci(?:\s+Jawaban)?(?:\s+Guru)?|Jawaban(?:\s+Guru)?|Answer(?:\s+Key)?)\s*(?:\([^)]*\))?\s*[:=-]\s*(.+)$/iu
  );
  if (keyPrefixMatch) {
    const payload = keyPrefixMatch[1].trim();
    const { key, explanation } = splitKeyAndExplanationPayload(payload);
    return { key, explanation };
  }

  // 3. Explanation / Pembahasan line: "🔑 Pembahasan: ...", "Pembahasan Guru: ...", "Penjelasan: ..."
  const expPrefixMatch = raw.match(
    /^(?:(?:🔑|🗝️|🗝|💡|✅|✔|📌|📝|👉|\*|•|-)\s*)*(?:Pembahasan(?:\s+Guru)?|Penjelasan(?:\s+Guru)?|Catatan(?:\s+Khusus)?\s+Guru|Alasan(?:\s+Jawaban)?)\s*(?:\([^)]*\))?\s*[:=-]\s*(.+)$/iu
  );
  if (expPrefixMatch) {
    const rawExp = expPrefixMatch[1].trim();
    const leadingKeyInExp = rawExp.match(
      /^(?:Jawaban(?:\s+Guru)?\s*[:=-]?\s*)?([A-Ea-e]|Benar|Salah|True|False)\s*(?:—|–|\s-\s)\s*(.+)$/i
    );
    if (leadingKeyInExp) {
      return {
        key: leadingKeyInExp[1].trim(),
        explanation: leadingKeyInExp[2].trim(),
      };
    }
    return { key: '', explanation: rawExp };
  }

  // 4. Line starting directly with key icon 🔑 / 🗝️ (e.g. "🔑 B — Karena ...")
  if (startsWithKeyIcon(raw)) {
    const afterIcon = stripLeadingTeacherIcons(raw).replace(
      /^(?:Kunci(?:\s+Jawaban)?(?:\s+Guru)?|Jawaban(?:\s+Guru)?|Pembahasan(?:\s+Guru)?)\s*[:=-]?\s*/i,
      ''
    );
    const numMatch = afterIcon.match(/^(\d+)\s*[.):=-]\s*(.+)$/);
    if (numMatch) {
      const qNum = Number.parseInt(numMatch[1], 10);
      const { key, explanation } = splitKeyAndExplanationPayload(numMatch[2]);
      return { key, explanation, targetQuestionNumber: qNum > 0 ? qNum : undefined };
    }
    const { key, explanation } = splitKeyAndExplanationPayload(afterIcon);
    return { key, explanation };
  }

  return null;
}

function detectDocxSectionHint(text: string): QuestionType | null {
  const clean = text.trim();
  if (!clean || clean.length > 110) return null;
  if (isTeacherDiscussionSectionHeader(clean) || parseTeacherKeyAndExplanationLine(clean) !== null) {
    return null;
  }
  const lower = clean.toLowerCase();
  const looksLikeSection =
    /^(?:bagian|bab|section|part|paket|jenis|soal|romawi|[ivx]+[.)]|[a-e][.)])\s*/i.test(clean) ||
    clean === clean.toUpperCase();
  if (
    !looksLikeSection &&
    !lower.includes('pilihan ganda') &&
    !lower.includes('multiple choice') &&
    !lower.includes('benar') &&
    !lower.includes('true') &&
    !lower.includes('esai') &&
    !lower.includes('uraian') &&
    !lower.includes('essay') &&
    !lower.includes('isian') &&
    !lower.includes('short answer') &&
    !lower.includes('menjodohkan') &&
    !lower.includes('matching')
  ) {
    return null;
  }
  if (/pilihan\s*ganda\s*kompleks|pg\s*kompleks|jawaban\s*ganda|complex\s*multiple\s*choice|multiple\s*choice\s*complex/i.test(lower)) {
    return 'multiple_select';
  }
  if (/pilihan\s*ganda|multiple\s*choice/i.test(lower)) {
    return 'multiple_choice';
  }
  if (/benar\s*[/\-&atau\s]+\s*salah|true\s*[/\-&or\s]+\s*false/i.test(lower)) {
    return 'true_false';
  }
  if (/menjodohkan|mencocokkan|memasangkan|\bmatching\b/i.test(lower)) {
    return 'matching';
  }
  if (/isian\s*singkat|jawaban\s*singkat|short\s*answer/i.test(lower)) {
    return 'short_answer';
  }
  if (/esai|uraian|\bessay\b/i.test(lower)) {
    return 'essay';
  }
  return null;
}

function isSectionOrPartDivider(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 100) return false;
  if (isTeacherDiscussionSectionHeader(clean) || parseTeacherKeyAndExplanationLine(clean) !== null) {
    return false;
  }
  if (/^\d+[.)]\s+/.test(clean) || /^[A-Ea-e][.)]\s+/.test(clean)) return false;
  if (
    /^(?:bagian|bab|section|part|paket|romawi)\s+(?:[ivx\d]+|[a-z])(?:\s*[:.\-–—]\s*.*|\s*)$/i.test(
      clean
    )
  ) {
    return true;
  }
  if (/^[IVX]+[.)]\s+[A-Z0-9\s:&/()-]{3,}$/.test(clean)) {
    return true;
  }
  return false;
}

function isDocKopLine(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 160) return false;
  return /^(?:kementerian|yayasan|pemerintah\s+(?:kabupaten|kota|provinsi)|dinas\s+pendidikan|ujian\s+(?:sekolah|madrasah|akhir|tengah)|penilaian\s+(?:akhir|tengah|harian|sumatif)|asesmen\s+(?:sumatif|formatif|madrasah|nasional)|sumatif\s+(?:akhir|tengah)|ulangan\s+(?:umum|harian)|soal\s+(?:ujian|penilaian|latihan|sumatif)|mata\s+pelajaran|bidang\s+studi|kelas\s*(?:\/|:|\s+dan\s+)|\bsemester\b|tahun\s+(?:pelajaran|ajaran)|hari\s*[/,]?\s*tanggal|alokasi\s+waktu|waktu\s*[:=]|nama\s*(?:siswa|peserta)?\s*[:=]|no\.?\s*peserta\s*[:=]|no\.?\s*absen\s*[:=]|nisn\s*[:=]|petunjuk\s+(?:umum|pengerjaan)|pilihlah\s+(?:satu\s+)?jawaban|berilah\s+tanda|lembar\s+soal|naskah\s+soal)\b/i.test(
    clean
  );
}

function parseStimulusTargetNumbers(text: string): Set<number> | null {
  const clean = text.trim();
  if (!clean) return null;
  if (
    startsWithKeyIcon(clean) ||
    isTeacherDiscussionSectionHeader(clean) ||
    isAnswerKeyHeading(clean) ||
    parseTeacherKeyAndExplanationLine(clean) !== null
  ) {
    return null;
  }
  return extractRawNumberRangeSet(clean);
}

function isStimulusIntroLine(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (
    startsWithKeyIcon(clean) ||
    isTeacherDiscussionSectionHeader(clean) ||
    isAnswerKeyHeading(clean) ||
    parseTeacherKeyAndExplanationLine(clean) !== null
  ) {
    return false;
  }
  if (/^\d+[.)]\s+/.test(clean) || /^[A-Ea-e][.)]\s+/.test(clean) || /^[☐□☑✓✔]/.test(clean)) {
    return false;
  }
  if (parseStimulusTargetNumbers(clean)) return true;
  if (
    /^(?:text|teks|bacaan|passage|dialog(?:ue)?|stimulus|wacana)\s*\d+\b/i.test(clean)
  ) {
    return true;
  }
  return /^(?:bacalah|perhatikan|cermati|simaklah|amati|read\s+the\s+(?:text|passage|dialog(?:ue)?|following)|the\s+following\s+(?:text|passage|dialog(?:ue)?|table|notice|announcement)|answer\s+(?:the\s+)?questions?|evaluate\s+(?:the\s+)?statements?|teks\s+bacaan|wacana|stimulus|passage|dialog(?:ue)?|kutipan|bacaan\s*\d*)\b/i.test(
    clean
  );
}

function isAnswerKeyHeading(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 140) return false;
  if (isTeacherDiscussionSectionHeader(clean) || parseTeacherKeyAndExplanationLine(clean) !== null) {
    return false;
  }
  return /^(?:kisi[- ]?kisi|kunci\s*jawaban|pedoman\s*penskoran|pembahasan\s*(?:&|dan)?\s*kunci|answer\s*key)(?:\s+(?:dan|&)\s+(?:kunci\s*jawaban|pembahasan|pedoman\s*penskoran))?(?:\s*[:=-]?\s*)$/i.test(
    clean
  );
}

interface KisiKisiEntry {
  key?: string;
  topic?: string;
  difficulty?: DifficultyLevel;
  explanation?: string;
}

function parseKisiDifficulty(raw: string): DifficultyLevel | undefined {
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  if (/\b(?:l1|c1|c2)\b|mudah|easy|pengetahuan|pemahaman/i.test(s)) return 'mudah';
  if (/\b(?:l2|c3)\b|sedang|medium|aplikasi|penerapan/i.test(s)) return 'sedang';
  if (/\b(?:l3|c4|c5|c6)\b|sulit|hard|penalaran|hots|analisis|evaluasi|kreasi/i.test(s)) {
    return 'sulit';
  }
  return undefined;
}

function extractKisiKisiDataFromRows(
  rows: Array<{ cells: Array<{ text: string; images: string[] }> }>
): Map<number, KisiKisiEntry> | null {
  if (rows.length < 2) return null;

  for (let hIdx = 0; hIdx < Math.min(4, rows.length - 1); hIdx++) {
    const headerTexts = rows[hIdx].cells.map((c) => c.text.trim().toLowerCase());
    const pairs: Array<{
      noCol: number;
      keyCol: number;
      topicCol: number;
      levelCol: number;
      expCol: number;
    }> = [];

    for (let c = 0; c < headerTexts.length; c++) {
      const cell = headerTexts[c];
      if (/^(no\.?|nomor|no\.?\s*soal)$/i.test(cell)) {
        let keyCol = -1;
        let topicCol = -1;
        let levelCol = -1;
        let expCol = -1;
        for (let k = c + 1; k < headerTexts.length; k++) {
          const hk = headerTexts[k];
          if (/^(no\.?|nomor|no\.?\s*soal)$/i.test(hk)) break;
          if (keyCol < 0 && /kunci|jawaban|\bkey\b|\banswer\b/i.test(hk)) {
            keyCol = k;
          } else if (expCol < 0 && /pembahasan|penjelasan|alasan|keterangan/i.test(hk)) {
            expCol = k;
          } else if (
            topicCol < 0 &&
            /materi|topik|topic|pokok\s*bahasan|indikator|kompetensi|teks/i.test(hk)
          ) {
            topicCol = k;
          } else if (
            levelCol < 0 &&
            /level|kognitif|kesulitan|difficulty|tingkat/i.test(hk)
          ) {
            levelCol = k;
          }
        }
        if (keyCol >= 0 || topicCol >= 0 || levelCol >= 0 || expCol >= 0) {
          pairs.push({ noCol: c, keyCol, topicCol, levelCol, expCol });
        }
      }
    }

    if (pairs.length > 0) {
      const map = new Map<number, KisiKisiEntry>();
      for (let r = hIdx + 1; r < rows.length; r++) {
        const rowCells = rows[r].cells;
        for (const { noCol, keyCol, topicCol, levelCol, expCol } of pairs) {
          const rawNo = rowCells[noCol]?.text ?? '';
          const numMatch = rawNo.match(/\d+/);
          if (!numMatch) continue;
          const qNum = Number.parseInt(numMatch[0], 10);
          if (qNum <= 0) continue;

          const rawKey = keyCol >= 0 ? (rowCells[keyCol]?.text ?? '').trim() : '';
          const rawTopic = topicCol >= 0 ? (rowCells[topicCol]?.text ?? '').trim() : '';
          const rawLevel = levelCol >= 0 ? (rowCells[levelCol]?.text ?? '').trim() : '';
          const rawExp = expCol >= 0 ? (rowCells[expCol]?.text ?? '').trim() : '';
          const parsedDiff = rawLevel ? parseKisiDifficulty(rawLevel) : undefined;

          if (rawKey || rawTopic || parsedDiff || rawExp) {
            const existing = map.get(qNum) ?? {};
            map.set(qNum, {
              key: rawKey || existing.key,
              topic: rawTopic || existing.topic,
              difficulty: parsedDiff ?? existing.difficulty,
              explanation: rawExp || existing.explanation,
            });
          }
        }
      }
      if (map.size > 0) return map;
    }
  }

  return null;
}

interface ParsedTrueFalseRow {
  rowNo: number | null;
  statement: string;
  inlineKey: number | null;
}

function parseTrueFalseTableRows(
  rows: Array<{ cells: Array<{ text: string; images: string[] }> }>,
  sectionHint: QuestionType | null,
  promptHint: string
): ParsedTrueFalseRow[] | null {
  if (rows.length === 0) return null;
  const headerLower = rows[0].cells.map((c) => c.text.trim().toLowerCase());
  const colCount = rows[0].cells.length;

  const noCol = headerLower.findIndex((c) => /^(no\.?|nomor|no\.?\s*soal)$/i.test(c));
  let benarCol = headerLower.findIndex((c) => /^(benar|b|true)$/i.test(c));
  let salahCol = headerLower.findIndex((c) => /^(salah|s|false)$/i.test(c));
  let stmtCol = headerLower.findIndex((c) =>
    /pernyataan|statement|kalimat|indikator|uraian|soal/i.test(c)
  );
  const hasHeader = benarCol >= 0 || salahCol >= 0 || stmtCol >= 0;

  if (!hasHeader && colCount >= 3) {
    const looksTfPrompt =
      sectionHint === 'true_false' || /benar\s*(?:atau|\/)\s*salah/i.test(promptHint);
    if (looksTfPrompt) {
      benarCol = colCount - 2;
      salahCol = colCount - 1;
      stmtCol = colCount >= 4 ? 1 : 0;
    } else {
      return null;
    }
  }

  if (benarCol < 0 || salahCol < 0) return null;
  if (stmtCol < 0) {
    stmtCol = headerLower.findIndex(
      (_, idx) => idx !== benarCol && idx !== salahCol && idx !== noCol
    );
    if (stmtCol < 0) stmtCol = noCol === 0 && colCount > 1 ? 1 : 0;
  }

  const inferredNoCol = noCol >= 0 ? noCol : !hasHeader && colCount >= 4 ? 0 : -1;
  const startRow = hasHeader ? 1 : 0;
  const result: ParsedTrueFalseRow[] = [];
  const isMarked = (val: string) => /[✓✔☑●vVxX1]|benar|salah/i.test(val.trim());

  for (let r = startRow; r < rows.length; r++) {
    const cells = rows[r].cells;
    const rawStmt = (cells[stmtCol]?.text ?? '').replace(/\s+/g, ' ').trim();
    if (!rawStmt) continue;

    let rowNo: number | null = null;
    if (inferredNoCol >= 0) {
      const noText = (cells[inferredNoCol]?.text ?? '').trim();
      const noMatch = noText.match(/^(\d+)\.?$/);
      if (noMatch) {
        rowNo = Number.parseInt(noMatch[1], 10);
      }
    }

    const bVal = cells[benarCol]?.text ?? '';
    const sVal = cells[salahCol]?.text ?? '';
    let inlineKey: number | null = null;
    if (isMarked(bVal) && !isMarked(sVal)) inlineKey = 0;
    else if (isMarked(sVal) && !isMarked(bVal)) inlineKey = 1;
    result.push({ rowNo, statement: rawStmt, inlineKey });
  }

  return result.length > 0 ? result : null;
}

function parseMultiOptionLetters(rawKey: string, optionCount: number): number[] {
  const upper = rawKey.toUpperCase();
  const explicitLetters = upper.match(/\b([A-E])\b/g);
  if (explicitLetters && explicitLetters.length > 0) {
    const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
    return Array.from(
      new Set(
        explicitLetters
          .map((ch) => map[ch])
          .filter((idx) => idx !== undefined && idx < Math.max(optionCount, 5))
      )
    ).sort((a, b) => a - b);
  }

  // Handle compact forms like "AC" or "ABD"
  const compact = upper.replace(/[^A-E]/g, '');
  if (compact.length >= 1 && compact.length <= 5 && /^[A-E,\s&;+/DAN]+$/i.test(rawKey.trim())) {
    const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
    return Array.from(
      new Set(
        compact
          .split('')
          .map((ch) => map[ch])
          .filter((idx) => idx !== undefined && idx < Math.max(optionCount, 5))
      )
    ).sort((a, b) => a - b);
  }

  const nums = rawKey.match(/\d+/g);
  if (nums && nums.length > 0) {
    return Array.from(
      new Set(
        nums
          .map((n) => Number.parseInt(n, 10) - 1)
          .filter((idx) => idx >= 0 && idx < Math.max(optionCount, 10))
      )
    ).sort((a, b) => a - b);
  }

  return [];
}

function parseTrueFalseKeys(rawKey: string, statementCount: number): number[] {
  const trimmed = rawKey.trim();
  if (/^[BSTF]+$/i.test(trimmed) && trimmed.length >= statementCount) {
    return trimmed
      .slice(0, statementCount)
      .toUpperCase()
      .split('')
      .map((ch) => (ch === 'S' || ch === 'F' ? 1 : 0));
  }

  const tokens = trimmed
    .split(/[,;|/\n&-]+|\bdan\b|\band\b/i)
    .map((t) => t.replace(/^\d+[.)]\s*/, '').trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    return Array.from({ length: statementCount }, () => 0);
  }

  const mapped = tokens.map((tok) => {
    if (tok === 'salah' || tok === 's' || tok === 'false' || tok === 'f' || tok === '0') {
      return 1;
    }
    return 0;
  });

  if (mapped.length === 1 && statementCount > 1) {
    return Array.from({ length: statementCount }, () => mapped[0]);
  }

  return Array.from({ length: statementCount }, (_, idx) => mapped[idx] ?? 0);
}

function splitInlineMultipleChoiceLine(line: string): Array<{ letter: string; text: string }> | null {
  const trimmed = line.trim();
  if (!/^[A-Ea-e][.)]\s+/.test(trimmed)) return null;
  const regex = /(?:^|\s{2,}|\t)([A-Ea-e])[.)]\s+/g;
  const markers: Array<{ letter: string; contentStart: number; labelStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(trimmed)) !== null) {
    const letterIdx = m[0].search(/[A-Ea-e][.)]/);
    markers.push({
      letter: m[1].toUpperCase(),
      labelStart: m.index + (letterIdx >= 0 ? letterIdx : 0),
      contentStart: m.index + m[0].length,
    });
  }
  if (markers.length < 2) return null;
  return markers.map((mk, idx) => ({
    letter: mk.letter,
    text: trimmed
      .slice(mk.contentStart, idx + 1 < markers.length ? markers[idx + 1].labelStart : trimmed.length)
      .trim(),
  }));
}

export interface DocxParseResult {
  questions: Array<Omit<Question, 'id' | 'createdAt'>>;
  uniqueImagesUploaded: number;
}

function splitLineWithEmbeddedTeacherKey(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed || startsWithKeyIcon(trimmed)) return [trimmed];
  const embeddedMatch = trimmed.match(
    /\s+(?=(?:🔑|🗝️|🗝)\s*(?:Jawaban(?:\s+Guru)?|Kunci(?:\s+Jawaban)?|Pembahasan)\b)/u
  );
  if (embeddedMatch && embeddedMatch.index !== undefined && embeddedMatch.index > 0) {
    const before = trimmed.slice(0, embeddedMatch.index).trim();
    const after = trimmed.slice(embeddedMatch.index).trim();
    return [before, after].filter(Boolean);
  }
  return [trimmed];
}

function parseDocxBlocksToQuestions(
  rawBlocks: DocxBlock[],
  subject = 'Umum',
  topic = 'Impor Word (.docx)'
): Array<Omit<Question, 'id' | 'createdAt'>> {
  // First pass: extract all "Kisi-Kisi & Kunci Jawaban" tables & flatten layout wrapper tables
  const kisiMap = new Map<number, KisiKisiEntry>();
  const flatBlocks: DocxBlock[] = [];
  let seenQuestionOrSectionInPass1 = false;

  const pushNormalizedLineBlock = (text: string, images: string[], isHeading: boolean) => {
    const parts = splitLineWithEmbeddedTeacherKey(text);
    if (parts.length > 1) {
      parts.forEach((part, idx) => {
        flatBlocks.push({
          kind: 'line',
          text: part,
          images: idx === 0 ? images : [],
          isHeading: idx === 0 ? isHeading : false,
        });
      });
    } else {
      flatBlocks.push({
        kind: 'line',
        text,
        images,
        isHeading,
      });
    }
  };

  for (const blk of rawBlocks) {
    if (blk.kind === 'line') {
      if (
        /^(?:Soal\s+)?\d+[.)]\s+/i.test(blk.text) ||
        isStimulusIntroLine(blk.text) ||
        detectDocxSectionHint(blk.text) !== null ||
        isSectionOrPartDivider(blk.text)
      ) {
        seenQuestionOrSectionInPass1 = true;
      }
      pushNormalizedLineBlock(blk.text, blk.images, blk.isHeading);
      continue;
    }

    if (blk.kind === 'table') {
      const fullTableText = blk.rows
        .flatMap((r) => r.cells.map((c) => c.text))
        .join(' ')
        .toLowerCase();

      const extractedKisi = extractKisiKisiDataFromRows(blk.rows);
      const looksLikeKisiTable =
        extractedKisi !== null &&
        (/(?:kunci|jawaban|kompetensi|indikator|level\s*kognitif|materi|pembahasan)/i.test(
          fullTableText
        ) ||
          !/(?:pernyataan|benar|salah)/i.test(fullTableText));
      if (extractedKisi && looksLikeKisiTable) {
        extractedKisi.forEach((v, k) => {
          const prev = kisiMap.get(k) ?? {};
          kisiMap.set(k, {
            key: v.key || prev.key,
            topic: v.topic || prev.topic,
            difficulty: v.difficulty ?? prev.difficulty,
            explanation: v.explanation || prev.explanation,
          });
        });
        continue;
      }

      // Skip top-of-document school kop / header tables so logo images don't leak into Q1
      const isTopKopTable =
        !seenQuestionOrSectionInPass1 &&
        /(?:kementerian|yayasan|dinas\s+pendidikan|penilaian\s+(?:akhir|tengah|sumatif)|asesmen|sumatif|ujian\s+(?:sekolah|madrasah)|mata\s+pelajaran|tahun\s+(?:pelajaran|ajaran)|alokasi\s+waktu|nama\s*siswa|no\.?\s*peserta)/i.test(
          fullTableText
        );
      if (isTopKopTable) {
        continue;
      }

      // Skip pure Kisi-Kisi blueprint tables lacking a Kunci column
      const isBlueprintTable =
        /(?:kompetensi\s+dasar|indikator\s+soal|capaian\s+pembelajaran|level\s+kognitif|bentuk\s+soal|kisi[- ]?kisi)/i.test(
          fullTableText
        ) && !/(?:pernyataan|benar|salah)/i.test(fullTableText);
      if (isBlueprintTable) {
        continue;
      }

      // Keep True/False tables, Checkbox tables, or Matching tables as structured table blocks;
      // flatten any other layout / stimulus / image tables into sequential line blocks
      const colCount = blk.rows[0]?.cells.length ?? 0;
      const looksLikeTrueFalseTable =
        parseTrueFalseTableRows(blk.rows, null, fullTableText) !== null ||
        /\b(?:pernyataan|statements?)\b[\s\S]*\b(?:benar|salah|true|false)\b/i.test(fullTableText);
      const looksLikeCheckboxTable = blk.rows.some((r) => {
        const c0 = r.cells[0]?.text.trim() ?? '';
        const c1 = r.cells[1]?.text.trim() ?? '';
        return /^([☐□☑✓✔]|\[[ xX✓]?\])$/.test(c0) && Boolean(c1);
      });
      const looksLikeMatchingTable =
        colCount >= 2 &&
        blk.rows.length >= 2 &&
        /\b(?:menjodohkan|pasangan|premis|matching)\b/i.test(fullTableText);

      const isLayoutOrStimulusTable =
        colCount === 1 ||
        (!looksLikeTrueFalseTable && !looksLikeCheckboxTable && !looksLikeMatchingTable);

      if (isLayoutOrStimulusTable) {
        blk.rows.forEach((row) => {
          row.cells.forEach((cell) => {
            if (cell.segments.length > 0) {
              cell.segments.forEach((seg) => {
                pushNormalizedLineBlock(seg.text, seg.images, false);
              });
            } else if (cell.images.length > 0) {
              flatBlocks.push({ kind: 'line', text: '', images: cell.images, isHeading: false });
            }
          });
        });
        continue;
      }
    }
    flatBlocks.push(blk);
  }

  interface DraftQuestion {
    qNumber: number;
    type: QuestionType;
    promptLines: string[];
    stimulus?: string;
    imageUrl?: string;
    options: string[];
    optionImages: string[];
    inlineCorrectIndices: number[];
    inlineTfKeys: Array<number | null>;
    inlineSingleKey: string;
    explanationLines: string[];
    inExplanationPhase: boolean;
    matchingPairs: Array<{ left: string; right: string }>;
    sectionHint: QuestionType | null;
    inOptionsPhase: boolean;
  }

  interface StimulusEntry {
    text: string;
    imageUrl?: string;
    targetNumbers: Set<number> | null;
    startDraftIdx: number;
    openEndedPassage: boolean;
    endDraftIdxExclusive?: number;
  }

  const stimulusEntries: StimulusEntry[] = [];
  const drafts: DraftQuestion[] = [];
  let sectionHint: QuestionType | null = null;
  let current: DraftQuestion | null = null;
  let pendingStimulusLines: string[] = [];
  let pendingStimulusImages: string[] = [];
  let pendingTargetNumbers: Set<number> | null = null;
  let inStimulusMode = false;
  let inAnswerKeySection = false;
  let inTeacherDiscussionBlock = false;
  let discussionTargetNumbers: Set<number> | null = null;
  let lastDiscussionDraft: DraftQuestion | null = null;
  let autoQuestionCounter = 1;

  const closeOpenEndedStimuli = () => {
    for (const entry of stimulusEntries) {
      if (entry.openEndedPassage && entry.endDraftIdxExclusive === undefined) {
        entry.endDraftIdxExclusive = drafts.length;
      }
    }
  };

  const resetPendingStimulus = (preserveImages = false) => {
    pendingStimulusLines = [];
    if (!preserveImages) {
      pendingStimulusImages = [];
    }
    pendingTargetNumbers = null;
    inStimulusMode = preserveImages && pendingStimulusImages.length > 0;
  };

  const pushUniquePendingImages = (imgs: string[]) => {
    for (const img of imgs) {
      if (img && !pendingStimulusImages.includes(img)) {
        pendingStimulusImages.push(img);
      }
    }
  };

  const commitPendingStimulus = (targetQNum: number) => {
    // Filter out any teacher key or discussion lines as a strict safeguard
    const cleanLines = pendingStimulusLines.filter(
      (line) =>
        !isTeacherDiscussionSectionHeader(line) &&
        parseTeacherKeyAndExplanationLine(line) === null
    );
    if (
      cleanLines.length === 0 &&
      pendingStimulusImages.length === 0 &&
      !pendingTargetNumbers
    ) {
      resetPendingStimulus(false);
      return;
    }
    const text = cleanLines.join('\n').trim();
    const img = pendingStimulusImages[0];
    if (text || img) {
      const isNumberedPassageHeader = cleanLines.some((l) =>
        /^(?:text|teks|bacaan|passage|dialog(?:ue)?|stimulus|wacana)\s*\d+\b/i.test(l.trim())
      );
      if (text || isNumberedPassageHeader) {
        closeOpenEndedStimuli();
      }
      stimulusEntries.push({
        text,
        imageUrl: img,
        targetNumbers: pendingTargetNumbers ?? new Set([targetQNum]),
        startDraftIdx: drafts.length,
        openEndedPassage: pendingTargetNumbers === null && isNumberedPassageHeader,
      });
    }
    resetPendingStimulus(false);
  };

  const flushCurrent = () => {
    if (!current) return;
    if (current.promptLines.length > 0 || current.options.length > 0 || current.imageUrl) {
      drafts.push(current);
    }
    current = null;
  };

  const getCurrent = (): DraftQuestion | null => current;

  const startQuestion = (qNum: number, initialPrompt: string, images: string[]): DraftQuestion => {
    flushCurrent();
    inTeacherDiscussionBlock = false;
    discussionTargetNumbers = null;
    lastDiscussionDraft = null;
    commitPendingStimulus(qNum);
    autoQuestionCounter = Math.max(autoQuestionCounter, qNum + 1);
    const nextQ: DraftQuestion = {
      qNumber: qNum,
      type: sectionHint ?? 'multiple_choice',
      promptLines: initialPrompt ? [initialPrompt] : [],
      imageUrl: images[0],
      options: [],
      optionImages: [],
      inlineCorrectIndices: [],
      inlineTfKeys: [],
      inlineSingleKey: '',
      explanationLines: [],
      inExplanationPhase: false,
      matchingPairs: [],
      sectionHint,
      inOptionsPhase: false,
    };
    current = nextQ;
    return nextQ;
  };

  const applyTeacherKeyAndExplanation = (parsed: ParsedTeacherKeyExplanation) => {
    const { key, explanation, targetQuestionNumber } = parsed;

    if (targetQuestionNumber !== undefined && targetQuestionNumber > 0) {
      let target: DraftQuestion | undefined;
      if (current && current.qNumber === targetQuestionNumber) {
        target = current;
      } else {
        for (let idx = drafts.length - 1; idx >= 0; idx--) {
          if (drafts[idx].qNumber === targetQuestionNumber) {
            target = drafts[idx];
            break;
          }
        }
      }

      if (target) {
        if (key && !target.inlineSingleKey) {
          target.inlineSingleKey = key;
        }
        if (explanation) {
          target.explanationLines.push(explanation);
        }
        target.inExplanationPhase = true;
        lastDiscussionDraft = target;
        return;
      }

      // Check if the last draft is a combined multi-statement True/False table
      const fallbackDraft = current ?? drafts[drafts.length - 1];
      if (fallbackDraft && fallbackDraft.type === 'true_false' && fallbackDraft.options.length > 1) {
        let stmtIdx = -1;
        if (discussionTargetNumbers && discussionTargetNumbers.has(targetQuestionNumber)) {
          const sorted = Array.from(discussionTargetNumbers).sort((a, b) => a - b);
          stmtIdx = sorted.indexOf(targetQuestionNumber);
        } else if (
          targetQuestionNumber >= 1 &&
          targetQuestionNumber <= fallbackDraft.options.length
        ) {
          stmtIdx = targetQuestionNumber - 1;
        }
        if (stmtIdx >= 0 && stmtIdx < fallbackDraft.options.length && key) {
          fallbackDraft.inlineTfKeys[stmtIdx] = /^(?:salah|s|false|f|0)$/i.test(key.trim())
            ? 1
            : 0;
        }
        if (explanation) {
          fallbackDraft.explanationLines.push(`Nomor ${targetQuestionNumber}: ${explanation}`);
        } else if (key) {
          fallbackDraft.explanationLines.push(`Nomor ${targetQuestionNumber}: ${key}`);
        }
        fallbackDraft.inExplanationPhase = true;
        lastDiscussionDraft = fallbackDraft;
        return;
      }
    }

    const activeTarget = current ?? drafts[drafts.length - 1] ?? null;
    if (activeTarget) {
      if (key) {
        activeTarget.inlineSingleKey = key;
      }
      if (explanation) {
        activeTarget.explanationLines.push(explanation);
      }
      activeTarget.inExplanationPhase = true;
      lastDiscussionDraft = activeTarget;
    }
  };

  const isUpcomingBlockStimulusPassage = (fromBlockIdx: number): boolean => {
    for (let j = fromBlockIdx + 1; j < Math.min(fromBlockIdx + 6, flatBlocks.length); j++) {
      const nb = flatBlocks[j];
      if (nb.kind !== 'line') break;
      const nt = nb.text.trim();
      if (!nt) continue;
      if (
        isTeacherDiscussionSectionHeader(nt) ||
        parseTeacherKeyAndExplanationLine(nt) !== null
      ) {
        continue;
      }
      if (
        /^(?:text|teks|bacaan|passage|dialog(?:ue)?|stimulus|wacana)\s*\d+\b/i.test(nt) ||
        isStimulusIntroLine(nt) ||
        parseStimulusTargetNumbers(nt) !== null
      ) {
        return true;
      }
      if (/^(?:Soal\s+)?\d+[.)]\s*/i.test(nt) || /^[A-Ea-e][.)]\s*/.test(nt)) {
        return false;
      }
    }
    return false;
  };

  const looksLikeNewStimulusAfterOption = (
    text: string,
    images: string[],
    isHeading: boolean,
    blockIdx: number
  ): boolean => {
    if (
      isTeacherDiscussionSectionHeader(text) ||
      parseTeacherKeyAndExplanationLine(text) !== null
    ) {
      return false;
    }
    if (isHeading || images.length > 0 || text.length > 100) return true;
    // Look ahead until next numbered question / option / section to see if multiple passage lines or images follow
    let extraContentCount = 0;
    for (let j = blockIdx + 1; j < Math.min(blockIdx + 6, flatBlocks.length); j++) {
      const nb = flatBlocks[j];
      if (nb.kind === 'table' || nb.kind === 'list') return true;
      const nt = nb.text.trim();
      if (!nt && nb.images.length > 0) return true;
      if (!nt) continue;
      if (
        isTeacherDiscussionSectionHeader(nt) ||
        parseTeacherKeyAndExplanationLine(nt) !== null
      ) {
        continue;
      }
      if (/^(?:Soal\s+)?\d+[.)]\s*/i.test(nt)) break;
      if (/^[A-Ea-e][.)]\s*/.test(nt) || /^[☐□☑✓✔]/.test(nt)) return false;
      if (isStimulusIntroLine(nt) || isSectionOrPartDivider(nt) || detectDocxSectionHint(nt)) {
        return true;
      }
      extraContentCount += 1;
      if (extraContentCount >= 1) return true;
    }
    return false;
  };

  const hasOptionsOrTableBeforeNextNumber = (blockIdx: number): boolean => {
    for (let j = blockIdx + 1; j < Math.min(blockIdx + 14, flatBlocks.length); j++) {
      const nb = flatBlocks[j];
      if (nb.kind === 'table') return true;
      if (nb.kind === 'list') {
        if (nb.items.some((it) => /^([A-Ea-e][.)]\s|[☐□☑✓✔]|\[[ xX✓]?\])/.test(it.text.trim()))) {
          return true;
        }
        return false;
      }
      const nt = nb.text.trim();
      if (!nt) continue;
      if (
        /^(?:[A-Ea-e][.)]\s*|[☐□☑✓✔]|\[[ xX✓]?\])/.test(nt) ||
        /^(?:Kunci(?:\s+Jawaban)?|Jawaban)\s*[:=-]/i.test(nt) ||
        parseTeacherKeyAndExplanationLine(nt) !== null
      ) {
        return true;
      }
      if (
        /^(?:Soal\s+)?\d+[.)](?:\s+|$)/i.test(nt) ||
        isStimulusIntroLine(nt) ||
        isSectionOrPartDivider(nt) ||
        detectDocxSectionHint(nt) !== null ||
        isTeacherDiscussionSectionHeader(nt) ||
        isAnswerKeyHeading(nt)
      ) {
        return false;
      }
    }
    return false;
  };

  const handleAnswerKeyLine = (text: string) => {
    // Capture multi-pair or single-pair lines like "1. A", "2. B & D", "3. BENAR"
    const matches = Array.from(
      text.matchAll(/(\d+)\s*[.):-]\s*(.+?)(?=\s+\d+\s*[.):-]|$)/g)
    );
    if (matches.length > 0) {
      for (const m of matches) {
        const qNum = Number.parseInt(m[1], 10);
        const val = m[2].trim();
        if (qNum > 0 && val) {
          const { key, explanation } = splitKeyAndExplanationPayload(val);
          const prev = kisiMap.get(qNum) ?? {};
          kisiMap.set(qNum, {
            ...prev,
            key: prev.key || key || val,
            explanation: prev.explanation || explanation || undefined,
          });
        }
      }
    }
  };

  const handleLineBlock = (
    text: string,
    images: string[],
    isHeading: boolean,
    blockIdx: number
  ) => {
    const nextBlock = flatBlocks[blockIdx + 1];

    // Enter Answer Key / Kisi-Kisi section at the bottom of the document
    if (isAnswerKeyHeading(text)) {
      flushCurrent();
      resetPendingStimulus(false);
      inTeacherDiscussionBlock = false;
      inAnswerKeySection = true;
      return;
    }

    if (inAnswerKeySection) {
      if (
        detectDocxSectionHint(text) !== null ||
        isSectionOrPartDivider(text) ||
        isStimulusIntroLine(text)
      ) {
        inAnswerKeySection = false;
      } else {
        handleAnswerKeyLine(text);
        return;
      }
    }

    // Discard top-of-document kop/metadata before questions/stimuli start.
    // Only discard pendingStimulusImages if this line is an actual school/institution header
    // (Kementerian/Yayasan/Dinas/Pemerintah) that carries a school logo, NEVER on general
    // instruction lines like "Pilihlah satu jawaban..." where a stimulus image for Text 1 may already be queued.
    if (
      !current &&
      drafts.length === 0 &&
      pendingStimulusLines.length === 0 &&
      isDocKopLine(text)
    ) {
      const isSchoolLogoKopHeader =
        /^(?:kementerian|yayasan|pemerintah\s+(?:kabupaten|kota|provinsi)|dinas\s+pendidikan)\b/i.test(
          text.trim()
        );
      if (isSchoolLogoKopHeader && !isUpcomingBlockStimulusPassage(blockIdx)) {
        pendingStimulusImages = [];
        inStimulusMode = false;
      } else if (images.length > 0 && isUpcomingBlockStimulusPassage(blockIdx)) {
        pushUniquePendingImages(images);
        inStimulusMode = true;
      }
      return;
    }

    // 1. Check Teacher Discussion Section Header (e.g. "🔑 Pembahasan Bagian III (Nomor 26–30) — Khusus Guru:")
    if (isTeacherDiscussionSectionHeader(text)) {
      flushCurrent();
      if (images.length > 0) {
        pushUniquePendingImages(images);
      }
      resetPendingStimulus(true);
      inTeacherDiscussionBlock = true;
      discussionTargetNumbers = extractRawNumberRangeSet(text);
      lastDiscussionDraft = drafts[drafts.length - 1] ?? null;
      return;
    }

    // 2. Check numbered discussion item referencing an already-parsed question (e.g. "26. Benar — Karena...")
    const discussionNumMatch = text.match(
      /^(?:(?:🔑|🗝️|🗝|💡|✅|✔|📌|📝|👉|\*|•|-)\s*)*(?:Soal\s+|Nomor\s+|No\.?\s+|Pernyataan\s+|Statement\s+|Item\s+)?(\d+)[.):=-]\s+(.+)$/iu
    );
    if (discussionNumMatch) {
      const dNum = Number.parseInt(discussionNumMatch[1], 10);
      const dBody = discussionNumMatch[2].trim();
      const draftExists =
        (current !== null && current.qNumber === dNum) ||
        drafts.some((d) => d.qNumber === dNum);
      const inDiscussionTargets =
        inTeacherDiscussionBlock &&
        (discussionTargetNumbers?.has(dNum) || draftExists || dNum < autoQuestionCounter);
      const looksLikeKeyExplanationBody =
        /^(?:(?:🔑|🗝️|🗝|💡)\s*)?(?:(?:Jawaban(?:\s+Guru)?|Kunci(?:\s+Jawaban)?|Pembahasan)\s*[:=-]?\s*)?(?:Benar|Salah|True|False|[A-Ea-e])(?:\s*(?:—|–|\s-\s|[:.,(])\s*.+|\s*$)/iu.test(
          dBody
        );

      if (
        dNum > 0 &&
        !hasOptionsOrTableBeforeNextNumber(blockIdx) &&
        (inDiscussionTargets || (draftExists && looksLikeKeyExplanationBody))
      ) {
        const cleanBody = dBody.replace(
          /^(?:(?:🔑|🗝️|🗝|💡)\s*)?(?:(?:Jawaban(?:\s+Guru)?|Kunci(?:\s+Jawaban)?|Pembahasan)\s*[:=-]?\s*)?/iu,
          ''
        );
        const { key, explanation } = splitKeyAndExplanationPayload(cleanBody);
        applyTeacherKeyAndExplanation({
          key,
          explanation,
          targetQuestionNumber: dNum,
        });
        // If an image for the next passage/question was anchored to this discussion paragraph in Word, keep it!
        if (images.length > 0) {
          flushCurrent();
          pushUniquePendingImages(images);
          inStimulusMode = true;
        }
        return;
      }
    }

    // 3. Check inline Teacher Key & Explanation line ("🔑 Jawaban Guru: B — ...", "Kunci Jawaban: ...", "Pembahasan: ...")
    const teacherKeyExp = parseTeacherKeyAndExplanationLine(text);
    if (teacherKeyExp) {
      applyTeacherKeyAndExplanation(teacherKeyExp);
      // In Word (.docx), an image placed visually right above the next "Text X —" is often anchored
      // inside the paragraph of "🔑 Jawaban Guru: ...". Preserve any attached images in pendingStimulusImages!
      if (images.length > 0) {
        flushCurrent();
        pushUniquePendingImages(images);
        inStimulusMode = true;
      }
      return;
    }

    // 4. Check section header (e.g. "I. PILIHAN GANDA KOMPLEKS", "BAGIAN II", "PART B: TRUE/FALSE")
    const detectedSection = detectDocxSectionHint(text);
    if (detectedSection || isSectionOrPartDivider(text)) {
      flushCurrent();
      closeOpenEndedStimuli();
      if (images.length > 0) {
        pushUniquePendingImages(images);
      }
      // Preserve any pendingStimulusImages already queued right above or on this section header
      resetPendingStimulus(true);
      inTeacherDiscussionBlock = false;
      discussionTargetNumbers = null;
      lastDiscussionDraft = null;
      if (detectedSection) {
        sectionHint = detectedSection;
      }
      return;
    }

    // Standalone image block (no text, only images)
    if (!text && images.length > 0) {
      const upcomingIsPassage = isUpcomingBlockStimulusPassage(blockIdx);

      if (
        !upcomingIsPassage &&
        current &&
        current.inOptionsPhase &&
        !current.inExplanationPhase &&
        current.options.length > 0 &&
        current.options[current.options.length - 1] === ''
      ) {
        current.optionImages[current.options.length - 1] = images[0];
        return;
      }

      const nextIsOptionLetter =
        !upcomingIsPassage &&
        nextBlock?.kind === 'line' &&
        /^[A-Ea-e][.)]\s*/.test(nextBlock.text.trim());

      if (
        upcomingIsPassage ||
        (current &&
          (current.inOptionsPhase || current.inExplanationPhase) &&
          (current.inExplanationPhase ||
            (current.options.length > 0 &&
              current.options[current.options.length - 1] !== '' &&
              !nextIsOptionLetter)))
      ) {
        flushCurrent();
        inTeacherDiscussionBlock = false;
        pushUniquePendingImages(images);
        inStimulusMode = true;
        return;
      }

      if (!current) {
        pushUniquePendingImages(images);
        inStimulusMode = true;
        return;
      }

      if (!current.imageUrl) {
        current.imageUrl = images[0];
      } else {
        pushUniquePendingImages(images);
        inStimulusMode = true;
      }
      return;
    }

    // 5. Check stimulus range / reading passage intro ("Text 1 — ...", "Text 2 ...", "Read the following...")
    const rangeTargets = parseStimulusTargetNumbers(text);
    const isNumberedTextHeader =
      /^(?:text|teks|bacaan|passage|dialog(?:ue)?|stimulus|wacana)\s*\d+\b/i.test(text.trim());
    if (
      rangeTargets ||
      isNumberedTextHeader ||
      (!current && isStimulusIntroLine(text)) ||
      (current && (current.inOptionsPhase || current.inExplanationPhase) && isStimulusIntroLine(text))
    ) {
      flushCurrent();
      inTeacherDiscussionBlock = false;
      discussionTargetNumbers = null;
      lastDiscussionDraft = null;
      if (
        isNumberedTextHeader &&
        pendingStimulusLines.length > 0 &&
        !pendingStimulusLines.every((l) => isStimulusIntroLine(l))
      ) {
        pendingStimulusLines = [];
        pendingTargetNumbers = null;
      }
      inStimulusMode = true;
      if (rangeTargets) {
        pendingTargetNumbers = rangeTargets;
      }
      pendingStimulusLines.push(text);
      if (images.length > 0) {
        pushUniquePendingImages(images);
      }
      return;
    }

    // 6. Check numbered question start: "1. Pertanyaan..." or "Soal 1. ..."
    const qMatch = text.match(/^(?:Soal\s+)?(\d+)[.)](?:\s+(.*)|\s*)$/i);
    if (qMatch) {
      const qNum = Number.parseInt(qMatch[1], 10);
      const qBody = (qMatch[2] ?? '').trim();

      const outOfTargetRange =
        inStimulusMode &&
        pendingTargetNumbers !== null &&
        pendingTargetNumbers.size > 0 &&
        !pendingTargetNumbers.has(qNum);
      const hasFollowUpOptions = hasOptionsOrTableBeforeNextNumber(blockIdx);
      const outOfSequenceStep =
        drafts.length > 0 &&
        qNum < autoQuestionCounter &&
        (!hasFollowUpOptions || inStimulusMode || inTeacherDiscussionBlock);
      const stimulusNumberedListItem =
        inStimulusMode &&
        pendingStimulusLines.length > 0 &&
        sectionHint !== 'essay' &&
        sectionHint !== 'short_answer' &&
        !hasFollowUpOptions;

      const looksLikeRealQuestion =
        qNum > 0 &&
        qNum <= 300 &&
        !outOfTargetRange &&
        !outOfSequenceStep &&
        !stimulusNumberedListItem &&
        (qNum >= autoQuestionCounter || hasFollowUpOptions || (!current && drafts.length === 0));

      if (looksLikeRealQuestion) {
        startQuestion(qNum, qBody, images);
        return;
      }
    }

    // If inside a Teacher Discussion Section ("🔑 Pembahasan Bagian III..."), absorb remaining explanation lines
    // so they NEVER leak into pendingStimulusLines, while still preserving any attached image for the next stimulus
    if (inTeacherDiscussionBlock) {
      if (images.length > 0) {
        flushCurrent();
        pushUniquePendingImages(images);
        inStimulusMode = true;
      }
      const target = lastDiscussionDraft ?? current ?? drafts[drafts.length - 1] ?? null;
      if (target && text.trim()) {
        target.explanationLines.push(text.trim());
      }
      return;
    }

    // Check checkbox option: "☐ ...", "□ ...", "☑ ...", "[ ] ...", "[x] ..."
    const checkboxMatch = text.match(/^([☐□☑✓✔]|\[[ xX✓]?\])\s*(.+)$/);
    if (checkboxMatch && current && !current.inExplanationPhase) {
      const marker = checkboxMatch[1];
      const optText = checkboxMatch[2].trim();
      const idx = current.options.length;
      current.type = 'multiple_select';
      current.inOptionsPhase = true;
      current.options.push(optText);
      current.optionImages.push(images[0] ?? '');
      if (/^[☑✓✔]|\[[xX✓]\]/.test(marker)) {
        current.inlineCorrectIndices.push(idx);
      }
      return;
    }

    // Check inline multiple options on one line ("A. ...   B. ...   C. ...   D. ...")
    if (current && !current.inExplanationPhase) {
      const inlineOpts = splitInlineMultipleChoiceLine(text);
      if (inlineOpts) {
        current.inOptionsPhase = true;
        if (current.type !== 'multiple_select') {
          current.type =
            current.sectionHint === 'multiple_select' ? 'multiple_select' : 'multiple_choice';
        }
        inlineOpts.forEach((opt) => {
          let cleanOpt = opt.text;
          const idx = current!.options.length;
          if (cleanOpt.startsWith('*') || cleanOpt.endsWith('*')) {
            current!.inlineCorrectIndices.push(idx);
            cleanOpt = cleanOpt.replace(/^\*+|\*+$/g, '').trim();
          }
          current!.options.push(cleanOpt);
          current!.optionImages.push('');
        });
        if (images.length > 0 && isUpcomingBlockStimulusPassage(blockIdx)) {
          flushCurrent();
          pushUniquePendingImages(images);
          inStimulusMode = true;
        }
        return;
      }
    }

    // Check single option line: "A. ...", "B. ...", "C) ..."
    const optMatch = text.match(/^([A-Ea-e])[.)]\s*(.*)$/);
    if (optMatch && current && !current.inExplanationPhase) {
      let optText = optMatch[2].trim();
      const idx = current.options.length;
      current.inOptionsPhase = true;
      if (current.type !== 'multiple_select') {
        current.type =
          current.sectionHint === 'multiple_select' ? 'multiple_select' : 'multiple_choice';
      }
      if (optText.startsWith('*') || optText.endsWith('*')) {
        current.inlineCorrectIndices.push(idx);
        optText = optText.replace(/^\*+|\*+$/g, '').trim();
      }
      current.options.push(optText);
      // If an image is anchored to the last option (e.g. Option D) right before a "Text X —" passage,
      // route that image to pendingStimulusImages for the upcoming passage instead of Option D!
      if (images.length > 0 && optText.length > 0 && isUpcomingBlockStimulusPassage(blockIdx)) {
        current.optionImages.push('');
        flushCurrent();
        pushUniquePendingImages(images);
        inStimulusMode = true;
      } else {
        current.optionImages.push(images[0] ?? '');
      }
      return;
    }

    // If current question has already entered explanation phase (after "🔑 Jawaban Guru:"),
    // never append subsequent lines to Option D or pendingStimulus unless it's a heading/image stimulus
    if (current && current.inExplanationPhase) {
      if (isHeading || images.length > 0) {
        flushCurrent();
        inStimulusMode = true;
        if (text) pendingStimulusLines.push(text);
        if (images.length > 0) pushUniquePendingImages(images);
        return;
      }
      current.explanationLines.push(text);
      return;
    }

    // Otherwise append to stimulus or active question prompt/option
    if (inStimulusMode || !current) {
      // Only skip pure document-title heading at very top before any section/stimulus starts,
      // while preserving any stimulus image placed right above Text 1
      if (
        isHeading &&
        drafts.length === 0 &&
        sectionHint === null &&
        !isStimulusIntroLine(text) &&
        pendingStimulusLines.length === 0
      ) {
        if (images.length > 0) {
          pushUniquePendingImages(images);
          inStimulusMode = true;
        }
        return;
      }
      if (text) {
        pendingStimulusLines.push(text);
      }
      if (images.length > 0) {
        pushUniquePendingImages(images);
      }
      inStimulusMode = true;
      return;
    }

    if (current.inOptionsPhase && current.options.length > 0) {
      const lastOptIdx = current.options.length - 1;
      const lastOptText = current.options[lastOptIdx].trim();
      // If last option already has text and this looks like a passage title/paragraph/image for next question, flush!
      if (lastOptText !== '' && looksLikeNewStimulusAfterOption(text, images, isHeading, blockIdx)) {
        flushCurrent();
        inStimulusMode = true;
        if (text) pendingStimulusLines.push(text);
        if (images.length > 0) pushUniquePendingImages(images);
        return;
      }
      current.options[lastOptIdx] = `${lastOptText} ${text}`.trim();
      if (images.length > 0 && !current.optionImages[lastOptIdx]) {
        current.optionImages[lastOptIdx] = images[0];
      }
    } else {
      current.promptLines.push(text);
      if (images.length > 0 && !current.imageUrl) {
        current.imageUrl = images[0];
      }
    }
  };

  for (let i = 0; i < flatBlocks.length; i++) {
    const blk = flatBlocks[i];

    if (blk.kind === 'line') {
      handleLineBlock(blk.text, blk.images, blk.isHeading, i);
    } else if (blk.kind === 'list') {
      if (inAnswerKeySection) {
        blk.items.forEach((it, idx) => {
          const explicit = it.text.match(/^(\d+)[.)]\s*(.+)$/);
          if (explicit) {
            const qNum = Number.parseInt(explicit[1], 10);
            const prev = kisiMap.get(qNum) ?? {};
            if (qNum > 0 && !prev.key) {
              const { key, explanation } = splitKeyAndExplanationPayload(explicit[2].trim());
              kisiMap.set(qNum, {
                ...prev,
                key: key || explicit[2].trim(),
                explanation: prev.explanation || explanation || undefined,
              });
            }
          } else if (blk.ordered && it.text.trim()) {
            const qNum = idx + 1;
            const prev = kisiMap.get(qNum) ?? {};
            if (!prev.key) {
              const { key, explanation } = splitKeyAndExplanationPayload(it.text.trim());
              kisiMap.set(qNum, {
                ...prev,
                key: key || it.text.trim(),
                explanation: prev.explanation || explanation || undefined,
              });
            }
          }
        });
        continue;
      }

      if (
        inTeacherDiscussionBlock ||
        blk.items.every(
          (it) =>
            isTeacherDiscussionSectionHeader(it.text) ||
            parseTeacherKeyAndExplanationLine(it.text) !== null
        )
      ) {
        blk.items.forEach((it) => {
          handleLineBlock(it.text, it.images, false, i);
        });
        continue;
      }

      const cur = getCurrent();
      const hasSubLists = blk.items.some((it) => it.subBlocks.length > 0);
      const hasCheckboxes = blk.items.some((it) => /^([☐□☑✓✔]|\[[ xX✓]?\])/.test(it.text));

      if (hasCheckboxes && cur) {
        blk.items.forEach((it) => {
          const m = it.text.match(/^([☐□☑✓✔]|\[[ xX✓]?\])\s*(.+)$/);
          const marker = m?.[1] ?? '☐';
          const clean = (m?.[2] ?? it.text).trim();
          const idx = cur.options.length;
          cur.type = 'multiple_select';
          cur.inOptionsPhase = true;
          cur.options.push(clean);
          cur.optionImages.push(it.images[0] ?? '');
          if (/^[☑✓✔]|\[[xX✓]\]/.test(marker)) {
            cur.inlineCorrectIndices.push(idx);
          }
        });
      } else if (
        blk.ordered &&
        !hasSubLists &&
        cur &&
        !cur.inOptionsPhase &&
        blk.items.length >= 2 &&
        blk.items.length <= 8
      ) {
        // Ordered list directly under a question prompt -> options
        cur.inOptionsPhase = true;
        if (cur.type !== 'multiple_select') {
          cur.type = cur.sectionHint === 'multiple_select' ? 'multiple_select' : 'multiple_choice';
        }
        blk.items.forEach((it) => {
          cur.options.push(it.text.trim());
          cur.optionImages.push(it.images[0] ?? '');
        });
      } else if (blk.ordered) {
        // Top-level numbered list of questions (with or without nested option lists)
        blk.items.forEach((it) => {
          const explicitNum = it.text.match(/^(\d+)[.)]\s*(.*)$/);
          const qNum = explicitNum ? Number.parseInt(explicitNum[1], 10) : autoQuestionCounter;
          const qText = explicitNum ? explicitNum[2].trim() : it.text.trim();
          const activeQ = startQuestion(qNum, qText, it.images);
          it.subBlocks.forEach((sub) => {
            if (sub.kind === 'list') {
              sub.items.forEach((subIt) => {
                const teacherLine = parseTeacherKeyAndExplanationLine(subIt.text);
                if (teacherLine) {
                  applyTeacherKeyAndExplanation(teacherLine);
                  return;
                }
                const cb = subIt.text.match(/^([☐□☑✓✔]|\[[ xX✓]?\])\s*(.+)$/);
                if (cb) {
                  activeQ.type = 'multiple_select';
                  activeQ.inOptionsPhase = true;
                  const idx = activeQ.options.length;
                  activeQ.options.push(cb[2].trim());
                  activeQ.optionImages.push(subIt.images[0] ?? '');
                  if (/^[☑✓✔]|\[[xX✓]\]/.test(cb[1])) activeQ.inlineCorrectIndices.push(idx);
                } else {
                  activeQ.inOptionsPhase = true;
                  activeQ.options.push(subIt.text.replace(/^[A-Ea-e][.)]\s*/, '').trim());
                  activeQ.optionImages.push(subIt.images[0] ?? '');
                }
              });
            } else if (sub.kind === 'table') {
              const tfRows = parseTrueFalseTableRows(
                sub.rows,
                sectionHint,
                activeQ.promptLines.join(' ')
              );
              if (tfRows) {
                activeQ.type = 'true_false';
                activeQ.inOptionsPhase = true;
                activeQ.options = tfRows.map((r) => r.statement);
                activeQ.inlineTfKeys = tfRows.map((r) => r.inlineKey);
              }
            }
          });
        });
      } else {
        // Unordered <ul> list
        blk.items.forEach((it) => {
          const teacherLine = parseTeacherKeyAndExplanationLine(it.text);
          if (teacherLine) {
            applyTeacherKeyAndExplanation(teacherLine);
            return;
          }
          if (isTeacherDiscussionSectionHeader(it.text)) {
            handleLineBlock(it.text, it.images, false, i);
            return;
          }
          if (
            cur &&
            !cur.inOptionsPhase &&
            (sectionHint === 'multiple_select' ||
              /centang|lebih dari satu|kompleks/i.test(cur.promptLines.join(' ')))
          ) {
            cur.type = 'multiple_select';
            cur.inOptionsPhase = true;
            cur.options.push(it.text.replace(/^([☐□☑✓✔]|\[[ xX✓]?\])\s*/, '').trim());
            cur.optionImages.push(it.images[0] ?? '');
          } else if (inStimulusMode || !cur || cur.inOptionsPhase) {
            if (cur?.inOptionsPhase) flushCurrent();
            inStimulusMode = true;
            pendingStimulusLines.push(`• ${it.text}`);
            if (it.images.length > 0) pendingStimulusImages.push(...it.images);
          } else {
            cur.promptLines.push(`• ${it.text}`);
          }
        });
      }
    } else if (blk.kind === 'table') {
      if (inAnswerKeySection) {
        continue;
      }
      inTeacherDiscussionBlock = false;
      discussionTargetNumbers = null;
      lastDiscussionDraft = null;
      let cur = getCurrent();
      // 1. Check Benar / Salah table (e.g. No | Pernyataan | Benar | Salah)
      const tfRows = parseTrueFalseTableRows(
        blk.rows,
        sectionHint,
        cur?.promptLines.join(' ') ?? ''
      );
      if (tfRows) {
        const allHaveRowNumbers = tfRows.every((r) => r.rowNo !== null && r.rowNo > 0);
        const firstRowNo = tfRows[0]?.rowNo ?? null;
        const looksLikeIndividualQuestions =
          allHaveRowNumbers &&
          firstRowNo !== null &&
          (!cur || cur.inOptionsPhase || firstRowNo >= autoQuestionCounter - 1) &&
          (tfRows.length === 1 || (tfRows[1]?.rowNo ?? 0) > firstRowNo) &&
          firstRowNo >= autoQuestionCounter - 1;

        if (looksLikeIndividualQuestions) {
          flushCurrent();
          commitPendingStimulus(firstRowNo!);
          for (const r of tfRows) {
            const qNum = r.rowNo ?? autoQuestionCounter;
            autoQuestionCounter = Math.max(autoQuestionCounter, qNum + 1);
            drafts.push({
              qNumber: qNum,
              type: 'true_false',
              promptLines: ['Tentukan Benar atau Salah untuk pernyataan berikut:'],
              options: [r.statement],
              optionImages: [''],
              inlineCorrectIndices: [],
              inlineTfKeys: [r.inlineKey],
              inlineSingleKey: '',
              explanationLines: [],
              inExplanationPhase: false,
              matchingPairs: [],
              sectionHint: sectionHint ?? 'true_false',
              inOptionsPhase: true,
            });
          }
          continue;
        }

        if (!cur || cur.inOptionsPhase) {
          cur = startQuestion(
            autoQuestionCounter,
            'Tentukan Benar atau Salah untuk setiap pernyataan berikut:',
            []
          );
        }
        cur.type = 'true_false';
        cur.inOptionsPhase = true;
        cur.options = tfRows.map((r) => r.statement);
        cur.inlineTfKeys = tfRows.map((r) => r.inlineKey);
        continue;
      }

      // 2. Check Checkbox option table: [☐ | Pernyataan]
      const checkboxRows = blk.rows
        .map((r) => {
          const c0 = r.cells[0]?.text.trim() ?? '';
          const c1 = r.cells[1]?.text.trim() ?? '';
          if (/^([☐□☑✓✔]|\[[ xX✓]?\])$/.test(c0) && c1) {
            return {
              checked: /^[☑✓✔]|\[[xX✓]\]/.test(c0),
              text: c1,
              image: r.cells[1]?.images[0] ?? '',
            };
          }
          return null;
        })
        .filter((x): x is { checked: boolean; text: string; image: string } => x !== null);

      if (checkboxRows.length > 0 && cur) {
        cur.type = 'multiple_select';
        cur.inOptionsPhase = true;
        checkboxRows.forEach((row) => {
          const idx = cur!.options.length;
          cur!.options.push(row.text);
          cur!.optionImages.push(row.image);
          if (row.checked) cur!.inlineCorrectIndices.push(idx);
        });
        continue;
      }

      // 3. Matching table when in matching section
      if (sectionHint === 'matching' && (blk.rows[0]?.cells.length ?? 0) >= 2) {
        if (!cur || cur.inOptionsPhase) {
          cur = startQuestion(
            autoQuestionCounter,
            'Pasangkan setiap pernyataan berikut dengan jawaban yang tepat:',
            []
          );
        }
        const firstRowLower = blk.rows[0].cells.map((c) => c.text.toLowerCase());
        const startIdx = firstRowLower.some((c) =>
          /pernyataan|prem|kiri|soal|pasangan|kanan/i.test(c)
        )
          ? 1
          : 0;
        for (let r = startIdx; r < blk.rows.length; r++) {
          const left = blk.rows[r].cells[0]?.text.trim() ?? '';
          const right = blk.rows[r].cells[1]?.text.trim() ?? '';
          if (left && right) {
            cur.matchingPairs.push({ left, right });
          }
        }
        if (cur.matchingPairs.length > 0) {
          cur.type = 'matching';
          cur.inOptionsPhase = true;
        }
      }
    }
  }

  flushCurrent();
  closeOpenEndedStimuli();

  // Filter out accidental stray passage/instruction fragments that lack options or Kisi-Kisi key
  const examHasStructuredOptionsOrTables = drafts.some(
    (d) => d.options.length >= 2 || d.type === 'true_false' || d.matchingPairs.length > 0
  );
  const validDrafts = drafts.filter((draft) => {
    if (
      draft.options.length >= 2 ||
      draft.type === 'true_false' ||
      draft.matchingPairs.length > 0
    ) {
      return true;
    }
    if (draft.sectionHint === 'essay' || draft.sectionHint === 'short_answer') {
      return true;
    }
    const kisiEntry = kisiMap.get(draft.qNumber);
    if (kisiEntry?.key || draft.inlineSingleKey) {
      return true;
    }
    if (examHasStructuredOptionsOrTables) {
      return false;
    }
    return draft.promptLines.join(' ').trim().length > 0;
  });

  // Deduplicate by question signature to prevent duplicate drafts from Word layout artifacts
  const seenDraftSignatures = new Set<string>();
  const dedupedDrafts = validDrafts.filter((draft) => {
    const sig = `${draft.qNumber}|${draft.type}|${draft.promptLines.join(' ').trim().toLowerCase()}|${draft.options.join('|').toLowerCase()}`;
    if (seenDraftSignatures.has(sig)) return false;
    seenDraftSignatures.add(sig);
    return true;
  });

  // Attach shared stimuli & images in document order, and apply Kisi-Kisi keys, topic, difficulty, & explanation
  const questions: Array<Omit<Question, 'id' | 'createdAt'>> = dedupedDrafts.map(
    (draft, draftIdx) => {
      const rawIdxInAllDrafts = drafts.indexOf(draft);
      const lookupIdx = rawIdxInAllDrafts >= 0 ? rawIdxInAllDrafts : draftIdx;

      let matchedTextStimulus: string | undefined;
      let matchedImageStimulus: string | undefined;

      for (let s = stimulusEntries.length - 1; s >= 0; s--) {
        const entry = stimulusEntries[s];
        const withinDraftRange =
          entry.startDraftIdx <= lookupIdx &&
          (entry.endDraftIdxExclusive === undefined || lookupIdx < entry.endDraftIdxExclusive);
        const matchesQuestion =
          entry.startDraftIdx <= lookupIdx &&
          (entry.targetNumbers?.has(draft.qNumber) ||
            (entry.openEndedPassage && withinDraftRange));

        if (matchesQuestion) {
          if (!matchedTextStimulus && entry.text) {
            matchedTextStimulus = entry.text;
          }
          if (!matchedImageStimulus && entry.imageUrl) {
            matchedImageStimulus = entry.imageUrl;
          }
          if (matchedTextStimulus && matchedImageStimulus) {
            break;
          }
        }
      }

      const finalStimulus = matchedTextStimulus || draft.stimulus;
      const finalImageUrl = draft.imageUrl || matchedImageStimulus;

      const kisiEntry = kisiMap.get(draft.qNumber);
      const rawKisiOrInline = kisiEntry?.key ?? draft.inlineSingleKey ?? '';
      const splitFromKisi = rawKisiOrInline
        ? splitKeyAndExplanationPayload(rawKisiOrInline)
        : { key: '', explanation: '' };
      const rawKey = splitFromKisi.key || rawKisiOrInline;

      const combinedExplanationParts = [...draft.explanationLines];
      if (kisiEntry?.explanation && !combinedExplanationParts.includes(kisiEntry.explanation)) {
        combinedExplanationParts.push(kisiEntry.explanation);
      }
      if (
        splitFromKisi.explanation &&
        !combinedExplanationParts.includes(splitFromKisi.explanation)
      ) {
        combinedExplanationParts.push(splitFromKisi.explanation);
      }
      const resolvedExplanation = combinedExplanationParts.join('\n').trim() || undefined;

      const resolvedTopic = kisiEntry?.topic || topic;
      const resolvedDifficulty = kisiEntry?.difficulty;
      const promptText = draft.promptLines.join('\n').trim();
      const hasOptImg = draft.optionImages.some((img) => img !== '');

      if (draft.type === 'matching' && draft.matchingPairs.length > 0) {
        return {
          subject,
          topic: resolvedTopic,
          difficulty: resolvedDifficulty ?? 'sedang',
          type: 'matching',
          stimulus: finalStimulus,
          prompt: promptText || 'Pasangkan pernyataan berikut dengan tepat:',
          imageUrl: finalImageUrl,
          options: [],
          correctAnswer: '',
          matchingPairs: draft.matchingPairs,
          weight: 10,
          explanation: resolvedExplanation,
        };
      }

      if (draft.type === 'true_false') {
        const statements =
          draft.options.length > 0 ? draft.options : [promptText || 'Pernyataan pada soal'];
        const finalPrompt =
          draft.options.length > 0
            ? promptText || 'Tentukan Benar atau Salah untuk setiap pernyataan berikut:'
            : 'Tentukan Benar atau Salah untuk pernyataan berikut:';

        let tfKeys: number[];
        if (rawKey) {
          tfKeys = parseTrueFalseKeys(rawKey, statements.length);
        } else if (draft.inlineTfKeys.some((k) => k !== null)) {
          tfKeys = statements.map((_, idx) => draft.inlineTfKeys[idx] ?? 0);
        } else {
          tfKeys = statements.map(() => 0);
        }

        return {
          subject,
          topic: resolvedTopic,
          difficulty: resolvedDifficulty ?? 'mudah',
          type: 'true_false',
          stimulus: finalStimulus,
          prompt: finalPrompt,
          imageUrl: finalImageUrl,
          options: statements,
          correctAnswer: tfKeys,
          weight: 10,
          explanation: resolvedExplanation,
        };
      }

      if (draft.options.length >= 2) {
        const parsedLetters = rawKey ? parseMultiOptionLetters(rawKey, draft.options.length) : [];
        const isComplex =
          draft.type === 'multiple_select' ||
          parsedLetters.length > 1 ||
          draft.inlineCorrectIndices.length > 1 ||
          /lebih dari satu|kompleks|pilih\s*(?:\d+|dua|tiga|empat)|choose\s+(?:two|three|more\s+than\s+one)/i.test(
            promptText
          );

        if (isComplex) {
          const finalKeys =
            parsedLetters.length > 0
              ? parsedLetters
              : draft.inlineCorrectIndices.length > 0
                ? Array.from(new Set(draft.inlineCorrectIndices)).sort((a, b) => a - b)
                : [0];
          return {
            subject,
            topic: resolvedTopic,
            difficulty: resolvedDifficulty ?? 'sedang',
            type: 'multiple_select',
            stimulus: finalStimulus,
            prompt: promptText,
            imageUrl: finalImageUrl,
            options: draft.options,
            optionImages: hasOptImg ? draft.optionImages : undefined,
            correctAnswer: finalKeys,
            weight: 10,
            explanation: resolvedExplanation,
          };
        }

        // Check if options are literally just "Benar" and "Salah" under true_false hint
        if (
          draft.options.length === 2 &&
          draft.options[0].toLowerCase() === 'benar' &&
          draft.options[1].toLowerCase() === 'salah' &&
          (draft.sectionHint === 'true_false' || /^(?:benar|salah)$/i.test(rawKey.trim()))
        ) {
          const isSalah =
            /^s/i.test(rawKey.trim()) ||
            parsedLetters[0] === 1 ||
            draft.inlineCorrectIndices[0] === 1;
          return {
            subject,
            topic: resolvedTopic,
            difficulty: resolvedDifficulty ?? 'mudah',
            type: 'true_false',
            stimulus: finalStimulus,
            prompt: 'Tentukan Benar atau Salah untuk pernyataan berikut:',
            imageUrl: finalImageUrl,
            options: [promptText],
            correctAnswer: [isSalah ? 1 : 0],
            weight: 10,
            explanation: resolvedExplanation,
          };
        }

        const singleKeyIdx = parsedLetters[0] ?? draft.inlineCorrectIndices[0] ?? 0;

        return {
          subject,
          topic: resolvedTopic,
          difficulty: resolvedDifficulty ?? 'sedang',
          type: 'multiple_choice',
          stimulus: finalStimulus,
          prompt: promptText,
          imageUrl: finalImageUrl,
          options: draft.options,
          optionImages: hasOptImg ? draft.optionImages : undefined,
          correctAnswer: Math.min(singleKeyIdx, draft.options.length - 1),
          weight: 10,
          explanation: resolvedExplanation,
        };
      }

      // No options -> check if true_false by key or section, else short_answer / essay
      if (draft.sectionHint === 'true_false' || /^(benar|salah|true|false)$/i.test(rawKey.trim())) {
        const isSalah = /^(salah|s|false|f)$/i.test(rawKey.trim());
        return {
          subject,
          topic: resolvedTopic,
          difficulty: resolvedDifficulty ?? 'mudah',
          type: 'true_false',
          stimulus: finalStimulus,
          prompt: 'Tentukan Benar atau Salah untuk pernyataan berikut:',
          imageUrl: finalImageUrl,
          options: [promptText],
          correctAnswer: [isSalah ? 1 : 0],
          weight: 10,
          explanation: resolvedExplanation,
        };
      }

      const isShort =
        draft.sectionHint === 'short_answer' || (rawKey.length > 0 && rawKey.length <= 60);
      const essayFallbackExp = !isShort && rawKey ? `Kunci / Pedoman: ${rawKey}` : undefined;
      return {
        subject,
        topic: resolvedTopic,
        difficulty: resolvedDifficulty ?? (isShort ? 'sedang' : 'sulit'),
        type: isShort ? 'short_answer' : 'essay',
        stimulus: finalStimulus,
        prompt: promptText,
        imageUrl: finalImageUrl,
        options: [],
        correctAnswer: isShort ? rawKey : '',
        weight: 10,
        explanation:
          resolvedExplanation && essayFallbackExp
            ? `${ essayFallbackExp }\n${ resolvedExplanation }`
            : resolvedExplanation || essayFallbackExp,
      };
    }
  );

  return questions;
}

/**
 * Microsoft Word (.docx) Importer using JSZip:
 * - Reads `word/_rels/document.xml.rels` + `word/document.xml` directly in exact order
 * - Extracts each unique `word/media/...` image blob sequentially (`await`) with unique filename `soal_img_${Date.now()}_${seq}`
 * - Compresses (max 1200px, 200-500 KB) & uploads directly to Cloudinary (`h4bmtwx2`, preset `ml_default`, folder `syahill_cbt`)
 * - Cleanly separates reading passages/stimuli (Text 1, Text 2, BAGIAN I/II, standalone images) from previous options & teacher explanations
 * - Extracts `🔑 Jawaban Guru:` / `Kunci Jawaban:` / `Pembahasan:` into question key & `explanation` without leaking into next stimulus
 * - Attaches shared stimulus & top images across referenced question ranges (e.g. questions 1 to 4)
 * - Auto-detects Pilihan Ganda (A/B/C/D), Pilihan Ganda Kompleks (☐ checkboxes), and Benar/Salah tables
 * - Matches bottom "Kisi-Kisi & Kunci Jawaban" tables/lists without creating extra questions
 */
export async function parseWordDocxFileWithStats(
  file: File,
  subject = 'Umum',
  topic = 'Impor Word (.docx)',
  onProgress?: (status: string) => void
): Promise<DocxParseResult> {
  const { blocks: rawBlocks, uniqueImagesUploaded } = await parseWordXmlWithJsZip(file, onProgress);
  const questions = parseDocxBlocksToQuestions(rawBlocks, subject, topic);
  return { questions, uniqueImagesUploaded };
}

export async function parseWordDocxFile(
  file: File,
  subject = 'Umum',
  topic = 'Impor Word (.docx)',
  onProgress?: (status: string) => void
): Promise<Omit<Question, 'id' | 'createdAt'>[]> {
  const { questions } = await parseWordDocxFileWithStats(file, subject, topic, onProgress);
  return questions;
}

function convertPlainTextToDocxBlocks(rawText: string): DocxBlock[] {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: DocxBlock[] = [];
  let pendingTableRows: Array<{
    cells: Array<{ text: string; images: string[]; segments: DocxSegment[] }>;
  }> = [];

  const flushTable = () => {
    if (pendingTableRows.length >= 2) {
      blocks.push({ kind: 'table', rows: pendingTableRows });
    } else if (pendingTableRows.length === 1) {
      const joined = pendingTableRows[0].cells
        .map((c) => c.text)
        .filter(Boolean)
        .join(' | ');
      if (joined) {
        blocks.push({ kind: 'line', text: joined, images: [], isHeading: false });
      }
    }
    pendingTableRows = [];
  };

  for (const rawLine of rawLines) {
    // Normalize tab right after question number ("1.\t") or option letter ("A.\t")
    const normalizedTabs = rawLine
      .replace(/^(\s*(?:Soal\s+)?\d+[.)])\t+/i, '$1 ')
      .replace(/^(\s*[A-Ea-e][.)])\t+/, '$1 ');
    const trimmed = normalizedTabs.trim();
    if (!trimmed) {
      flushTable();
      continue;
    }

    // Check Markdown pipe table row: "| No | Statements | True | False |"
    const isPipeRow =
      trimmed.includes('|') &&
      !startsWithKeyIcon(trimmed) &&
      !parseTeacherKeyAndExplanationLine(trimmed) &&
      (trimmed.startsWith('|') || trimmed.split('|').length >= 3);

    if (isPipeRow) {
      // Skip markdown divider row like "| :--- | :---: | :---: |"
      if (/^\|?[\s:|-]+\|?$/.test(trimmed)) {
        continue;
      }
      const rawCells = trimmed
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
      if (rawCells.length >= 2) {
        pendingTableRows.push({
          cells: rawCells.map((cellText) => ({
            text: cellText,
            images: [],
            segments: cellText ? [{ text: cellText, images: [] }] : [],
          })),
        });
        continue;
      }
    }

    // Check Tab-separated table row pasted from Word (e.g. "No\tStatements\tTrue\tFalse")
    const isTabTableRow =
      normalizedTabs.includes('\t') &&
      !splitInlineMultipleChoiceLine(trimmed) &&
      !startsWithKeyIcon(trimmed) &&
      !parseTeacherKeyAndExplanationLine(trimmed) &&
      (pendingTableRows.length > 0 ||
        normalizedTabs.split('\t').length >= 3 ||
        /\b(?:pernyataan|statements?|benar|salah|true|false|kunci)\b/i.test(trimmed));

    if (isTabTableRow) {
      const rawCells = normalizedTabs.split('\t').map((c) => c.trim());
      if (rawCells.length >= 2) {
        pendingTableRows.push({
          cells: rawCells.map((cellText) => ({
            text: cellText,
            images: [],
            segments: cellText ? [{ text: cellText, images: [] }] : [],
          })),
        });
        continue;
      }
    }

    flushTable();
    const { cleanText, inlineImages } = extractInlineImageUrlsFromText(trimmed);
    if (cleanText || inlineImages.length > 0) {
      blocks.push({
        kind: 'line',
        text: cleanText,
        images: inlineImages,
        isHeading: false,
      });
    }
  }

  flushTable();
  return blocks;
}

/**
 * Smart Bulk Text Parser for teachers pasting numbered questions from Word / PDF:
 * - Supports reading passages ("Text 1 — ...", "Text 2 — ..."), section headers ("BAGIAN I/II/III"),
 *   Pilihan Ganda (A–E), PG Kompleks (☐), Benar/Salah tables, Isian Singkat, and Uraian
 * - Extracts "🔑 Jawaban Guru: B — ..." / "Kunci Jawaban:" / "Pembahasan:" into question key & explanation
 *   without leaking into the next question's stimulus
 */
export function parseSmartBulkText(
  rawText: string,
  subject = 'Umum',
  topic = 'Impor Teks'
): Omit<Question, 'id' | 'createdAt'>[] {
  const blocks = convertPlainTextToDocxBlocks(rawText);
  const structuredQuestions = parseDocxBlocksToQuestions(blocks, subject, topic);
  if (structuredQuestions.length > 0) {
    return structuredQuestions;
  }

  // Fallback for unnumbered pasted questions
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const parsed: Omit<Question, 'id' | 'createdAt'>[] = [];

  let currentPrompt: string[] = [];
  let currentOptions: string[] = [];
  let currentAnswer = 0;
  let currentExplanation: string[] = [];
  let inExplanationPhase = false;

  const flush = () => {
    const prompt = currentPrompt.join(' ').replace(/^\d+[.)]\s*/, '').trim();
    if (prompt && currentOptions.length >= 2) {
      parsed.push({
        subject,
        topic,
        difficulty: 'sedang',
        type: 'multiple_choice',
        prompt,
        options: [...currentOptions],
        correctAnswer: Math.min(currentAnswer, currentOptions.length - 1),
        weight: 10,
        explanation: currentExplanation.join('\n').trim() || undefined,
      });
    }
    currentPrompt = [];
    currentOptions = [];
    currentAnswer = 0;
    currentExplanation = [];
    inExplanationPhase = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (isTeacherDiscussionSectionHeader(line)) continue;

    const teacherKeyExp = parseTeacherKeyAndExplanationLine(line);
    if (teacherKeyExp) {
      if (teacherKeyExp.key) {
        currentAnswer = normalizeAnswerLetter(
          teacherKeyExp.key,
          Math.max(currentOptions.length, 4)
        );
      }
      if (teacherKeyExp.explanation) {
        currentExplanation.push(teacherKeyExp.explanation);
      }
      inExplanationPhase = true;
      continue;
    }

    const newQuestionMatch = line.match(/^(?:Soal\s+)?(\d+)[.)]\s+(.+)$/i);
    const optionMatch = line.match(/^([A-Ea-e])[.)]\s+(.+)$/);

    if (newQuestionMatch && (currentOptions.length > 0 || currentPrompt.length > 0)) {
      flush();
      currentPrompt.push(newQuestionMatch[2]);
    } else if (optionMatch && !inExplanationPhase) {
      let optText = optionMatch[2].trim();
      if (optText.startsWith('*') || optText.endsWith('*')) {
        currentAnswer = currentOptions.length;
        optText = optText.replace(/^\*+|\*+$/g, '').trim();
      }
      currentOptions.push(optText);
    } else if (inExplanationPhase) {
      if (currentOptions.length >= 2 && !optionMatch) {
        flush();
        currentPrompt.push(line.replace(/^\d+[.)]\s*/, ''));
      }
    } else {
      if (currentOptions.length === 0) {
        currentPrompt.push(line.replace(/^\d+[.)]\s*/, ''));
      } else {
        currentOptions[currentOptions.length - 1] += ` ${line}`;
      }
    }
  }

  flush();
  return parsed;
}

/**
 * Parses Students from Excel / CSV
 */
export async function parseStudentsFromExcelFile(
  file: File,
  defaultClassId: string,
  defaultClassName: string,
  existingUsernames: Iterable<string> = []
): Promise<Array<Omit<Student, 'id'>>> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const takenUsernames = new Set<string>();
  for (const u of existingUsernames) {
    const clean = String(u ?? '').trim().toLowerCase();
    if (clean) takenUsernames.add(clean);
  }

  const students: Array<Omit<Student, 'id'>> = [];

  rows.forEach((row, idx) => {
    const map: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      map[k.trim().toLowerCase()] = v;
    }

    const name = String(map['nama'] ?? map['nama lengkap'] ?? map['name'] ?? '').trim();
    if (!name) return;

    const nisn = String(map['nisn'] ?? map['nis'] ?? `2026${String(idx + 101).padStart(4, '0')}`).trim();
    const className = String(map['kelas'] ?? map['class'] ?? defaultClassName).trim() || defaultClassName;
    const rawUsername = String(map['username'] ?? '').trim().toLowerCase();
    const username =
      rawUsername && !takenUsernames.has(rawUsername)
        ? rawUsername
        : generateUniqueFirstNameUsername(name, takenUsernames);
    takenUsernames.add(username);
    const password =
      String(map['password'] ?? DEFAULT_STUDENT_PASSWORD).trim() || DEFAULT_STUDENT_PASSWORD;
    const rawPhotoUrl = String(
      map['foto'] ??
        map['foto url'] ??
        map['foto url (cloudinary)'] ??
        map['photo'] ??
        map['photo_url'] ??
        map['photo url'] ??
        ''
    ).trim();

    students.push({
      nisn,
      name,
      classId: defaultClassId,
      className,
      username,
      password,
      ...(rawPhotoUrl ? { photoUrl: rawPhotoUrl } : {}),
      status: 'active',
    });
  });

  return students;
}

export function downloadStudentExcelTemplate(): void {
  const rows = [
    {
      NISN: '0084512001',
      'Nama Lengkap': 'Ahmad Fauzan',
      Kelas: 'Kelas 7',
      Username: 'ahmad',
      Password: DEFAULT_STUDENT_PASSWORD,
      'Foto URL': '',
    },
    {
      NISN: '0084512002',
      'Nama Lengkap': 'Siti Nurhaliza',
      Kelas: 'Kelas 7',
      Username: 'siti',
      Password: DEFAULT_STUDENT_PASSWORD,
      'Foto URL': '',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Siswa');
  XLSX.writeFile(wb, 'Template_Siswa_CBT.xlsx');
}

export function exportResultsToExcel(results: ExamResult[], filename = 'Hasil_Ujian_CBT.xlsx'): void {
  const rows = results.map((r, i) => ({
    No: i + 1,
    NISN: r.studentNisn,
    'Nama Siswa': r.studentName,
    Kelas: r.className,
    Ujian: r.examTitle,
    'Mata Pelajaran': r.subject,
    Benar: r.correctCount,
    'Total Soal': r.totalQuestions,
    Nilai: r.score,
    Status: r.passed ? 'LULUS' : 'REMEDIAL',
    'Pindah Tab': r.tabSwitches,
    'Pelanggaran AI (Kamera)': r.violations ?? 0,
    'Durasi (Detik)': r.durationSpentSeconds,
    'Waktu Submit': r.submittedAt,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Hasil Ujian');
  XLSX.writeFile(wb, filename);
}

export function createTempId(prefix: string): string {
  return makeId(prefix);
}
