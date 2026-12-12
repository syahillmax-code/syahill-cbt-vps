import * as XLSX from 'xlsx';
import type { AnswerValue, Exam, ExamResult, Question, SchoolSettings } from '../types';
import { isQuestionAnswerCorrect } from './grading';
import { formatIndonesianDateTime, formatTimeClock } from './mathAndText';

export type EvaluatedAnswerStatus =
  | 'correct'
  | 'wrong'
  | 'blank'
  | 'essay_pending'
  | 'essay_graded';

export interface EvaluatedQuestionCell {
  question: Question;
  index: number;
  status: EvaluatedAnswerStatus;
  shortAnswer: string;
  fullAnswer: string;
  shortKey: string;
  fullKey: string;
  earnedScore: number;
  maxScore: number;
}

export interface StudentAnswerMatrixRow {
  result: ExamResult;
  cells: EvaluatedQuestionCell[];
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  essayPendingCount: number;
  totalEarnedPoints: number;
  totalMaxPoints: number;
}

export interface StudentPreviewRow {
  key: string;
  studentId: string;
  studentName: string;
  studentNisn: string;
  className: string;
  result: ExamResult | null;
  statusType: 'passed' | 'remedial' | 'needs_grading' | 'not_started';
  statusLabel: string;
}

export interface SummaryStats {
  average: number;
  highest: number | null;
  lowest: number | null;
  passRate: number;
  submittedCount: number;
  passedCount: number;
  totalStudents: number;
}

export interface ItemAnalysisRow {
  index: number;
  question: Question;
  attempts: number;
  answered: number;
  correct: number;
  wrong: number;
  blank: number;
  pct: number;
  difficultyLabel: string;
  shortKey: string;
  optionDistribution: Array<{
    letter: string;
    label: string;
    count: number;
    pct: number;
    isCorrect: boolean;
  }>;
}

const OPTION_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function indexToLetter(idx: number): string {
  if (!Number.isFinite(idx) || idx < 0) return '-';
  return OPTION_LETTERS[idx] ?? String(idx + 1);
}

