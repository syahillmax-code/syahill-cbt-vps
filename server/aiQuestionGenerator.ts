import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AiGenerateQuestionsInput,
  ClozeBlank,
  DifficultyLevel,
  DragDropTextConfig,
  MatchingPair,
  NumericalConfig,
  Question,
  QuestionType,
} from '../src/types';

export type GeneratedQuestionDraft = Omit<Question, 'id' | 'createdAt'>;

export interface AiGenerationResult {
  questions: GeneratedQuestionDraft[];
  modelUsed: string;
}

export interface AiGeneratorError extends Error {
  statusCode?: number;
  details?: string;
  model?: string;
}

const MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

const ALLOWED_GENERATED_TYPES = new Set<Exclude<QuestionType, 'description'>>([
  'multiple_choice',
  'multiple_select',
  'true_false',
  'short_answer',
  'essay',
  'matching',
  'ordering',
  'cloze_select',
  'drag_drop_text',
  'numerical',
]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY belum tersedia di server. Silakan atur GEMINI_API_KEY pada panel Settings > Secrets.'
    ) as AiGeneratorError;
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

function normalizeDifficulty(
  raw: unknown,
  fallbackSelection: AiGenerateQuestionsInput['difficulty']
): DifficultyLevel {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'mudah' || val === 'easy' || val === 'l1' || val === 'low') return 'mudah';
  if (
    val === 'sulit' ||
    val === 'hard' ||
    val === 'hots' ||
    val === 'l3' ||
    val === 'high'
  ) {
    return 'sulit';
  }
  if (val === 'sedang' || val === 'medium' || val === 'l2' || val === 'moderate') {
    return 'sedang';
  }
  if (fallbackSelection !== 'campuran') return fallbackSelection;
  return 'sedang';
}

function normalizeQuestionType(
  raw: unknown,
  requested: AiGenerateQuestionsInput['questionType']
): Exclude<QuestionType, 'description'> {
  if (requested !== 'mixed') return requested;
  const val = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (ALLOWED_GENERATED_TYPES.has(val as Exclude<QuestionType, 'description'>)) {
    return val as Exclude<QuestionType, 'description'>;
  }
  if (val.includes('pilihan_ganda_kompleks') || val.includes('multi') || val.includes('checkbox')) {
    return 'multiple_select';
  }
  if (val.includes('pilihan_ganda') || val === 'pg' || val === 'mcq') {
    return 'multiple_choice';
  }
  if (val.includes('benar') || val.includes('true') || val === 'tf') {
    return 'true_false';
  }
  if (val.includes('isian') || val.includes('short')) return 'short_answer';
  if (val.includes('esai') || val.includes('uraian') || val.includes('essay')) return 'essay';
  if (val.includes('cocok') || val.includes('match') || val.includes('jodoh')) return 'matching';
  if (val.includes('urut') || val.includes('order')) return 'ordering';
  if (val.includes('rumpang') || val.includes('cloze')) return 'cloze_select';
  if (val.includes('seret') || val.includes('drag')) return 'drag_drop_text';
  if (val.includes('numerik') || val.includes('number') || val.includes('hitung')) {
    return 'numerical';
  }
  return 'multiple_choice';
}

function stripOptionLetterPrefix(text: string): string {
  return text.replace(/^\s*(?:[A-Ea-e][.)]\s+|\([A-Ea-e]\)\s+)/, '').trim();
}

function extractStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string' || typeof item === 'number') {
          return stripOptionLetterPrefix(String(item).trim());
        }
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const text =
            obj.text ?? obj.label ?? obj.value ?? obj.option ?? obj.statement ?? obj.content ?? '';
          return stripOptionLetterPrefix(String(text).trim());
        }
        return '';
      })
      .filter(Boolean);
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return Object.keys(obj)
      .sort()
      .map((k) => stripOptionLetterPrefix(String(obj[k] ?? '').trim()))
      .filter(Boolean);
  }
  return [];
}

function resolveOptionIndex(rawVal: unknown, options: string[]): number {
  if (typeof rawVal === 'number' && Number.isInteger(rawVal)) {
    if (rawVal >= 0 && rawVal < options.length) return rawVal;
    if (rawVal >= 1 && rawVal <= options.length) return rawVal - 1;
  }

  const str = String(rawVal ?? '').trim();
  if (!str) return 0;

  if (/^\d+$/.test(str)) {
    const num = Number(str);
    if (num >= 0 && num < options.length) return num;
    if (num >= 1 && num <= options.length) return num - 1;
  }

  const letterMatch = str.match(/^([A-Ea-e])(?:[.)]|\b)/);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) return idx;
  }

  const normalizedStr = stripOptionLetterPrefix(str).toLowerCase();
  const matchedIdx = options.findIndex(
    (opt) => opt.trim().toLowerCase() === normalizedStr
  );
  if (matchedIdx >= 0) return matchedIdx;

  return 0;
}

