import React from 'react';
import {
  Award,
  Building2,
  Camera,
  CheckCircle2,
  Cloud,
  Database,
  FileCheck2,
  GraduationCap,
  Layers,
  ShieldCheck,
  Sparkles,
  SplitSquareVertical,
  UserCheck,
} from 'lucide-react';
import type { SchoolSettings } from '../types';
import { SchoolLogo } from './SchoolLogo';

interface AboutAppViewProps {
  settings: SchoolSettings;
  cloudConnected?: boolean;
}

interface CoreFeatureItem {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
  iconGradient: string;
  badgeStyle: string;
}

const CORE_FEATURES: CoreFeatureItem[] = [
  {
    id: 'tka_split',
    title: 'Mode Standar & Split-Screen TKA',
    subtitle: 'Standar Asesmen Nasional & AKM',
    description:
      'Mendukung soal AKM/TKA dengan wacana stimulus berdampingan di layar kiri dan butir soal interaktif di layar kanan agar siswa nyaman membaca teks panjang.',
    badge: 'Dual Layout Mode',
    icon: SplitSquareVertical,
    iconGradient: 'from-indigo-600 to-sky-500 shadow-indigo-500/20',
    badgeStyle: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    id: 'ai_proctoring',
    title: 'Proctoring AI & Anti-Curang Real-Time',
    subtitle: 'Pengawasan Kamera & Proteksi Ujian',
    description:
      'Deteksi orientasi wajah, pindah tab, fullscreen lock, alarm suara otomatis, pesan siaran pengawas ke Top Bar ujian, dan log pelanggaran otomatis.',
    badge: 'AI Vision Guard',
    icon: Camera,
    iconGradient: 'from-rose-600 to-pink-500 shadow-rose-500/20',
    badgeStyle: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  {
    id: 'ai_auditor_generator',
    title: 'AI Korektor & Generator Soal AI',
    subtitle: 'Asisten Kualitas & Penyusunan Soal',
    description:
      'Audit kualitas soal/kunci jawaban otomatis saat simulasi ujian serta pembuatan draf soal HOTS/TKA berbantuan AI sesuai kisi-kisi kurikulum.',
    badge: 'Smart Assessment',
    icon: Sparkles,
    iconGradient: 'from-violet-600 to-purple-500 shadow-violet-500/20',
    badgeStyle: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  {
    id: 'question_bank',
    title: 'Bank Soal Terpusat & Multi-Tipe Soal',
    subtitle: '6 Tipe Soal, LaTeX & Arab RTL',
    description:
      'Mendukung PG, PG Kompleks, Benar/Salah, Menjodohkan, Isian Singkat, Esai, serta penulisan rumus matematika LaTeX dan teks Arab harakat RTL.',
    badge: 'Multi-Format Ready',
    icon: Database,
    iconGradient: 'from-emerald-600 to-teal-500 shadow-emerald-500/20',
    badgeStyle: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    id: 'exam_admin',
    title: 'Administrasi Ujian Terpadu',
    subtitle: 'Dokumen & Kelengkapan Ruang Ujian',
    description:
      'Cetak otomatis Berita Acara Pelaksanaan, Daftar Hadir Peserta, Kartu Peserta ber-QR Token, Pakta Integritas, dan Denah Duduk Ruang Ujian.',
    badge: 'Siap Cetak A4/F4',
    icon: FileCheck2,
    iconGradient: 'from-amber-500 to-orange-500 shadow-amber-500/20',
    badgeStyle: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    id: 'cloud_sync',
    title: 'Sinkronisasi Cloud & Mode Offline-Ready',
    subtitle: 'Autosave Jawaban & Skoring Instan',
    description:
      'Autosave jawaban siswa secara real-time dengan cadangan lokal anti-hilang serta rekap nilai instan skala 0–100 dan analisis butir soal.',
    badge: 'Real-Time Cloud',
    icon: Cloud,
    iconGradient: 'from-sky-600 to-cyan-500 shadow-sky-500/20',
    badgeStyle: 'bg-sky-50 text-sky-700 border-sky-200',
  },
];

export const AboutAppView: React.FC<AboutAppViewProps> = ({
  settings,
  cloudConnected = true,
}) => {
  const schoolName =
    settings.schoolName?.trim() || "SMP 'Aisyiyah Boarding School Malang";

  return (
    <div className="space-y-6 pb-8">
      {/* 1. HERO HEADER KARTU UTAMA */}
      <section className="cbt-surface rounded-3xl overflow-hidden border border-pink-100/80 shadow-lg">
        <div className="relative bg-gradient-to-r from-[#1E1B4B] via-[#312E81] to-[#0284C7] px-6 sm:px-8 py-7 sm:py-9 text-white overflow-hidden">
          {/* Dekorasi Cahaya Halus */}
          <div className="pointer-events-none absolute -top-20 -right-16 w-72 h-72 rounded-full bg-pink-500/20 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 w-80 h-80 rounded-full bg-sky-400/20 blur-2xl" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-white/95 p-2 shadow-xl shadow-slate-950/25 ring-4 ring-white/20 flex items-center justify-center shrink-0">
                <SchoolLogo
                  src={settings.schoolLogoUrl}
                  alt="Logo Syahill CBT"
                  className="w-full h-full rounded-2xl"
                  iconClassName="w-10 h-10 text-indigo-700"
                  paddingClassName="p-1"
                />
              </div>

              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-300/40 text-emerald-100 text-[11px] font-bold tracking-wide">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>
                      v2.6.0 · {cloudConnected ? 'Cloud Sync Aktif' : 'Local-First Mode'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 border border-white/20 text-sky-100 text-[11px] font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5 text-sky-300" />
                    <span>ABSM Exam Protector</span>
                  </span>
                </div>

                <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight font-display leading-tight">
                  Syahill CBT — Platform Ujian Digital Terpadu
                </h1>

                <p className="text-xs sm:text-sm text-sky-100/95 font-medium flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    <GraduationCap className="w-4 h-4 text-pink-300 shrink-0" />
                    <span>{schoolName}</span>
                  </span>
                  <span className="text-white/40">•</span>
                  <span>
                    Tahun Ajaran {settings.academicYear} ({settings.semester})
                  </span>
                </p>
              </div>
            </div>

            {/* Ringkasan Status Sistem */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-2.5 shrink-0 lg:min-w-[230px]">
              <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-sky-200 font-bold">
                  Standar Evaluasi
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                  CBT Nasional &amp; AKM / TKA
                </div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-pink-200 font-bold">
                  Keamanan Ujian
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                  AI Camera &amp; Token QR
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sub-bar Highlight */}
        <div className="bg-white px-6 sm:px-8 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Multi-Perangkat (Desktop, Tablet, Smartphone &amp; Exambro)</span>
            </span>
            <span className="hidden md:inline text-slate-300">|</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
              <span>Sinkronisasi Nilai &amp; Pembahasan Real-Time</span>
            </span>
          </div>
          <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-3 py-1 rounded-full">
            Official School Assessment System
          </span>
        </div>
      </section>

      {/* 2. KARTU PROFIL PENGEMBANG & SEKOLAH */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Kartu Profil Pengembang */}
        <article className="cbt-surface rounded-3xl p-6 bg-white border border-slate-200/80 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-500 text-white flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
                  <UserCheck className="w-7 h-7" />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold uppercase tracking-wider">
                    Profil Pengembang Sistem
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 font-display mt-1">
                    Sahil Muhammad Anshori, S.Pd., Gr.
                  </h2>
                  <p className="text-xs font-semibold text-pink-600">
                    Super Admin &amp; Developer — Syahill CBT
                  </p>
                </div>
              </div>
              <Award className="w-6 h-6 text-amber-500 shrink-0 hidden sm:block" />
            </div>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Merancang dan mengembangkan ekosistem <strong>Syahill CBT</strong> secara khusus
              untuk menjawab kebutuhan asesmen digital modern di lingkungan sekolah berasrama yang
              mengedepankan kemudahan guru dalam menyusun soal, kenyamanan siswa saat mengerjakan
              ujian, serta akurasi pengawasan berbasis kecerdasan buatan.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-2xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Peran Utama
              </div>
              <div className="font-bold text-slate-800 mt-0.5">
                System Architect &amp; Super Admin
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Fokus Inovasi
              </div>
              <div className="font-bold text-slate-800 mt-0.5">
                EdTech, AI Assessment &amp; Integrity
              </div>
            </div>
          </div>
        </article>

        {/* Kartu Profil Institusi Pendidikan */}
        <article className="cbt-surface rounded-3xl p-6 bg-white border border-slate-200/80 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-600 via-cyan-600 to-emerald-500 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
                  <Building2 className="w-7 h-7" />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-extrabold uppercase tracking-wider">
                    Institusi Pendidikan
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 font-display mt-1">
                    SMP &apos;Aisyiyah Boarding School Malang
                  </h2>
                  <p className="text-xs font-semibold text-emerald-700">
                    Lembaga Pendidikan Islam Modern Berkemajuan
                  </p>
                </div>
              </div>
              <GraduationCap className="w-6 h-6 text-sky-600 shrink-0 hidden sm:block" />
            </div>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Mengintegrasikan teknologi <strong>Computer-Based Test (CBT)</strong> yang jujur,
              interaktif, dan berstandar asesmen nasional guna membentuk budaya akademik santriwati
              yang berintegritas tinggi, melek literasi-numerasi, serta siap menghadapi tantangan
              pendidikan masa depan.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-2xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Cakupan Evaluasi
              </div>
              <div className="font-bold text-slate-800 mt-0.5">
                UH, ASAS, PAS, UAS, ASAT &amp; Remedial
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Nilai Utama
              </div>
              <div className="font-bold text-slate-800 mt-0.5">
                Jujur, Interaktif &amp; Akuntabel
              </div>
            </div>
          </div>
        </article>
      </section>

      {/* 3. GRID FITUR UNGGULAN SISTEM (6 KARTU FITUR UTAMA) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 px-1">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600">
              Kapabilitas Platform
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 font-display">
              6 Fitur Unggulan Sistem Syahill CBT
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            Dirancang menyeluruh dari penyusunan soal hingga pelaporan nilai akhir
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {CORE_FEATURES.map((feat) => {
            const Icon = feat.icon;
            return (
              <article
                key={feat.id}
                className="cbt-surface rounded-2xl p-5 bg-white border border-slate-200/80 hover:border-indigo-300/80 transition-all flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${feat.iconGradient} text-white flex items-center justify-center shadow-md shrink-0`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${feat.badgeStyle}`}
                    >
                      {feat.badge}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 font-display">
                      {feat.title}
                    </h3>
                    <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                      {feat.subtitle}
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">{feat.description}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-700">Status Modul</span>
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Aktif &amp; Terintegrasi</span>
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 4. FOOTER HAK CIPTA */}
      <section className="cbt-surface rounded-2xl px-6 py-4 bg-white border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-2 font-semibold text-slate-700">
          <Layers className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>© 2026 Syahill CBT — SMP &apos;Aisyiyah Boarding School Malang</span>
        </div>
        <div className="text-[11px] text-slate-500">
          Dikembangkan oleh{' '}
          <strong className="text-slate-800">Sahil Muhammad Anshori, S.Pd., Gr.</strong> · Hak
          Cipta Dilindungi
        </div>
      </section>
    </div>
  );
};
