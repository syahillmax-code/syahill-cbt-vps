import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://bpyxuzuiasugnkixmcfb.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_JzzZxh7uGagl8OjLg8gyIg_JuAt56eV';

function stripSurroundingQuotes(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  while (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

export function resolveValidSupabaseUrl(raw: unknown): string {
  let candidate = stripSurroundingQuotes(raw);
  if (!candidate) return DEFAULT_SUPABASE_URL;

  const lower = candidate.toLowerCase();
  if (
    lower === 'undefined' ||
    lower === 'null' ||
    lower.includes('my_supabase') ||
    lower.includes('your_supabase') ||
    lower.startsWith('sb_') ||
    lower.startsWith('eyj')
  ) {
    return DEFAULT_SUPABASE_URL;
  }

  if (
    !/^https?:\/\//i.test(candidate) &&
    /^[a-z0-9.-]+\.supabase\.(co|in|net)(\/.*)?$/i.test(candidate)
  ) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      Boolean(parsed.hostname) &&
      parsed.hostname.includes('.')
    ) {
      return parsed.origin;
    }
  } catch {
    // Fall back to verified default Supabase URL
  }

  return DEFAULT_SUPABASE_URL;
}

export function resolveValidSupabaseKey(raw: unknown): string {
  const candidate = stripSurroundingQuotes(raw);
  if (!candidate) return DEFAULT_SUPABASE_ANON_KEY;

  const lower = candidate.toLowerCase();
  if (
    lower === 'undefined' ||
    lower === 'null' ||
    lower.includes('my_supabase') ||
    lower.includes('your_supabase') ||
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    candidate.length < 20
  ) {
    return DEFAULT_SUPABASE_ANON_KEY;
  }

  return candidate;
}

const rawSupabaseUrl: unknown =
  typeof import.meta !== 'undefined' ? import.meta.env?.VITE_SUPABASE_URL : undefined;

const rawSupabaseAnonKey: unknown =
  typeof import.meta !== 'undefined' ? import.meta.env?.VITE_SUPABASE_ANON_KEY : undefined;

export const SUPABASE_URL: string = resolveValidSupabaseUrl(rawSupabaseUrl);

export const SUPABASE_ANON_KEY: string = resolveValidSupabaseKey(rawSupabaseAnonKey);

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});