function resolveTrueFalseValue(rawVal: unknown): number {
  if (typeof rawVal === 'boolean') return rawVal ? 0 : 1;
  if (typeof rawVal === 'number') return rawVal === 1 ? 1 : 0;
  const s = String(rawVal ?? '').trim().toLowerCase();
  if (s === '1' || s === 'false' || s === 'salah' || s === 's' || s === 'f' || s === 'no') {
    return 1;
  }
  return 0;
}

/**
 * Cleans markdown code fences or prose around JSON and extracts an array of raw question objects.
 * Supports top-level JSON arrays, wrapped objects (`questions` / `items` / `data` / `soal` / `results`),
 * or a single question object.
 */
function parseAiQuestionsPayload(rawText: string): Record<string, unknown>[] {
  let cleaned = rawText.trim();

  // Strip ```json ... ``` or ``` ... ``` markdown fences
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }

  const tryParseJson = (candidate: string): unknown => {
    return JSON.parse(candidate);
  };

  let parsed: unknown;
  try {
    parsed = tryParseJson(cleaned);
  } catch (firstErr) {
    // Attempt extracting outermost JSON object or array if stray prose exists
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');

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
      const snippet = cleaned.slice(0, 260);
      const err = new Error(
        `Respons AI tidak valid JSON (${firstErr instanceof Error ? firstErr.message : 'SyntaxError'}). Cuplikan respons: ${snippet}`
      ) as AiGeneratorError;
      err.statusCode = 502;
      err.details = snippet;
      throw err;
    }

    try {
      parsed = tryParseJson(extracted);
    } catch (secondErr) {
      const snippet = extracted.slice(0, 260);
      const err = new Error(
        `Gagal mem-parse JSON dari respons AI (${secondErr instanceof Error ? secondErr.message : 'SyntaxError'}). Cuplikan: ${snippet}`
      ) as AiGeneratorError;
      err.statusCode = 502;
      err.details = snippet;
      throw err;
    }
  }

  if (Array.isArray(parsed)) {
    return parsed.filter(
      (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
    );
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidateKeys = ['questions', 'items', 'data', 'soal', 'results', 'list'];
    for (const key of candidateKeys) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as unknown[]).filter(
          (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
        );
      }
    }

    // Fallback: pick first array-of-objects property on root object
    for (const val of Object.values(obj)) {
      if (Array.isArray(val) && val.some((x) => x && typeof x === 'object')) {
        return val.filter(
          (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
        );
      }
    }

    // Fallback: single question object directly
    if (obj.prompt || obj.question || obj.pertanyaan || obj.soal || obj.text) {
      return [obj];
    }
  }

  const err = new Error(
    `Format JSON dari AI tidak memuat array soal (tipe root: ${typeof parsed}).`
  ) as AiGeneratorError;
  err.statusCode = 502;
  err.details = cleaned.slice(0, 260);
  throw err;
}

