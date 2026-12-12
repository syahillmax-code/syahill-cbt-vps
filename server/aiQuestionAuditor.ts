import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AiAuditStatus,
  AiQuestionAuditItem,
  AiQuestionAuditResult,
  ClozeBlank,
  Question,
} from '../src/types';

export interface AiAuditorError extends Error {
  statusCode?: number;
  details?: string;
  model?: string;
}

export interface AuditQuestionsInput {
  examTitle?: string;
  subject?: string;
  questions: Question[];
}

const MODEL_CANDIDATES = [
  'gemini-2.5-flash',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;
const MODEL_COOLDOWN_MS = 2 * 60 * 1000;
const BATCH_SIZE = 5;
const INTER_BATCH_DELAY_MS = 1500;
const MAX_MODEL_ATTEMPTS = 3;
const modelCooldownUntil = new Map<string, number>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelayMs(message: string, attempt: number): number {
  const match = message.match(/retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s/i);
  if (match && match[1]) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(8000, Math.max(1500, Math.ceil(secs * 1000)));
    }
  }
  // Exponential backoff with light jitter: ~2s, ~4s
  const base = 2000 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 400);
  return Math.min(8000, base + jitter);
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY belum tersedia di server. Silakan atur GEMINI_API_KEY pada panel Settings > Secrets.'
    ) as AiAuditorError;
    err.statusCode = 500;
    err.details = 'process.env.GEMINI_API_KEY kosong atau tidak terdefinisi.';
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function stripHtmlForAudit(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<img[^>]*>/gi, ' [Gambar] ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function describeCurrentKey(q: Question): string {
  if (q.type === 'description') return 'Tidak memerlukan kunci (wacana/informasi)';
  if (q.type === 'multiple_choice') {
    const idx = Number(q.correctAnswer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= q.options.length) {
      return `KOSONG / TIDAK VALID (raw: ${String(q.correctAnswer ?? '')})`;
    }
    const letter = String.fromCharCode(65 + idx);
    const optText = stripHtmlForAudit(q.options[idx]) || (q.optionImages?.[idx] ? '[Gambar]' : '(kosong)');
    return `Indeks ${idx} (${letter}): "${optText}"`;
  }
  if (q.type === 'multiple_select') {
    const arr = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(Number) : [];
    if (arr.length === 0) return 'KOSONG (belum ada opsi benar yang dipilih)';
    return arr
      .map((idx) => {
        const letter = String.fromCharCode(65 + idx);
        const txt = stripHtmlForAudit(q.options[idx]) || (q.optionImages?.[idx] ? '[Gambar]' : '(kosong)');
        return `${idx} (${letter}: "${txt}")`;
      })
      .join(', ');
  }
  if (q.type === 'true_false') {
    const arr = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(Number)
      : [Number(q.correctAnswer) || 0];
    return q.options
      .map((stmt, idx) => `Pernyataan ${idx + 1} ("${stripHtmlForAudit(stmt)}") => ${arr[idx] === 1 ? 'Salah (1)' : 'Benar (0)'}`)
      .join(' | ');
  }
  if (q.type === 'matching') {
    const pairs = q.matchingPairs ?? [];
    if (pairs.length === 0) return 'KOSONG (belum ada pasangan)';
    return pairs
      .map((p, idx) => `${idx + 1}. "${stripHtmlForAudit(p.left)}" -> "${stripHtmlForAudit(p.right)}"`)
      .join(' | ');
  }
  if (q.type === 'ordering') {
    if (q.options.length === 0) return 'KOSONG';
    return q.options.map((opt, idx) => `${idx + 1}. "${stripHtmlForAudit(opt)}"`).join(' -> ');
  }
  if (q.type === 'cloze_select') {
    const blanks = q.clozeBlanks ?? [];
    if (blanks.length === 0) return 'KOSONG';
    return blanks
      .map(
        (b) =>
          `[[${b.index}]] pilihan=[${b.choices.map((c, ci) => `${ci}:"${c}"`).join(', ')}], correctIndex=${b.correctIndex} ("${b.choices[b.correctIndex] ?? 'TIDAK VALID'}")`
      )
      .join(' | ');
  }
  if (q.type === 'drag_drop_text') {
    const ans = q.dragDropItems?.answers ?? [];
    if (ans.length === 0) return 'KOSONG';
    return ans.map((a) => `[[${a.index}]] -> "${a.text}"`).join(' | ');
  }
  if (q.type === 'numerical') {
    const val = q.numericalConfig?.answer ?? q.correctAnswer;
    const tol = q.numericalConfig?.tolerance ?? 0;
    const unit = q.numericalConfig?.unit ?? '';
    return `${String(val ?? 'KOSONG')} ${unit} (toleransi ±${tol})`.trim();
  }
  const textKey = String(q.correctAnswer ?? '').trim();
  return textKey ? `"${stripHtmlForAudit(textKey)}"` : 'KOSONG';
}

