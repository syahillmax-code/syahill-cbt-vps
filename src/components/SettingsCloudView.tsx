import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Crown,
  Download,
  RotateCcw,
  Save,
  Upload,
} from 'lucide-react';
import type { CbtDatabase, SchoolSettings } from '../types';
import { formatIndonesianDateTime } from '../utils/mathAndText';
import {
  DEFAULT_ADMIN_SIGNER_SIGNATURE_URL,
  readLocalSharedExamAdminConfig,
  saveLocalSharedExamAdminConfig,
} from '../utils/examAdminPrint';

interface SettingsCloudViewProps {
  db: CbtDatabase;
  onUpdateSettings: (patch: Partial<SchoolSettings>) => Promise<void>;
  onRestoreCloudSnapshot: (database: CbtDatabase) => Promise<void>;
  onResetDemoData: () => Promise<void>;
}

export const SettingsCloudView: React.FC<SettingsCloudViewProps> = ({
  db,
  onUpdateSettings,
  onRestoreCloudSnapshot,
  onResetDemoData,
}) => {
  const [form, setForm] = useState<SchoolSettings>(db.settings);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const restoreRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setForm(db.settings);
  }, [db.settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateSettings(form);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const handleDownloadSnapshot = () => {
    const localAdmin = readLocalSharedExamAdminConfig();
    const resolvedSignature =
      db.settings.examAdminSignerSignatureUrl !== undefined
        ? db.settings.examAdminSignerSignatureUrl
        : localAdmin.signerSignatureUrl !== undefined
          ? localAdmin.signerSignatureUrl
          : DEFAULT_ADMIN_SIGNER_SIGNATURE_URL;
    const enrichedSnapshot: CbtDatabase = {
      ...db,
      settings: {
        ...db.settings,
        examAdminTitle:
          db.settings.examAdminTitle ??
          localAdmin.examTitle ??
          'Asesmen Sumatif Akhir Semester (ASAS)',
        examAdminAcademicYear:
          db.settings.examAdminAcademicYear ??
          localAdmin.academicYearLabel ??
          `TA ${db.settings.academicYear || '2026/2027'} · Sem. ${db.settings.semester || 'Ganjil'}`,
        examAdminSignerTitle:
          db.settings.examAdminSignerTitle ?? localAdmin.signerTitle ?? 'Kepala Sekolah',
        examAdminSignerName:
          db.settings.examAdminSignerName ??
          localAdmin.signerName ??
          'Heny Tri Hastutik, S.Pd., Gr.',
        examAdminSignerNip:
          db.settings.examAdminSignerNip ?? localAdmin.signerNip ?? db.settings.adminNip ?? '',
        examAdminSignerSignatureUrl: resolvedSignature,
        examAdminPrintCity: db.settings.examAdminPrintCity ?? localAdmin.printCity ?? 'Malang',
      },
    };
    const blob = new Blob([JSON.stringify(enrichedSnapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Syahill_CBT_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as CbtDatabase;
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Struktur file backup JSON tidak valid.');
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        const s = parsed.settings;
        const adminPatch = {
          ...(typeof s.examAdminTitle === 'string' ? { examTitle: s.examAdminTitle } : {}),
          ...(typeof s.examAdminAcademicYear === 'string'
            ? { academicYearLabel: s.examAdminAcademicYear }
            : {}),
          ...(typeof s.examAdminSignerTitle === 'string'
            ? { signerTitle: s.examAdminSignerTitle }
            : {}),
          ...(typeof s.examAdminSignerName === 'string'
            ? { signerName: s.examAdminSignerName }
            : {}),
          ...(typeof s.examAdminSignerNip === 'string' ? { signerNip: s.examAdminSignerNip } : {}),
          ...(typeof s.examAdminSignerSignatureUrl === 'string'
            ? { signerSignatureUrl: s.examAdminSignerSignatureUrl }
            : {}),
          ...(typeof s.examAdminPrintCity === 'string' ? { printCity: s.examAdminPrintCity } : {}),
        };
        if (Object.keys(adminPatch).length > 0) {
          saveLocalSharedExamAdminConfig(adminPatch);
        }
      }
      await onRestoreCloudSnapshot(parsed);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File backup JSON tidak valid.');
    } finally {
      if (restoreRef.current) restoreRef.current.value = '';
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* School & Admin Form */}
      <form
        onSubmit={handleSave}
        className="lg:col-span-7 cbt-surface rounded-2xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 font-display">
              Pengaturan Sekolah &amp; Sistem CBT
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Konfigurasi identitas instansi, tahun ajaran, dan kredensial administrator.
            </p>
          </div>
          {saved && (
            <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
              <Check className="w-4 h-4" /> Tersimpan
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Nama Sekolah / Instansi
            </label>
            <input
              value={form.schoolName}
              onChange={(e) => setForm({ ...form, schoolName: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Tahun Ajaran
            </label>
            <input
              value={form.academicYear}
              onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Semester</label>
            <select
              value={form.semester}
              onChange={(e) =>
                setForm({ ...form, semester: e.target.value as 'Ganjil' | 'Genap' })
              }
              className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
            >
              <option value="Ganjil">Ganjil</option>
              <option value="Genap">Genap</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              KKM Default
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={form.defaultKkm}
              onChange={(e) => setForm({ ...form, defaultKkm: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200/70 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Nama Administrator
            </label>
            <input
              value={form.adminName}
              onChange={(e) => setForm({ ...form, adminName: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Username Admin
            </label>
            <input
              value={form.adminUsername}
              onChange={(e) => setForm({ ...form, adminUsername: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Password Admin
            </label>
            <input
              type="password"
              value={form.adminPassword}
              onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50/60 border border-amber-200/80 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Crown className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">
                Status Paket Layanan &amp; Generator Soal AI
              </div>
              <div className="text-[11px] text-slate-600">
                Akun Admin selalu memiliki akses AI; paket Premium mengaktifkan fitur AI untuk operator/pengguna berlisensi.
              </div>
            </div>
          </div>
          <select
            value={form.subscriptionPlan === 'premium' || form.isPremium ? 'premium' : 'free'}
            onChange={(e) => {
              const isPrem = e.target.value === 'premium';
              setForm({
                ...form,
                subscriptionPlan: isPrem ? 'premium' : 'free',
                isPremium: isPrem,
              });
            }}
            className="px-3 py-2 rounded-xl bg-white border border-amber-300 text-xs font-bold text-amber-900 focus:outline-none cursor-pointer"
          >
            <option value="free">Standard (Free)</option>
            <option value="premium">Premium (AI Enabled)</option>
          </select>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-md shadow-pink-500/20"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </form>

      {/* Cloud Backup & Sync Card */}
      <div className="lg:col-span-5 cbt-surface rounded-2xl p-6 space-y-5 h-fit">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 font-display">
              Cloud Sync &amp; Backup
            </h3>
            <p className="text-xs text-slate-500">
              Developed By Sahil Muhammad Anshori, S.Pd., Gr. · <span className="font-mono font-semibold">{db.settings.cloudWorkspaceId}</span>
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-sky-50/75 border border-sky-200/80 p-4 text-xs text-slate-700 space-y-1">
          <div className="font-semibold text-sky-900">Status Penyimpanan Cloud</div>
          <div>
            Sinkronisasi terakhir:{' '}
            <span className="font-medium tabular-nums">
              {formatIndonesianDateTime(db.settings.lastSyncedAt)}
            </span>
          </div>
          <div>
            Total entitas: {db.classes.length} kelas · {db.students.length} siswa ·{' '}
            {db.questions.length} soal · {db.exams.length} ujian
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleDownloadSnapshot}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Unduh Backup Cloud (.JSON)</span>
          </button>

          <label className="w-full py-2.5 px-4 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Pulihkan Database dari File Backup</span>
            <input
              ref={restoreRef}
              type="file"
              accept=".json"
              onChange={handleRestoreFile}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={onResetDemoData}
            className="w-full py-2.5 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset ke Data Awal (30 Siswa + 17 Soal)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
