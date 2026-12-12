import type { Question } from '../types';
import { normalizeSubjectKey } from './examCategories';

export const DEFAULT_QUESTION_CATEGORY = 'Umum / Belum Dikategorikan';

export const PRESET_QUESTION_CATEGORIES: readonly string[] = [
  'ASAS Kelas 7',
  'ASAS Kelas 8',
  'ASAS Kelas 9',
  'Ulangan Harian',
] as const;

export const LOCAL_QUESTION_CATEGORIES_KEY = 'syahill_question_categories_v1';

export type QuestionCategoriesBySubject = Record<string, string[]>;

export function cleanQuestionCategoryName(raw?: string | null): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeQuestionCategoryKey(raw?: string | null): string {
  return cleanQuestionCategoryName(raw).toLowerCase();
}

export function isDefaultQuestionCategory(raw?: string | null): boolean {
  const key = normalizeQuestionCategoryKey(raw);
  return (
    !key ||
    key === 'umum' ||
    key === 'belum dikategorikan' ||
    key === normalizeQuestionCategoryKey(DEFAULT_QUESTION_CATEGORY)
  );
}

/**
 * Mengembalikan nama kategori tampilan untuk sebuah soal.
 * Soal lama yang belum memiliki kategori otomatis masuk ke "Umum / Belum Dikategorikan".
 */
export function resolveQuestionCategory(q?: Pick<Question, 'category'> | null): string {
  const cleaned = cleanQuestionCategoryName(q?.category);
  if (!cleaned || isDefaultQuestionCategory(cleaned)) {
    return DEFAULT_QUESTION_CATEGORY;
  }
  return cleaned;
}

export function collectUniqueQuestionCategories(
  sources: Array<string | null | undefined>,
  options?: { includeDefault?: boolean; includePresets?: boolean }
): string[] {
  const includeDefault = options?.includeDefault !== false;
  const includePresets = options?.includePresets !== false;
  const byKey = new Map<string, string>();

  const register = (raw?: string | null) => {
    const cleaned = cleanQuestionCategoryName(raw);
    if (!cleaned || isDefaultQuestionCategory(cleaned)) return;
    const key = normalizeQuestionCategoryKey(cleaned);
    if (!byKey.has(key)) {
      byKey.set(key, cleaned);
    }
  };

  if (includePresets) {
    for (const preset of PRESET_QUESTION_CATEGORIES) {
      register(preset);
    }
  }
  for (const item of sources) {
    register(item);
  }

  const presetKeyOrder = new Map(
    PRESET_QUESTION_CATEGORIES.map((name, idx) => [normalizeQuestionCategoryKey(name), idx])
  );

  const nonDefault = Array.from(byKey.values()).sort((a, b) => {
    const ka = normalizeQuestionCategoryKey(a);
    const kb = normalizeQuestionCategoryKey(b);
    const pa = presetKeyOrder.has(ka) ? presetKeyOrder.get(ka)! : Number.MAX_SAFE_INTEGER;
    const pb = presetKeyOrder.has(kb) ? presetKeyOrder.get(kb)! : Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b, 'id-ID', { sensitivity: 'base', numeric: true });
  });

  return includeDefault ? [DEFAULT_QUESTION_CATEGORY, ...nonDefault] : nonDefault;
}

export function sanitizeQuestionCategoriesMap(raw: unknown): QuestionCategoriesBySubject {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: QuestionCategoriesBySubject = {};
  for (const [rawSubjKey, rawList] of Object.entries(raw as Record<string, unknown>)) {
    const subjKey = normalizeSubjectKey(rawSubjKey);
    if (!subjKey || !Array.isArray(rawList)) continue;
    const cleanedList = collectUniqueQuestionCategories(
      rawList.filter((item): item is string => typeof item === 'string'),
      { includeDefault: false, includePresets: false }
    );
    if (cleanedList.length > 0) {
      result[subjKey] = cleanedList;
    }
  }
  return result;
}

export function readLocalQuestionCategoriesMap(): QuestionCategoriesBySubject {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_QUESTION_CATEGORIES_KEY);
    if (!raw) return {};
    return sanitizeQuestionCategoriesMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveLocalQuestionCategoriesMap(map: QuestionCategoriesBySubject): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = sanitizeQuestionCategoriesMap(map);
    window.localStorage.setItem(LOCAL_QUESTION_CATEGORIES_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeQuestionCategoriesMaps(
  ...maps: Array<QuestionCategoriesBySubject | null | undefined>
): QuestionCategoriesBySubject {
  const merged: QuestionCategoriesBySubject = {};
  for (const map of maps) {
    if (!map) continue;
    for (const [rawKey, list] of Object.entries(map)) {
      const key = normalizeSubjectKey(rawKey);
      if (!key || !Array.isArray(list)) continue;
      merged[key] = collectUniqueQuestionCategories([...(merged[key] ?? []), ...list], {
        includeDefault: false,
        includePresets: false,
      });
    }
  }
  return merged;
}

export function addCategoryToSubjectMap(
  currentMap: QuestionCategoriesBySubject | undefined,
  subject: string,
  categoryName: string
): QuestionCategoriesBySubject {
  const subjKey = normalizeSubjectKey(subject || 'Umum');
  const cleanedCat = cleanQuestionCategoryName(categoryName);
  const base = sanitizeQuestionCategoriesMap(currentMap ?? {});
  if (!subjKey || !cleanedCat || isDefaultQuestionCategory(cleanedCat)) {
    return base;
  }
  const existing = base[subjKey] ?? [];
  return {
    ...base,
    [subjKey]: collectUniqueQuestionCategories([...existing, cleanedCat], {
      includeDefault: false,
      includePresets: false,
    }),
  };
}

export function getCategoriesForSubject(
  subject: string,
  questions: Question[],
  customMap?: QuestionCategoriesBySubject
): string[] {
  const subjKey = normalizeSubjectKey(subject || 'Umum');
  const savedCustom = customMap?.[subjKey] ?? [];
  const fromQuestions = questions
    .filter((q) => normalizeSubjectKey(q.subject) === subjKey)
    .map((q) => resolveQuestionCategory(q));

  return collectUniqueQuestionCategories([...savedCustom, ...fromQuestions], {
    includeDefault: true,
    includePresets: true,
  });
}