function serializeQuestionForPrompt(q: Question, questionNumber: number): string {
  const lines: string[] = [
    `=== SOAL #${questionNumber} (id: ${q.id}) ===`,
    `Tipe: ${q.type} | Mapel: ${q.subject || '-'} | Topik: ${q.topic || '-'}`,
  ];

  const cleanStimulus = stripHtmlForAudit(q.stimulus);
  if (cleanStimulus) {
    lines.push(`Teks Bacaan / Stimulus: ${cleanStimulus.slice(0, 1800)}`);
  }

  const cleanPrompt = stripHtmlForAudit(q.prompt);
  lines.push(`Pertanyaan: ${cleanPrompt || '(KOSONG)'}${q.imageUrl ? ' [Memiliki Gambar/Media Soal]' : ''}`);

  if (q.type === 'multiple_choice' || q.type === 'multiple_select') {
    lines.push('Opsi Jawaban (0-based index):');
    q.options.forEach((opt, idx) => {
      const letter = String.fromCharCode(65 + idx);
      const text = stripHtmlForAudit(opt);
      const hasImg = Boolean(q.optionImages?.[idx]);
      lines.push(`  [${idx}] ${letter}. ${text || (hasImg ? '[Hanya Gambar]' : '(KOSONG)')}${text && hasImg ? ' [+Gambar]' : ''}`);
    });
  } else if (q.type === 'true_false') {
    lines.push('Pernyataan Benar/Salah (0 = Benar, 1 = Salah):');
    q.options.forEach((stmt, idx) => {
      lines.push(`  [${idx}] ${stripHtmlForAudit(stmt) || '(KOSONG)'}`);
    });
  } else if (q.type === 'ordering') {
    lines.push('Urutan Tersimpan (urutan dari atas ke bawah dianggap urutan benar):');
    q.options.forEach((opt, idx) => {
      lines.push(`  ${idx + 1}. ${stripHtmlForAudit(opt) || '(KOSONG)'}`);
    });
  }

  lines.push(`Kunci Jawaban Tersimpan: ${describeCurrentKey(q)}`);

  const cleanExp = stripHtmlForAudit(q.explanation);
  if (cleanExp) {
    lines.push(`Pembahasan Tersimpan: ${cleanExp.slice(0, 500)}`);
  }

  return lines.join('\n');
}