function sanitizeGeneratedItem(
  rawItem: Record<string, unknown>,
  input: AiGenerateQuestionsInput,
  index: number
): GeneratedQuestionDraft | null {
  const type = normalizeQuestionType(
    rawItem.type ?? rawItem.questionType ?? rawItem.question_type ?? rawItem.tipe,
    input.questionType
  );
  const difficulty = normalizeDifficulty(
    rawItem.difficulty ?? rawItem.tingkat_kesulitan ?? rawItem.level,
    input.difficulty
  );
  const subject = input.subject.trim() || 'Umum';
  const topic =
    String(rawItem.topic ?? rawItem.subtopic ?? rawItem.topik ?? rawItem.materi ?? '').trim() ||
    input.topicOrStimulus.trim().slice(0, 80) ||
    subject;

  const rawPrompt = String(
    rawItem.prompt ??
      rawItem.question ??
      rawItem.pertanyaan ??
      rawItem.soal ??
      rawItem.stem ??
      rawItem.text ??
      ''
  ).trim();
  if (!rawPrompt) return null;

  const rawStimulus = String(
    rawItem.stimulus ??
      rawItem.passage ??
      rawItem.wacana ??
      rawItem.reading_text ??
      rawItem.context ??
      ''
  ).trim();
  const stimulus = rawStimulus.length > 0 ? rawStimulus : undefined;

  const fallbackWeight = Math.max(
    1,
    Math.min(100, Math.round(Number(input.defaultWeight) || 10))
  );
  const parsedWeight = Number(rawItem.weight ?? rawItem.bobot ?? fallbackWeight);
  const weight = Number.isFinite(parsedWeight)
    ? Math.max(1, Math.min(100, Math.round(parsedWeight)))
    : fallbackWeight;

  const explanation =
    input.includeExplanation === false
      ? undefined
      : String(
          rawItem.explanation ?? rawItem.pembahasan ?? rawItem.rationale ?? ''
        ).trim() || undefined;

  let options: string[] = [];
  let correctAnswer: number | number[] | string = 0;
  let matchingPairs: MatchingPair[] | undefined = undefined;
  let clozeBlanks: ClozeBlank[] | undefined = undefined;
  let dragDropItems: DragDropTextConfig | undefined = undefined;
  let numericalConfig: NumericalConfig | undefined = undefined;

  const rawOptionSource =
    rawItem.options ??
    rawItem.choices ??
    rawItem.pilihan ??
    rawItem.statements ??
    rawItem.pernyataan ??
    rawItem.steps ??
    rawItem.items;

  if (type === 'multiple_choice') {
    const rawOpts = extractStringArray(rawOptionSource);
    options =
      rawOpts.length >= 2
        ? rawOpts.slice(0, 5)
        : ['Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D'];
    while (options.length < 4) {
      options.push(`Pilihan ${String.fromCharCode(65 + options.length)}`);
    }
    const rawKey =
      rawItem.correctIndex ??
      rawItem.correct_index ??
      rawItem.answerIndex ??
      rawItem.correctAnswer ??
      rawItem.correct_answer ??
      rawItem.answer ??
      rawItem.kunci ??
      0;
    correctAnswer = resolveOptionIndex(rawKey, options);
  } else if (type === 'multiple_select') {
    const rawOpts = extractStringArray(rawOptionSource);
    options =
      rawOpts.length >= 2
        ? rawOpts.slice(0, 5)
        : ['Pernyataan 1', 'Pernyataan 2', 'Pernyataan 3', 'Pernyataan 4'];
    while (options.length < 4) {
      options.push(`Pernyataan ${options.length + 1}`);
    }
    const rawKeysSource =
      rawItem.correctIndices ??
      rawItem.correct_indices ??
      rawItem.correctAnswers ??
      rawItem.correct_answers ??
      rawItem.correctAnswer ??
      rawItem.answers ??
      [];
    const keyList = Array.isArray(rawKeysSource)
      ? rawKeysSource
      : typeof rawKeysSource === 'string'
        ? rawKeysSource.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)
        : [];
    const resolvedIndices = keyList.map((k) => resolveOptionIndex(k, options));
    const uniqueIndices = Array.from(new Set(resolvedIndices)).sort((a, b) => a - b);
    correctAnswer = uniqueIndices.length > 0 ? uniqueIndices : [0];
  } else if (type === 'true_false') {
    const rawStmts = extractStringArray(rawOptionSource);
    options =
      rawStmts.length >= 1
        ? rawStmts.slice(0, 5)
        : [`Pernyataan ${index + 1}`];
    const rawKeysSource =
      rawItem.trueFalseKeys ??
      rawItem.true_false_keys ??
      rawItem.correctAnswer ??
      rawItem.answers ??
      rawItem.kunci ??
      [];
    const rawKeys = Array.isArray(rawKeysSource)
      ? rawKeysSource.map((k) => resolveTrueFalseValue(k))
      : [];
    correctAnswer = options.map((_, i) => rawKeys[i] ?? 0);
  } else if (type === 'ordering') {
    const rawSteps = extractStringArray(rawOptionSource);
    options =
      rawSteps.length >= 2
        ? rawSteps.slice(0, 6)
        : ['Langkah 1', 'Langkah 2', 'Langkah 3'];
    correctAnswer = options.map((_, i) => i);
  } else if (type === 'matching') {
    const rawPairsSource =
      rawItem.matchingPairs ?? rawItem.matching_pairs ?? rawItem.pairs ?? [];
    const rawPairs = Array.isArray(rawPairsSource)
      ? rawPairsSource
          .map((p) => {
            const pair = (p ?? {}) as Record<string, unknown>;
            return {
              left: String(pair.left ?? pair.premise ?? pair.kiri ?? '').trim(),
              right: String(pair.right ?? pair.match ?? pair.kanan ?? '').trim(),
            };
          })
          .filter((p) => p.left && p.right)
      : [];
    matchingPairs =
      rawPairs.length >= 2
        ? rawPairs.slice(0, 6)
        : [
            { left: 'Konsep A', right: 'Penjelasan A' },
            { left: 'Konsep B', right: 'Penjelasan B' },
          ];
    correctAnswer = '';
  } else if (type === 'cloze_select') {
    const rawBlanksSource =
      rawItem.clozeBlanks ?? rawItem.cloze_blanks ?? rawItem.blanks ?? [];
    const rawBlanks = Array.isArray(rawBlanksSource)
      ? rawBlanksSource.map((b, bIdx) => {
          const obj = (b ?? {}) as Record<string, unknown>;
          const choices = extractStringArray(obj.choices ?? obj.options);
          const safeChoices =
            choices.length >= 2 ? choices.slice(0, 5) : ['Opsi 1', 'Opsi 2'];
          const cIdx = resolveOptionIndex(
            obj.correctIndex ?? obj.correct_index ?? obj.answer ?? 0,
            safeChoices
          );
          return {
            index: Number(obj.index) > 0 ? Number(obj.index) : bIdx + 1,
            choices: safeChoices,
            correctIndex: cIdx,
          };
        })
      : [];
    clozeBlanks =
      rawBlanks.length > 0
        ? rawBlanks
        : [{ index: 1, choices: ['Jawaban tepat', 'Pengecoh'], correctIndex: 0 }];
    correctAnswer = '';
  } else if (type === 'drag_drop_text') {
    const rawAnswersSource =
      rawItem.dragDropAnswers ?? rawItem.drag_drop_answers ?? rawItem.answers ?? [];
    const rawAnswers = Array.isArray(rawAnswersSource)
      ? rawAnswersSource
          .map((a, aIdx) => {
            if (typeof a === 'string') {
              return { index: aIdx + 1, text: a.trim() };
            }
            const obj = (a ?? {}) as Record<string, unknown>;
            return {
              index: Number(obj.index) > 0 ? Number(obj.index) : aIdx + 1,
              text: String(obj.text ?? obj.answer ?? '').trim(),
            };
          })
          .filter((a) => a.text)
      : [];
    const distractors = extractStringArray(
      rawItem.dragDropDistractors ?? rawItem.drag_drop_distractors ?? rawItem.distractors
    );
    dragDropItems = {
      answers:
        rawAnswers.length > 0
          ? rawAnswers
          : [{ index: 1, text: 'Kata kunci' }],
      distractors,
    };
    correctAnswer = '';
  } else if (type === 'numerical') {
    const numAns = Number(
      rawItem.numericalAnswer ??
        rawItem.numerical_answer ??
        rawItem.shortAnswerKey ??
        rawItem.answer ??
        0
    );
    const safeAns = Number.isFinite(numAns) ? numAns : 0;
    const tol = Math.abs(
      Number(rawItem.numericalTolerance ?? rawItem.numerical_tolerance ?? 0.01) || 0
    );
    const unit =
      String(rawItem.numericalUnit ?? rawItem.numerical_unit ?? '').trim() || undefined;
    numericalConfig = {
      answer: safeAns,
      tolerance: tol,
      unit,
    };
    correctAnswer = String(safeAns);
  } else {
    // short_answer | essay
    correctAnswer =
      String(
        rawItem.shortAnswerKey ??
          rawItem.short_answer_key ??
          rawItem.correctAnswer ??
          rawItem.answer ??
          rawItem.kunci ??
          rawItem.rubric ??
          ''
      ).trim() ||
      (type === 'short_answer' ? 'Jawaban' : 'Rubrik penilaian esai');
  }

  return {
    subject,
    topic,
    difficulty,
    type,
    ...(stimulus ? { stimulus } : {}),
    prompt: rawPrompt,
    options,
    correctAnswer,
    ...(matchingPairs ? { matchingPairs } : {}),
    ...(clozeBlanks ? { clozeBlanks } : {}),
    ...(dragDropItems ? { dragDropItems } : {}),
    ...(numericalConfig ? { numericalConfig } : {}),
    weight,
    ...(explanation ? { explanation } : {}),
    inBank: true,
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
      message: `API key Gemini ditolak atau tidak memiliki izin${modelTag}. Detail: ${raw}`,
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
      message: `Kuota / rate-limit Gemini API tercapai (429 RESOURCE_EXHAUSTED)${modelTag}. Tunggu beberapa saat atau gunakan API key dengan kuota aktif di Settings > Secrets. Detail: ${raw}`,
      details: raw,
    };
  }
  if (explicitStatus === 404 || upper.includes('NOT_FOUND')) {
    return {
      status: 502,
      message: `Model AI tidak ditemukan atau tidak tersedia${modelTag}. Detail: ${raw}`,
      details: raw,
    };
  }
  if (explicitStatus === 503 || upper.includes('UNAVAILABLE') || upper.includes('OVERLOADED')) {
    return {
      status: 503,
      message: `Layanan Gemini AI sedang sibuk sementara (503)${modelTag}. Detail: ${raw}`,
      details: raw,
    };
  }
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 500, message: raw, details: errObj?.details ?? raw };
  }
  return {
    status: explicitStatus && explicitStatus >= 400 ? explicitStatus : 502,
    message: `Gagal menghasilkan soal dengan AI${modelTag}: ${raw}`,
    details: errObj?.details ?? raw,
  };
}

