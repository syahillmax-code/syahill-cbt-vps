import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AuthSession, BlueprintFileType, CbtDatabase, ExamBlueprint } from '../types';
import {
  detectBlueprintFileType,
  isModernDocxFile,
  uploadBlueprintFileToCloudinary,
} from '../lib/cloudinary';
import {
  deleteExamBlueprintFromSupabase,
  fetchExamBlueprintsFromSupabase,
  insertExamBlueprintToSupabase,
  parseBlueprintFileUrls,
  readLocalExamBlueprints,
} from '../lib/supabaseDb';
import { useSubjectBanners } from '../hooks/useSubjectBanners';
import { hasSuperAdminPrivileges, resolveSessionTeacher } from '../utils/accessControl';
import {
  DEFAULT_SMP_SUBJECTS,
  collectUniqueSubjects,
  isNonSubjectRoleLabel,
  normalizeSubjectKey,
  readLocalCustomSubjects,
  splitTeacherSubjects,
} from '../utils/examCategories';
import {
  SubjectBannerHeaderControls,
  SubjectBannerUploaderHost,
  SubjectFolderCard,
  type SubjectFolderPalette,
} from './SubjectFolderCard';
import { SubjectIconBadge } from './SubjectIconBadge';

interface ExamBlueprintsViewProps {
  db: CbtDatabase;
  session: AuthSession;
  readOnly?: boolean;
  studentClassName?: string;
}

const BLUEPRINTS_SYNC_EVENT = 'syahill:exam-blueprints-updated';

const CLASS_LEVEL_OPTIONS = ['Semua Kelas', 'Kelas 7', 'Kelas 8', 'Kelas 9'] as const;

const EXAM_CATEGORY_OPTIONS = [
  'ASAS',
  'PAS',
  'UAS',
  'ASAT',
  'Ulangan Harian',
  'Remedial Test',
] as const;

const BLUEPRINT_FOLDER_PALETTES: readonly SubjectFolderPalette[] = [
  {
    iconBg: 'bg-gradient-to-br from-pink-500 to-rose-500 text-white shadow-pink-500/20',
    badge: 'bg-pink-50 border-pink-200 text-pink-700',
    hoverBorder: 'hover:border-pink-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sky-500/20',
    badge: 'bg-sky-50 border-sky-200 text-sky-700',
    hoverBorder: 'hover:border-sky-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-500/20',
    badge: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    hoverBorder: 'hover:border-emerald-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-violet-500/20',
    badge: 'bg-violet-50 border-violet-200 text-violet-700',
    hoverBorder: 'hover:border-violet-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-amber-500/20',
    badge: 'bg-amber-50 border-amber-200 text-amber-800',
    hoverBorder: 'hover:border-amber-300',
  },
  {
    iconBg: 'bg-gradient-to-br from-cyan-500 to-blue-500 text-white shadow-cyan-500/20',
    badge: 'bg-cyan-50 border-cyan-200 text-cyan-700',
    hoverBorder: 'hover:border-cyan-300',
  },
];

function broadcastBlueprintsUpdate(items: ExamBlueprint[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<ExamBlueprint[]>(BLUEPRINTS_SYNC_EVENT, {
        detail: items,
      })
    );
  } catch {
    // Ignore event dispatch errors
  }
}

function formatShortDate(iso?: string): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '-';
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getBlueprintPageUrls(blueprint: ExamBlueprint): string[] {
  if (Array.isArray(blueprint.pageUrls) && blueprint.pageUrls.length > 0) {
    return blueprint.pageUrls;
  }
  return parseBlueprintFileUrls(blueprint.fileUrl);
}

function getFileTypeLabel(fileType: BlueprintFileType, pageCount = 1): string {
  switch (fileType) {
    case 'pdf':
      return 'PDF';
    case 'docx':
      return 'Word (DOCX)';
    case 'image_pages':
      return pageCount > 1 ? `Gambar (${pageCount} Halaman)` : 'Gambar (1 Halaman)';
    case 'image':
      return 'Gambar';
    default:
      return 'Dokumen';
  }
}

function buildSafeDownloadFileName(
  blueprint: ExamBlueprint,
  targetUrl?: string,
  pageNumber?: number
): string {
  const cleanTitle = blueprint.title
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '_');
  const resolvedUrl = targetUrl || getBlueprintPageUrls(blueprint)[0] || blueprint.fileUrl;
  const urlPath = resolvedUrl.split('?')[0] || '';
  const urlExtMatch = urlPath.match(/\.([a-zA-Z0-9]{2,5})$/);
  let ext = urlExtMatch ? urlExtMatch[1].toLowerCase() : '';
  if (!ext) {
    if (blueprint.fileType === 'pdf') ext = 'pdf';
    else if (blueprint.fileType === 'docx') ext = 'docx';
    else if (blueprint.fileType === 'image' || blueprint.fileType === 'image_pages') ext = 'jpg';
  }
  const base = cleanTitle || `Kisi_Kisi_${blueprint.subjectName.replace(/\s+/g, '_')}`;
  const pageSuffix = pageNumber ? `_hal_${pageNumber}` : '';
  return ext ? `${base}${pageSuffix}.${ext}` : `${base}${pageSuffix}`;
}

