import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  X,
  ZoomIn,
} from 'lucide-react';
import { extractFirstNameBase } from '../data/kelas7StudentsSeed';
import { DEFAULT_TEACHER_PASSWORD, isSuperAdminTeacher } from '../data/teachersSeed';
import { uploadTeacherPhotoToCloudinary } from '../lib/cloudinary';
import type { TeachersCloudStatus } from '../lib/supabaseDb';
import type { AuthSession, CbtDatabase, Teacher } from '../types';
import { hasSuperAdminPrivileges, resolveSessionTeacher } from '../utils/accessControl';
import {
  StudentPhotoLightboxModal,
  isDisplayablePhotoUrl,
  type PhotoLightboxMetaItem,
  type StudentPhotoPreviewTarget,
} from './ClassAndStudentViews';
import { ProfilePhotoCropModal } from './ProfilePhotoCropModal';

interface TeacherManagementViewProps {
  db: CbtDatabase;
  session?: AuthSession | null;
  teachersCloudStatus?: TeachersCloudStatus;
  teachersCloudError?: string;
  onSyncTeachers?: () => Promise<{
    teachers: Teacher[];
    status: TeachersCloudStatus;
    error?: string;
    syncedCount: number;
  }>;
  onOpenCloudSetup?: () => void;
  onCreateTeacher?: (teacher: Omit<Teacher, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateTeacher?: (id: string, patch: Partial<Teacher>) => Promise<void>;
  onDeleteTeacher?: (id: string) => Promise<void>;
}

export const TeacherManagementView: React.FC<TeacherManagementViewProps> = ({
  db,
  session,
  teachersCloudStatus = 'synced',
  teachersCloudError,
  onSyncTeachers,
  onOpenCloudSetup,
  onCreateTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
}) => {
  const teachers = db.teachers ?? [];
  const isStudentViewer = session?.role === 'student';
  const currentTeacher = useMemo(
    () => (isStudentViewer ? null : resolveSessionTeacher(session, teachers)),
    [session, teachers, isStudentViewer]
  );
  const isSuperAdminViewer = useMemo(
    () => (!isStudentViewer && hasSuperAdminPrivileges(session, teachers)),
    [session, teachers, isStudentViewer]
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'suspended'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<Teacher | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [quickUploadingId, setQuickUploadingId] = useState<string | null>(null);
  const [previewTeacherId, setPreviewTeacherId] = useState<string | null>(null);
  const [lightboxError, setLightboxError] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const quickTargetTeacherRef = useRef<Teacher | null>(null);

  const [nip, setNip] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState(DEFAULT_TEACHER_PASSWORD);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [subject, setSubject] = useState('');
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [extraClassesInput, setExtraClassesInput] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [status, setStatus] = useState<'active' | 'suspended'>('active');

  const showNotice = (msg: string) => {
    setNoticeError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 3800);
  };

  const showNoticeError = (msg: string) => {
    setNotice('');
    setNoticeError(msg);
    setTimeout(() => setNoticeError(''), 4500);
  };

  const openCreateModal = () => {
    if (!isSuperAdminViewer) return;
    setEditingTeacher(null);
    setFormError('');
    setNip('');
    setName('');
    setEmail('');
    setUsername('');
    setPassword(DEFAULT_TEACHER_PASSWORD);
    setConfirmPassword('');
    setShowPassword(true);
    setShowConfirmPassword(false);
    setSubject('');
    setSelectedClasses([]);
    setExtraClassesInput('');
    setPhotoUrl('');
    setStatus('active');
    setModalOpen(true);
  };

  const openEditModal = (t: Teacher) => {
    if (!isSuperAdminViewer && currentTeacher?.id !== t.id) return;
    const knownClassNames = new Set(db.classes.map((c) => c.name));
    const knownSelected = t.classNames.filter((cn) => knownClassNames.has(cn));
    const extraClasses = t.classNames.filter((cn) => !knownClassNames.has(cn));

    setEditingTeacher(t);
    setFormError('');
    setNip(t.nip);
    setName(t.name);
    setEmail(t.email);
    setUsername(t.username);
    setPassword(isSuperAdminViewer ? t.password || DEFAULT_TEACHER_PASSWORD : '');
    setConfirmPassword('');
    setShowPassword(isSuperAdminViewer);
    setShowConfirmPassword(false);
    setSubject(t.subject);
    setSelectedClasses(knownSelected);
    setExtraClassesInput(extraClasses.join(', '));
    setPhotoUrl(t.photoUrl || '');
    setStatus(t.status);
    setModalOpen(true);
  };

  const triggerQuickPhotoUpload = (teacher: Teacher) => {
    if (!isSuperAdminViewer && currentTeacher?.id !== teacher.id) return;
    if (quickUploadingId) return;
    quickTargetTeacherRef.current = teacher;
    quickPhotoInputRef.current?.click();
  };

  const [pendingCropTask, setPendingCropTask] = useState<{
    file: File;
    mode: 'form' | 'quick';
    teacher?: Teacher;
  } | null>(null);

  const handleQuickPhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = quickTargetTeacherRef.current;
    quickTargetTeacherRef.current = null;
    if (!file || !target) return;
    if (!isSuperAdminViewer && currentTeacher?.id !== target.id) return;

    setPendingCropTask({ file, mode: 'quick', teacher: target });
  };