function stripPlainText(raw: string): string {
  return String(raw ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAnswerBlank(q: Question, ans: AnswerValue | undefined): boolean {
  if (ans === undefined || ans === null) return true;
  if (typeof ans === 'string') return ans.trim() === '';
  if (typeof ans === 'number') return !Number.isFinite(ans);
  if (Array.isArray(ans)) return ans.length === 0;
  if (typeof ans === 'object') {
    const values = Object.values(ans as Record<string, unknown>);
    if (values.length === 0) return true;
    return values.every((v) => v === undefined || v === null || String(v).trim() === '');
  }
  return false;
}

export function formatQuestionKey(q: Question): { shortKey: string; fullKey: string } {
  if (q.type === 'multiple_choice') {
    const idx = Number(q.correctAnswer);
    const letter = indexToLetter(idx);
    const optText = stripPlainText(q.options[idx] ?? '');
    return {
      shortKey: letter,
      fullKey: optText ? `${letter}. ${optText}` : letter,
    };
  }

  if (q.type === 'multiple_select') {
    const arr = Array.isArray(q.correctAnswer)
      ? [...q.correctAnswer].map(Number).sort((a, b) => a - b)
      : [];
    const letters = arr.map(indexToLetter).join(',');
    const texts = arr
      .map((idx) => {
        const l = indexToLetter(idx);
        const t = stripPlainText(q.options[idx] ?? '');
        return t ? `${l}. ${t}` : l;
      })
      .join(' | ');
    return {
      shortKey: letters || '-',
      fullKey: texts || '-',
    };
  }

  if (q.type === 'true_false') {
    const expectedArr = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(Number)
      : [Number(q.correctAnswer) || 0];
    const count = Math.max(1, q.options.length);
    const labels: string[] = [];
    for (let i = 0; i < count; i++) {
      labels.push((expectedArr[i] ?? 0) === 0 ? 'B' : 'S');
    }
    return {
      shortKey: labels.join('/'),
      fullKey: labels.map((l, i) => `${i + 1}:${l === 'B' ? 'Benar' : 'Salah'}`).join(', '),
    };
  }

  if (q.type === 'short_answer') {
    const txt = String(q.correctAnswer ?? '').trim();
    return {
      shortKey: txt.length > 12 ? `${txt.slice(0, 12)}…` : txt || '-',
      fullKey: txt || '-',
    };
  }

  if (q.type === 'numerical') {
    const val = q.numericalConfig?.answer ?? q.correctAnswer;
    const unit = q.numericalConfig?.unit ? ` ${q.numericalConfig.unit}` : '';
    const tol = q.numericalConfig?.tolerance ? ` (±${q.numericalConfig.tolerance})` : '';
    const str = val !== undefined && val !== null && String(val).trim() !== '' ? `${val}${unit}` : '-';
    return {
      shortKey: str.length > 10 ? `${str.slice(0, 10)}…` : str,
      fullKey: `${str}${tol}`,
    };
  }

  if (q.type === 'matching') {
    const pairs = q.matchingPairs ?? [];
    return {
      shortKey: `${pairs.length} psg`,
      fullKey: pairs.map((p, idx) => `${idx + 1}→${stripPlainText(p.right)}`).join('; ') || '-',
    };
  }

  if (q.type === 'ordering') {
    const count = q.options.length;
    const seq = Array.from({ length: count }, (_, i) => String(i + 1)).join('-');
    return {
      shortKey: seq || '-',
      fullKey: q.options.map((o, i) => `${i + 1}. ${stripPlainText(o)}`).join(' → ') || '-',
    };
  }

  if (q.type === 'cloze_select') {
    const blanks = q.clozeBlanks ?? [];
    const keyParts = blanks.map((b) => {
      const opt = stripPlainText(b.choices?.[b.correctIndex] ?? indexToLetter(b.correctIndex));
      return opt;
    });
    const joined = keyParts.join(', ');
    return {
      shortKey: joined.length > 10 ? `${blanks.length} isian` : joined || '-',
      fullKey: keyParts.map((t, idx) => `[${idx + 1}] ${t}`).join(' | ') || '-',
    };
  }

  if (q.type === 'drag_drop_text') {
    const expected = q.dragDropItems?.answers ?? [];
    const parts = expected.map((a) => a.text.trim());
    const joined = parts.join(', ');
    return {
      shortKey: joined.length > 10 ? `${expected.length} kata` : joined || '-',
      fullKey: parts.map((t, idx) => `[${idx + 1}] ${t}`).join(' | ') || '-',
    };
  }

  if (q.type === 'essay') {
    const ref = stripPlainText(String(q.correctAnswer ?? ''));
    return {
      shortKey: 'Esai',
      fullKey: ref || 'Koreksi Manual Guru',
    };
  }

  return { shortKey: '-', fullKey: '-' };
}

export function formatStudentAnswerValue(
  q: Question,
  ans: AnswerValue | undefined
): { shortAnswer: string; fullAnswer: string } {
  if (isAnswerBlank(q, ans)) {
    return { shortAnswer: '-', fullAnswer: '(Kosong / Tidak Dijawab)' };
  }

  if (q.type === 'multiple_choice') {
    const idx = Number(ans);
    const letter = indexToLetter(idx);
    const optText = stripPlainText(q.options[idx] ?? '');
    return {
      shortAnswer: letter,
      fullAnswer: optText ? `${letter}. ${optText}` : letter,
    };
  }

  if (q.type === 'multiple_select') {
    const arr = Array.isArray(ans) ? [...ans].map(Number).sort((a, b) => a - b) : [];
    const letters = arr.map(indexToLetter).join(',');
    const texts = arr
      .map((idx) => {
        const l = indexToLetter(idx);
        const t = stripPlainText(q.options[idx] ?? '');
        return t ? `${l}. ${t}` : l;
      })
      .join(' | ');
    return {
      shortAnswer: letters || '-',
      fullAnswer: texts || '(Kosong)',
    };
  }

  if (q.type === 'true_false') {
    const count = Math.max(1, q.options.length);
    const labels: string[] = [];
    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
      const ansMap = ans as Record<string, number>;
      for (let i = 0; i < count; i++) {
        const v = ansMap[String(i)];
        labels.push(v === undefined || v === null ? '-' : Number(v) === 0 ? 'B' : 'S');
      }
    } else if (typeof ans === 'number' || typeof ans === 'string') {
      labels.push(Number(ans) === 0 ? 'B' : 'S');
    }
    return {
      shortAnswer: labels.join('/'),
      fullAnswer: labels
        .map((l, i) => `${i + 1}:${l === 'B' ? 'Benar' : l === 'S' ? 'Salah' : '-'}`)
        .join(', '),
    };
  }

  if (q.type === 'short_answer' || q.type === 'numerical') {
    const txt = String(ans ?? '').trim();
    return {
      shortAnswer: txt.length > 10 ? `${txt.slice(0, 10)}…` : txt,
      fullAnswer: txt,
    };
  }

  if (q.type === 'matching') {
    const pairs = q.matchingPairs ?? [];
    const ansMap = (ans && typeof ans === 'object' && !Array.isArray(ans)
      ? ans
      : {}) as Record<string, string>;
    let matched = 0;
    const parts = pairs.map((p, idx) => {
      const v = String(ansMap[String(idx)] ?? '').trim();
      if (v && v === p.right.trim()) matched += 1;
      return `${idx + 1}→${v || '-'}`;
    });
    return {
      shortAnswer: `${matched}/${pairs.length}`,
      fullAnswer: parts.join('; '),
    };
  }

  if (q.type === 'ordering') {
    const arr = Array.isArray(ans) ? ans.map((v) => Number(v) + 1) : [];
    const seq = arr.join('-');
    return {
      shortAnswer: seq.length > 10 ? `${seq.slice(0, 10)}…` : seq || '-',
      fullAnswer: Array.isArray(ans)
        ? ans.map((v, i) => `${i + 1}. ${stripPlainText(q.options[Number(v)] ?? String(Number(v) + 1))}`).join(' → ')
        : '-',
    };
  }

  if (q.type === 'cloze_select') {
    const blanks = q.clozeBlanks ?? [];
    const ansMap = (ans && typeof ans === 'object' && !Array.isArray(ans)
      ? ans
      : {}) as Record<string, number>;
    let matched = 0;
    const parts = blanks.map((b, idx) => {
      const picked = ansMap[String(b.index)];
      if (picked !== undefined && picked !== null && Number(picked) === b.correctIndex) {
        matched += 1;
      }
      const label =
        picked !== undefined && picked !== null
          ? stripPlainText(b.choices?.[Number(picked)] ?? indexToLetter(Number(picked)))
          : '-';
      return `[${idx + 1}] ${label}`;
    });
    return {
      shortAnswer: `${matched}/${blanks.length}`,
      fullAnswer: parts.join(' | '),
    };
  }

  if (q.type === 'drag_drop_text') {
    const expected = q.dragDropItems?.answers ?? [];
    const ansMap = (ans && typeof ans === 'object' && !Array.isArray(ans)
      ? ans
      : {}) as Record<string, string>;
    let matched = 0;
    const parts = expected.map((a, idx) => {
      const v = String(ansMap[String(a.index)] ?? '').trim();
      if (v && v.toLowerCase() === a.text.trim().toLowerCase()) matched += 1;
      return `[${idx + 1}] ${v || '-'}`;
    });
    return {
      shortAnswer: `${matched}/${expected.length}`,
      fullAnswer: parts.join(' | '),
    };
  }

  if (q.type === 'essay') {
    const txt = String(ans ?? '').trim();
    return {
      shortAnswer: txt.length > 10 ? `${txt.slice(0, 9)}…` : txt || '-',
      fullAnswer: txt || '(Kosong)',
    };
  }

  return { shortAnswer: String(ans), fullAnswer: String(ans) };
}

export function calculateQuestionEarnedScore(
  q: Question,
  ans: AnswerValue | undefined,
  result: ExamResult
): number {
  const weight = q.weight || 10;
  if (q.type === 'description') return 0;

  if (q.type === 'essay') {
    if (result.needsManualGrading && result.essayScores?.[q.id] === undefined) {
      return 0;
    }
    return Math.min(weight, Math.max(0, Number(result.essayScores?.[q.id] ?? 0)));
  }

  if (q.type === 'true_false') {
    const expectedArr = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(Number)
      : [Number(q.correctAnswer) || 0];
    const count = Math.max(1, q.options.length);
    let matched = 0;
    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
      const ansMap = ans as Record<string, number>;
      for (let i = 0; i < count; i++) {
        if (ansMap[String(i)] !== undefined && Number(ansMap[String(i)]) === (expectedArr[i] ?? 0)) {
          matched += 1;
        }
      }
    } else if (ans !== null && ans !== undefined && Number(ans) === (expectedArr[0] ?? 0)) {
      matched = 1;
    }
    return Number(((weight * matched) / count).toFixed(2));
  }

  if (q.type === 'matching') {
    const pairs = q.matchingPairs ?? [];
    const count = Math.max(1, pairs.length);
    let matched = 0;
    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
      const ansMap = ans as Record<string, string>;
      pairs.forEach((p, idx) => {
        const v = String(ansMap[String(idx)] ?? '').trim();
        if (v && v === p.right.trim()) matched += 1;
      });
    }
    return Number(((weight * matched) / count).toFixed(2));
  }

  if (q.type === 'ordering') {
    const count = q.options.length;
    if (count > 0 && Array.isArray(ans) && ans.length === count) {
      let matched = 0;
      for (let i = 0; i < count; i++) {
        if (Number(ans[i]) === i) matched += 1;
      }
      return Number(((weight * matched) / count).toFixed(2));
    }
    return 0;
  }

  if (q.type === 'cloze_select') {
    const blanks = q.clozeBlanks ?? [];
    const count = Math.max(1, blanks.length);
    let matched = 0;
    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
      const ansMap = ans as Record<string, number>;
      blanks.forEach((b) => {
        const picked = ansMap[String(b.index)];
        if (picked !== undefined && picked !== null && Number(picked) === b.correctIndex) {
          matched += 1;
        }
      });
    }
    return Number(((weight * matched) / count).toFixed(2));
  }

  if (q.type === 'drag_drop_text') {
    const expected = q.dragDropItems?.answers ?? [];
    const count = Math.max(1, expected.length);
    let matched = 0;
    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
      const ansMap = ans as Record<string, string>;
      expected.forEach((item) => {
        const v = String(ansMap[String(item.index)] ?? '').trim().toLowerCase();
        if (v && v === item.text.trim().toLowerCase()) matched += 1;
      });
    }
    return Number(((weight * matched) / count).toFixed(2));
  }

  return isQuestionAnswerCorrect(q, ans, result.essayScores) ? weight : 0;
}

