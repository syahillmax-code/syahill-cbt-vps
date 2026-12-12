import type {
  AiAuditStatus,
  AiQuestionAuditItem,
  AiQuestionAuditResult,
  ClozeBlank,
  Question,
} from '../types';
import { stripHtmlToText } from './mathAndText';

export interface ClientAuditInput {
  examTitle?: string;
  subject?: string;
  questions: Question[];
}

const STOPWORDS = new Set([
  // Indonesian
  'yang', 'dan', 'di', 'ke', 'dari', 'pada', 'dalam', 'untuk', 'dengan', 'adalah', 'ialah',
  'merupakan', 'ini', 'itu', 'tersebut', 'atau', 'serta', 'oleh', 'karena', 'sebab', 'sehingga',
  'bahwa', 'agar', 'supaya', 'jika', 'bila', 'apabila', 'ketika', 'saat', 'akan', 'telah',
  'sudah', 'belum', 'tidak', 'bukan', 'juga', 'hanya', 'saja', 'lebih', 'sangat', 'paling',
  'dapat', 'bisa', 'harus', 'wajib', 'boleh', 'perlu', 'sebagai', 'antara', 'secara', 'tentang',
  'mengenai', 'terhadap', 'bagi', 'atas', 'bawah', 'para', 'semua', 'setiap', 'beberapa',
  'banyak', 'sedikit', 'satu', 'dua', 'tiga', 'berikut', 'diatas', 'dibawah', 'yaitu', 'yakni',
  'seperti', 'misalnya', 'contoh', 'namun', 'tetapi', 'tapi', 'sedangkan', 'melainkan',
  'adapun', 'maka', 'lalu', 'kemudian', 'setelah', 'sebelum', 'selama', 'hingga', 'sampai',
  'mereka', 'kami', 'kita', 'kamu', 'anda', 'saya', 'aku', 'dia', 'ia', 'nya', 'ada', 'jadi',
  'menjadi', 'membuat', 'memiliki', 'punya', 'hal', 'cara', 'apa', 'siapa', 'dimana', 'kapan',
  'mengapa', 'bagaimana', 'berapa', 'mana',
  // English
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'have', 'has',
  'had', 'not', 'but', 'you', 'your', 'they', 'their', 'them', 'she', 'her', 'his', 'him',
  'its', 'our', 'can', 'will', 'would', 'should', 'could', 'into', 'about', 'above', 'below',
  'which', 'what', 'when', 'where', 'who', 'why', 'how', 'all', 'any', 'both', 'each', 'more',
  'most', 'other', 'some', 'such', 'than', 'too', 'very', 'just', 'also', 'been', 'being',
]);

const PASSAGE_REFERENCE_REGEX =
  /\b(berdasarkan\s+(teks|bacaan|wacana|paragraf|cerita|cuplikan|dialog|puisi|kutipan|artikel)|menurut\s+(teks|bacaan|wacana|paragraf|cerita|penulis)|pada\s+(teks|bacaan|wacana|paragraf|kutipan|bait|dialog)|teks\s+di\s+atas|bacaan\s+di\s+atas|wacana\s+di\s+atas|paragraf\s+di\s+atas|cerita\s+di\s+atas|according\s+to\s+the\s+(text|passage|story|dialogue)|based\s+on\s+the\s+(text|passage|story))\b/i;

const IMAGE_REFERENCE_REGEX =
  /\b(perhatikan\s+(gambar|grafik|diagram|bagan|peta|ilustrasi|foto)|gambar\s+(di\s+atas|berikut|disamping|di\s+samping)|grafik\s+(di\s+atas|berikut)|diagram\s+(di\s+atas|berikut)|look\s+at\s+the\s+(picture|image|figure|chart|graph))\b/i;

const NEGATION_PROMPT_REGEX =
  /\b(kecuali|bukan|tidak\s+termasuk|tidak\s+sesuai|tidak\s+benar|yang\s+salah|bertentangan|selain|except|not\s+true|incorrect|false\s+statement)\b/i;

const PLACEHOLDER_REGEX =
  /\b(lorem\s+ipsum|tbd|todo|isi\s+pertanyaan|ketik\s+soal|pilihan\s+[a-e]\s*$)\b/i;

function hasInlineMedia(raw: string | undefined): boolean {
  if (!raw) return false;
  return /<(img|video|audio|svg)\b/i.test(raw);
}

function cleanText(raw: string | undefined): string {
  return stripHtmlToText(raw ?? '').replace(/\s+/g, ' ').trim();
}