  const previewTeacher = useMemo(
    () => (previewTeacherId ? teachers.find((t) => t.id === previewTeacherId) ?? null : null),
    [previewTeacherId, teachers]
  );

  const previewTeacherTarget = useMemo<StudentPhotoPreviewTarget | null>(() => {
    if (!previewTeacher || !isDisplayablePhotoUrl(previewTeacher.photoUrl)) return null;
    const isSuper = isSuperAdminTeacher(previewTeacher);
    const isOwn = Boolean(currentTeacher && currentTeacher.id === previewTeacher.id);
    const metaItems: PhotoLightboxMetaItem[] = [
      {
        label: 'Jabatan',
        value: isSuper ? 'Super Admin' : 'Guru Pengajar',
        tone: isSuper ? 'pink' : 'sky',
      },
    ];
    if (previewTeacher.subject && (!isSuper || previewTeacher.subject.toLowerCase() !== 'super admin')) {
      metaItems.push({
        label: 'Mata Pelajaran',
        value: previewTeacher.subject,
        tone: 'sky',
      });
    }
    metaItems.push({
      label: 'NIP',
      value: previewTeacher.nip || '-',
      mono: true,
      tone: 'white',
    });
    if (isSuperAdminViewer || isOwn) {
      metaItems.push({
        label: 'Username',
        value: previewTeacher.username || '-',
        mono: true,
        tone: 'emerald',
      });
    }
    return {
      id: previewTeacher.id,
      name: previewTeacher.name,
      photoUrl: previewTeacher.photoUrl,
      metaItems,
    };
  }, [previewTeacher, currentTeacher, isSuperAdminViewer]);

  const canReplacePreviewTeacherPhoto = Boolean(
    previewTeacher &&
      onUpdateTeacher &&
      (isSuperAdminViewer || (currentTeacher && currentTeacher.id === previewTeacher.id))
  );