function buildAuditResponseSchema(): Record<string, unknown> {
  return {
    type: Type.OBJECT,
    properties: {
      results: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            questionId: {
              type: Type.STRING,
              description: 'Persis sama dengan id soal dari input',
            },
            questionNumber: {
              type: Type.INTEGER,
              description: 'Nomor urut soal (1-based)',
            },
            status: {
              type: Type.STRING,
              description:
                'Salah satu dari: "ok" (sudah akurat dan konsisten), "warning" (perlu perhatian ringan seperti typo atau redaksi kurang jelas), atau "error" (kunci jawaban salah, bertentangan dengan bacaan, kosong, ganda, atau keliru hitungan)',
            },
            summary: {
              type: Type.STRING,
              description: 'Ringkasan singkat (1 kalimat) hasil audit dalam bahasa Indonesia',
            },
            issues: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description:
                'Daftar temuan masalah spesifik (kosongkan array jika status "ok")',
            },
            recommendation: {
              type: Type.STRING,
              description:
                'Rekomendasi perbaikan atau kunci jawaban yang tepat dalam bahasa Indonesia (kosongkan string jika status "ok")',
            },
            hasSuggestedKey: {
              type: Type.BOOLEAN,
              description:
                'true HANYA jika kunci jawaban tersimpan salah/kosong dan AI menyarankan penggantian kunci jawaban yang pasti',
            },
            suggestedCorrectIndex: {
              type: Type.INTEGER,
              description:
                'Khusus multiple_choice saat hasSuggestedKey=true: indeks 0-based opsi yang benar (0=A, 1=B, 2=C, 3=D, dst.)',
            },
            suggestedCorrectIndices: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description:
                'Khusus multiple_select saat hasSuggestedKey=true: daftar indeks 0-based opsi yang benar',
            },
            suggestedTrueFalseKeys: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description:
                'Khusus true_false saat hasSuggestedKey=true: array sepanjang pernyataan, 0 = Benar, 1 = Salah',
            },
            suggestedShortAnswerKey: {
              type: Type.STRING,
              description:
                'Khusus short_answer, essay, atau numerical saat hasSuggestedKey=true: teks atau angka kunci jawaban yang tepat',
            },
            suggestedClozeCorrectIndices: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description:
                'Khusus cloze_select saat hasSuggestedKey=true: array correctIndex 0-based sesuai urutan blank',
            },
            suggestedExplanation: {
              type: Type.STRING,
              description: 'Pembahasan singkat pendukung bila disarankan perubahan kunci',
            },
          },
          required: [
            'questionId',
            'questionNumber',
            'status',
            'summary',
            'issues',
            'recommendation',
            'hasSuggestedKey',
          ],
        },
      },
    },
    required: ['results'],
  };
}

function parseAuditPayload(rawText: string): Record<string, unknown>[] {
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    let extracted = '';
    if (
      firstBrace !== -1 &&
      lastBrace > firstBrace &&
      (firstBracket === -1 || firstBrace < firstBracket)
    ) {
      extracted = cleaned.slice(firstBrace, lastBrace + 1);
    } else if (firstBracket !== -1 && lastBracket > firstBracket) {
      extracted = cleaned.slice(firstBracket, lastBracket + 1);
    }
    if (!extracted) {
      const err = new Error('Respons audit AI tidak berupa JSON valid.') as AiAuditorError;
      err.statusCode = 502;
      err.details = cleaned.slice(0, 260);
      throw err;
    }
    parsed = JSON.parse(extracted);
  }

  if (Array.isArray(parsed)) {
    return parsed.filter(
      (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
    );
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const list = obj.results ?? obj.items ?? obj.audits ?? obj.data;
    if (Array.isArray(list)) {
      return list.filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
      );
    }
  }
  return [];
}