export function evaluateStudentQuestionAnswer(
  q: Question,
  index: number,
  result: ExamResult
): EvaluatedQuestionCell {
  const ans = result.answers?.[q.id];
  const blank = isAnswerBlank(q, ans);
  const { shortKey, fullKey } = formatQuestionKey(q);
  const { shortAnswer, fullAnswer } = formatStudentAnswerValue(q, ans);
  const maxScore = q.weight || 10;
  const earnedScore = calculateQuestionEarnedScore(q, ans, result);

  let status: EvaluatedAnswerStatus;
  if (blank) {
    status = 'blank';
  } else if (q.type === 'essay') {
    if (result.needsManualGrading) {
      status = 'essay_pending';
    } else {
      status = earnedScore >= maxScore * 0.6 ? 'correct' : 'wrong';
    }
  } else {
    status = isQuestionAnswerCorrect(q, ans, result.essayScores) ? 'correct' : 'wrong';
  }

  return {
    question: q,
    index,
    status,
    shortAnswer: q.type === 'essay' && !blank && !result.needsManualGrading
      ? `${earnedScore}/${maxScore}`
      : shortAnswer,
    fullAnswer,
    shortKey,
    fullKey,
    earnedScore,
    maxScore,
  };
}

export function buildStudentAnswerMatrix(
  questions: Question[],
  results: ExamResult[]
): StudentAnswerMatrixRow[] {
  const gradableQuestions = questions.filter((q) => q.type !== 'description');
  return results.map((result) => {
    let correctCount = 0;
    let wrongCount = 0;
    let blankCount = 0;
    let essayPendingCount = 0;
    let totalEarnedPoints = 0;
    let totalMaxPoints = 0;

    const cells = gradableQuestions.map((q, idx) => {
      const cell = evaluateStudentQuestionAnswer(q, idx + 1, result);
      totalEarnedPoints += cell.earnedScore;
      totalMaxPoints += cell.maxScore;
      if (cell.status === 'correct') correctCount += 1;
      else if (cell.status === 'wrong') wrongCount += 1;
      else if (cell.status === 'blank') blankCount += 1;
      else if (cell.status === 'essay_pending') essayPendingCount += 1;
      return cell;
    });

    return {
      result,
      cells,
      correctCount,
      wrongCount,
      blankCount,
      essayPendingCount,
      totalEarnedPoints: Number(totalEarnedPoints.toFixed(2)),
      totalMaxPoints,
    };
  });
}