function normalizeForComparison(raw: string | undefined): string {
  return cleanText(raw)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function extractKeywords(raw: string | undefined): Set<string> {
  const normalized = normalizeForComparison(raw);
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const keywords = new Set<string>();
  for (const token of tokens) {
    if (token.length < 3 && !/^\d+$/.test(token)) continue;
    if (STOPWORDS.has(token)) continue;
    keywords.add(token);
  }
  return keywords;
}

function hasUnbalancedDollarLatex(raw: string): boolean {
  const withoutEscaped = raw.replace(/\\\$/g, '');
  const withoutDisplay = withoutEscaped.replace(/\$\$[\s\S]*?\$\$/g, '');
  const singleDollars = (withoutDisplay.match(/\$/g) ?? []).length;
  return singleDollars % 2 !== 0;
}

function parseExplicitOptionLetterFromExplanation(
  explanation: string,
  optionCount: number
): number | null {
  const text = cleanText(explanation);
  if (!text) return null;
  const patterns = [
    /(?:jawaban(?:\s+yang)?\s+(?:benar|tepat)|kunci\s+jawaban|opsi\s+yang\s+benar)\s*(?:adalah|:|=)\s*(?:opsi\s+|pilihan\s+|huruf\s+)?([A-E])(?:\b|[.)])/i,
    /^(?:kunci|jawaban)\s*[:=]\s*([A-E])(?:\b|[.)])/i,
  ];
  for (const regex of patterns) {
    const match = text.match(regex);
    if (match && match[1]) {
      const idx = match[1].toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < optionCount) return idx;
    }
  }
  return null;
}

function tryEvaluateSimpleArithmetic(prompt: string): number | null {
  const text = cleanText(prompt);
  // Match simple isolated arithmetic questions like "Hasil dari 12 + 8 adalah ..." or "25 x 4 = ..."
  const match = text.match(
    /(?:hasil\s+dari|nilai\s+dari|hitunglah|berapa(?:kah)?)\s+(-?\d+(?:[.,]\d+)?)\s*([+\-x×*:/÷])\s*(-?\d+(?:[.,]\d+)?)(?:\s*(?:adalah|=|\?|\.{2,}|$))/i
  );
  if (!match) return null;
  const a = Number(match[1].replace(',', '.'));
  const op = match[2];
  const b = Number(match[3].replace(',', '.'));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;

  if (op === '+') return a + b;
  if (op === '-') return a - b;
  if (op === 'x' || op === '×' || op === '*') return a * b;
  if ((op === '/' || op === ':' || op === '÷') && b !== 0) return a / b;
  return null;
}