  const handleConfirmCroppedTeacherPhoto = async (croppedFile: File) => {
    const task = pendingCropTask;
    setPendingCropTask(null);
    if (!task) return;

    if (task.mode === 'quick' && task.teacher) {
      const target = task.teacher;
      setLightboxError('');
      setQuickUploadingId(target.id);
      try {
        const secureUrl = await uploadTeacherPhotoToCloudinary(croppedFile, db.settings);
        await onUpdateTeacher?.(target.id, { photoUrl: secureUrl });
        showNotice(`Foto profil ${target.name} berhasil diperbarui.`);
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Gagal mengunggah foto profil guru.';
        if (previewTeacherId === target.id) {
          setLightboxError(errMsg);
        } else {
          showNoticeError(errMsg);
        }
      } finally {
        setQuickUploadingId(null);
      }
      return;
    }

    setFormError('');
    setUploadingPhoto(true);
    try {
      const secureUrl = await uploadTeacherPhotoToCloudinary(croppedFile, db.settings);
      setPhotoUrl(secureUrl);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal mengunggah foto profil guru.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleManualSync = async () => {
    if (!onSyncTeachers || syncingCloud) return;
    setSyncingCloud(true);
    try {
      const res = await onSyncTeachers();
      if (res.status === 'synced') {
        showNotice(
          res.syncedCount > 0
            ? `Sinkronisasi berhasil: ${res.syncedCount} perubahan guru & foto tersimpan ke Server Cloud.`
            : `Data guru sudah sinkron penuh dengan Server Cloud (${res.teachers.length} akun).`
        );
      } else {
        showNoticeError(
          res.error || 'Data guru di Server Cloud belum dapat diakses. Periksa izin akses server terlebih dahulu.'
        );
      }
    } catch (err) {
      showNoticeError(
        err instanceof Error ? err.message : 'Gagal menyinkronkan data guru ke Server Cloud.'
      );
    } finally {
      setSyncingCloud(false);
    }
  };

  const toggleClassSelection = (className: string) => {
    setSelectedClasses((prev) =>
      prev.includes(className) ? prev.filter((c) => c !== className) : [...prev, className]
    );
  };

  const autoUsernamePreview = useMemo(() => {
    if (!name.trim()) return '';
    const base = extractFirstNameBase(name);
    const taken = new Set(
      teachers
        .filter((t) => !editingTeacher || t.id !== editingTeacher.id)
        .map((t) => t.username.trim().toLowerCase())
    );
    if (!taken.has(base)) return base;
    let suffix = 2;
    while (taken.has(`${base}${suffix}`)) suffix += 1;
    return `${base}${suffix}`;
  }, [name, teachers, editingTeacher]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (!q) return true;
      const roleLabel = isSuperAdminTeacher(t) ? 'super admin' : '';
      return (
        (t.name ?? '').toLowerCase().includes(q) ||
        (t.nip ?? '').toLowerCase().includes(q) ||
        (isSuperAdminViewer && (t.username ?? '').toLowerCase().includes(q)) ||
        (t.email ?? '').toLowerCase().includes(q) ||
        (t.subject ?? '').toLowerCase().includes(q) ||
        roleLabel.includes(q) ||
        (t.classNames ?? []).some((c) => (c ?? '').toLowerCase().includes(q))
      );
    });
  }, [teachers, search, statusFilter, isSuperAdminViewer]);

  const activeCount = useMemo(
    () => teachers.filter((t) => t.status === 'active').length,
    [teachers]
  );

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (photoInputRef.current) photoInputRef.current.value = '';
    if (!file) return;
    setFormError('');
    setPendingCropTask({ file, mode: 'form' });
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim()) {
      setFormError('Nama lengkap guru wajib diisi.');
      return;
    }
    if (uploadingPhoto) {
      setFormError('Tunggu proses unggah foto selesai terlebih dahulu.');
      return;
    }

    if (!isSuperAdminViewer) {
      if (!editingTeacher || !currentTeacher || editingTeacher.id !== currentTeacher.id) {
        setFormError('Anda hanya dapat mengubah profil pribadi Anda sendiri.');
        return;
      }
      const trimmedNewPassword = password.trim();
      const trimmedConfirmPassword = confirmPassword.trim();
      if (trimmedNewPassword) {
        if (trimmedNewPassword.length < 6) {
          setFormError('Password baru minimal harus terdiri dari 6 karakter.');
          return;
        }
        if (trimmedConfirmPassword && trimmedConfirmPassword !== trimmedNewPassword) {
          setFormError('Konfirmasi password baru tidak cocok dengan password baru.');
          return;
        }
      } else if (trimmedConfirmPassword) {
        setFormError('Isi kolom Password Baru terlebih dahulu jika ingin mengganti password.');
        return;
      }

      const selfPatch: Partial<Teacher> = {
        name: name.trim(),
        email: email.trim(),
        subject: subject.trim(),
        photoUrl: photoUrl.trim(),
        ...(trimmedNewPassword ? { password: trimmedNewPassword } : {}),
      };

      setSaving(true);
      try {
        await onUpdateTeacher?.(editingTeacher.id, selfPatch);
        showNotice(
          trimmedNewPassword
            ? `Profil & password baru Anda ("${name.trim()}") berhasil disimpan.`
            : `Profil Anda ("${name.trim()}") berhasil diperbarui.`
        );
        setModalOpen(false);
        setEditingTeacher(null);
        setPassword('');
        setConfirmPassword('');
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan profil.');
      } finally {
        setSaving(false);
      }
      return;
    }

    const otherTeachers = teachers.filter(
      (t) => !editingTeacher || t.id !== editingTeacher.id
    );
    const cleanUsername = username.trim().toLowerCase() || autoUsernamePreview;
    if (!cleanUsername) {
      setFormError('Username guru wajib diisi.');
      return;
    }
    const duplicate = otherTeachers.find(
      (t) => t.username.trim().toLowerCase() === cleanUsername
    );
    if (duplicate) {
      setFormError(
        `Username "${cleanUsername}" sudah digunakan oleh ${duplicate.name}. Gunakan username lain.`
      );
      return;
    }

    const finalPassword = password.trim() || DEFAULT_TEACHER_PASSWORD;
    const extraList = extraClassesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const combinedClasses = Array.from(new Set([...selectedClasses, ...extraList]));

    setSaving(true);
    try {
      if (editingTeacher) {
        await onUpdateTeacher?.(editingTeacher.id, {
          nip: nip.trim(),
          name: name.trim(),
          email: email.trim(),
          username: cleanUsername,
          password: finalPassword,
          subject: subject.trim(),
          classNames: combinedClasses,
          photoUrl: photoUrl.trim(),
          status,
        });
        showNotice(`Akun guru "${name.trim()}" (${cleanUsername}) berhasil diperbarui.`);
      } else {
        await onCreateTeacher?.({
          nip: nip.trim(),
          name: name.trim(),
          email: email.trim(),
          username: cleanUsername,
          password: finalPassword,
          subject: subject.trim(),
          classNames: combinedClasses,
          photoUrl: photoUrl.trim() || undefined,
          status,
        });
        showNotice(`Akun guru "${name.trim()}" (${cleanUsername}) berhasil ditambahkan.`);
      }
      setModalOpen(false);
      setEditingTeacher(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data guru.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Hidden input for quick inline photo upload from table row */}
      <input
        ref={quickPhotoInputRef}
        type="file"
        accept="image/*"
        onChange={handleQuickPhotoChange}
        className="hidden"
      />

      {/* Header */}
      <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 font-display">Data Guru &amp; Pengajar</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isSuperAdminViewer
              ? `${teachers.length} akun terdaftar (${activeCount} aktif). Super Admin dapat mengelola profil, mata pelajaran, username, dan reset password seluruh guru.`
              : isStudentViewer
                ? `${teachers.length} guru & pembimbing terdaftar (${activeCount} aktif). Klik foto profil guru untuk memperbesar.`
                : `${teachers.length} guru terdaftar (${activeCount} aktif). Anda dapat mengubah profil dan password milik Anda sendiri, sedangkan Super Admin mengelola seluruh data guru.`}
          </p>
        </div>
        {isSuperAdminViewer && (
          <div className="flex flex-wrap items-center gap-2">
            {onSyncTeachers && (
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncingCloud}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-sky-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingCloud ? 'animate-spin' : ''}`} />
                <span>{syncingCloud ? 'Menyinkronkan...' : 'Sinkronkan Cloud'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm shadow-pink-500/20"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Guru</span>
            </button>
          </div>
        )}
      </div>

      {!isSuperAdminViewer && !isStudentViewer && (
        <div className="rounded-2xl bg-sky-50/90 border border-sky-200 px-4 py-3 flex items-start gap-2.5 text-xs text-sky-900">
          <Lock className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong>Privasi &amp; Hak Akses Akun Guru:</strong> Username &amp; password akun guru lain tetap dirahasiakan. Anda dapat mengubah profil serta mengganti password milik Anda sendiri melalui tombol <strong>Edit Profil</strong> pada baris akun Anda, sedangkan pengelolaan seluruh data guru dilakukan oleh <strong>Super Admin</strong>.
          </div>
        </div>
      )}

      {isSuperAdminViewer &&
        (teachersCloudStatus === 'permission_error' ||
          teachersCloudStatus === 'missing_table') && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 leading-relaxed">
                <div className="font-bold">Sinkronisasi Data Guru Memerlukan Izin Akses Server</div>
                <div className="text-amber-800 mt-0.5">
                  {teachersCloudError ||
                    'Data guru saat ini tersimpan di cadangan lokal. Aktifkan izin akses Server Cloud agar seluruh akun guru & foto otomatis tersinkron ke cloud.'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenCloudSetup && (
                <button
                  type="button"
                  onClick={onOpenCloudSetup}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Aktifkan Izin Tabel
                </button>
              )}
            </div>
          </div>
        )}

      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-700">
          {notice}
        </div>
      )}

      {noticeError && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700">
          {noticeError}
        </div>
      )}

      {/* Search & Filter */}
      <div className="cbt-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
              }
            }}
            placeholder={
              isSuperAdminViewer
                ? 'Cari nama guru, NIP, username, email, guru pengampu, atau kelas...'
                : 'Cari nama guru, NIP, email, mata pelajaran, atau kelas...'
            }
            className="w-full pl-9 pr-8 py-2 rounded-xl cbt-inset text-xs"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Hapus pencarian"
              title="Hapus pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'active' | 'suspended')}
          className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700"
        >
          <option value="ALL">Semua Status ({teachers.length})</option>
          <option value="active">Aktif ({activeCount})</option>
          <option value="suspended">Nonaktif ({teachers.length - activeCount})</option>
        </select>
      </div>

      {/* Table */}
      <div className="cbt-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500">
                <th className="py-3 px-4 font-semibold">Nama Guru</th>
                <th className="py-3 px-4 font-semibold">NIP / Email</th>
                {isSuperAdminViewer && (
                  <>
                    <th className="py-3 px-4 font-semibold">Username</th>
                    <th className="py-3 px-4 font-semibold">Password</th>
                  </>
                )}
                <th className="py-3 px-4 font-semibold">Guru Pengampu &amp; Kelas</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                {!isStudentViewer && (
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={isSuperAdminViewer ? 7 : isStudentViewer ? 4 : 5}
                    className="py-10 px-4 text-center text-slate-500"
                  >
                    {teachers.length === 0
                      ? isSuperAdminViewer
                        ? 'Belum ada data akun guru. Klik "Tambah Guru" untuk menambahkan pengajar.'
                        : 'Belum ada data guru terdaftar.'
                      : 'Tidak ada data guru yang sesuai dengan filter pencarian.'}
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const initial = t.name.trim().charAt(0).toUpperCase() || 'G';
                  const isSuperAdmin = isSuperAdminTeacher(t);
                  const isOwnAccount = Boolean(currentTeacher && currentTeacher.id === t.id);
                  const canQuickUploadPhoto = isSuperAdminViewer || isOwnAccount;
                  const isUploadingThis = quickUploadingId === t.id;
                  return (
                    <tr
                      key={t.id}
                      className={`transition-colors ${
                        isSuperAdmin
                          ? 'bg-gradient-to-r from-pink-50/50 via-white to-sky-50/50 hover:from-pink-50/80 hover:to-sky-50/80'
                          : isOwnAccount && !isSuperAdminViewer
                            ? 'bg-sky-50/45 hover:bg-sky-50/80'
                            : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {isUploadingThis ? (
                            <div
                              title="Mengunggah foto profil..."
                              className="w-9 h-9 rounded-lg border border-sky-300 bg-sky-50 text-sky-600 flex items-center justify-center shrink-0"
                            >
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </div>
                          ) : isDisplayablePhotoUrl(t.photoUrl) ? (
                            <button
                              type="button"
                              onClick={() => {
                                setLightboxError('');
                                setPreviewTeacherId(t.id);
                              }}
                              title={`Klik untuk perbesar foto ${t.name}`}
                              aria-label={`Perbesar foto profil ${t.name}`}
                              className="group relative w-9 h-9 rounded-lg overflow-hidden border border-pink-200/80 hover:border-blue-400 hover:ring-2 hover:ring-blue-400/35 shadow-xs shrink-0 bg-slate-100 cursor-zoom-in transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                              <img
                                src={t.photoUrl}
                                alt={t.name}
                                className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                              />
                              <span className="pointer-events-none absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/30 transition-colors flex items-center justify-center">
                                <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                              </span>
                            </button>
                          ) : canQuickUploadPhoto && onUpdateTeacher ? (
                            <button
                              type="button"
                              onClick={() => triggerQuickPhotoUpload(t)}
                              disabled={Boolean(quickUploadingId)}
                              title={`Klik untuk mengunggah foto profil ${t.name}`}
                              className="group relative w-9 h-9 rounded-lg shrink-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-pink-400/50 disabled:cursor-wait"
                            >
                              <div
                                className={`w-9 h-9 rounded-lg border font-bold flex items-center justify-center ${
                                  isSuperAdmin
                                    ? 'bg-gradient-to-br from-pink-100 to-sky-100 border-pink-300 text-pink-700'
                                    : 'bg-sky-50 border-sky-200 text-sky-700'
                                }`}
                              >
                                {initial}
                              </div>

                              <span className="absolute inset-0 rounded-lg bg-slate-900/55 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <Camera className="w-3.5 h-3.5" />
                              </span>

                              <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-md bg-white border border-pink-200 shadow-xs flex items-center justify-center text-pink-600">
                                <Camera className="w-2.5 h-2.5" />
                              </span>
                            </button>
                          ) : (
                            <div
                              className={`w-9 h-9 rounded-lg border font-bold flex items-center justify-center shrink-0 ${
                                isSuperAdmin
                                  ? 'bg-gradient-to-br from-pink-100 to-sky-100 border-pink-300 text-pink-700'
                                  : 'bg-sky-50 border-sky-200 text-sky-700'
                              }`}
                            >
                              {initial}
                            </div>
                          )}

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-800 truncate">
                                {t.name}
                              </span>
                              {isSuperAdmin && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white text-[10px] font-extrabold uppercase tracking-wide shadow-xs shrink-0">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>Super Admin</span>
                                </span>
                              )}
                              {!isSuperAdminViewer && isOwnAccount && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-100 border border-sky-200 text-sky-800 text-[10px] font-bold shrink-0">
                                  Akun Anda
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <div className="font-mono tabular-nums text-[11px] text-slate-700">
                          {t.nip || '-'}
                        </div>
                        {t.email && (
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                            <Mail className="w-3 h-3 shrink-0 text-slate-400" />
                            <span className="truncate max-w-[180px]">{t.email}</span>
                          </div>
                        )}
                      </td>
                      {isSuperAdminViewer && (
                        <>
                          <td className="py-3 px-4 font-mono text-blue-700">{t.username}</td>
                          <td className="py-3 px-4 font-mono text-slate-500">{t.password}</td>
                        </>
                      )}
                      <td className="py-3 px-4">
                        {isSuperAdmin ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-pink-100/90 border border-pink-200 text-pink-800 font-bold text-[11px]">
                            <ShieldCheck className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                            <span>{t.subject || 'Super Admin'}</span>
                          </div>
                        ) : (
                          <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                            <span>{t.subject || '-'}</span>
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {isSuperAdmin
                            ? 'Akses Penuh Seluruh Sistem'
                            : t.classNames.length > 0
                              ? t.classNames.join(', ')
                              : 'Semua kelas / belum diatur'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            t.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {t.status === 'active' ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      {!isStudentViewer && (
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                          {isSuperAdminViewer ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(t)}
                                title="Edit data, foto, username & password guru"
                                className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateTeacher?.(t.id, {
                                    status: t.status === 'active' ? 'suspended' : 'active',
                                  })
                                }
                                title={t.status === 'active' ? 'Nonaktifkan akun' : 'Aktifkan akun'}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                              >
                                {t.status === 'active' ? (
                                  <UserX className="w-4 h-4 text-amber-600" />
                                ) : (
                                  <UserCheck className="w-4 h-4 text-emerald-600" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isSuperAdmin}
                                onClick={() => onDeleteTeacher?.(t.id)}
                                title={
                                  isSuperAdmin
                                    ? 'Akun Super Admin utama tidak dapat dihapus'
                                    : 'Hapus akun guru'
                                }
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          ) : isOwnAccount ? (
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              title="Edit profil pribadi Anda"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-[11px] font-semibold cursor-pointer shadow-xs"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit Profil</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Teacher Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <form
            onSubmit={handleSaveTeacher}
            className="cbt-surface rounded-3xl w-full max-w-lg p-6 space-y-4 bg-white shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  {!isSuperAdminViewer
                    ? 'Edit Profil Saya'
                    : editingTeacher
                      ? 'Edit Akun Guru'
                      : 'Tambah Akun Guru'}
                </h3>
                {editingTeacher && isSuperAdminTeacher(editingTeacher) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white text-[10px] font-extrabold uppercase">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Super Admin</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingTeacher(null);
                  setFormError('');
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {formError}
              </div>
            )}

            {/* Profile Photo Upload */}
            <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-gradient-to-r from-pink-50/60 to-sky-50/60 border border-pink-200/70">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                disabled={uploadingPhoto}
                title="Klik untuk mengunggah atau mengganti foto profil"
                className="group relative w-14 h-14 rounded-xl shrink-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-pink-400/50"
              >
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={name || 'Foto Guru'}
                    className="w-14 h-14 rounded-xl object-cover object-top border border-pink-200 bg-white"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-white border border-sky-200 text-sky-700 font-bold text-lg flex items-center justify-center">
                    {name.trim().charAt(0).toUpperCase() || 'G'}
                  </div>
                )}
                <span
                  className={`absolute inset-0 rounded-xl bg-slate-900/50 text-white flex items-center justify-center transition-opacity ${
                    uploadingPhoto ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {uploadingPhoto ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Camera className="w-5 h-5" />
                  )}
                </span>
              </button>

              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold text-slate-800">Foto Profil Guru</div>
                <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                  Foto ditampilkan tepat di sebelah kiri nama guru pada daftar &amp; profil akun.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
                <label className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50 text-xs font-semibold text-slate-700 hover:text-pink-700 flex items-center gap-1.5 cursor-pointer transition-colors">
                  {uploadingPhoto ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-600" />
                      <span>Mengunggah...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5 text-pink-600" />
                      <span>{photoUrl ? 'Ganti Foto' : 'Unggah Foto'}</span>
                    </>
                  )}
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {photoUrl && !uploadingPhoto && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-semibold cursor-pointer"
                  >
                    Hapus
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Ust. Ahmad Syafii, M.Pd"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
              />
            </div>

            {isSuperAdminViewer ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">NIP / NUPTK</label>
                    <input
                      value={nip}
                      onChange={(e) => setNip(e.target.value)}
                      placeholder="198605122011011004"
                      className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="guru@sekolah.sch.id"
                      className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Username</label>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={autoUsernamePreview || 'username guru'}
                      className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono"
                    />
                    {!username.trim() && autoUsernamePreview && (
                      <p className="text-[11px] text-slate-500 mt-1">
                        Otomatis: <span className="font-mono text-blue-700">{autoUsernamePreview}</span>
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
                    <div className="relative">
                      <input
                        required
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={DEFAULT_TEACHER_PASSWORD}
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl cbt-inset text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Guru Pengampu
                    </label>
                    <input
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Contoh: Matematika / IPA"
                      className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Status Akun</label>
                    <select
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value === 'suspended' ? 'suspended' : 'active')
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
                    >
                      <option value="active">Aktif</option>
                      <option value="suspended">Nonaktif</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Kelas yang Diampu
                  </label>
                  {db.classes.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2">
                      {db.classes.map((cls) => {
                        const checked = selectedClasses.includes(cls.name);
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            onClick={() => toggleClassSelection(cls.name)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              checked
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {cls.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <input
                    value={extraClassesInput}
                    onChange={(e) => setExtraClassesInput(e.target.value)}
                    placeholder="Kelas tambahan (pisahkan dengan koma, opsional)"
                    className="w-full px-3.5 py-2 rounded-xl cbt-inset text-xs"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Username <span className="text-[11px] font-normal text-slate-400">(Terkunci)</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={username}
                      readOnly
                      disabled
                      className="w-full pl-3.5 pr-9 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-sm font-mono text-slate-500 cursor-not-allowed"
                    />
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Username tidak dapat diubah sendiri agar tidak bentrok dengan akun lain.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="guru@sekolah.sch.id"
                    className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Mata Pelajaran yang Diampu
                  </label>
                  <input
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Contoh: IPA, Matematika, Bahasa Inggris"
                    className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
                  />
                </div>

                <div className="rounded-2xl bg-sky-50/60 border border-sky-200/80 p-3.5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <KeyRound className="w-4 h-4 text-sky-600 shrink-0" />
                    <span>Ubah Password Akun Saya (Opsional)</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Password Baru
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Kosongkan jika tidak ingin mengganti password"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-sky-400 focus:outline-none text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Sembunyikan password baru' : 'Lihat password baru'}
                        title={showPassword ? 'Sembunyikan password baru' : 'Lihat password baru'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Biarkan kosong untuk mempertahankan password lama. Jika diisi, minimal 6 karakter.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Konfirmasi Password Baru <span className="text-[11px] font-normal text-slate-400">(Opsional)</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Ulangi password baru untuk memastikan"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-sky-400 focus:outline-none text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={
                          showConfirmPassword
                            ? 'Sembunyikan konfirmasi password'
                            : 'Lihat konfirmasi password'
                        }
                        title={
                          showConfirmPassword
                            ? 'Sembunyikan konfirmasi password'
                            : 'Lihat konfirmasi password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingTeacher(null);
                  setFormError('');
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || uploadingPhoto}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving
                  ? 'Menyimpan...'
                  : editingTeacher
                    ? 'Simpan Perubahan'
                    : 'Simpan Guru'}
              </button>
            </div>
          </form>
        </div>
      )}

      <StudentPhotoLightboxModal
        student={previewTeacherTarget}
        canReplacePhoto={canReplacePreviewTeacherPhoto}
        uploading={Boolean(previewTeacher && quickUploadingId === previewTeacher.id)}
        errorMessage={lightboxError}
        disableEscape={Boolean(pendingCropTask)}
        onClose={() => {
          setPreviewTeacherId(null);
          setLightboxError('');
        }}
        onReplacePhoto={() => {
          if (previewTeacher) {
            setLightboxError('');
            triggerQuickPhotoUpload(previewTeacher);
          }
        }}
      />

      <ProfilePhotoCropModal
        file={pendingCropTask?.file ?? null}
        title="Atur Posisi & Zoom Foto Profil Guru"
        subtitle="Geser foto agar wajah berada tepat di tengah bingkai, lalu klik Terapkan Foto."
        onCancel={() => setPendingCropTask(null)}
        onConfirm={handleConfirmCroppedTeacherPhoto}
      />
    </div>
  );
};