function sanitizeFilePart(raw: string): string {
  return (
    raw
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 48) || 'Rekap'
  );
}

export function exportRekapitulasiToExcel(params: {
  exam: Exam | null;
  classLabel: string;
  stats: SummaryStats;
  previewRows: StudentPreviewRow[];
  matrixRows: StudentAnswerMatrixRow[];
  itemAnalysis: ItemAnalysisRow[];
  questions: Question[];
  prioritizeAnswerMatrix?: boolean;
}): void {
  const {
    exam,
    classLabel,
    stats,
    previewRows,
    matrixRows,
    itemAnalysis,
    questions,
    prioritizeAnswerMatrix = false,
  } = params;

  const wb = XLSX.utils.book_new();
  const gradableQuestions = questions.filter((q) => q.type !== 'description');

  // Sheet: Rekapitulasi Nilai
  const recapData = previewRows.map((row, idx) => ({
    No: idx + 1,
    Nama: row.studentName,
    NISN: row.studentNisn,
    Kelas: row.className,
    Ujian: row.result?.examTitle ?? exam?.title ?? '-',
    Benar: row.result ? `${row.result.correctCount}/${row.result.totalQuestions}` : '-',
    Nilai: row.result ? row.result.score : '-',
    Status: row.statusLabel,
    'Pindah Tab': row.result ? row.result.tabSwitches : '-',
    'Pelanggaran AI': row.result ? (row.result.violations ?? 0) : '-',
    Durasi: row.result ? formatTimeClock(row.result.durationSpentSeconds) : '-',
    'Waktu Submit': row.result ? formatIndonesianDateTime(row.result.submittedAt) : '-',
  }));

  const recapWs = XLSX.utils.aoa_to_sheet([
    ['REKAPITULASI NILAI UJIAN — SYAHILL CBT'],
    [`Laporan Hasil: ${exam ? exam.title : 'Semua Ujian'}`, '', `Kelas: ${classLabel}`],
    [
      `Rata-Rata: ${stats.average.toFixed(2)}`,
      `Tertinggi: ${stats.highest ?? '-'}`,
      `Terendah: ${stats.lowest ?? '-'}`,
      `Tingkat Lulus: ${stats.passRate.toFixed(1)}% (${stats.passedCount}/${stats.submittedCount})`,
    ],
    [],
  ]);
  XLSX.utils.sheet_add_json(recapWs, recapData, { origin: 'A6' });
  recapWs['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 15 },
    { wch: 14 },
    { wch: 28 },
    { wch: 10 },
    { wch: 8 },
    { wch: 20 },
    { wch: 12 },
    { wch: 14 },
    { wch: 10 },
    { wch: 22 },
  ];

  // Sheet: Analisa Jawaban Siswa (Matrix)
  let matrixWs: XLSX.WorkSheet | null = null;
  let scoreMatrixWs: XLSX.WorkSheet | null = null;
  if (gradableQuestions.length > 0 && matrixRows.length > 0) {
    const headerRow = [
      'No',
      'Nama Siswa',
      'NISN',
      'Kelas',
      ...gradableQuestions.map((_, i) => `S${i + 1}`),
      'Benar',
      'Salah',
      'Kosong',
      'Skor Poin',
      'Nilai Akhir',
      'Status',
    ];
    const keyRow = [
      '',
      'KUNCI JAWABAN',
      '',
      '',
      ...gradableQuestions.map((q) => formatQuestionKey(q).shortKey),
      '',
      '',
      '',
      gradableQuestions.reduce((acc, q) => acc + (q.weight || 10), 0),
      100,
      exam ? `KKM ${exam.kkm}` : '',
    ];
    const studentMatrixAoa = matrixRows.map((row, idx) => [
      idx + 1,
      row.result.studentName,
      row.result.studentNisn,
      row.result.className,
      ...row.cells.map((c) => {
        if (c.status === 'blank') return '-';
        if (c.status === 'correct') return `${c.shortAnswer} (B)`;
        if (c.status === 'wrong') return `${c.shortAnswer} (S)`;
        return `${c.shortAnswer} (?)`;
      }),
      row.correctCount,
      row.wrongCount,
      row.blankCount,
      `${row.totalEarnedPoints}/${row.totalMaxPoints}`,
      row.result.score,
      row.result.needsManualGrading
        ? 'Perlu Koreksi Esai'
        : row.result.passed
          ? 'Lulus'
          : 'Remedial',
    ]);

    matrixWs = XLSX.utils.aoa_to_sheet([
      [`ANALISA JAWABAN SISWA — ${exam ? exam.title : 'Semua Ujian'} (${classLabel})`],
      ['Keterangan: (B) = Benar, (S) = Salah, (-) = Kosong, (?) = Menunggu Koreksi Esai'],
      [],
      headerRow,
      keyRow,
      ...studentMatrixAoa,
    ]);
    matrixWs['!cols'] = [
      { wch: 5 },
      { wch: 26 },
      { wch: 14 },
      { wch: 12 },
      ...gradableQuestions.map(() => ({ wch: 9 })),
      { wch: 8 },
      { wch: 8 },
      { wch: 8 },
      { wch: 12 },
      { wch: 11 },
      { wch: 16 },
    ];

    // Sheet: Skor Per Soal
    const scoreAoa = matrixRows.map((row, idx) => [
      idx + 1,
      row.result.studentName,
      row.result.studentNisn,
      row.result.className,
      ...row.cells.map((c) => c.earnedScore),
      row.totalEarnedPoints,
      row.result.score,
    ]);
    scoreMatrixWs = XLSX.utils.aoa_to_sheet([
      [`RINCIAN SKOR PER SOAL — ${exam ? exam.title : 'Semua Ujian'} (${classLabel})`],
      [],
      [
        'No',
        'Nama Siswa',
        'NISN',
        'Kelas',
        ...gradableQuestions.map((q, i) => `S${i + 1} (Max ${q.weight || 10})`),
        'Total Poin',
        'Nilai Akhir',
      ],
      ...scoreAoa,
    ]);
  }

  // Sheet: Analisis Butir Soal
  let itemWs: XLSX.WorkSheet | null = null;
  if (itemAnalysis.length > 0) {
    itemWs = XLSX.utils.json_to_sheet(
      itemAnalysis.map((it) => ({
        'No Soal': it.index,
        Topik: it.question.topic || '-',
        Tipe: it.question.type,
        'Kunci Jawaban': it.shortKey,
        'Total Peserta': it.attempts,
        Dijawab: it.answered,
        Benar: it.correct,
        Salah: it.wrong,
        Kosong: it.blank,
        'Ketepatan (%)': it.pct,
        'Tingkat Kesukaran': it.difficultyLabel,
      }))
    );
  }

  if (prioritizeAnswerMatrix && matrixWs) {
    XLSX.utils.book_append_sheet(wb, matrixWs, 'Analisa Jawaban Siswa');
    if (scoreMatrixWs) XLSX.utils.book_append_sheet(wb, scoreMatrixWs, 'Skor Per Soal');
    XLSX.utils.book_append_sheet(wb, recapWs, 'Rekapitulasi Nilai');
    if (itemWs) XLSX.utils.book_append_sheet(wb, itemWs, 'Analisis Butir Soal');
  } else {
    XLSX.utils.book_append_sheet(wb, recapWs, 'Rekapitulasi Nilai');
    if (matrixWs) XLSX.utils.book_append_sheet(wb, matrixWs, 'Analisa Jawaban Siswa');
    if (itemWs) XLSX.utils.book_append_sheet(wb, itemWs, 'Analisis Butir Soal');
  }

  const prefix = prioritizeAnswerMatrix ? 'Analisa_Jawaban_Siswa' : 'Rekapitulasi_Nilai';
  const examSlug = sanitizeFilePart(exam ? exam.title : 'Semua_Ujian');
  const classSlug = sanitizeFilePart(classLabel);
  XLSX.writeFile(wb, `${prefix}_${examSlug}_${classSlug}.xlsx`);
}