function normalizeAuditItem(
  raw: Record<string, unknown> | undefined,
  q: Question,
  questionNumber: number
): AiQuestionAuditItem {
  if (!raw) {
    return {
      questionId: q.id,
      questionNumber,
      status: 'warning',
      summary: 'Soal ini tidak sempat dikembalikan secara rinci oleh AI. Periksa manual bila diperlukan.',
      issues: ['Respons audit untuk nomor ini tidak lengkap.'],
      recommendation: 'Klik Audit Ulang untuk memeriksa kembali nomor soal ini.',
    };
  }

  const rawStatus = String(raw.status ?? '').trim().toLowerCase();
  const status: AiAuditStatus =
    rawStatus === 'error'
      ? 'error'
      : rawStatus === 'warning'
        ? 'warning'
        : 'ok';

  const issues = Array.isArray(raw.issues)
    ? raw.issues.map((x) => String(x ?? '').trim()).filter(Boolean)
    : [];

  const summary =
    String(raw.summary ?? '').trim() ||
    (status === 'ok'
      ? 'Pertanyaan, opsi, dan kunci jawaban sudah sesuai dan akurat.'
      : 'Ditemukan potensi ketidaksesuaian pada soal atau kunci jawaban.');

  const recommendation = String(raw.recommendation ?? '').trim();
  const hasSuggestedKey = Boolean(raw.hasSuggestedKey) && status !== 'ok';
  const suggestedExplanation = String(raw.suggestedExplanation ?? '').trim() || undefined;

  let suggestedCorrectAnswer: number | number[] | string | undefined = undefined;
  let suggestedClozeBlanks: ClozeBlank[] | undefined = undefined;
  let suggestedNumericalAnswer: number | undefined = undefined;
  let suggestedKeyLabel: string | undefined = undefined;

  if (hasSuggestedKey) {
    if (q.type === 'multiple_choice') {
      const idx = Number(raw.suggestedCorrectIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < q.options.length) {
        const currentIdx = Number(q.correctAnswer);
        if (!Number.isInteger(currentIdx) || currentIdx !== idx) {
          suggestedCorrectAnswer = idx;
          const letter = String.fromCharCode(65 + idx);
          const optText = stripHtmlForAudit(q.options[idx]);
          suggestedKeyLabel = `Opsi ${letter}${optText ? ` — "${optText.slice(0, 90)}"` : ''}`;
        }
      }
    } else if (q.type === 'multiple_select') {
      const arr = Array.isArray(raw.suggestedCorrectIndices)
        ? Array.from(
            new Set(
              raw.suggestedCorrectIndices
                .map(Number)
                .filter((n) => Number.isInteger(n) && n >= 0 && n < q.options.length)
            )
          ).sort((a, b) => a - b)
        : [];
      if (arr.length > 0) {
        const currentArr = Array.isArray(q.correctAnswer)
          ? [...q.correctAnswer].map(Number).sort((a, b) => a - b)
          : [];
        const isSame =
          currentArr.length === arr.length && currentArr.every((v, i) => v === arr[i]);
        if (!isSame) {
          suggestedCorrectAnswer = arr;
          suggestedKeyLabel = arr
            .map((idx) => `Opsi ${String.fromCharCode(65 + idx)}`)
            .join(', ');
        }
      }
    } else if (q.type === 'true_false') {
      const arr = Array.isArray(raw.suggestedTrueFalseKeys)
        ? raw.suggestedTrueFalseKeys.map((v) => (Number(v) === 1 ? 1 : 0))
        : [];
      if (arr.length === q.options.length && arr.length > 0) {
        const currentArr = Array.isArray(q.correctAnswer)
          ? q.correctAnswer.map(Number)
          : [Number(q.correctAnswer) || 0];
        const isSame = arr.every((v, i) => (currentArr[i] ?? 0) === v);
        if (!isSame) {
          suggestedCorrectAnswer = arr;
          suggestedKeyLabel = arr
            .map((v, i) => `Pernyataan ${i + 1}: ${v === 0 ? 'Benar' : 'Salah'}`)
            .join(' · ');
        }
      }
    } else if (q.type === 'short_answer' || q.type === 'essay') {
      const keyStr = String(raw.suggestedShortAnswerKey ?? '').trim();
      if (keyStr && keyStr !== String(q.correctAnswer ?? '').trim()) {
        suggestedCorrectAnswer = keyStr;
        suggestedKeyLabel = keyStr.slice(0, 140);
      }
    } else if (q.type === 'numerical') {
      const keyStr = String(raw.suggestedShortAnswerKey ?? '').trim().replace(',', '.');
      const parsedNum = Number(keyStr);
      if (keyStr && Number.isFinite(parsedNum)) {
        const currentNum = q.numericalConfig?.answer ?? Number(q.correctAnswer);
        if (!Number.isFinite(currentNum) || Math.abs(currentNum - parsedNum) > 1e-9) {
          suggestedCorrectAnswer = String(parsedNum);
          suggestedNumericalAnswer = parsedNum;
          suggestedKeyLabel = `${parsedNum}${q.numericalConfig?.unit ? ` ${q.numericalConfig.unit}` : ''}`;
        }
      }
    } else if (q.type === 'cloze_select' && (q.clozeBlanks?.length ?? 0) > 0) {
      const blanks = q.clozeBlanks ?? [];
      const arr = Array.isArray(raw.suggestedClozeCorrectIndices)
        ? raw.suggestedClozeCorrectIndices.map(Number)
        : [];
      if (arr.length === blanks.length) {
        const valid = arr.every(
          (ci, idx) => Number.isInteger(ci) && ci >= 0 && ci < blanks[idx].choices.length
        );
        const changed = valid && arr.some((ci, idx) => ci !== blanks[idx].correctIndex);
        if (valid && changed) {
          suggestedClozeBlanks = blanks.map((b, idx) => ({
            ...b,
            correctIndex: arr[idx],
          }));
          suggestedKeyLabel = suggestedClozeBlanks
            .map((b) => `[[${b.index}]] → ${b.choices[b.correctIndex] ?? '-'}`)
            .join(' · ');
        }
      }
    }
  }

  return {
    questionId: q.id,
    questionNumber,
    status,
    summary,
    issues: status === 'ok' ? [] : issues,
    recommendation: status === 'ok' ? '' : recommendation,
    ...(suggestedCorrectAnswer !== undefined ? { suggestedCorrectAnswer } : {}),
    ...(suggestedClozeBlanks ? { suggestedClozeBlanks } : {}),
    ...(suggestedNumericalAnswer !== undefined ? { suggestedNumericalAnswer } : {}),
    ...(suggestedExplanation ? { suggestedExplanation } : {}),
    ...(suggestedKeyLabel ? { suggestedKeyLabel } : {}),
  };
}

