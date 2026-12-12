import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

const DEFAULT_SUPABASE_URL = 'https://bpyxuzuiasugnkixmcfb.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_JzzZxh7uGagl8OjLg8gyIg_JuAt56eV';

function stripQuotes(raw?: string): string {
  if (!raw) return '';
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

function sanitizeBuildSupabaseUrl(raw?: string): string {
  let candidate = stripQuotes(raw);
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
    // Fallback to verified Supabase URL
  }
  return DEFAULT_SUPABASE_URL;
}

function sanitizeBuildSupabaseKey(raw?: string): string {
  const candidate = stripQuotes(raw);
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

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const resolvedSupabaseUrl = sanitizeBuildSupabaseUrl(
    env.VITE_SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL
  );
  const resolvedSupabaseAnonKey = sanitizeBuildSupabaseKey(
    env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  return {
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(resolvedSupabaseUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(resolvedSupabaseAnonKey),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const mediapipeWasmSrc = path.resolve(
            __dirname,
            'node_modules/@mediapipe/tasks-vision/wasm'
          );
          const mediapipeWasmDist = path.resolve(distDir, 'mediapipe-wasm');
          if (fs.existsSync(distDir) && fs.existsSync(mediapipeWasmSrc)) {
            fs.cpSync(mediapipeWasmSrc, mediapipeWasmDist, {
              recursive: true,
              force: true,
            });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
