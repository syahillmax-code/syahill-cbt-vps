import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthSession, Teacher } from '../types';
import { uploadSubjectBannerToCloudinary } from '../lib/cloudinary';
import {
  deleteSubjectBannerFromSupabase,
  fetchSubjectBannersFromSupabase,
  readLocalSubjectBanners,
  upsertSubjectBannerToSupabase,
} from '../lib/supabaseDb';
import { hasSuperAdminPrivileges, resolveSessionTeacher } from '../utils/accessControl';
import {
  isNonSubjectRoleLabel,
  normalizeSubjectKey,
  splitTeacherSubjects,
} from '../utils/examCategories';

const SUBJECT_BANNERS_SYNC_EVENT = 'syahill:subject-banners-updated';

function broadcastSubjectBannersUpdate(nextMap: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<Record<string, string>>(SUBJECT_BANNERS_SYNC_EVENT, {
        detail: nextMap,
      })
    );
  } catch {
    // Ignore event dispatch errors
  }
}

export interface UseSubjectBannersOptions {
  session?: AuthSession | null;
  teachers?: Teacher[];
  readOnly?: boolean;
}

export interface SubjectBannerToast {
  type: 'success' | 'error';
  message: string;
}

export function useSubjectBanners(options: UseSubjectBannersOptions = {}) {
  const { session = null, teachers = [], readOnly = false } = options;

  const [banners, setBanners] = useState<Record<string, string>>(() =>
    readLocalSubjectBanners()
  );
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [bannerToast, setBannerToast] = useState<SubjectBannerToast | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingTargetRef = useRef<{ key: string; name: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showBannerToast = useCallback((type: 'success' | 'error', message: string) => {
    setBannerToast({ type, message });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (type === 'success') {
      toastTimerRef.current = window.setTimeout(() => {
        setBannerToast(null);
        toastTimerRef.current = null;
      }, 4500);
    }
  }, []);

  const clearBannerToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setBannerToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Muat banner dari tabel Supabase subject_banners & dengarkan sinkronisasi lintas halaman
  useEffect(() => {
    let active = true;
    void fetchSubjectBannersFromSupabase().then((remote) => {
      if (!active) return;
      setBanners(remote);
    });

    const handleSyncEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, string>>).detail;
      if (detail && typeof detail === 'object') {
        setBanners(detail);
      } else {
        setBanners(readLocalSubjectBanners());
      }
    };

    window.addEventListener(SUBJECT_BANNERS_SYNC_EVENT, handleSyncEvent);
    return () => {
      active = false;
      window.removeEventListener(SUBJECT_BANNERS_SYNC_EVENT, handleSyncEvent);
    };
  }, []);

  const matchedTeacher = useMemo(
    () => (session ? resolveSessionTeacher(session, teachers) : null),
    [session, teachers]
  );

  const isSuperAdmin = useMemo(
    () => (session ? hasSuperAdminPrivileges(session, teachers) : true),
    [session, teachers]
  );

  const teacherAssignedSubjectKeys = useMemo(() => {
    const keys = new Set<string>();
    if (matchedTeacher?.subject) {
      for (const sub of splitTeacherSubjects(matchedTeacher.subject)) {
        const normKey = normalizeSubjectKey(sub);
        const lowerKey = sub.trim().toLowerCase();
        if (normKey) keys.add(normKey);
        if (lowerKey) keys.add(lowerKey);
      }
    }
    if (session?.subtitle) {
      const cleanedSubtitle = session.subtitle.replace(/^Guru\s*[·•\-:]\s*/i, '').trim();
      if (cleanedSubtitle && !isNonSubjectRoleLabel(cleanedSubtitle)) {
        for (const sub of splitTeacherSubjects(cleanedSubtitle)) {
          const normKey = normalizeSubjectKey(sub);
          const lowerKey = sub.trim().toLowerCase();
          if (normKey) keys.add(normKey);
          if (lowerKey) keys.add(lowerKey);
        }
      }
    }
    return keys;
  }, [matchedTeacher, session?.subtitle]);

  const canEditBanner = useCallback(
    (subjectName: string, folderKey?: string): boolean => {
      if (readOnly) return false;
      if (!session || isSuperAdmin) return true;
      const lower = subjectName.trim().toLowerCase();
      const norm = folderKey || normalizeSubjectKey(subjectName);
      return teacherAssignedSubjectKeys.has(lower) || teacherAssignedSubjectKeys.has(norm);
    },
    [readOnly, session, isSuperAdmin, teacherAssignedSubjectKeys]
  );

  const getBannerUrl = useCallback(
    (subjectName: string, folderKey?: string): string => {
      const lower = subjectName.trim().toLowerCase();
      const norm = folderKey || normalizeSubjectKey(subjectName);
      const rawUrl = banners[lower] || banners[norm] || '';
      if (!rawUrl || brokenUrls[rawUrl]) return '';
      return rawUrl;
    },
    [banners, brokenUrls]
  );

  const markBannerBroken = useCallback((url: string) => {
    if (!url) return;
    setBrokenUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const triggerBannerUpload = useCallback((folderKey: string, folderName: string) => {
    pendingTargetRef.current = { key: folderKey, name: folderName };
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, []);

  const handleFileInputChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      const target = pendingTargetRef.current;
      pendingTargetRef.current = null;
      if (!file || !target) return;

      if (!file.type.startsWith('image/')) {
        showBannerToast('error', 'Pilih file gambar yang valid (JPG, PNG, atau WebP).');
        return;
      }

      setUploadingKey(target.key);
      try {
        const uploadedUrl = await uploadSubjectBannerToCloudinary(file);
        const lowerKey = target.name.trim().toLowerCase();
        const normKey = normalizeSubjectKey(target.name);

        // Perbarui state lokal & siarkan ke seluruh halaman agar banner langsung tampil seketika
        setBanners((prev) => {
          const next = {
            ...prev,
            [lowerKey]: uploadedUrl,
            [target.key]: uploadedUrl,
            ...(normKey ? { [normKey]: uploadedUrl } : {}),
          };
          broadcastSubjectBannersUpdate(next);
          return next;
        });
        setBrokenUrls((prev) => {
          if (!prev[uploadedUrl]) return prev;
          const next = { ...prev };
          delete next[uploadedUrl];
          return next;
        });

        await upsertSubjectBannerToSupabase(target.name, uploadedUrl);
        showBannerToast('success', `Banner folder "${target.name}" berhasil diperbarui.`);
      } catch (err) {
        showBannerToast(
          'error',
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah atau menyimpan banner mata pelajaran.'
        );
      } finally {
        setUploadingKey(null);
      }
    },
    [showBannerToast]
  );

  const handleDeleteBanner = useCallback(
    async (folderKey: string, folderName: string) => {
      if (deletingKey === folderKey || uploadingKey === folderKey) return;
      setDeletingKey(folderKey);
      try {
        await deleteSubjectBannerFromSupabase(folderName);
        const lowerKey = folderName.trim().toLowerCase();
        const normKey = normalizeSubjectKey(folderName);
        setBanners((prev) => {
          const next = { ...prev };
          delete next[folderKey];
          delete next[lowerKey];
          if (normKey) delete next[normKey];
          broadcastSubjectBannersUpdate(next);
          return next;
        });
        showBannerToast('success', `Banner folder "${folderName}" berhasil dihapus.`);
      } catch (err) {
        showBannerToast(
          'error',
          err instanceof Error
            ? err.message
            : 'Gagal menghapus banner mata pelajaran. Silakan coba lagi.'
        );
      } finally {
        setDeletingKey(null);
      }
    },
    [deletingKey, uploadingKey, showBannerToast]
  );

  return {
    banners,
    getBannerUrl,
    markBannerBroken,
    canEditBanner,
    uploadingKey,
    deletingKey,
    bannerToast,
    clearBannerToast,
    triggerBannerUpload,
    handleDeleteBanner,
    fileInputRef,
    handleFileInputChange,
  };
}