function buildCloudinaryDownloadUrl(url: string): string {
  if (url.includes('/upload/') && !url.includes('/fl_attachment')) {
    return url.replace('/upload/', '/upload/fl_attachment/');
  }
  return url;
}

function inferGradeFilterFromStudentClass(className?: string): string {
  if (!className) return 'ALL';
  if (/\b(7|vii)\b/i.test(className) || /^7[a-z]/i.test(className.trim())) return 'Kelas 7';
  if (/\b(8|viii)\b/i.test(className) || /^8[a-z]/i.test(className.trim())) return 'Kelas 8';
  if (/\b(9|ix)\b/i.test(className) || /^9[a-z]/i.test(className.trim())) return 'Kelas 9';
  return 'ALL';
}

export const ExamBlueprintsView: React.FC<ExamBlueprintsViewProps> = ({
  db,
  session,
  readOnly = false,
  studentClassName,
}) => {
  const [blueprints, setBlueprints] = useState<ExamBlueprint[]>(() =>
    readLocalExamBlueprints()
  );
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [selectedSubjectKey, setSelectedSubjectKey] = useState<string | null>(null);
  const [folderSearch, setFolderSearch] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // Upload modal state
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadClassLevel, setUploadClassLevel] = useState<string>('Semua Kelas');
  const [uploadExamCategory, setUploadExamCategory] = useState<string>('ASAS');
  const [uploadStage, setUploadStage] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadFileInputRef = useRef<HTMLInputElement | null>(null);

  // Preview & delete modal state
  const [previewTarget, setPreviewTarget] = useState<ExamBlueprint | null>(null);
  const [previewAltViewer, setPreviewAltViewer] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(100);
  const [previewActivePage, setPreviewActivePage] = useState(1);
  const [previewBrokenUrls, setPreviewBrokenUrls] = useState<Record<string, boolean>>({});
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExamBlueprint | null>(null);
  const [deleting, setDeleting] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (type === 'success') {
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 4500);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadBlueprints = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    const result = await fetchExamBlueprintsFromSupabase();
    setBlueprints(result.items);
    setSyncError(result.error ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchExamBlueprintsFromSupabase().then((result) => {
      if (!active) return;
      setBlueprints(result.items);
      setSyncError(result.error ?? null);
      setLoading(false);
    });

    const handleSync = (ev: Event) => {
      const detail = (ev as CustomEvent<ExamBlueprint[]>).detail;
      if (Array.isArray(detail)) {
        setBlueprints(detail);
      } else {
        setBlueprints(readLocalExamBlueprints());
      }
    };
    window.addEventListener(BLUEPRINTS_SYNC_EVENT, handleSync);
    return () => {
      active = false;
      window.removeEventListener(BLUEPRINTS_SYNC_EVENT, handleSync);
    };
  }, []);

  // Re-use banner synchronization untouched from subject_banners
  const {
    getBannerUrl,
    markBannerBroken,
    canEditBanner,
    uploadingKey: uploadingBannerKey,
    deletingKey: deletingBannerKey,
    bannerToast,
    clearBannerToast,
    triggerBannerUpload,
    handleDeleteBanner,
    fileInputRef: bannerFileInputRef,
    handleFileInputChange: handleBannerFileChange,
  } = useSubjectBanners({
    session,
    teachers: db.teachers,
    readOnly,
  });

  // Role & subject-level authorization (Super Admin = all subjects, Teacher = assigned subjects only)
  const matchedTeacher = useMemo(
    () => (readOnly ? undefined : resolveSessionTeacher(session, db.teachers)),
    [readOnly, session, db.teachers]
  );

  const isSuperAdmin = useMemo(
    () => (!readOnly ? hasSuperAdminPrivileges(session, db.teachers) : false),
    [readOnly, session, db.teachers]
  );

  const teacherAssignedSubjectKeys = useMemo(() => {
    const keys = new Set<string>();
    if (readOnly) return keys;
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
  }, [readOnly, matchedTeacher, session?.subtitle]);

  const canManageSubject = useCallback(
    (subjectName: string, folderKey?: string): boolean => {
      if (readOnly) return false;
      if (isSuperAdmin) return true;
      const lower = subjectName.trim().toLowerCase();
      const norm = folderKey || normalizeSubjectKey(subjectName);
      return teacherAssignedSubjectKeys.has(lower) || teacherAssignedSubjectKeys.has(norm);
    },
    [readOnly, isSuperAdmin, teacherAssignedSubjectKeys]
  );

  const uploaderDisplayName = useMemo(() => {
    if (matchedTeacher?.name) return matchedTeacher.name;
    return session.name || 'Admin';
  }, [matchedTeacher, session.name]);

  // Build unified subject folder list matching ExamManagerView & QuestionBankView
  const subjectFolders = useMemo(() => {
    const uniqueSubjects = collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...(db.settings.customSubjects ?? []),
      ...readLocalCustomSubjects(),
      ...db.exams.map((ex) => ex.subject),
      ...db.questions.map((q) => q.subject),
      ...db.teachers.flatMap((t) => splitTeacherSubjects(t.subject)),
      ...blueprints.map((b) => b.subjectName),
    ]);

    const blueprintsByKey = new Map<string, ExamBlueprint[]>();
    for (const bp of blueprints) {
      const key = normalizeSubjectKey(bp.subjectName) || bp.subjectName.trim().toLowerCase();
      if (!key) continue;
      const existing = blueprintsByKey.get(key) ?? [];
      existing.push(bp);
      blueprintsByKey.set(key, existing);
    }

    return uniqueSubjects.map((name) => {
      const key = normalizeSubjectKey(name) || name.trim().toLowerCase();
      const items = blueprintsByKey.get(key) ?? [];
      return {
        key,
        name,
        blueprints: items,
      };
    });
  }, [db.settings.customSubjects, db.exams, db.questions, db.teachers, blueprints]);

  const filteredFolders = useMemo(() => {
    const q = folderSearch.trim().toLowerCase();
    if (!q) return subjectFolders;
    return subjectFolders.filter((folder) => {
      if (folder.name.toLowerCase().includes(q)) return true;
      return folder.blueprints.some(
        (bp) =>
          bp.title.toLowerCase().includes(q) ||
          bp.examCategory.toLowerCase().includes(q) ||
          bp.classLevel.toLowerCase().includes(q)
      );
    });
  }, [subjectFolders, folderSearch]);

  const activeFolder = useMemo(
    () => subjectFolders.find((f) => f.key === selectedSubjectKey) ?? null,
    [subjectFolders, selectedSubjectKey]
  );

  const canManageActiveFolder = useMemo(
    () => (activeFolder ? canManageSubject(activeFolder.name, activeFolder.key) : false),
    [activeFolder, canManageSubject]
  );

  const studentGradeHint = useMemo(
    () => inferGradeFilterFromStudentClass(studentClassName),
    [studentClassName]
  );

  const filteredBlueprints = useMemo(() => {
    if (!activeFolder) return [];
    const q = itemSearch.trim().toLowerCase();
    return activeFolder.blueprints.filter((bp) => {
      if (classFilter !== 'ALL') {
        if (readOnly && classFilter === 'MY_CLASS' && studentGradeHint !== 'ALL') {
          const level = bp.classLevel.trim().toLowerCase();
          if (level !== 'semua kelas' && level !== studentGradeHint.toLowerCase()) {
            return false;
          }
        } else if (bp.classLevel.trim().toLowerCase() !== classFilter.toLowerCase()) {
          return false;
        }
      }
      if (
        categoryFilter !== 'ALL' &&
        bp.examCategory.trim().toLowerCase() !== categoryFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        bp.title.toLowerCase().includes(q) ||
        bp.classLevel.toLowerCase().includes(q) ||
        bp.examCategory.toLowerCase().includes(q) ||
        bp.uploadedBy.toLowerCase().includes(q)
      );
    });
  }, [activeFolder, itemSearch, classFilter, categoryFilter, readOnly, studentGradeHint]);

  const openFolder = (folderKey: string) => {
    setSelectedSubjectKey(folderKey);
    setItemSearch('');
    setClassFilter('ALL');
    setCategoryFilter('ALL');
  };

  const openUploadModal = () => {
    if (!activeFolder || !canManageActiveFolder) return;
    setUploadFile(null);
    setUploadTitle('');
    setUploadClassLevel('Semua Kelas');
    setUploadExamCategory('ASAS');
    setUploadError(null);
    setUploadStage('');
    setUploadModalOpen(true);
  };

  const handleSelectUploadFile = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setUploadFile(null);
      return;
    }
    const detected = detectBlueprintFileType(file);
    if (detected === 'other') {
      setUploadError(
        'Format file tidak didukung. Pilih file PDF (.pdf), Word (.doc/.docx), atau Gambar (.jpg/.png).'
      );
      setUploadFile(null);
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setUploadError('Ukuran file maksimal 25 MB.');
      setUploadFile(null);
      return;
    }
    setUploadFile(file);
    if (!uploadTitle.trim()) {
      const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (baseName) setUploadTitle(baseName);
    }
  };

  const handleSubmitUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFolder || !canManageActiveFolder || uploading) return;
    if (!uploadFile) {
      setUploadError('Silakan pilih file kisi-kisi terlebih dahulu.');
      return;
    }
    const cleanedTitle = uploadTitle.trim();
    if (!cleanedTitle) {
      setUploadError('Judul kisi-kisi wajib diisi.');
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const uploaded = await uploadBlueprintFileToCloudinary(uploadFile, {
        onProgress: (stage) => setUploadStage(stage),
      });

      setUploadStage('Menyimpan data ke database...');
      const created = await insertExamBlueprintToSupabase({
        subjectName: activeFolder.name,
        title: cleanedTitle,
        classLevel: uploadClassLevel,
        examCategory: uploadExamCategory,
        fileUrl: uploaded.secureUrl,
        fileType: uploaded.dbFileType,
        uploadedBy: uploaderDisplayName,
      });

      setBlueprints((prev) => {
        const next = [created, ...prev.filter((item) => item.id !== created.id)];
        broadcastBlueprintsUpdate(next);
        return next;
      });

      setUploadModalOpen(false);
      if (uploaded.fileType === 'image_pages') {
        showToast(
          'success',
          `Kisi-kisi "${created.title}" berhasil dikonversi (${uploaded.pageCount} halaman, ${formatFileSize(uploaded.totalCompressedBytes)}) dan diunggah.`
        );
      } else if (uploaded.fileType === 'image') {
        showToast(
          'success',
          `Kisi-kisi "${created.title}" berhasil dikompres (${formatFileSize(uploaded.totalCompressedBytes)}) dan diunggah.`
        );
      } else {
        showToast('success', `Kisi-kisi "${created.title}" berhasil diunggah.`);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah kisi-kisi ujian. Silakan coba lagi.'
      );
    } finally {
      setUploading(false);
      setUploadStage('');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting || readOnly) return;
    if (!canManageSubject(deleteTarget.subjectName)) return;

    setDeleting(true);
    try {
      await deleteExamBlueprintFromSupabase(deleteTarget.id);
      setBlueprints((prev) => {
        const next = prev.filter((item) => item.id !== deleteTarget.id);
        broadcastBlueprintsUpdate(next);
        return next;
      });
      if (previewTarget?.id === deleteTarget.id) {
        setPreviewTarget(null);
      }
      showToast('success', `Kisi-kisi "${deleteTarget.title}" berhasil dihapus.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Gagal menghapus kisi-kisi ujian.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const triggerSingleFileDownload = async (url: string, fileName: string) => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Direct fetch failed');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch {
      const anchor = document.createElement('a');
      anchor.href = buildCloudinaryDownloadUrl(url);
      anchor.download = fileName;
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    }
  };

  const handleDownloadBlueprint = async (
    blueprint: ExamBlueprint,
    singlePageIndex?: number
  ) => {
    if (downloadingId === blueprint.id) return;
    const urls = getBlueprintPageUrls(blueprint);
    if (urls.length === 0) return;

    setDownloadingId(blueprint.id);
    try {
      if (typeof singlePageIndex === 'number' && urls[singlePageIndex]) {
        const fileName = buildSafeDownloadFileName(
          blueprint,
          urls[singlePageIndex],
          urls.length > 1 ? singlePageIndex + 1 : undefined
        );
        await triggerSingleFileDownload(urls[singlePageIndex], fileName);
      } else if (urls.length === 1) {
        const fileName = buildSafeDownloadFileName(blueprint, urls[0]);
        await triggerSingleFileDownload(urls[0], fileName);
      } else {
        for (let i = 0; i < urls.length; i++) {
          const fileName = buildSafeDownloadFileName(blueprint, urls[i], i + 1);
          await triggerSingleFileDownload(urls[i], fileName);
          if (i < urls.length - 1) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 260));
          }
        }
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const openPreview = (blueprint: ExamBlueprint) => {
    setPreviewAltViewer(false);
    setPreviewFullscreen(false);
    setPreviewZoom(100);
    setPreviewActivePage(1);
    setPreviewBrokenUrls({});
    setPreviewTarget(blueprint);
  };

  const closePreview = () => {
    setPreviewFullscreen(false);
    setPreviewTarget(null);
  };

  useEffect(() => {
    if (!previewTarget && !uploadModalOpen && !deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteTarget && !deleting) {
        setDeleteTarget(null);
      } else if (uploadModalOpen && !uploading) {
        setUploadModalOpen(false);
      } else if (previewTarget) {
        if (previewFullscreen) {
          setPreviewFullscreen(false);
        } else {
          setPreviewTarget(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewTarget, previewFullscreen, uploadModalOpen, uploading, deleteTarget, deleting]);

  const renderFileTypeIcon = (fileType: BlueprintFileType) => {
    if (fileType === 'pdf') {
      return (
        <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200/80 text-rose-600 flex items-center justify-center shrink-0">
          <FileText className="w-5 h-5" />
        </div>
      );
    }
    if (fileType === 'docx') {
      return (
        <div className="w-11 h-11 rounded-xl bg-sky-50 border border-sky-200/80 text-sky-600 flex items-center justify-center shrink-0">
          <FileSpreadsheet className="w-5 h-5" />
        </div>
      );
    }
    if (fileType === 'image' || fileType === 'image_pages') {
      return (
        <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-600 flex items-center justify-center shrink-0">
          <FileImage className="w-5 h-5" />
        </div>
      );
    }
    return (
      <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center shrink-0">
        <ClipboardCheck className="w-5 h-5" />
      </div>
    );
  };

  const handleGalleryScroll = (e: React.UIEvent<HTMLDivElement>, totalPages: number) => {
    if (totalPages <= 1) return;
    const el = e.currentTarget;
    const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
    const ratio = Math.max(0, Math.min(1, el.scrollTop / maxScroll));
    const estimated = Math.min(totalPages, Math.max(1, Math.round(ratio * (totalPages - 1)) + 1));
    if (estimated !== previewActivePage) {
      setPreviewActivePage(estimated);
    }
  };

  const renderPreviewContent = (bp: ExamBlueprint) => {
    const urls = getBlueprintPageUrls(bp);
    const firstUrl = urls[0] || bp.fileUrl;

    if (bp.fileType === 'image_pages' || bp.fileType === 'image' || urls.length > 1) {
      const totalPages = urls.length;
      const baseWidthPx = previewFullscreen ? 1120 : 820;
      const zoomedWidthPx = Math.round((baseWidthPx * previewZoom) / 100);

      return (
        <div className="w-full h-full flex flex-col bg-slate-100/90">
          {/* Sub-toolbar: Page Indicator & Zoom Controls */}
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="font-semibold text-slate-700 tabular-nums">
              {totalPages > 1
                ? `Halaman ${previewActivePage} dari ${totalPages}`
                : 'Halaman 1 dari 1'}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewZoom((z) => Math.max(70, z - 15))}
                disabled={previewZoom <= 70}
                title="Perkecil tampilan"
                aria-label="Perkecil tampilan"
                className="p-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 cursor-pointer disabled:opacity-40"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-[46px] text-center font-mono font-bold text-slate-700 tabular-nums">
                {previewZoom}%
              </span>
              <button
                type="button"
                onClick={() => setPreviewZoom((z) => Math.min(200, z + 15))}
                disabled={previewZoom >= 200}
                title="Perbesar tampilan"
                aria-label="Perbesar tampilan"
                className="p-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 cursor-pointer disabled:opacity-40"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {previewZoom !== 100 && (
                <button
                  type="button"
                  onClick={() => setPreviewZoom(100)}
                  title="Reset zoom ke 100%"
                  className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Vertical Document Pages */}
          <div
            onScroll={(e) => handleGalleryScroll(e, totalPages)}
            className="flex-1 overflow-auto p-3 sm:p-6"
          >
            <div className="flex flex-col items-center gap-5 min-w-fit mx-auto">
              {urls.map((pageUrl, idx) => {
                const pageNum = idx + 1;
                const isBroken = Boolean(previewBrokenUrls[pageUrl]);
                return (
                  <div
                    key={`${bp.id}-p-${pageNum}`}
                    style={{ width: `${zoomedWidthPx}px`, maxWidth: previewZoom <= 100 ? '100%' : 'none' }}
                    className="bg-white rounded-xl border border-slate-200/90 shadow-md overflow-hidden"
                  >
                    <div className="px-3.5 py-2 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 tabular-nums">
                      <span>
                        Halaman {pageNum} dari {totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDownloadBlueprint(bp, idx)}
                        className="text-sky-700 hover:text-sky-900 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Unduh Hal. {pageNum}</span>
                      </button>
                    </div>

                    {isBroken ? (
                      <div className="p-8 text-center space-y-2">
                        <FileImage className="w-10 h-10 text-slate-300 mx-auto" />
                        <p className="text-xs font-semibold text-slate-600">
                          Halaman {pageNum} gagal dimuat.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleDownloadBlueprint(bp, idx)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Unduh Halaman</span>
                        </button>
                      </div>
                    ) : (
                      <img
                        src={pageUrl}
                        alt={`${bp.title} — Halaman ${pageNum} dari ${totalPages}`}
                        loading={idx < 2 ? 'eager' : 'lazy'}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setPreviewBrokenUrls((prev) => ({ ...prev, [pageUrl]: true }))
                        }
                        className="w-full h-auto block bg-white select-none"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    if (bp.fileType === 'pdf') {
      const iframeSrc = previewAltViewer
        ? `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(firstUrl)}`
        : firstUrl;
      return (
        <div className="w-full h-full flex flex-col bg-slate-100">
          <iframe
            key={iframeSrc}
            src={iframeSrc}
            title={`Pratinjau ${bp.title}`}
            className="w-full flex-1 border-0 bg-white"
          />
          <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Jika PDF tidak muncul di perangkat ini, coba ganti mode viewer atau unduh file.
            </span>
            <button
              type="button"
              onClick={() => setPreviewAltViewer((v) => !v)}
              className="text-sky-700 hover:text-sky-900 font-semibold cursor-pointer whitespace-nowrap"
            >
              {previewAltViewer ? 'Gunakan Viewer Langsung' : 'Gunakan Viewer Google Docs'}
            </button>
          </div>
        </div>
      );
    }

    if (bp.fileType === 'docx') {
      const iframeSrc = previewAltViewer
        ? `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(firstUrl)}`
        : `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(firstUrl)}`;
      return (
        <div className="w-full h-full flex flex-col bg-slate-100">
          <iframe
            key={iframeSrc}
            src={iframeSrc}
            title={`Pratinjau ${bp.title}`}
            className="w-full flex-1 border-0 bg-white"
          />
          <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>Pratinjau dokumen Word (DOCX) secara langsung.</span>
            <button
              type="button"
              onClick={() => setPreviewAltViewer((v) => !v)}
              className="text-sky-700 hover:text-sky-900 font-semibold cursor-pointer whitespace-nowrap"
            >
              {previewAltViewer ? 'Gunakan Office Online Viewer' : 'Gunakan Viewer Google Docs'}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-3">
        <FileText className="w-12 h-12 text-slate-300" />
        <p className="text-sm font-semibold text-slate-700">
          Format file ini tidak mendukung pratinjau langsung.
        </p>
        <button
          type="button"
          onClick={() => void handleDownloadBlueprint(bp)}
          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Unduh File</span>
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <SubjectBannerUploaderHost
        fileInputRef={bannerFileInputRef}
        onFileChange={handleBannerFileChange}
        toast={bannerToast}
        onDismissToast={clearBannerToast}
      />

      {toast && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 border ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-md hover:bg-black/5 cursor-pointer shrink-0"
            aria-label="Tutup notifikasi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {syncError && (
        <div className="rounded-xl px-4 py-2.5 bg-amber-50 border border-amber-200 text-amber-800 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Sinkronisasi tabel exam_blueprints: {syncError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadBlueprints(true)}
            className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold cursor-pointer whitespace-nowrap"
          >
            Coba Muat Ulang
          </button>
        </div>
      )}

      {/* VIEW 1: SUBJECT FOLDER GRID */}
      {!activeFolder ? (
        <div className="space-y-5">
          {/* Header Toolbar */}
          <div className="cbt-surface rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm shrink-0">
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-900 font-display leading-tight">
                    Kisi-Kisi Ujian
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {readOnly
                      ? 'Pilih folder mata pelajaran untuk melihat pratinjau atau mengunduh kisi-kisi ujian.'
                      : isSuperAdmin
                        ? 'Kelola dokumen kisi-kisi ujian untuk seluruh mata pelajaran.'
                        : 'Pilih folder mata pelajaran untuk melihat atau mengunggah kisi-kisi pada mapel yang Anda ampu.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 pt-1 tabular-nums">
                <span>
                  <strong className="text-slate-800">{subjectFolders.length}</strong> Folder Mapel
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-800">{blueprints.length}</strong> Total File
                  Kisi-Kisi
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div className="relative flex-1 sm:flex-initial sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                  placeholder="Cari mapel atau judul kisi-kisi..."
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-100 transition-all"
                />
                {folderSearch && (
                  <button
                    type="button"
                    onClick={() => setFolderSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => void loadBlueprints(true)}
                disabled={loading}
                title="Muat ulang daftar kisi-kisi"
                className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>
          </div>

          {/* Folder Cards Grid */}
          {loading && blueprints.length === 0 && subjectFolders.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div
                  key={i}
                  className="h-44 rounded-2xl bg-white/80 border border-slate-200/80 animate-pulse"
                />
              ))}
            </div>
          ) : filteredFolders.length === 0 ? (
            <div className="cbt-surface rounded-2xl p-10 text-center space-y-2">
              <FolderOpen className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-800">
                Folder mata pelajaran tidak ditemukan
              </h3>
              <p className="text-xs text-slate-500">
                Coba kata kunci pencarian lain untuk menemukan mata pelajaran atau kisi-kisi.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredFolders.map((folder, idx) => {
                const palette =
                  BLUEPRINT_FOLDER_PALETTES[idx % BLUEPRINT_FOLDER_PALETTES.length];
                const fileCount = folder.blueprints.length;
                const bannerUrl = getBannerUrl(folder.name, folder.key);
                const teacherOwns = !readOnly && !isSuperAdmin && canManageSubject(folder.name, folder.key);

                return (
                  <SubjectFolderCard
                    key={folder.key}
                    folderName={folder.name}
                    paletteIndex={idx}
                    palette={palette}
                    bannerUrl={bannerUrl}
                    onBannerError={markBannerBroken}
                    onClick={() => openFolder(folder.key)}
                    bottomBadges={
                      <>
                        <span
                          className={`px-2 py-0.5 rounded-lg border ${
                            fileCount > 0
                              ? palette.badge
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          {fileCount} File Kisi-Kisi
                        </span>
                        {teacherOwns && (
                          <span className="px-2 py-0.5 rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-700">
                            Mapel Diampu
                          </span>
                        )}
                      </>
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* VIEW 2: INSIDE SUBJECT FOLDER */
        <div className="space-y-5">
          {/* Folder Header */}
          <div className="cbt-surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedSubjectKey(null)}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Semua Mapel</span>
                </button>
                <SubjectIconBadge
                  subject={activeFolder.name}
                  paletteIndex={Math.max(
                    0,
                    subjectFolders.findIndex((f) => f.key === activeFolder.key)
                  )}
                  size="md"
                />
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-900 font-display truncate">
                    Kisi-Kisi {activeFolder.name}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5 tabular-nums">
                    <span>{activeFolder.blueprints.length} file tersedia</span>
                    {!readOnly && !canManageActiveFolder && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Lock className="w-3 h-3" />
                          <span>Hanya lihat (bukan mapel yang diampu)</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!readOnly && (
                  <SubjectBannerHeaderControls
                    folderName={activeFolder.name}
                    bannerUrl={getBannerUrl(activeFolder.name, activeFolder.key)}
                    canEdit={canEditBanner(activeFolder.name, activeFolder.key)}
                    isUploading={uploadingBannerKey === activeFolder.key}
                    isDeleting={deletingBannerKey === activeFolder.key}
                    onUpload={() => triggerBannerUpload(activeFolder.key, activeFolder.name)}
                    onDelete={() => void handleDeleteBanner(activeFolder.key, activeFolder.name)}
                  />
                )}
                {!readOnly && canManageActiveFolder && (
                  <button
                    type="button"
                    onClick={openUploadModal}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap transition-opacity"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Upload Kisi-Kisi</span>
                  </button>
                )}
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="pt-3 border-t border-slate-200/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setClassFilter('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    classFilter === 'ALL'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                  }`}
                >
                  Semua
                </button>
                {readOnly && studentGradeHint !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setClassFilter('MY_CLASS')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      classFilter === 'MY_CLASS'
                        ? 'bg-pink-600 text-white'
                        : 'bg-pink-50 hover:bg-pink-100 text-pink-700'
                    }`}
                  >
                    Sesuai Kelasku ({studentGradeHint})
                  </button>
                )}
                {CLASS_LEVEL_OPTIONS.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setClassFilter(cls)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      classFilter === cls
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                    }`}
                  >
                    {cls}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter kategori ujian"
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-pink-400 cursor-pointer"
                >
                  <option value="ALL">Semua Kategori</option>
                  {EXAM_CATEGORY_OPTIONS.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="Cari judul kisi-kisi..."
                    className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-pink-400"
                  />
                  {itemSearch && (
                    <button
                      type="button"
                      onClick={() => setItemSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Hapus pencarian"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Blueprint Files List */}
          {filteredBlueprints.length === 0 ? (
            <div className="cbt-surface rounded-2xl p-10 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <ClipboardCheck className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-800">
                  {activeFolder.blueprints.length === 0
                    ? `Belum ada file kisi-kisi untuk ${activeFolder.name}`
                    : 'Tidak ada kisi-kisi yang cocok dengan filter'}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {activeFolder.blueprints.length === 0
                    ? canManageActiveFolder
                      ? 'Unggah dokumen PDF, DOCX, atau gambar kisi-kisi agar dapat langsung dilihat dan diunduh oleh siswa.'
                      : 'Kisi-kisi ujian untuk mata pelajaran ini belum diunggah oleh guru pengampu.'
                    : 'Coba ubah filter kelas, kategori ujian, atau kata kunci pencarian.'}
                </p>
              </div>
              {activeFolder.blueprints.length === 0 && !readOnly && canManageActiveFolder && (
                <button
                  type="button"
                  onClick={openUploadModal}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Kisi-Kisi Pertama</span>
                </button>
              )}
            </div>
          ) : (
            <div className="cbt-surface rounded-2xl divide-y divide-slate-200/70 overflow-hidden">
              {filteredBlueprints.map((bp) => {
                const isDownloading = downloadingId === bp.id;
                const pageCount = getBlueprintPageUrls(bp).length;
                return (
                  <div
                    key={bp.id}
                    className="p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      {renderFileTypeIcon(bp.fileType)}
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="text-sm font-bold text-slate-900 leading-snug break-words">
                          {bp.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                          <span className="font-semibold text-slate-700">{bp.classLevel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-pink-700">{bp.examCategory}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getFileTypeLabel(bp.fileType, pageCount)}</span>
                          <span aria-hidden="true">·</span>
                          <span>Oleh {bp.uploadedBy}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDate(bp.createdAt)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openPreview(bp)}
                        className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200/80 text-sky-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Lihat / Pratinjau</span>
                      </button>

                      <button
                        type="button"
                        disabled={isDownloading}
                        onClick={() => void handleDownloadBlueprint(bp)}
                        className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-60"
                      >
                        {isDownloading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>{isDownloading ? 'Mengunduh...' : 'Unduh'}</span>
                      </button>

                      {!readOnly && canManageActiveFolder && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(bp)}
                          title={`Hapus kisi-kisi "${bp.title}"`}
                          className="px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-rose-600 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: UPLOAD KISI-KISI */}
      {uploadModalOpen && activeFolder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-blueprint-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => {
            if (!uploading) setUploadModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="upload-blueprint-title"
                  className="text-base font-bold text-slate-900 font-display truncate"
                >
                  Upload Kisi-Kisi — {activeFolder.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  File Word (.docx) otomatis dikonversi menjadi gambar JPG per halaman; gambar
                  JPG/PNG otomatis dikompres agar ringan di tablet siswa.
                </p>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setUploadModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitUpload(e)} className="p-5 space-y-4">
              {/* File Dropzone */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  File Kisi-Kisi <span className="text-rose-500">*</span>
                </label>
                <input
                  ref={uploadFileInputRef}
                  type="file"
                  accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp"
                  onChange={(e) => handleSelectUploadFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => uploadFileInputRef.current?.click()}
                  className={`w-full rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer disabled:opacity-60 ${
                    uploadFile
                      ? 'border-emerald-300 bg-emerald-50/50'
                      : 'border-slate-300 hover:border-pink-400 bg-slate-50/70 hover:bg-pink-50/30'
                  }`}
                >
                  {uploadFile ? (
                    <div className="space-y-1">
                      <div className="text-xs font-bold text-emerald-800 break-all">
                        {uploadFile.name}
                      </div>
                      <div className="text-[11px] text-emerald-700 tabular-nums">
                        {getFileTypeLabel(detectBlueprintFileType(uploadFile))} ·{' '}
                        {formatFileSize(uploadFile.size)} · Klik untuk mengganti file
                      </div>
                      {isModernDocxFile(uploadFile) && (
                        <div className="text-[11px] font-medium text-sky-700 pt-0.5">
                          Akan dikonversi otomatis menjadi gambar JPG terkompresi per halaman
                        </div>
                      )}
                      {detectBlueprintFileType(uploadFile) === 'image' && (
                        <div className="text-[11px] font-medium text-sky-700 pt-0.5">
                          Akan dikompres otomatis ke JPEG ringan (lebar maks. 1200px)
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Upload className="w-6 h-6 text-slate-400 mx-auto" />
                      <div className="text-xs font-semibold text-slate-700">
                        Klik untuk memilih file Word (.docx), PDF, atau Gambar (JPG/PNG)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Maksimal ukuran file 25 MB · Kompresi &amp; konversi otomatis
                      </div>
                    </div>
                  )}
                </button>
              </div>

              {/* Title Input */}
              <div>
                <label
                  htmlFor="bp-title-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Judul Kisi-Kisi <span className="text-rose-500">*</span>
                </label>
                <input
                  id="bp-title-input"
                  type="text"
                  required
                  disabled={uploading}
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder={`Contoh: Kisi-Kisi ASAS ${activeFolder.name} Semester Ganjil`}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-100"
                />
              </div>

              {/* Class & Category Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="bp-class-select"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Kelas / Tingkat
                  </label>
                  <select
                    id="bp-class-select"
                    disabled={uploading}
                    value={uploadClassLevel}
                    onChange={(e) => setUploadClassLevel(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-pink-400 cursor-pointer"
                  >
                    {CLASS_LEVEL_OPTIONS.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="bp-category-select"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Kategori Ujian
                  </label>
                  <select
                    id="bp-category-select"
                    disabled={uploading}
                    value={uploadExamCategory}
                    onChange={(e) => setUploadExamCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-pink-400 cursor-pointer"
                  >
                    {EXAM_CATEGORY_OPTIONS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {uploading && uploadStage && (
                <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs font-semibold text-sky-800 flex items-center gap-2.5">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-sky-600" />
                  <span>{uploadStage}</span>
                </div>
              )}

              {uploadError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setUploadModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={uploading || !uploadFile || !uploadTitle.trim()}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{uploadStage || 'Mengunggah...'}</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Simpan &amp; Unggah</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: PRATINJAU FILE KISI-KISI */}
      {previewTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-blueprint-title"
          className={
            previewFullscreen
              ? 'fixed inset-0 z-50 bg-slate-950/90'
              : 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-xs'
          }
          onClick={() => {
            if (!previewFullscreen) closePreview();
          }}
        >
          <div
            className={
              previewFullscreen
                ? 'fixed inset-0 w-screen h-screen max-w-none rounded-none z-50 bg-white overflow-hidden flex flex-col'
                : 'w-full max-w-5xl h-[88vh] rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col'
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
              <div className="min-w-0 flex-1">
                <h3
                  id="preview-blueprint-title"
                  className="text-sm sm:text-base font-bold text-slate-900 font-display truncate"
                >
                  {previewTarget.title}
                </h3>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5 tabular-nums">
                  <span>{previewTarget.subjectName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{previewTarget.classLevel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{previewTarget.examCategory}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {getFileTypeLabel(
                      previewTarget.fileType,
                      getBlueprintPageUrls(previewTarget).length
                    )}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewFullscreen((v) => !v)}
                  title={
                    previewFullscreen
                      ? 'Keluar dari mode layar penuh (Esc)'
                      : 'Tampilkan pratinjau layar penuh'
                  }
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    previewFullscreen
                      ? 'bg-pink-50 hover:bg-pink-100 border-pink-200 text-pink-700'
                      : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                  }`}
                >
                  {previewFullscreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Keluar Full Screen</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Full Screen</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={downloadingId === previewTarget.id}
                  onClick={() => void handleDownloadBlueprint(previewTarget)}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  {downloadingId === previewTarget.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {getBlueprintPageUrls(previewTarget).length > 1
                      ? 'Unduh Semua Halaman'
                      : 'Unduh'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  className="p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                  aria-label="Tutup pratinjau"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0">{renderPreviewContent(previewTarget)}</div>
          </div>
        </div>
      )}

      {/* MODAL 3: KONFIRMASI HAPUS */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-blueprint-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3
                id="delete-blueprint-title"
                className="text-base font-bold text-slate-900 font-display"
              >
                Hapus File Kisi-Kisi?
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Kisi-kisi <strong className="text-slate-900">"{deleteTarget.title}"</strong> (
                {deleteTarget.subjectName} · {deleteTarget.classLevel}) akan dihapus permanen dari
                daftar kisi-kisi guru dan siswa.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Kisi-Kisi</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