function escapeHtml(raw: string | number | undefined | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printRekapitulasiToPdf(params: {
  mode: 'preview' | 'item_analysis' | 'student_answers';
  settings: SchoolSettings;
  exam: Exam | null;
  classLabel: string;
  stats: SummaryStats;
  previewRows: StudentPreviewRow[];
  itemAnalysis: ItemAnalysisRow[];
  matrixRows: StudentAnswerMatrixRow[];
  questions: Question[];
}): void {
  const {
    mode,
    settings,
    exam,
    classLabel,
    stats,
    previewRows,
    itemAnalysis,
    matrixRows,
    questions,
  } = params;

  const isLandscape = mode === 'student_answers';
  const examTitle = exam ? exam.title : 'Semua Ujian';
  const reportModeLabel =
    mode === 'student_answers'
      ? 'Analisa Jawaban Siswa'
      : mode === 'item_analysis'
        ? 'Analisis Butir Soal'
        : 'Pratinjau Laporan Siswa';

  const gradableQuestions = questions.filter((q) => q.type !== 'description');

  let bodyTableHtml = '';

  if (mode === 'preview') {
    const rowsHtml =
      previewRows.length === 0
        ? `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:18px;">Belum ada data siswa untuk filter ini.</td></tr>`
        : previewRows
            .map((row, idx) => {
              const badgeStyle =
                row.statusType === 'passed'
                  ? 'background:#dcfce7;color:#15803d;border:1px solid #86efac;'
                  : row.statusType === 'remedial'
                    ? 'background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;'
                    : row.statusType === 'needs_grading'
                      ? 'background:#fef3c7;color:#b45309;border:1px solid #fcd34d;'
                      : 'background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;';
              return `
                <tr>
                  <td style="text-align:center;">${idx + 1}</td>
                  <td><strong>${escapeHtml(row.studentName)}</strong></td>
                  <td style="font-family:monospace;">${escapeHtml(row.studentNisn)}</td>
                  <td>${escapeHtml(row.className)}</td>
                  <td style="text-align:right;font-weight:700;">${row.result ? escapeHtml(row.result.score) : '-'}</td>
                  <td><span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:700;${badgeStyle}">${escapeHtml(row.statusLabel)}</span></td>
                </tr>
              `;
            })
            .join('');

    bodyTableHtml = `
      <table>
        <thead>
          <tr>
            <th style="width:36px;text-align:center;">NO</th>
            <th>NAMA</th>
            <th>NISN</th>
            <th>KELAS</th>
            <th style="text-align:right;">NILAI</th>
            <th>STATUS</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  } else if (mode === 'item_analysis') {
    const rowsHtml =
      itemAnalysis.length === 0
        ? `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:18px;">Belum ada butir soal untuk dianalisis.</td></tr>`
        : itemAnalysis
            .map(
              (item) => `
              <tr>
                <td style="text-align:center;font-weight:700;">#${item.index}</td>
                <td>${escapeHtml(stripPlainText(item.question.prompt).slice(0, 110))}</td>
                <td style="text-align:center;font-weight:700;">${escapeHtml(item.shortKey)}</td>
                <td style="text-align:center;">${item.correct}</td>
                <td style="text-align:center;">${item.wrong}</td>
                <td style="text-align:center;">${item.blank}</td>
                <td style="text-align:right;font-weight:700;">${item.pct}%</td>
                <td style="text-align:center;">${escapeHtml(item.difficultyLabel)}</td>
              </tr>
            `
            )
            .join('');

    bodyTableHtml = `
      <table>
        <thead>
          <tr>
            <th style="width:48px;text-align:center;">NO</th>
            <th>SOAL</th>
            <th style="text-align:center;">KUNCI</th>
            <th style="text-align:center;">BENAR</th>
            <th style="text-align:center;">SALAH</th>
            <th style="text-align:center;">KOSONG</th>
            <th style="text-align:right;">% BENAR</th>
            <th style="text-align:center;">KESUKARAN</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  } else {
    const qHeaders = gradableQuestions
      .map((_, i) => `<th style="text-align:center;padding:4px 3px;font-size:9px;">${i + 1}</th>`)
      .join('');
    const keyCells = gradableQuestions
      .map(
        (q) =>
          `<td style="text-align:center;padding:4px 3px;font-size:9px;font-weight:700;background:#eff6ff;color:#1d4ed8;">${escapeHtml(formatQuestionKey(q).shortKey)}</td>`
      )
      .join('');

    const studentRowsHtml =
      matrixRows.length === 0
        ? `<tr><td colspan="${gradableQuestions.length + 8}" style="text-align:center;color:#64748b;padding:18px;">Belum ada siswa yang mengumpulkan jawaban pada ujian & kelas ini.</td></tr>`
        : matrixRows
            .map((row, idx) => {
              const cellsHtml = row.cells
                .map((c) => {
                  const bg =
                    c.status === 'correct'
                      ? 'background:#dcfce7;color:#166534;font-weight:700;'
                      : c.status === 'wrong'
                        ? 'background:#fee2e2;color:#b91c1c;font-weight:700;'
                        : c.status === 'essay_pending'
                          ? 'background:#fef3c7;color:#92400e;'
                          : 'background:#f8fafc;color:#94a3b8;';
                  return `<td style="text-align:center;padding:4px 2px;font-size:9px;${bg}">${escapeHtml(c.shortAnswer)}</td>`;
                })
                .join('');
              return `
                <tr>
                  <td style="text-align:center;font-size:9px;">${idx + 1}</td>
                  <td style="font-size:9.5px;font-weight:600;white-space:nowrap;">${escapeHtml(row.result.studentName)}</td>
                  <td style="font-size:9px;white-space:nowrap;">${escapeHtml(row.result.className)}</td>
                  ${cellsHtml}
                  <td style="text-align:center;font-size:9.5px;font-weight:700;color:#15803d;">${row.correctCount}</td>
                  <td style="text-align:center;font-size:9.5px;font-weight:700;color:#b91c1c;">${row.wrongCount}</td>
                  <td style="text-align:center;font-size:9.5px;color:#64748b;">${row.blankCount}</td>
                  <td style="text-align:right;font-size:10px;font-weight:800;">${row.result.score}</td>
                </tr>
              `;
            })
            .join('');

    bodyTableHtml = `
      <div style="font-size:10px;color:#475569;margin-bottom:6px;">
        Legenda: <span style="background:#dcfce7;color:#166534;padding:1px 6px;border-radius:4px;font-weight:700;">Hijau = Benar</span>
        &nbsp;
        <span style="background:#fee2e2;color:#b91c1c;padding:1px 6px;border-radius:4px;font-weight:700;">Merah = Salah</span>
        &nbsp;
        <span style="background:#f1f5f9;color:#64748b;padding:1px 6px;border-radius:4px;font-weight:700;">- = Kosong</span>
      </div>
      <table>
        <thead>
          <tr>
            <th style="text-align:center;font-size:9px;">NO</th>
            <th style="font-size:9.5px;">NAMA SISWA</th>
            <th style="font-size:9px;">KELAS</th>
            ${qHeaders}
            <th style="text-align:center;font-size:9px;">B</th>
            <th style="text-align:center;font-size:9px;">S</th>
            <th style="text-align:center;font-size:9px;">K</th>
            <th style="text-align:right;font-size:9px;">NILAI</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td></td>
            <td style="font-size:9.5px;font-weight:800;color:#1d4ed8;background:#eff6ff;">KUNCI JAWABAN</td>
            <td style="background:#eff6ff;"></td>
            ${keyCells}
            <td colspan="4" style="text-align:center;font-size:9px;font-weight:700;background:#eff6ff;color:#1d4ed8;">${exam ? `KKM ${exam.kkm}` : ''}</td>
          </tr>
          ${studentRowsHtml}
        </tbody>
      </table>
    `;
  }

  const htmlDoc = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Rekapitulasi Nilai - ${escapeHtml(examTitle)}</title>
  <style>
    @page {
      size: ${isLandscape ? 'A4 landscape' : 'A4 portrait'};
      margin: 14mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .school { font-size: 15px; font-weight: 800; color: #0f172a; margin: 0; }
    .sub { font-size: 10.5px; color: #475569; margin: 2px 0 0; }
    .meta { text-align: right; font-size: 10px; color: #475569; }
    .title-block { margin-bottom: 12px; }
    .title-block h2 { margin: 0; font-size: 14px; font-weight: 800; color: #0f172a; }
    .title-block p { margin: 2px 0 0; font-size: 11px; color: #475569; }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 16px;
    }
    .stat-card {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .stat-label { font-size: 9px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; }
    .stat-val { font-size: 18px; font-weight: 800; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-size: 10px; font-weight: 700; color: #334155; text-transform: uppercase; }
    tr { page-break-inside: avoid; }
    .footer {
      margin-top: 18px;
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <p class="school">${escapeHtml(settings.schoolName || "SMP 'Aisyiyah Boarding School Malang")}</p>
      <p class="sub">${escapeHtml(settings.appName || 'Syahill CBT')} · Tahun Ajaran ${escapeHtml(settings.academicYear)} (${escapeHtml(settings.semester)})</p>
    </div>
    <div class="meta">
      <div><strong>${escapeHtml(reportModeLabel)}</strong></div>
      <div>Dicetak: ${escapeHtml(formatIndonesianDateTime(new Date().toISOString()))}</div>
    </div>
  </div>

  <div class="title-block">
    <h2>Laporan Hasil: ${escapeHtml(examTitle)}</h2>
    <p>Kelas: ${escapeHtml(classLabel)}${exam ? ` · KKM: ${exam.kkm}` : ''} · Peserta Selesai: ${stats.submittedCount}/${stats.totalStudents}</p>
  </div>

  <div class="stats-grid">
    <div class="stat-card">
      <div class="stat-label">Rata-Rata</div>
      <div class="stat-val" style="color:#0f172a;">${stats.average.toFixed(2)}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Tertinggi</div>
      <div class="stat-val" style="color:#059669;">${stats.highest ?? '-'}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Terendah</div>
      <div class="stat-val" style="color:#dc2626;">${stats.lowest ?? '-'}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Tingkat Lulus</div>
      <div class="stat-val" style="color:#2563eb;">${stats.passRate.toFixed(1)}%</div>
    </div>
  </div>

  ${bodyTableHtml}

  <div class="footer">
    <span>Dicetak otomatis melalui ${escapeHtml(settings.appName || 'Syahill CBT')}</span>
    <span>Pengawas / Admin: ${escapeHtml(settings.adminName || 'Admin CBT')}</span>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup();
    return;
  }

  doc.open();
  doc.write(htmlDoc);
  doc.close();

  iframe.contentWindow.onafterprint = cleanup;
  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // Fallback cleanup
    } finally {
      window.setTimeout(cleanup, 60_000);
    }
  }, 250);
}