function parseExactNumberOption(raw: string): number | null {
  const trimmed = cleanText(raw).replace(/\s+/g, '').replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function resolveRawMcIndex(rawKey: unknown): { index: number | null; wasMalformed: boolean } {
  if (typeof rawKey === 'number' && Number.isInteger(rawKey)) {
    return { index: rawKey, wasMalformed: false };
  }
  const str = String(rawKey ?? '').trim();
  if (!str) return { index: null, wasMalformed: true };
  if (/^\d+$/.test(str)) {
    return { index: Number(str), wasMalformed: true };
  }
  if (/^[A-Ea-e]$/.test(str)) {
    return { index: str.toUpperCase().charCodeAt(0) - 65, wasMalformed: true };
  }
  return { index: null, wasMalformed: true };
}

function extractPlaceholders(
  text: string,
  allowedParenthesizedIndices?: Set<number> | null
): number[] {
  const plain = cleanText(text);
  const found = new Set<number>();
  const explicitRegex = /\[\[(\d{1,2})\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = explicitRegex.exec(plain)) !== null) {
    const num = Number(m[1]);
    if (Number.isInteger(num) && num >= 1 && num <= 50) found.add(num);
  }
  const parenRegex = /(?:^|[^a-zA-Z0-9_\\])\((\d{1,2})\)/g;
  while ((m = parenRegex.exec(plain)) !== null) {
    const num = Number(m[1]);
    if (
      Number.isInteger(num) &&
      num >= 1 &&
      num <= 50 &&
      (!allowedParenthesizedIndices || allowedParenthesizedIndices.has(num))
    ) {
      found.add(num);
    }
  }
  return Array.from(found).sort((a, b) => a - b);
}

function auditSingleQuestion(q: Question, questionNumber: number): AiQuestionAuditItem {
  const errors: string[] = [];
  const warnings: string[] = [];
  const recommendations: string[] = [];

  let suggestedCorrectAnswer: number | number[] | string | undefined;
  let suggestedClozeBlanks: ClozeBlank[] | undefined;
  let suggestedNumericalAnswer: number | undefined;
  let suggestedKeyLabel: string | undefined;

  const promptText = cleanText(q.prompt);
  const stimulusText = cleanText(q.stimulus);
  const hasPromptVisual = Boolean(q.imageUrl?.trim()) || hasInlineMedia(q.prompt);
  const hasStimulusVisual = hasInlineMedia(q.stimulus);

  // 1. Kelengkapan Pertanyaan & Stimulus
  if (q.type === 'description') {
    if (!promptText && !stimulusText && !hasPromptVisual && !hasStimulusVisual) {
      errors.push('Konten informasi / wacana pengantar masih kosong.');
      recommendations.push('Isi teks wacana atau informasi pada kolom pertanyaan/stimulus.');
    }
    const status: AiAuditStatus = errors.length > 0 ? 'error' : 'ok';
    return {
      questionId: q.id,
      questionNumber,
      status,
      summary:
        status === 'ok'
          ? 'Wacana / informasi pengantar sudah lengkap.'
          : 'Konten wacana pengantar masih kosong.',
      issues: [...errors, ...warnings],
      recommendation: recommendations.join(' '),
    };
  }

  if (!promptText && !hasPromptVisual) {
    errors.push('Teks pertanyaan utama masih kosong dan tidak memiliki gambar soal.');
    recommendations.push('Lengkapi teks pertanyaan atau unggah gambar soal.');
  } else if (promptText && promptText.length < 8 && !hasPromptVisual && !promptText.includes('$')) {
    warnings.push(`Teks pertanyaan sangat singkat ("${promptText}"). Pastikan kalimat soal jelas bagi siswa.`);
  }

  if (PLACEHOLDER_REGEX.test(promptText)) {
    warnings.push('Pertanyaan terdeteksi masih memuat teks placeholder/contoh.');
    recommendations.push('Ganti teks placeholder pada pertanyaan dengan redaksi soal final.');
  }

  if (hasUnbalancedDollarLatex(q.prompt ?? '') || hasUnbalancedDollarLatex(q.stimulus ?? '')) {
    warnings.push('Terdeteksi tanda rumus LaTeX "$" yang tidak berpasangan (ganjil), berpotensi merusak tampilan rumus.');
    recommendations.push('Periksa pasangan tanda "$" pada penulisan rumus LaTeX.');
  }

  // Referensi wacana/bacaan padahal stimulus kosong
  if (
    PASSAGE_REFERENCE_REGEX.test(promptText) &&
    !stimulusText &&
    !hasStimulusVisual &&
    promptText.length < 200 &&
    !hasPromptVisual
  ) {
    warnings.push(
      'Pertanyaan merujuk pada teks bacaan/wacana, tetapi kolom Teks Bacaan/Stimulus masih kosong.'
    );
    recommendations.push(
      'Tambahkan teks bacaan pada kolom Stimulus agar siswa dapat menjawab sesuai konteks.'
    );
  }

  // Referensi gambar/grafik padahal tidak ada gambar
  if (IMAGE_REFERENCE_REGEX.test(promptText) && !hasPromptVisual && !hasStimulusVisual) {
    warnings.push(
      'Pertanyaan merujuk pada gambar/grafik/ilustrasi, namun belum ada gambar yang dilampirkan.'
    );
    recommendations.push('Unggah atau sisipkan gambar/grafik pendukung pada soal ini.');
  }

  const isNegationPrompt = NEGATION_PROMPT_REGEX.test(promptText);
  const stimulusKeywords = extractKeywords(stimulusText);

  // 2. Audit Spesifik per Tipe Soal
  if (q.type === 'multiple_choice') {
    const opts = Array.isArray(q.options) ? q.options : [];
    if (opts.length < 2) {
      errors.push(`Pilihan Ganda hanya memiliki ${opts.length} opsi (minimal 2 opsi, idealnya 4-5 opsi).`);
      recommendations.push('Tambahkan pilihan jawaban yang lengkap (A-D atau A-E).');
    } else if (opts.length < 4) {
      warnings.push(`Pilihan Ganda hanya memiliki ${opts.length} opsi (standar ujian umumnya 4 atau 5 opsi).`);
    }

    const emptyOptIndices: number[] = [];
    const seenNormalized = new Map<string, number>();
    const duplicatePairs: Array<[number, number]> = [];

    opts.forEach((opt, idx) => {
      const txt = cleanText(opt);
      const hasImg = Boolean(q.optionImages?.[idx]?.trim()) || hasInlineMedia(opt);
      if (!txt && !hasImg) {
        emptyOptIndices.push(idx);
      } else if (txt) {
        const norm = normalizeForComparison(txt);
        if (norm) {
          const prevIdx = seenNormalized.get(norm);
          if (prevIdx !== undefined) {
            duplicatePairs.push([prevIdx, idx]);
          } else {
            seenNormalized.set(norm, idx);
          }
        }
      }
    });

    if (emptyOptIndices.length > 0) {
      const labels = emptyOptIndices.map((i) => String.fromCharCode(65 + i)).join(', ');
      errors.push(`Terdapat opsi jawaban yang masih kosong: Opsi ${labels}.`);
      recommendations.push(`Isi teks/gambar pada Opsi ${labels} atau hapus opsi kosong tersebut.`);
    }

    if (duplicatePairs.length > 0) {
      const desc = duplicatePairs
        .map(([a, b]) => `Opsi ${String.fromCharCode(65 + a)} & ${String.fromCharCode(65 + b)}`)
        .join(', ');
      errors.push(`Terdapat opsi jawaban kembar/duplikat (${desc}).`);
      recommendations.push('Ubah salah satu opsi duplikat agar setiap pilihan jawaban unik.');
    }

    const { index: keyIdx, wasMalformed } = resolveRawMcIndex(q.correctAnswer);
    const keyValid =
      keyIdx !== null && keyIdx >= 0 && keyIdx < opts.length && !emptyOptIndices.includes(keyIdx);

    if (!keyValid) {
      errors.push(
        keyIdx === null
          ? 'Kunci jawaban Pilihan Ganda belum disetel atau format tidak valid.'
          : keyIdx < 0 || keyIdx >= opts.length
            ? `Indeks kunci jawaban (${keyIdx}) berada di luar jumlah opsi yang tersedia.`
            : `Kunci jawaban menunjuk pada Opsi ${String.fromCharCode(65 + keyIdx)} yang isinya kosong.`
      );
      const firstValidIdx = opts.findIndex((_, i) => !emptyOptIndices.includes(i));
      if (firstValidIdx >= 0) {
        suggestedCorrectAnswer = firstValidIdx;
        const letter = String.fromCharCode(65 + firstValidIdx);
        const optTxt = cleanText(opts[firstValidIdx]).slice(0, 80);
        suggestedKeyLabel = `Opsi ${letter}${optTxt ? ` — "${optTxt}"` : ''}`;
        recommendations.push(`Tetapkan kunci jawaban ke opsi yang valid (saran awal: Opsi ${letter}).`);
      }
    } else if (wasMalformed && keyIdx !== null) {
      errors.push(
        `Format kunci jawaban tersimpan bukan angka indeks 0-based (nilai mentah: "${String(q.correctAnswer)}").`
      );
      suggestedCorrectAnswer = keyIdx;
      const letter = String.fromCharCode(65 + keyIdx);
      const optTxt = cleanText(opts[keyIdx]).slice(0, 80);
      suggestedKeyLabel = `Opsi ${letter} (indeks ${keyIdx})${optTxt ? ` — "${optTxt}"` : ''}`;
      recommendations.push(`Normalisasi format kunci jawaban menjadi indeks ${keyIdx} (Opsi ${letter}).`);
    } else if (keyIdx !== null) {
      // 2a. Cek konsistensi dengan Pembahasan tersimpan
      const expSuggested = parseExplicitOptionLetterFromExplanation(q.explanation ?? '', opts.length);
      if (expSuggested !== null && expSuggested !== keyIdx) {
        const curLetter = String.fromCharCode(65 + keyIdx);
        const expLetter = String.fromCharCode(65 + expSuggested);
        errors.push(
          `Kunci jawaban tersimpan (Opsi ${curLetter}) bertentangan dengan Pembahasan yang menyebut Opsi ${expLetter}.`
        );
        suggestedCorrectAnswer = expSuggested;
        const expOptTxt = cleanText(opts[expSuggested]).slice(0, 80);
        suggestedKeyLabel = `Opsi ${expLetter}${expOptTxt ? ` — "${expOptTxt}"` : ''}`;
        recommendations.push(
          `Sesuaikan kunci jawaban ke Opsi ${expLetter} atau perbaiki teks pembahasannya.`
        );
      }

      // 2b. Cek hitung aritmetika sederhana bila ada
      const exactCalc = tryEvaluateSimpleArithmetic(promptText);
      if (exactCalc !== null && suggestedCorrectAnswer === undefined) {
        const matchingCalcIdx = opts.findIndex((o) => {
          const parsed = parseExactNumberOption(o);
          return parsed !== null && Math.abs(parsed - exactCalc) <= 1e-6;
        });
        const currentOptNum = parseExactNumberOption(opts[keyIdx] ?? '');
        if (
          matchingCalcIdx >= 0 &&
          matchingCalcIdx !== keyIdx &&
          (currentOptNum === null || Math.abs(currentOptNum - exactCalc) > 1e-6)
        ) {
          const curLetter = String.fromCharCode(65 + keyIdx);
          const calcLetter = String.fromCharCode(65 + matchingCalcIdx);
          errors.push(
            `Hasil perhitungan soal adalah ${exactCalc} (Opsi ${calcLetter}), sedangkan kunci saat ini menunjuk Opsi ${curLetter} ("${cleanText(opts[keyIdx])}").`
          );
          suggestedCorrectAnswer = matchingCalcIdx;
          suggestedKeyLabel = `Opsi ${calcLetter} — "${cleanText(opts[matchingCalcIdx])}"`;
          recommendations.push(`Ubah kunci jawaban ke Opsi ${calcLetter} (${exactCalc}).`);
        }
      }

      // 2c. Verifikasi kesesuaian wacana/stimulus dengan kata kunci opsi jawaban
      if (
        stimulusText.length >= 60 &&
        stimulusKeywords.size >= 6 &&
        !isNegationPrompt &&
        suggestedCorrectAnswer === undefined
      ) {
        const scores = opts.map((opt, idx) => {
          const hasImg = Boolean(q.optionImages?.[idx]?.trim()) || hasInlineMedia(opt);
          const kws = extractKeywords(opt);
          if (hasImg || kws.size === 0) return { idx, matched: 0, total: 0, ratio: -1 };
          let matched = 0;
          kws.forEach((kw) => {
            if (stimulusKeywords.has(kw)) matched += 1;
          });
          return { idx, matched, total: kws.size, ratio: matched / kws.size };
        });

        const keyScore = scores[keyIdx];
        const strongAlternatives = scores
          .filter((s) => s.idx !== keyIdx && s.matched >= 2 && s.ratio >= 0.5)
          .sort((a, b) => b.matched - a.matched || b.ratio - a.ratio);

        if (
          keyScore &&
          keyScore.total >= 2 &&
          keyScore.matched === 0 &&
          strongAlternatives.length > 0
        ) {
          const bestAlt = strongAlternatives[0];
          const bestLetter = String.fromCharCode(65 + bestAlt.idx);
          const curLetter = String.fromCharCode(65 + keyIdx);
          warnings.push(
            `Kata kunci pada kunci saat ini (Opsi ${curLetter}) tidak ditemukan langsung di teks bacaan/stimulus, sedangkan Opsi ${bestLetter} memiliki kecocokan kata kunci kuat dengan wacana.`
          );
          recommendations.push(
            `Verifikasi kembali apakah kunci seharusnya Opsi ${bestLetter} ("${cleanText(opts[bestAlt.idx]).slice(0, 75)}").`
          );
          if (
            strongAlternatives.length === 1 ||
            bestAlt.matched > strongAlternatives[1].matched
          ) {
            suggestedCorrectAnswer = bestAlt.idx;
            suggestedKeyLabel = `Opsi ${bestLetter} — "${cleanText(opts[bestAlt.idx]).slice(0, 80)}"`;
          }
        }
      }
    }
  } else if (q.type === 'multiple_select') {
    const opts = Array.isArray(q.options) ? q.options : [];
    if (opts.length < 3) {
      errors.push(`Pilihan Ganda Kompleks hanya memiliki ${opts.length} opsi (minimal 3-5 opsi).`);
      recommendations.push('Tambahkan pernyataan opsi agar soal pilihan ganda kompleks proporsional.');
    }

    const emptyOptIndices: number[] = [];
    const seenNormalized = new Map<string, number>();
    const duplicatePairs: Array<[number, number]> = [];

    opts.forEach((opt, idx) => {
      const txt = cleanText(opt);
      const hasImg = Boolean(q.optionImages?.[idx]?.trim()) || hasInlineMedia(opt);
      if (!txt && !hasImg) {
        emptyOptIndices.push(idx);
      } else if (txt) {
        const norm = normalizeForComparison(txt);
        if (norm) {
          const prevIdx = seenNormalized.get(norm);
          if (prevIdx !== undefined) duplicatePairs.push([prevIdx, idx]);
          else seenNormalized.set(norm, idx);
        }
      }
    });

    if (emptyOptIndices.length > 0) {
      const labels = emptyOptIndices.map((i) => String.fromCharCode(65 + i)).join(', ');
      errors.push(`Terdapat opsi kosong pada Pilihan Ganda Kompleks: Opsi ${labels}.`);
      recommendations.push(`Lengkapi atau hapus Opsi ${labels}.`);
    }
    if (duplicatePairs.length > 0) {
      const desc = duplicatePairs
        .map(([a, b]) => `Opsi ${String.fromCharCode(65 + a)} & ${String.fromCharCode(65 + b)}`)
        .join(', ');
      errors.push(`Terdapat opsi duplikat (${desc}).`);
      recommendations.push('Pastikan semua pernyataan opsi berbeda satu sama lain.');
    }

    const rawKeys = Array.isArray(q.correctAnswer)
      ? q.correctAnswer
      : typeof q.correctAnswer === 'string' && q.correctAnswer.trim()
        ? q.correctAnswer.split(/[,;]+/).map((s) => s.trim())
        : [];

    const validIndices = Array.from(
      new Set(
        rawKeys
          .map((item) => resolveRawMcIndex(item).index)
          .filter(
            (n): n is number =>
              n !== null && n >= 0 && n < opts.length && !emptyOptIndices.includes(n)
          )
      )
    ).sort((a, b) => a - b);

    const hasInvalidRawEntry =
      !Array.isArray(q.correctAnswer) ||
      q.correctAnswer.length !== validIndices.length ||
      q.correctAnswer.some((v, idx) => Number(v) !== validIndices[idx]);

    if (validIndices.length === 0) {
      errors.push('Belum ada kunci jawaban benar yang dipilih pada Pilihan Ganda Kompleks.');
      const fallbackKeys = opts
        .map((_, i) => i)
        .filter((i) => !emptyOptIndices.includes(i))
        .slice(0, 2);
      if (fallbackKeys.length >= 2) {
        suggestedCorrectAnswer = fallbackKeys;
        suggestedKeyLabel = fallbackKeys.map((i) => `Opsi ${String.fromCharCode(65 + i)}`).join(', ');
      }
      recommendations.push('Pilih minimal 2 kunci jawaban benar untuk tipe Pilihan Ganda Kompleks.');
    } else if (validIndices.length < 2) {
      warnings.push(
        `Pilihan Ganda Kompleks saat ini hanya memiliki 1 kunci jawaban (Opsi ${String.fromCharCode(65 + validIndices[0])}). Umumnya tipe kompleks memiliki minimal 2 jawaban benar.`
      );
      recommendations.push(
        'Tambahkan minimal 1 kunci jawaban benar lagi, atau ubah tipe soal menjadi Pilihan Ganda tunggal.'
      );
    } else if (hasInvalidRawEntry) {
      errors.push('Format array kunci jawaban Pilihan Ganda Kompleks mengandung nilai tidak valid/duplikat.');
      suggestedCorrectAnswer = validIndices;
      suggestedKeyLabel = validIndices.map((i) => `Opsi ${String.fromCharCode(65 + i)}`).join(', ');
      recommendations.push('Normalisasi kunci jawaban menjadi indeks valid yang terurut.');
    }
  } else if (q.type === 'true_false') {
    const stmts = Array.isArray(q.options) ? q.options : [];
    if (stmts.length === 0) {
      errors.push('Soal Benar/Salah (AKM) belum memiliki daftar pernyataan.');
      recommendations.push('Tambahkan minimal 2-4 pernyataan pada tabel Benar/Salah.');
    } else {
      const emptyStmts = stmts
        .map((s, idx) => (!cleanText(s) && !hasInlineMedia(s) ? idx + 1 : -1))
        .filter((n) => n > 0);
      if (emptyStmts.length > 0) {
        errors.push(`Pernyataan nomor ${emptyStmts.join(', ')} pada tabel Benar/Salah masih kosong.`);
        recommendations.push('Isi teks pada seluruh baris pernyataan yang kosong.');
      }

      const rawArr = Array.isArray(q.correctAnswer) ? q.correctAnswer : null;
      const normalizedKeys = stmts.map((_, idx) => {
        if (!rawArr || rawArr[idx] === undefined || rawArr[idx] === null) return 0;
        const n = Number(rawArr[idx]);
        return n === 1 ? 1 : 0;
      });

      const isKeyMalformed =
        !rawArr ||
        rawArr.length !== stmts.length ||
        rawArr.some((v) => v !== 0 && v !== 1);

      if (isKeyMalformed) {
        errors.push(
          `Kunci Benar/Salah tidak lengkap atau format tidak sesuai jumlah pernyataan (${rawArr ? rawArr.length : 0} kunci untuk ${stmts.length} pernyataan).`
        );
        suggestedCorrectAnswer = normalizedKeys;
        suggestedKeyLabel = normalizedKeys
          .map((v, idx) => `P${idx + 1}: ${v === 0 ? 'Benar' : 'Salah'}`)
          .join(' · ');
        recommendations.push(
          'Lengkapi kunci Benar/Salah untuk setiap baris pernyataan (0 = Benar, 1 = Salah).'
        );
      }
    }
  } else if (q.type === 'matching') {
    const pairs = q.matchingPairs ?? [];
    if (pairs.length < 2) {
      errors.push(`Soal Menjodohkan hanya memiliki ${pairs.length} pasangan (minimal 2 pasangan).`);
      recommendations.push('Tambahkan minimal 2-5 pasangan premis dan jawaban.');
    } else {
      const incompleteRows: number[] = [];
      const seenLeft = new Set<string>();
      const seenRight = new Set<string>();
      let dupLeft = false;
      let dupRight = false;

      pairs.forEach((p, idx) => {
        const l = cleanText(p.left);
        const r = cleanText(p.right);
        if (!l || !r) {
          incompleteRows.push(idx + 1);
        }
        const nl = normalizeForComparison(l);
        const nr = normalizeForComparison(r);
        if (nl) {
          if (seenLeft.has(nl)) dupLeft = true;
          seenLeft.add(nl);
        }
        if (nr) {
          if (seenRight.has(nr)) dupRight = true;
          seenRight.add(nr);
        }
      });

      if (incompleteRows.length > 0) {
        errors.push(`Pasangan Menjodohkan baris ke-${incompleteRows.join(', ')} belum lengkap (kiri atau kanan kosong).`);
        recommendations.push('Lengkapi teks premis kiri dan pasangan kanan di semua baris.');
      }
      if (dupLeft) {
        warnings.push('Terdapat teks premis kiri yang kembar pada soal Menjodohkan.');
      }
      if (dupRight) {
        warnings.push('Terdapat teks pasangan kanan yang kembar, berpotensi membingungkan siswa saat mencocokkan.');
      }
    }
  } else if (q.type === 'ordering') {
    const steps = Array.isArray(q.options) ? q.options : [];
    if (steps.length < 2) {
      errors.push(`Soal Mengurutkan hanya memiliki ${steps.length} item (minimal 2 langkah).`);
      recommendations.push('Tambahkan minimal 3-5 langkah dalam urutan yang benar.');
    } else {
      const emptySteps = steps
        .map((s, idx) => (!cleanText(s) ? idx + 1 : -1))
        .filter((n) => n > 0);
      if (emptySteps.length > 0) {
        errors.push(`Langkah urutan nomor ${emptySteps.join(', ')} masih kosong.`);
        recommendations.push('Isi teks pada seluruh langkah urutan.');
      }
      const canonical = steps.map((_, idx) => idx);
      const curArr = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(Number) : [];
      const isCanonical =
        curArr.length === canonical.length && curArr.every((v, idx) => v === canonical[idx]);
      if (!isCanonical) {
        warnings.push('Kunci urutan kanonik belum tersinkronisasi dengan jumlah langkah.');
        suggestedCorrectAnswer = canonical;
        suggestedKeyLabel = `Urutan 1 → ${steps.length}`;
        recommendations.push('Klik Terapkan Saran Kunci untuk menyelaraskan kunci urutan.');
      }
    }
  } else if (q.type === 'cloze_select') {
    const blanks = q.clozeBlanks ?? [];
    const allowedParen = blanks.length > 0 ? new Set(blanks.map((b) => b.index)) : null;
    const placeholders = extractPlaceholders(
      `${q.stimulus ?? ''} ${q.prompt ?? ''}`,
      allowedParen
    );
    if (placeholders.length === 0) {
      errors.push('Pertanyaan tipe Rumpang belum memiliki penanda (1), (2) atau [[1]], [[2]], dst.');
      recommendations.push('Sisipkan penanda (1) atau [[1]] pada posisi kata rumpang di teks soal.');
    }
    if (blanks.length === 0) {
      errors.push('Daftar pilihan untuk kotak rumpang masih kosong.');
      recommendations.push('Tambahkan konfigurasi pilihan kata untuk setiap [[N]].');
    } else {
      const blankMap = new Map<number, ClozeBlank>(blanks.map((b) => [b.index, b]));
      const missingInConfig = placeholders.filter((num) => !blankMap.has(num));
      if (missingInConfig.length > 0) {
        errors.push(
          `Penanda rumpang ${missingInConfig.map((n) => `[[${n}]]`).join(', ')} belum memiliki daftar pilihan.`
        );
        recommendations.push('Lengkapi daftar pilihan untuk setiap penanda rumpang.');
      }

      let needsClozeKeyFix = false;
      const fixedBlanks = blanks.map((b) => {
        const emptyChoices = b.choices.filter((c) => !cleanText(c)).length;
        if (b.choices.length < 2) {
          errors.push(`Rumpang [[${b.index}]] hanya memiliki ${b.choices.length} pilihan (minimal 2).`);
        }
        if (emptyChoices > 0) {
          errors.push(`Rumpang [[${b.index}]] memiliki opsi pilihan yang kosong.`);
        }
        if (
          !Number.isInteger(b.correctIndex) ||
          b.correctIndex < 0 ||
          b.correctIndex >= b.choices.length
        ) {
          errors.push(`Kunci indeks pada rumpang [[${b.index}]] tidak valid.`);
          needsClozeKeyFix = true;
          return { ...b, correctIndex: 0 };
        }
        return b;
      });

      if (needsClozeKeyFix) {
        suggestedClozeBlanks = fixedBlanks;
        suggestedKeyLabel = fixedBlanks
          .map((b) => `[[${b.index}]] → ${b.choices[b.correctIndex] ?? '-'}`)
          .join(' · ');
        recommendations.push('Perbaiki indeks kunci rumpang yang di luar batas pilihan.');
      }
    }
  } else if (q.type === 'drag_drop_text') {
    const answers = q.dragDropItems?.answers ?? [];
    const distractors = q.dragDropItems?.distractors ?? [];
    const allowedParen = answers.length > 0 ? new Set(answers.map((a) => a.index)) : null;
    const placeholders = extractPlaceholders(
      `${q.stimulus ?? ''} ${q.prompt ?? ''}`,
      allowedParen
    );
    if (placeholders.length === 0) {
      errors.push('Teks soal Seret & Lepas belum memiliki penanda (1), (2) atau [[1]], [[2]], dst.');
      recommendations.push('Tambahkan penanda (1) atau [[1]] pada teks soal.');
    }
    if (answers.length === 0) {
      errors.push('Belum ada kata kunci jawaban yang diatur untuk kotak Seret & Lepas.');
      recommendations.push('Tambahkan kata kunci jawaban sesuai nomor rumpang.');
    } else {
      const answerMap = new Map(answers.map((a) => [a.index, a.text]));
      const missing = placeholders.filter((n) => !cleanText(answerMap.get(n)));
      if (missing.length > 0) {
        errors.push(
          `Rumpang ${missing.map((n) => `[[${n}]]`).join(', ')} belum memiliki kata kunci jawaban.`
        );
        recommendations.push('Isi kata kunci untuk seluruh rumpang.');
      }
      const answerSet = new Set(answers.map((a) => normalizeForComparison(a.text)).filter(Boolean));
      const overlappingDistractors = distractors.filter((d) =>
        answerSet.has(normalizeForComparison(d))
      );
      if (overlappingDistractors.length > 0) {
        warnings.push(
          `Kata pengecoh (${overlappingDistractors.join(', ')}) sama dengan kata kunci jawaban.`
        );
        recommendations.push('Ganti kata pengecoh agar berbeda dari kata kunci jawaban.');
      }
    }
  } else if (q.type === 'numerical') {
    const rawNum = q.numericalConfig?.answer ?? q.correctAnswer;
    const rawStr = String(rawNum ?? '').trim();
    const parsed = Number(rawStr.replace(',', '.'));
    if (!rawStr || !Number.isFinite(parsed)) {
      errors.push('Kunci jawaban Numerik masih kosong atau bukan angka yang valid.');
      recommendations.push('Masukkan nilai angka eksak pada kolom kunci jawaban numerik.');
    } else {
      if (q.numericalConfig?.answer === undefined || rawStr.includes(',')) {
        warnings.push('Format kunci numerik disarankan menggunakan titik desimal dan tersinkron ke konfigurasi numerik.');
        suggestedNumericalAnswer = parsed;
        suggestedKeyLabel = `${parsed}${q.numericalConfig?.unit ? ` ${q.numericalConfig.unit}` : ''}`;
      }
      const exactCalc = tryEvaluateSimpleArithmetic(promptText);
      if (exactCalc !== null && Math.abs(exactCalc - parsed) > (q.numericalConfig?.tolerance ?? 0) + 1e-6) {
        errors.push(
          `Hasil perhitungan soal adalah ${exactCalc}, sedangkan kunci numerik tersimpan adalah ${parsed}.`
        );
        suggestedNumericalAnswer = exactCalc;
        suggestedKeyLabel = `${exactCalc}${q.numericalConfig?.unit ? ` ${q.numericalConfig.unit}` : ''}`;
        recommendations.push(`Ubah kunci numerik menjadi ${exactCalc}.`);
      }
    }
  } else if (q.type === 'short_answer') {
    const keyText = cleanText(String(q.correctAnswer ?? ''));
    if (!keyText) {
      errors.push('Kunci jawaban Isian Singkat masih kosong.');
      recommendations.push('Isi kata atau frasa kunci jawaban singkat agar sistem dapat menilai otomatis.');
    } else {
      if (keyText.length > 80) {
        warnings.push(
          'Kunci Isian Singkat sangat panjang (> 80 karakter). Koreksi otomatis isian singkat mencocokkan teks eksak, sehingga berisiko menyalahkan jawaban siswa yang berbeda tanda baca/redaksi.'
        );
        recommendations.push(
          'Persingkat kunci jawaban menjadi 1-4 kata kunci, atau ubah tipe soal menjadi Esai/Uraian.'
        );
      }
      if (
        PASSAGE_REFERENCE_REGEX.test(promptText) &&
        stimulusText.length >= 60 &&
        !isNegationPrompt
      ) {
        const keyKws = extractKeywords(keyText);
        if (keyKws.size > 0) {
          let overlap = 0;
          keyKws.forEach((kw) => {
            if (stimulusKeywords.has(kw)) overlap += 1;
          });
          if (overlap === 0 && !stimulusText.toLowerCase().includes(keyText.toLowerCase())) {
            warnings.push(
              `Kunci Isian Singkat ("${keyText}") tidak ditemukan secara langsung di dalam teks bacaan/stimulus.`
            );
            recommendations.push('Pastikan kunci isian singkat sesuai ejaan/informasi pada wacana.');
          }
        }
      }
    }
  } else if (q.type === 'essay') {
    const keyText = cleanText(String(q.correctAnswer ?? ''));
    if (!keyText) {
      warnings.push('Pedoman / rubrik kunci jawaban Uraian masih kosong.');
      recommendations.push('Tambahkan poin-poin rubrik kunci jawaban untuk memudahkan penilaian manual.');
    }
  }

  const allIssues = [...errors, ...warnings];
  const status: AiAuditStatus =
    errors.length > 0 ? 'error' : warnings.length > 0 ? 'warning' : 'ok';

  const summary =
    status === 'ok'
      ? 'Pertanyaan, kelengkapan opsi, wacana, dan kunci jawaban sudah sesuai dan siap diujikan.'
      : errors.length > 0
        ? `Ditemukan ${errors.length} masalah kritis${warnings.length > 0 ? ` dan ${warnings.length} catatan` : ''} yang perlu segera diperbaiki.`
        : `Ditemukan ${warnings.length} catatan pemeriksaan yang disarankan untuk diverifikasi.`;

  return {
    questionId: q.id,
    questionNumber,
    status,
    summary,
    issues: allIssues,
    recommendation:
      status === 'ok'
        ? ''
        : recommendations.join(' ') || 'Tinjau ulang redaksi soal dan kunci jawaban pada nomor ini.',
    ...(suggestedCorrectAnswer !== undefined ? { suggestedCorrectAnswer } : {}),
    ...(suggestedClozeBlanks ? { suggestedClozeBlanks } : {}),
    ...(suggestedNumericalAnswer !== undefined ? { suggestedNumericalAnswer } : {}),
    ...(suggestedKeyLabel ? { suggestedKeyLabel } : {}),
  };
}

export function auditQuestionsClientSide(input: ClientAuditInput): AiQuestionAuditResult {
  const items = input.questions.map((q, idx) => auditSingleQuestion(q, idx + 1));
  const okCount = items.filter((it) => it.status === 'ok').length;
  const issueCount = items.length - okCount;

  return {
    items,
    modelUsed: 'Client-Side Auditor',
    auditedCount: items.length,
    okCount,
    issueCount,
  };
}
