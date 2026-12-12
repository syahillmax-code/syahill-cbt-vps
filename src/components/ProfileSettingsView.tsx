import React, { useEffect, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  KeyRound,
  Lock,
  Save,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import type { AuthSession, CbtDatabase, SchoolSettings, Teacher } from '../types';
import { isSuperAdminTeacher } from '../data/teachersSeed';
import { uploadImageFileToCloudinary, uploadTeacherPhotoToCloudinary } from '../lib/cloudinary';
import { hasSuperAdminPrivileges, resolveSessionTeacher } from '../utils/accessControl';
import { DEFAULT_SCHOOL_LOGO_URL, SchoolLogo } from './SchoolLogo';
import { ProfilePhotoCropModal } from './ProfilePhotoCropModal';

interface ProfileSettingsViewProps {
  db: CbtDatabase;
  session?: AuthSession;
  onUpdateSettings: (patch: Partial<SchoolSettings>) => Promise<void>;
  onUpdateTeacher?: (id: string, patch: Partial<Teacher>) => Promise<void>;
}

export const ProfileSettingsView: React.FC<ProfileSettingsViewProps> = ({
  db,
  session,
  onUpdateSettings,
  onUpdateTeacher,
}) => {
  const s = db.settings;
  const matchedTeacher = resolveSessionTeacher(session, db.teachers);
  const isTeacherProfile = Boolean(matchedTeacher && onUpdateTeacher);
  const isSuperAdmin = hasSuperAdminPrivileges(session, db.teachers);

  const [adminName, setAdminName] = useState(matchedTeacher ? matchedTeacher.name : s.adminName);
  const [adminNip, setAdminNip] = useState(matchedTeacher ? matchedTeacher.nip : s.adminNip ?? '');
  const [adminRoleLabel, setAdminRoleLabel] = useState(
    matchedTeacher
      ? isSuperAdminTeacher(matchedTeacher)
        ? 'Super Admin'
        : matchedTeacher.subject || 'Guru Pengajar'
      : s.adminRoleLabel || 'Administrator'
  );
  const [adminUsername, setAdminUsername] = useState(
    matchedTeacher ? matchedTeacher.username : s.adminUsername
  );
  const [adminAvatarUrl, setAdminAvatarUrl] = useState(
    matchedTeacher ? matchedTeacher.photoUrl ?? '' : s.adminAvatarUrl ?? ''
  );

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [appName, setAppName] = useState(s.appName || 'Syahill CBT');
  const [schoolName, setSchoolName] = useState(s.schoolName);
  const [schoolLogoUrl, setSchoolLogoUrl] = useState(s.schoolLogoUrl || DEFAULT_SCHOOL_LOGO_URL);

  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (matchedTeacher) {
      setAdminName(matchedTeacher.name);
      setAdminNip(matchedTeacher.nip);
      setAdminRoleLabel(
        isSuperAdminTeacher(matchedTeacher)
          ? 'Super Admin'
          : matchedTeacher.subject || 'Guru Pengajar'
      );
      setAdminUsername(matchedTeacher.username);
      setAdminAvatarUrl(matchedTeacher.photoUrl ?? '');
    } else {
      setAdminName(s.adminName);
      setAdminNip(s.adminNip ?? '');
      setAdminRoleLabel(s.adminRoleLabel || 'Administrator');
      setAdminUsername(s.adminUsername);
      setAdminAvatarUrl(s.adminAvatarUrl ?? '');
    }
    setAppName(s.appName || 'Syahill CBT');
    setSchoolName(s.schoolName);
    setSchoolLogoUrl(s.schoolLogoUrl || DEFAULT_SCHOOL_LOGO_URL);
  }, [s, matchedTeacher]);

  const flashSaved = (msg: string) => {
    setSavedMsg(msg);
    window.setTimeout(() => setSavedMsg(''), 2800);
  };

  const [pendingAvatarCropFile, setPendingAvatarCropFile] = useState<File | null>(null);

  const handleUploadAvatar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setPendingAvatarCropFile(file);
  };

  const handleConfirmCroppedAvatar = async (croppedFile: File) => {
    setPendingAvatarCropFile(null);
    setErrorMsg('');
    setUploadingAvatar(true);
    try {
      const uploadedUrl = isTeacherProfile
        ? await uploadTeacherPhotoToCloudinary(croppedFile, db.settings)
        : await uploadImageFileToCloudinary(croppedFile);
      setAdminAvatarUrl(uploadedUrl);
      if (isTeacherProfile && matchedTeacher && onUpdateTeacher) {
        await onUpdateTeacher(matchedTeacher.id, { photoUrl: uploadedUrl });
      } else {
        await onUpdateSettings({ adminAvatarUrl: uploadedUrl });
      }
      flashSaved('Foto profil berhasil diunggah & diperbarui.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto profil.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAdminAvatarUrl('');
    if (isTeacherProfile && matchedTeacher && onUpdateTeacher) {
      await onUpdateTeacher(matchedTeacher.id, { photoUrl: '' });
    } else {
      await onUpdateSettings({ adminAvatarUrl: '' });
    }
    flashSaved('Foto profil dihapus.');
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setUploadingLogo(true);
    try {
      const uploadedUrl = await uploadImageFileToCloudinary(file);
      setSchoolLogoUrl(uploadedUrl);
      await onUpdateSettings({ schoolLogoUrl: uploadedUrl });
      flashSaved('Logo sekolah berhasil diunggah ke cloud & diperbarui.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah logo sekolah.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    setSchoolLogoUrl(DEFAULT_SCHOOL_LOGO_URL);
    await onUpdateSettings({ schoolLogoUrl: DEFAULT_SCHOOL_LOGO_URL });
    flashSaved('Logo sekolah dikembalikan ke default.');
  };

  const handleSaveProfileAndBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!adminName.trim()) {
      setErrorMsg('Nama lengkap wajib diisi.');
      return;
    }

    if (isSuperAdmin) {
      if (!adminUsername.trim()) {
        setErrorMsg('Username login tidak boleh kosong.');
        return;
      }
      if (newPassword || confirmPassword) {
        if (newPassword.length < 4) {
          setErrorMsg('Password baru minimal terdiri dari 4 karakter.');
          return;
        }
        if (newPassword !== confirmPassword) {
          setErrorMsg('Konfirmasi password baru tidak cocok.');
          return;
        }
      }
    }

    setSaving(true);
    try {
      if (isTeacherProfile && matchedTeacher && onUpdateTeacher) {
        if (!isSuperAdmin) {
          await onUpdateTeacher(matchedTeacher.id, {
            name: adminName.trim(),
            nip: adminNip.trim(),
            subject: adminRoleLabel.trim() || matchedTeacher.subject,
            photoUrl: adminAvatarUrl.trim(),
          });
          flashSaved('Profil pribadi Anda berhasil disimpan.');
        } else {
          const teacherPatch: Partial<Teacher> = {
            name: adminName.trim(),
            nip: adminNip.trim(),
            username: adminUsername.trim().toLowerCase(),
            subject: adminRoleLabel.trim() || matchedTeacher.subject,
            photoUrl: adminAvatarUrl.trim(),
          };
          if (newPassword) {
            teacherPatch.password = newPassword;
          }
          await onUpdateTeacher(matchedTeacher.id, teacherPatch);
          await onUpdateSettings({
            appName: appName.trim() || 'Syahill CBT',
            schoolName: schoolName.trim() || 'Sekolah',
            schoolLogoUrl,
          });
          setNewPassword('');
          setConfirmPassword('');
          flashSaved('Profil pengguna & identitas sekolah berhasil disimpan.');
        }
      } else if (isSuperAdmin) {
        const patch: Partial<SchoolSettings> = {
          adminName: adminName.trim(),
          adminNip: adminNip.trim(),
          adminRoleLabel: adminRoleLabel.trim() || 'Administrator',
          adminUsername: adminUsername.trim(),
          adminAvatarUrl,
          appName: appName.trim() || 'Syahill CBT',
          schoolName: schoolName.trim() || 'Sekolah',
          schoolLogoUrl,
        };
        if (newPassword) {
          patch.adminPassword = newPassword;
        }
        await onUpdateSettings(patch);
        setNewPassword('');
        setConfirmPassword('');
        flashSaved('Profil pengguna & identitas sekolah berhasil disimpan.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  const initial = adminName.trim().charAt(0).toUpperCase() || 'A';

  return (
    <form onSubmit={handleSaveProfileAndBranding} className="space-y-5 max-w-6xl">
      {/* Top Status Banner */}
      {(savedMsg || errorMsg) && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold flex items-center gap-2 border ${
            errorMsg
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          {errorMsg ? (
            <span>{errorMsg}</span>
          ) : (
            <>
              <Check className="w-4 h-4 shrink-0" />
              <span>{savedMsg}</span>
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* KARTU 1: PROFIL PENGGUNA */}
        <div
          className={`${
            isSuperAdmin ? 'lg:col-span-7' : 'lg:col-span-8'
          } cbt-surface rounded-2xl p-6 space-y-5`}
        >
          <div className="flex items-center gap-3 pb-3 border-b border-slate-200/70">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <UserCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 font-display">
                {isSuperAdmin ? 'Profil Pengguna' : 'Profil Saya'}
              </h2>
              <p className="text-xs text-slate-500">
                {isSuperAdmin
                  ? 'Kelola nama lengkap, NIP/NUPTK, jabatan, foto avatar, dan kata sandi akun Anda.'
                  : 'Perbarui foto profil, nama lengkap, NIP/NUPTK, dan mata pelajaran yang diampu.'}
              </p>
            </div>
          </div>

          {/* Foto Profil / Avatar */}
          <div className="flex flex-wrap items-center gap-4 p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80">
            {adminAvatarUrl ? (
              <img
                src={adminAvatarUrl}
                alt={adminName}
                className="w-16 h-16 rounded-full object-cover object-top border-2 border-white shadow-md shrink-0 bg-white"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center text-xl font-bold shadow-md shrink-0">
                {initial}
              </div>
            )}

            <div className="space-y-2 min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-800">Foto Profil (Avatar)</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-slate-700 hover:text-blue-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{uploadingAvatar ? 'Mengunggah gambar ke cloud...' : 'Unggah Foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingAvatar}
                    onChange={handleUploadAvatar}
                    className="hidden"
                  />
                </label>
                {adminAvatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Foto</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Foto langsung tampil di pojok kanan atas header secara real-time.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Nama Lengkap (beserta gelar)
              </label>
              <input
                type="text"
                required
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="Contoh: Drs. Ahmad Fauzi, M.Pd."
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                NIP / NUPTK
              </label>
              <input
                type="text"
                value={adminNip}
                onChange={(e) => setAdminNip(e.target.value)}
                placeholder="Contoh: 198905122015031002"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Jabatan / Role
              </label>
              <input
                type="text"
                value={adminRoleLabel}
                onChange={(e) => setAdminRoleLabel(e.target.value)}
                placeholder="Contoh: Administrator / Guru Mapel"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            {isSuperAdmin && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Username Login
                </label>
                <input
                  type="text"
                  required
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
            )}
          </div>

          {isSuperAdmin ? (
            /* Ubah Password */
            <div className="pt-3 border-t border-slate-200/70 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                <span>Ubah Password (opsional — kosongkan jika tidak ingin mengganti)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Password Baru
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 4 karakter"
                    className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Konfirmasi Password Baru
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="pt-3 border-t border-slate-200/70 space-y-4">
              <div className="rounded-2xl bg-amber-50/80 border border-amber-200 px-3.5 py-3 flex items-start gap-2.5 text-xs text-amber-900">
                <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Username &amp; Password Terkunci</div>
                  <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                    Perubahan password hanya dapat dilakukan oleh Super Admin.
                  </p>
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-md shadow-pink-500/20 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Profil Saya'}</span>
              </button>
            </div>
          )}
        </div>

        {/* KARTU 2: IDENTITAS APLIKASI & SEKOLAH (Super Admin Only) */}
        {isSuperAdmin && (
        <div className="lg:col-span-5 cbt-surface rounded-2xl p-6 space-y-5">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-200/70">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 font-display">
                Identitas Aplikasi &amp; Sekolah
              </h2>
              <p className="text-xs text-slate-500">
                Kustomisasi nama aplikasi, logo sekolah, dan nama instansi di seluruh sistem.
              </p>
            </div>
          </div>

          {/* Logo Sekolah Upload */}
          <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80">
            <SchoolLogo
              src={schoolLogoUrl}
              alt="Logo Sekolah"
              className="w-14 h-14 rounded-xl"
              iconClassName="w-7 h-7 text-white"
              paddingClassName="p-1"
            />

            <div className="space-y-2 min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-800">Logo Sekolah / Aplikasi</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3 py-1.5 rounded-xl bg-white hover:bg-pink-50 border border-pink-200/80 hover:border-pink-300 text-xs font-semibold text-slate-700 hover:text-pink-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{uploadingLogo ? 'Mengunggah gambar ke cloud...' : 'Unggah Logo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingLogo}
                    onChange={handleUploadLogo}
                    className="hidden"
                  />
                </label>
                {schoolLogoUrl && schoolLogoUrl !== DEFAULT_SCHOOL_LOGO_URL && (
                  <button
                    type="button"
                    onClick={handleRemoveLogo}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold cursor-pointer"
                  >
                    Reset Default
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Nama Aplikasi / CBT (Pojok Kiri Atas)
              </label>
              <input
                type="text"
                required
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                placeholder="Contoh: Syahill CBT"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/35"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Nama Instansi / Sekolah
              </label>
              <input
                type="text"
                required
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                placeholder="Contoh: SMP 'Aisyiyah Boarding School Malang"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400/35"
              />
            </div>
          </div>

          {/* Live Brand Preview */}
          <div className="rounded-2xl bg-gradient-to-r from-sky-50/80 to-pink-50/80 border border-pink-100 p-4 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-pink-700">
              Pratinjau Header Aplikasi
            </div>
            <div className="flex items-center justify-between gap-3 bg-white rounded-xl border border-pink-100 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <SchoolLogo
                  src={schoolLogoUrl}
                  alt={appName}
                  className="w-8 h-8 rounded-lg"
                  iconClassName="w-4 h-4 text-white"
                  paddingClassName="p-0.5"
                />
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 truncate font-display">
                    {appName || 'Syahill CBT'}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {schoolName || "SMP 'Aisyiyah Boarding School Malang"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {adminAvatarUrl ? (
                  <img
                    src={adminAvatarUrl}
                    alt={adminName}
                    className="w-7 h-7 rounded-full object-cover object-top border border-slate-200"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white text-[11px] font-bold flex items-center justify-center">
                    {initial}
                  </div>
                )}
                <div className="leading-tight hidden sm:block max-w-[120px]">
                  <div className="text-[11px] font-semibold text-slate-800 truncate">
                    {adminName || 'Admin'}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {adminRoleLabel || 'Administrator'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold shadow-md shadow-pink-500/20 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer transition-colors"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Profil & Identitas'}</span>
          </button>
        </div>
        )}
      </div>

      <ProfilePhotoCropModal
        file={pendingAvatarCropFile}
        title="Atur Posisi & Zoom Foto Profil"
        subtitle="Geser foto agar wajah berada tepat di tengah bingkai lingkaran, lalu klik Terapkan Foto."
        onCancel={() => setPendingAvatarCropFile(null)}
        onConfirm={handleConfirmCroppedAvatar}
      />
    </form>
  );
};
