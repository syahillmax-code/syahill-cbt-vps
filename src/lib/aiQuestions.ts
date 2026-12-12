import type {
  AiGenerateQuestionsInput,
  AuthSession,
  Question,
  SchoolSettings,
  Teacher,
} from '../types';
import {
  AI_ACCESS_DENIED_MESSAGE,
  canUseAiQuestionGenerator,
} from '../utils/accessControl';

export type GeneratedQuestionDraft = Omit<Question, 'id' | 'createdAt'>;

interface AiApiResponsePayload {
  questions?: GeneratedQuestionDraft[];
  items?: GeneratedQuestionDraft[];
  data?: GeneratedQuestionDraft[];
  error?: string;
  details?: string;
  model?: string;
}

export async function requestAiGeneratedQuestions(
  input: AiGenerateQuestionsInput,
  session?: AuthSession | null,
  settings?: SchoolSettings | null,
  teachers?: Teacher[] | null
): Promise<GeneratedQuestionDraft[]> {
  const isSuperAdmin = canUseAiQuestionGenerator(session, settings, teachers);
  if (!isSuperAdmin) {
    throw new Error(AI_ACCESS_DENIED_MESSAGE);
  }

  let res: Response;
  try {
    res = await fetch('/api/ai/generate-questions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        ...input,
        auth: {
          role: session?.role ?? 'student',
          accountType: session?.accountType,
          isSuperAdmin,
          isPremium:
            session?.isPremium ??
            session?.student?.isPremium ??
            (session?.role !== 'student' ? settings?.isPremium : false) ??
            false,
          subscriptionPlan:
            session?.subscriptionPlan ??
            session?.student?.subscriptionPlan ??
            (session?.role !== 'student' ? settings?.subscriptionPlan : 'free') ??
            'free',
        },
      }),
    });
  } catch (networkErr) {
    console.error('[AI Generator] Network error calling /api/ai/generate-questions:', networkErr);
    throw new Error(
      `Gagal terhubung ke server AI: ${
        networkErr instanceof Error ? networkErr.message : String(networkErr)
      }`
    );
  }

  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();

  let payload: AiApiResponsePayload | null = null;
  if (rawText.trim()) {
    try {
      payload = JSON.parse(rawText) as AiApiResponsePayload;
    } catch (parseErr) {
      console.error('[AI Generator] Failed to parse server response as JSON:', {
        status: res.status,
        statusText: res.statusText,
        contentType,
        rawSnippet: rawText.slice(0, 500),
        parseErr,
      });

      const snippet = rawText
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220);

      if (!res.ok) {
        throw new Error(
          `Server AI mengembalikan error HTTP ${res.status} (${res.statusText || 'Error'}): ${
            snippet || 'Respons bukan JSON.'
          }`
        );
      }

      throw new Error(
        `Respons dari endpoint /api/ai/generate-questions bukan JSON valid (HTTP ${res.status}, Content-Type: ${
          contentType || 'tidak diketahui'
        }). Pastikan server backend aktif dan tidak mengembalikan halaman HTML.`
      );
    }
  }

  if (!res.ok) {
    const baseMsg =
      payload?.error || `Permintaan Generator Soal AI gagal (HTTP ${res.status} ${res.statusText}).`;
    const detailMsg =
      payload?.details && !baseMsg.includes(payload.details)
        ? `\nDetail: ${payload.details}`
        : '';
    console.error('[AI Generator] API returned non-200 error:', {
      status: res.status,
      model: payload?.model,
      error: payload?.error,
      details: payload?.details,
    });
    throw new Error(`${baseMsg}${detailMsg}`);
  }

  if (!payload || typeof payload !== 'object') {
    console.error('[AI Generator] Empty response body on HTTP 200.');
    throw new Error(
      `Server AI mengembalikan respons kosong (HTTP ${res.status}) tanpa data JSON.`
    );
  }

  if (payload.error) {
    console.error('[AI Generator] API payload contains error field:', payload);
    throw new Error(payload.error);
  }

  const candidateList = Array.isArray(payload.questions)
    ? payload.questions
    : Array.isArray(payload.items)
      ? payload.items
      : Array.isArray(payload.data)
        ? payload.data
        : null;

  if (candidateList === null) {
    console.error('[AI Generator] Missing questions array in payload:', payload);
    throw new Error(
      'Format respons server AI tidak memuat array soal (properti "questions" tidak ditemukan).'
    );
  }

  if (candidateList.length === 0) {
    console.error('[AI Generator] Server returned empty questions array (0 items):', payload);
    throw new Error(
      `Model AI (${payload.model || 'Gemini'}) mengembalikan array soal kosong (0 butir). Coba periksa kembali parameter atau coba ulang.`
    );
  }

  return candidateList;
}