const MODEL_COOLDOWN_MS = 5 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

function buildResponseSchema(input: AiGenerateQuestionsInput): Record<string, unknown> {
  const baseProps: Record<string, unknown> = {
    type: {
      type: Type.STRING,
      description:
        'Tipe soal: multiple_choice, multiple_select, true_false, short_answer, essay, matching, ordering, cloze_select, drag_drop_text, atau numerical',
    },
    difficulty: {
      type: Type.STRING,
      description: 'Salah satu dari: mudah, sedang, sulit',
    },
    topic: {
      type: Type.STRING,
      description: 'Subtopik atau indikator materi soal',
    },
    stimulus: {
      type: Type.STRING,
      description: 'Teks wacana/bacaan stimulus opsional sebelum pertanyaan',
    },
    prompt: {
      type: Type.STRING,
      description:
        'Teks pertanyaan utama soal (gunakan [[1]], [[2]] untuk cloze_select/drag_drop_text)',
    },
    weight: {
      type: Type.NUMBER,
      description: 'Bobot skor soal',
    },
  };

  const requiredFields: string[] = ['type', 'difficulty', 'topic', 'prompt'];

  if (input.includeStimulus) {
    requiredFields.push('stimulus');
  }

  if (input.includeExplanation !== false) {
    baseProps.explanation = {
      type: Type.STRING,
      description: 'Pembahasan ringkas (1-2 kalimat) alasan kunci jawaban benar',
    };
    requiredFields.push('explanation');
  }

  const qt = input.questionType;

  if (qt === 'multiple_choice') {
    baseProps.options = {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Tepat 4 teks pilihan jawaban berbeda dan masuk akal (tanpa awalan A./B./C./D.)',
    };
    baseProps.correctIndex = {
      type: Type.INTEGER,
      description: 'Indeks 0-based (0, 1, 2, atau 3) dari pilihan jawaban yang benar',
    };
    requiredFields.push('options', 'correctIndex');
  } else if (qt === 'multiple_select') {
    baseProps.options = {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '4 atau 5 teks pernyataan pilihan jawaban',
    };
    baseProps.correctIndices = {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'Array indeks 0-based (minimal 2 indeks) jawaban benar',
    };
    requiredFields.push('options', 'correctIndices');
  } else if (qt === 'true_false') {
    baseProps.options = {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 sampai 4 pernyataan singkat yang dinilai Benar/Salah',
    };
    baseProps.trueFalseKeys = {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'Array sepanjang options: 0 = Benar, 1 = Salah',
    };
    requiredFields.push('options', 'trueFalseKeys');
  } else if (qt === 'ordering') {
    baseProps.options = {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '4 sampai 5 langkah/tahapan dalam urutan yang BENAR dari awal ke akhir',
    };
    requiredFields.push('options');
  } else if (qt === 'short_answer' || qt === 'essay') {
    baseProps.shortAnswerKey = {
      type: Type.STRING,
      description:
        qt === 'short_answer'
          ? 'Kunci jawaban eksak singkat'
          : 'Pedoman/rubrik kunci jawaban uraian yang lengkap',
    };
    requiredFields.push('shortAnswerKey');
  } else if (qt === 'matching') {
    baseProps.matchingPairs = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          left: { type: Type.STRING },
          right: { type: Type.STRING },
        },
        required: ['left', 'right'],
      },
      description: '3 sampai 5 pasangan premis (left) dan padanan benar (right)',
    };
    requiredFields.push('matchingPairs');
  } else if (qt === 'cloze_select') {
    baseProps.clozeBlanks = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          index: { type: Type.INTEGER },
          choices: { type: Type.ARRAY, items: { type: Type.STRING } },
          correctIndex: { type: Type.INTEGER },
        },
        required: ['index', 'choices', 'correctIndex'],
      },
      description: 'Daftar rumpang yang sesuai dengan [[1]], [[2]], dst. pada prompt',
    };
    requiredFields.push('clozeBlanks');
  } else if (qt === 'drag_drop_text') {
    baseProps.dragDropAnswers = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          index: { type: Type.INTEGER },
          text: { type: Type.STRING },
        },
        required: ['index', 'text'],
      },
    };
    baseProps.dragDropDistractors = {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    };
    requiredFields.push('dragDropAnswers', 'dragDropDistractors');
  } else if (qt === 'numerical') {
    baseProps.numericalAnswer = { type: Type.NUMBER };
    baseProps.numericalTolerance = { type: Type.NUMBER };
    baseProps.numericalUnit = { type: Type.STRING };
    requiredFields.push('numericalAnswer', 'numericalTolerance');
  } else {
    // mixed
    baseProps.options = {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Daftar opsi/pernyataan untuk multiple_choice, multiple_select, true_false',
    };
    baseProps.correctIndex = {
      type: Type.INTEGER,
      description: 'Indeks 0-based jawaban benar untuk multiple_choice',
    };
    baseProps.correctIndices = {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'Daftar indeks 0-based jawaban benar untuk multiple_select',
    };
    baseProps.trueFalseKeys = {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: '0 = Benar, 1 = Salah per pernyataan pada options untuk true_false',
    };
    baseProps.shortAnswerKey = {
      type: Type.STRING,
      description: 'Kunci jawaban singkat untuk short_answer',
    };
    requiredFields.push('options');
  }

  return {
    type: Type.OBJECT,
    properties: {
      questions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: baseProps,
          required: requiredFields,
        },
      },
    },
    required: ['questions'],
  };
}