function extractGeminiErrorMessage(
  err: unknown,
  modelName?: string
): { status: number; message: string; details: string } {
  const errObj = err as {
    status?: number;
    statusCode?: number;
    message?: string;
    details?: string;
  };
  const raw = err instanceof Error ? err.message : String(err ?? 'Terjadi kesalahan.');
  const upper = raw.toUpperCase();
  const modelTag = modelName ? ` [Model: ${modelName}]` : '';
  const explicitStatus = errObj?.status ?? errObj?.statusCode;

  if (
    explicitStatus === 403 ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID')
  ) {
    return {
      status: 403,
      message: `API key Gemini ditolak atau tidak memiliki izin${modelTag}. Periksa GEMINI_API_KEY di panel Settings > Secrets.`,
      details: raw,
    };
  }
  if (
    explicitStatus === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA') ||
    upper.includes('429')
  ) {
    return {
      status: 429,
      message: `Kuota / rate-limit Gemini API tercapai (429)${modelTag}. Tunggu beberapa saat atau gunakan API key dengan kuota aktif di Settings > Secrets.`,
      details: raw,
    };
  }
  if (explicitStatus === 404 || upper.includes('NOT_FOUND')) {
    return {
      status: 502,
      message: `Model AI tidak tersedia${modelTag}. Detail: ${raw}`,
      details: raw,
    };
  }
  if (explicitStatus === 503 || upper.includes('UNAVAILABLE') || upper.includes('OVERLOADED')) {
    return {
      status: 503,
      message: `Layanan Gemini AI sedang sibuk sementara (503)${modelTag}. Silakan coba lagi.`,
      details: raw,
    };
  }
  return {
    status: explicitStatus && explicitStatus >= 400 ? explicitStatus : 502,
    message: `Gagal mengaudit soal dengan Gemini AI${modelTag}: ${raw}`,
    details: errObj?.details ?? raw,
  };
}

