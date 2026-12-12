import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  Cloud,
  GraduationCap,
  Lock,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { api } from '../api/client';
import { syncAbsmExamProtectorFromSupabase } from '../lib/supabaseDb';
import type { AuthSession, UserRole } from '../types';
import { syncExamModeToAndroidBridge } from '../utils/examProtector';
import { SchoolLogo } from './SchoolLogo';

interface LoginScreenProps {
  schoolName: string;
  appName?: string;
  schoolLogoUrl?: string;
  onAuthenticate?: (role: UserRole, username: string, password: string) => Promise<AuthSession>;
  onSuccess: (session: AuthSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  schoolName,
  appName = 'Syahill CBT',
  schoolLogoUrl,
  onAuthenticate,
  onSuccess,
}) => {
  const [role, setRole] = useState<UserRole>('admin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Sinkronkan mode non-ujian (false) & tarik konfigurasi ABSM Exam Protector terbaru dari Supabase saat halaman Login tampil
  useEffect(() => {
    syncExamModeToAndroidBridge(false);
    void syncAbsmExamProtectorFromSupabase();
  }, []);

  const handleRoleSwitch = (nextRole: UserRole) => {
    setRole(nextRole);
    setError('');
    setUsername('');
    setPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = onAuthenticate
        ? await onAuthenticate(role, username, password)
        : await api.login(role, username, password);
      onSuccess(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-transparent relative z-10 flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Brand & Feature Overview */}
        <div className="lg:col-span-6 rounded-3xl bg-gradient-to-br from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white p-8 md:p-10 flex flex-col justify-between shadow-xl shadow-pink-900/15">
          <div>
            <div className="flex items-center gap-4 mb-7">
              <SchoolLogo
                src={schoolLogoUrl}
                alt={appName}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl shadow-lg"
                iconClassName="w-10 h-10 text-white"
                paddingClassName="p-1.5"
              />
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight font-display">{appName}</h1>
                <p className="text-sm text-pink-50 font-medium leading-snug mt-0.5">{schoolName}</p>
              </div>
            </div>

            <h2 className="text-2xl md:text-3xl font-bold leading-tight mb-4 text-balance font-display">
              Platform Ujian Digital &amp; Pengawasan Cerdas
            </h2>
            <p className="text-sm text-white/90 leading-relaxed mb-8">
              Sistem asesmen berbasis komputer terintegrasi dengan impor soal Excel, format Aiken &amp; GIFT, editor rumus matematika LaTeX, teks Arab RTL, serta pengacakan anti-contek.
            </p>

            <div className="space-y-4">
              <div className="flex items-start gap-3.5 bg-white/12 rounded-2xl p-4 border border-white/20">
                <Cloud className="w-5 h-5 text-sky-100 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold">Bank Soal &amp; Impor Multi-Format</h3>
                  <p className="text-xs text-white/85 mt-0.5">
                    Impor massal dari Excel (.xlsx/.csv), Moodle Aiken, GIFT, maupun salin tempel teks soal secara instan.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 bg-white/12 rounded-2xl p-4 border border-white/20">
                <ShieldCheck className="w-5 h-5 text-pink-100 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold">Anti-Contek &amp; Pengawas Otomatis</h3>
                  <p className="text-xs text-white/85 mt-0.5">
                    Acak urutan soal dan opsi jawaban A–D, deteksi perpindahan tab browser, serta timer otomatis.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 bg-white/12 rounded-2xl p-4 border border-white/20">
                <BookOpenCheck className="w-5 h-5 text-sky-100 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold">Dukungan Rumus LaTeX &amp; Bahasa Arab</h3>
                  <p className="text-xs text-white/85 mt-0.5">
                    Tulis pecahan, integral, matriks, hingga aksara Arab RTL dengan pratinjau langsung.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-8 mt-8 border-t border-white/20 flex items-center justify-between gap-2 text-xs text-white/85">
            <span>Developed By Sahil Muhammad Anshori, S.Pd., Gr.</span>
            <span className="shrink-0">Sinkronisasi Real-Time</span>
          </div>
        </div>

        {/* Right Login Form */}
        <div className="lg:col-span-6 cbt-surface rounded-3xl p-8 md:p-10 flex flex-col justify-between gap-6">
          {/* Top School Badge & Minimalist Illustration Header */}
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-pink-50/90 via-white to-sky-50/90 border border-pink-200/70 px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative w-11 h-11 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm shadow-pink-500/20 shrink-0">
                <GraduationCap className="w-5 h-5" />
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white text-pink-500 border border-pink-200 flex items-center justify-center shadow-xs">
                  <Sparkles className="w-2.5 h-2.5" />
                </span>
              </div>
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/90 border border-sky-200/80 text-[11px] font-bold text-slate-700 shadow-2xs truncate max-w-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] shrink-0" />
                  <span className="truncate">
                    {schoolName || "SMP 'Aisyiyah Boarding School Malang"}
                  </span>
                </span>
                <div className="text-[11px] text-slate-500 mt-1 truncate">
                  Portal Ujian &amp; Asesmen Terpadu
                </div>
              </div>
            </div>

            {/* Minimalist pink-sky decorative motif */}
            <svg
              aria-hidden="true"
              viewBox="0 0 56 44"
              className="w-14 h-11 shrink-0 hidden sm:block"
              fill="none"
            >
              <rect
                x="6"
                y="8"
                width="24"
                height="28"
                rx="6"
                className="fill-pink-100 stroke-pink-300"
                strokeWidth="1.5"
              />
              <rect
                x="26"
                y="4"
                width="24"
                height="28"
                rx="6"
                className="fill-sky-100 stroke-sky-300"
                strokeWidth="1.5"
              />
              <path
                d="M32 14h12M32 19h9M32 24h6"
                className="stroke-sky-600"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M12 18h10M12 23h7"
                className="stroke-pink-500"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <circle cx="48" cy="36" r="3" className="fill-pink-400/70" />
              <circle cx="8" cy="6" r="2.5" className="fill-sky-400/70" />
            </svg>
          </div>

          <div className="flex-1 flex flex-col justify-center">
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-slate-900 font-display">Masuk ke Portal</h2>
              <p className="text-sm text-slate-500 mt-1">
                Pilih peran Anda untuk mengakses dashboard admin atau ruang ujian siswa.
              </p>
            </div>

          {/* Role Switcher */}
          <div className="grid grid-cols-2 gap-2 p-1.5 cbt-inset rounded-2xl mb-6">
            <button
              type="button"
              onClick={() => handleRoleSwitch('admin')}
              className={`py-2.5 px-4 rounded-xl text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                role === 'admin'
                  ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white shadow-md shadow-pink-500/25'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Admin / Guru
            </button>
            <button
              type="button"
              onClick={() => handleRoleSwitch('student')}
              className={`py-2.5 px-4 rounded-xl text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                role === 'student'
                  ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white shadow-md shadow-pink-500/25'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Portal Siswa
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {role === 'admin' ? 'Username / Email Admin atau Guru' : 'Username atau NISN Siswa'}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-pink-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  placeholder={
                    role === 'admin'
                      ? 'Masukkan username atau email'
                      : 'Masukkan username atau NISN siswa'
                  }
                  className="w-full pl-10 pr-4 py-3 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/45"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Kata Sandi
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-sky-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Masukkan kata sandi"
                  className="w-full pl-10 pr-4 py-3 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400/45"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-sm font-semibold shadow-lg shadow-pink-500/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
            >
              <span>{loading ? 'Memverifikasi...' : 'Masuk Sekarang'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
          </div>

          <div className="pt-4 border-t border-pink-100/80 text-xs text-slate-500 flex items-center justify-between gap-2">
            <span>Akses aman sesuai peran akun Anda</span>
            <button
              type="button"
              onClick={() => handleRoleSwitch(role === 'admin' ? 'student' : 'admin')}
              className="text-pink-600 hover:text-sky-600 hover:underline font-medium cursor-pointer shrink-0"
            >
              Ganti ke {role === 'admin' ? 'Portal Siswa' : 'Admin / Guru'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