export async function generateQuestionsWithGemini(
  input: AiGenerateQuestionsInput
): Promise<AiGenerationResult> {
  const ai = getAiClient();
  const safeCount = Math.max(1, Math.min(50, Math.round(Number(input.count) || 5)));
  const safeWeight = Math.max(1, Math.min(100, Math.round(Number(input.defaultWeight) || 10)));

  const typeInstructionMap: Record<AiGenerateQuestionsInput['questionType'], string> = {
    multiple_choice:
      'Semua soal HARUS bertipe "multiple_choice": wajib isi array `options` berisi 4 teks pilihan jawaban nyata dan masuk akal (BUKAN "Pilihan A/B/C/D"), serta `correctIndex` berupa indeks 0..3.',
    multiple_select:
      'Semua soal HARUS bertipe "multiple_select": wajib isi array `options` berisi 4-5 pernyataan nyata, dan `correctIndices` berupa array indeks jawaban benar >= 2 butir.',
    true_false:
      'Semua soal HARUS bertipe "true_false" (Model tabel Benar/Salah AKM): wajib isi `options` berisi 3-4 pernyataan singkat, dan `trueFalseKeys` berisi 0 untuk Benar atau 1 untuk Salah per pernyataan dengan panjang sama.',
    short_answer:
      'Semua soal HARUS bertipe "short_answer" (Isian Singkat dengan `shortAnswerKey` berupa jawaban eksak ringkas).',
    essay:
      'Semua soal HARUS bertipe "essay" (Uraian/Esai dengan `shortAnswerKey` berisi pedoman penskoran / rubrik kunci jawaban lengkap).',
    matching:
      'Semua soal HARUS bertipe "matching" (Mencocokkan: `matchingPairs` berisi 3-5 pasangan `{ left, right }`).',
    ordering:
      'Semua soal HARUS bertipe "ordering" (Mengurutkan: `options` berisi 4-5 langkah/kronologi dalam urutan yang BENAR dari awal hingga akhir).',
    cloze_select:
      'Semua soal HARUS bertipe "cloze_select" (`prompt` wajib memuat penanda `[[1]]`, `[[2]]`, dst., dan `clozeBlanks` berisi daftar pilihan & `correctIndex` per penanda).',
    drag_drop_text:
      'Semua soal HARUS bertipe "drag_drop_text" (`prompt` wajib memuat penanda `[[1]]`, `[[2]]`, dst., `dragDropAnswers` berisi kata kunci tepat per nomor, dan `dragDropDistractors` berisi 2-3 kata pengecoh).',
    numerical:
      'Semua soal HARUS bertipe "numerical" (`numericalAnswer` berupa angka eksak, `numericalTolerance` toleransi angka, dan `numericalUnit` satuan bila ada).',
    mixed:
      'Buat variasi tipe soal secara proporsional di antara "multiple_choice", "multiple_select", "true_false", dan "short_answer". Pastikan setiap soal melengkapi opsi dan kunci jawaban sesuai tipenya.',
  };

  const difficultyInstruction =
    input.difficulty === 'campuran'
      ? 'Sebarkan tingkat kesulitan secara seimbang antara "mudah" (L1/C1-C2), "sedang" (L2/C3), dan "sulit" (L3/C4-C6 HOTS).'
      : `Semua soal HARUS memiliki tingkat kesulitan "${input.difficulty}".`;

  const stimulusInstruction = input.includeStimulus
    ? 'Sertakan teks bacaan/wacana atau konteks pendukung yang relevan pada field `stimulus` (jangan masukkan opsi A-D ke dalam `stimulus`).'
    : 'Isi `stimulus` hanya jika teks input pengguna berupa wacana/bacaan panjang yang menjadi acuan soal; jika tidak, kosongkan `stimulus`.';

  const explanationInstruction =
    input.includeExplanation === false
      ? 'Tidak perlu mengisi field `explanation`.'
      : 'WAJIB sertakan pembahasan ringkas (1-2 kalimat) dan edukatif di field `explanation` untuk setiap soal.';

  const systemInstruction = [
    'Anda adalah pakar penyusun asesmen dan evaluasi pendidikan CBT profesional di Indonesia (Kurikulum Merdeka & AKM).',
    'Susun butir soal berkualitas tinggi, ringkas, jelas, bebas ambiguitas, sesuai kaidah penulisan soal, serta gunakan notasi LaTeX `$...$` bila memuat rumus matematika/sains.',
    'Selalu isi seluruh pilihan jawaban, kunci jawaban, dan pembahasan secara lengkap sesuai skema JSON.',
    'Keluaran WAJIB berupa JSON object valid berproperti `questions` berisi array soal sesuai skema, tanpa teks pembuka/penutup atau blok markdown.',
  ].join(' ');

  const responseSchema = buildResponseSchema(input);

  const now = Date.now();
  const orderedModels = [...MODEL_CANDIDATES].sort((a, b) => {
    const aCooling = (modelCooldownUntil.get(a) ?? 0) > now ? 1 : 0;
    const bCooling = (modelCooldownUntil.get(b) ?? 0) > now ? 1 : 0;
    return aCooling - bCooling;
  });

  let activeModelIndex = 0;

  const generateSingleBatch = async (
    batchCount: number,
    existingPrompts: string[]
  ): Promise<{ items: GeneratedQuestionDraft[]; modelUsed: string }> => {
    const avoidanceSection =
      existingPrompts.length > 0
        ? [
            '- PENTING: Soal harus BARU dan BERBEDA (tidak boleh mengulang pertanyaan yang sudah dibuat sebelumnya):',
            ...existingPrompts.slice(-30).map((p, idx) => `  ${idx + 1}. ${p.slice(0, 120)}`),
          ]
        : [];

    const promptText = [
      `Buatlah tepat ${batchCount} butir soal ujian CBT yang unik dengan parameter berikut:`,
      `- Mata Pelajaran: ${input.subject}`,
      `- Kelas / Jenjang: ${input.gradeLevel || 'Umum'}`,
      `- Topik / Materi / Wacana Acuan:\n"""\n${input.topicOrStimulus.trim()}\n"""`,
      `- Aturan Tipe Soal: ${typeInstructionMap[input.questionType]}`,
      `- Aturan Kesulitan / Kognitif: ${difficultyInstruction}`,
      `- Aturan Stimulus: ${stimulusInstruction}`,
      `- Aturan Pembahasan: ${explanationInstruction}`,
      `- Bobot default per soal: ${safeWeight}.`,
      ...avoidanceSection,
      'Pastikan semua pilihan jawaban, kunci jawaban, dan pembahasan terisi lengkap dan akurat secara keilmuan.',
    ].join('\n');

    let lastErr: unknown;
    let lastModel: string = orderedModels[activeModelIndex];

    for (let mIdx = activeModelIndex; mIdx < orderedModels.length; mIdx++) {
      const model = orderedModels[mIdx];
      lastModel = model;

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const config: Record<string, unknown> = {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema,
            httpOptions: {
              timeout: 45000,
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
            const finishReason = response.candidates?.[0]?.finishReason;
            const emptyErr = new Error(
              `Model ${model} mengembalikan respons teks kosong${finishReason ? ` (finishReason: ${finishReason})` : ''}.`
            ) as AiGeneratorError;
            emptyErr.statusCode = 502;
            emptyErr.model = model;
            throw emptyErr;
          }

          const rawItems = parseAiQuestionsPayload(rawText);
          const normalized = rawItems
            .map((item, idx) => sanitizeGeneratedItem(item, input, idx))
            .filter((q): q is GeneratedQuestionDraft => Boolean(q));

          if (normalized.length === 0) {
            const emptyValidErr = new Error(
              `Model ${model} mengembalikan ${rawItems.length} item JSON, tetapi tidak ada butir soal yang memiliki teks pertanyaan valid.`
            ) as AiGeneratorError;
            emptyValidErr.statusCode = 502;
            emptyValidErr.model = model;
            emptyValidErr.details = rawText.slice(0, 260);
            throw emptyValidErr;
          }

          activeModelIndex = mIdx;
          return { items: normalized.slice(0, batchCount), modelUsed: model };
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err ?? '');
          const upper = msg.toUpperCase();
          console.error(
            `[AI Question Generator] Model=${model} attempt=${attempt + 1} failed:`,
            msg
          );

          const isAuthError =
            upper.includes('GEMINI_API_KEY') ||
            upper.includes('PERMISSION_DENIED') ||
            upper.includes('API_KEY_INVALID') ||
            upper.includes('API KEY NOT VALID');
          if (isAuthError) {
            const mapped = extractGeminiErrorMessage(err, model);
            const authError = new Error(mapped.message) as AiGeneratorError;
            authError.statusCode = mapped.status;
            authError.details = mapped.details;
            authError.model = model;
            throw authError;
          }

          const isQuotaOrUnavailable =
            upper.includes('RESOURCE_EXHAUSTED') ||
            upper.includes('429') ||
            upper.includes('QUOTA') ||
            upper.includes('NOT_FOUND') ||
            upper.includes('404') ||
            upper.includes('ABORT') ||
            upper.includes('TIMEOUT');

          if (isQuotaOrUnavailable) {
            modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
            break; // Move to next fallback model immediately
          }

          if (attempt < 1) {
            await sleep(700);
          }
        }
      }
    }

    const mapped = extractGeminiErrorMessage(lastErr, lastModel);
    const finalError = new Error(mapped.message) as AiGeneratorError;
    finalError.statusCode = mapped.status;
    finalError.details = mapped.details;
    finalError.model = lastModel;
    throw finalError;
  };

  // Batch into safe chunks of <= 15 questions per call so 16–50 question requests stay fast & complete
  const MAX_BATCH_SIZE = 15;
  const collected: GeneratedQuestionDraft[] = [];
  const seenPrompts = new Set<string>();
  let modelUsed: string = MODEL_CANDIDATES[0];
  let safetyIterations = 0;

  while (collected.length < safeCount && safetyIterations < 5) {
    safetyIterations += 1;
    const remaining = safeCount - collected.length;
    const batchSize = Math.min(MAX_BATCH_SIZE, remaining);
    const existingPromptList = collected.map((q) => q.prompt);

    const batchResult = await generateSingleBatch(batchSize, existingPromptList);
    modelUsed = batchResult.modelUsed;

    let addedInBatch = 0;
    for (const item of batchResult.items) {
      const key = item.prompt.replace(/\s+/g, ' ').trim().toLowerCase();
      if (!seenPrompts.has(key)) {
        seenPrompts.add(key);
        collected.push(item);
        addedInBatch += 1;
        if (collected.length >= safeCount) break;
      }
    }

    if (addedInBatch === 0) {
      break;
    }
  }

  if (collected.length === 0) {
    const emptyErr = new Error(
      `Model AI (${modelUsed}) selesai memproses tetapi tidak menghasilkan butir soal valid.`
    ) as AiGeneratorError;
    emptyErr.statusCode = 502;
    emptyErr.model = modelUsed;
    throw emptyErr;
  }

  return {
    questions: collected.slice(0, safeCount),
    modelUsed,
  };
}