export async function auditQuestionsWithGemini(
  input: AuditQuestionsInput
): Promise<AiQuestionAuditResult> {
  const ai = getAiClient();
  const allQuestions = input.questions;
  if (allQuestions.length === 0) {
    return {
      items: [],
      modelUsed: MODEL_CANDIDATES[0],
      auditedCount: 0,
      okCount: 0,
      issueCount: 0,
    };
  }

  const systemInstruction = [
    'Anda adalah editor ahli dan auditor kualitas soal ujian sekolah CBT di Indonesia (Kurikulum Merdeka & AKM).',
    'Tugas Anda: audit setiap butir soal secara teliti meliputi kesesuaian antara teks bacaan/stimulus, pertanyaan, seluruh opsi jawaban, tipe soal, dan kunci jawaban tersimpan.',
    'Tandai status "ok" jika soal, opsi, dan kunci jawaban sudah logis, benar secara keilmuan/matematis/bahasa, dan tidak ambigu.',
    'Tandai status "warning" untuk masalah ringan/sedang (misalnya typo mengganggu, kalimat ambigu, opsi pengecoh kurang homogen, atau soal merujuk gambar yang tidak bisa diverifikasi teksnya).',
    'Tandai status "error" jika kunci jawaban SALAH, bertentangan dengan teks bacaan/stimulus, salah hitung, kosong/tidak valid, terdapat dua jawaban benar pada pilihan ganda tunggal, atau typo fatal yang mengubah makna.',
    'Penting: jika pertanyaan/opsi mencantumkan [Gambar] atau [Hanya Gambar], jangan menuduh teksnya kosong; fokus audit pada teks yang tersedia.',
    'Jika kunci jawaban memang salah atau kosong, WAJIB isi hasSuggestedKey=true beserta field indeks/teks kunci jawaban yang benar sesuai tipe soal.',
    'Gunakan bahasa Indonesia yang singkat, tegas, objektif, dan mudah dipahami guru. Kembalikan JSON valid sesuai skema tanpa teks tambahan.',
  ].join(' ');

  const responseSchema = buildAuditResponseSchema();

  const now = Date.now();
  const orderedModels = [...MODEL_CANDIDATES].sort((a, b) => {
    const aCooling = (modelCooldownUntil.get(a) ?? 0) > now ? 1 : 0;
    const bCooling = (modelCooldownUntil.get(b) ?? 0) > now ? 1 : 0;
    return aCooling - bCooling;
  });

  let activeModelIndex = 0;
  let modelUsed: string = orderedModels[0];

  const auditBatch = async (
    batch: Array<{ question: Question; number: number }>
  ): Promise<AiQuestionAuditItem[]> => {
    const serialized = batch
      .map(({ question, number }) => serializeQuestionForPrompt(question, number))
      .join('\n\n');

    const promptText = [
      `Audit daftar ${batch.length} butir soal ujian berikut:`,
      `Judul Ujian: ${input.examTitle || '-'} | Mata Pelajaran: ${input.subject || '-'}`,
      'Periksa setiap nomor secara cermat dan kembalikan 1 objek hasil audit per soal dengan questionId dan questionNumber yang PERSIS sama.',
      '',
      serialized,
    ].join('\n');

    let lastErr: unknown;
    let lastModel: string = orderedModels[activeModelIndex];

    for (let mIdx = activeModelIndex; mIdx < orderedModels.length; mIdx++) {
      const model = orderedModels[mIdx];
      lastModel = model;

      for (let attempt = 0; attempt < MAX_MODEL_ATTEMPTS; attempt++) {
        try {
          const config: Record<string, unknown> = {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema,
            httpOptions: {
              timeout: 55000,
            },
          };
          if (model === 'gemini-4-hydrogen') {
            config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
          }

          const response = await ai.models.generateContent({
            model,
            contents: promptText,
            config,
          });

          const rawText = (response.text ?? '').trim();
          if (!rawText) {
            const emptyErr = new Error(
              `Model ${model} mengembalikan respons kosong.`
            ) as AiAuditorError;
            emptyErr.statusCode = 502;
            emptyErr.model = model;
            throw emptyErr;
          }

          const parsedRows = parseAuditPayload(rawText);
          const byId = new Map<string, Record<string, unknown>>();
          const byNum = new Map<number, Record<string, unknown>>();
          parsedRows.forEach((row) => {
            const qid = String(row.questionId ?? '').trim();
            const qnum = Number(row.questionNumber);
            if (qid) byId.set(qid, row);
            if (Number.isInteger(qnum) && qnum > 0) byNum.set(qnum, row);
          });

          activeModelIndex = mIdx;
          modelUsed = model;

          return batch.map(({ question, number }) => {
            const matched = byId.get(question.id) ?? byNum.get(number);
            return normalizeAuditItem(matched, question, number);
          });
        } catch (err) {
          lastErr = err;
          const errObj = err as { status?: number; statusCode?: number };
          const explicitStatus = errObj?.status ?? errObj?.statusCode;
          const msg = err instanceof Error ? err.message : String(err ?? '');
          const upper = msg.toUpperCase();
          console.error(
            `[AI Question Auditor] Model=${model} attempt=${attempt + 1}/${MAX_MODEL_ATTEMPTS} failed:`,
            msg
          );

          const isAuthError =
            explicitStatus === 403 ||
            upper.includes('GEMINI_API_KEY') ||
            upper.includes('PERMISSION_DENIED') ||
            upper.includes('API_KEY_INVALID') ||
            upper.includes('API KEY NOT VALID');
          if (isAuthError) {
            const mapped = extractGeminiErrorMessage(err, model);
            const authError = new Error(mapped.message) as AiAuditorError;
            authError.statusCode = mapped.status;
            authError.details = mapped.details;
            authError.model = model;
            throw authError;
          }

          const isNotFound = explicitStatus === 404 || upper.includes('NOT_FOUND') || upper.includes('404');
          if (isNotFound) {
            modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
            break; // Immediately fall back to next model
          }

          const isRateLimit =
            explicitStatus === 429 ||
            upper.includes('RESOURCE_EXHAUSTED') ||
            upper.includes('429') ||
            upper.includes('QUOTA');

          const isTransientUnavailable =
            explicitStatus === 503 ||
            upper.includes('UNAVAILABLE') ||
            upper.includes('OVERLOADED') ||
            upper.includes('ABORT') ||
            upper.includes('TIMEOUT');

          if (isRateLimit || isTransientUnavailable) {
            if (attempt < MAX_MODEL_ATTEMPTS - 1) {
              const waitMs = parseRetryDelayMs(msg, attempt);
              console.warn(
                `[AI Question Auditor] Rate-limit/sibuk pada ${model}, retry backoff dalam ${waitMs}ms...`
              );
              await sleep(waitMs);
              continue;
            }
            modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
            break; // Exhausted retries for this model, switch to fallback model
          }

          if (attempt < MAX_MODEL_ATTEMPTS - 1) {
            await sleep(900 * (attempt + 1));
          }
        }
      }
    }

    const mapped = extractGeminiErrorMessage(lastErr, lastModel);
    const finalError = new Error(mapped.message) as AiAuditorError;
    finalError.statusCode = mapped.status;
    finalError.details = mapped.details;
    finalError.model = lastModel;
    throw finalError;
  };

  const allItems: AiQuestionAuditItem[] = [];

  for (let i = 0; i < allQuestions.length; i += BATCH_SIZE) {
    if (i > 0) {
      await sleep(INTER_BATCH_DELAY_MS);
    }
    const slice = allQuestions.slice(i, i + BATCH_SIZE).map((q, offset) => ({
      question: q,
      number: i + offset + 1,
    }));
    const batchItems = await auditBatch(slice);
    allItems.push(...batchItems);
  }

  const okCount = allItems.filter((item) => item.status === 'ok').length;
  const issueCount = allItems.length - okCount;

  return {
    items: allItems,
    modelUsed,
    auditedCount: allItems.length,
    okCount,
    issueCount,
  };
}
