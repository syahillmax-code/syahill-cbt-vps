import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AuthSession, CbtDatabase, SchoolClass, Student } from '../types';
import { hasSuperAdminPrivileges } from '../utils/accessControl';
import {
  DEFAULT_STUDENT_PASSWORD,
  generateUniqueFirstNameUsername,
} from '../data/kelas7StudentsSeed';
import {
  isCloudinaryUrl,
  uploadStudentPhotoToCloudinary,
} from '../lib/cloudinary';
import {
  downloadStudentExcelTemplate,
  parseStudentsFromExcelFile,
} from '../utils/importers';
import { ProfilePhotoCropModal } from './ProfilePhotoCropModal';

/* ===================== DATA KELAS VIEW ===================== */

interface DataKelasViewProps {
  db: CbtDatabase;
  onCreateClass: (cls: Omit<SchoolClass, 'id'>) => Promise<void>;
  onUpdateClass: (id: string, patch: Partial<SchoolClass>) => Promise<void>;
  onDeleteClass: (id: string) => Promise<void>;
}

export const DataKelasView: React.FC<DataKelasViewProps> = ({
  db,
  onCreateClass,
  onUpdateClass,
  onDeleteClass,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SchoolClass | null>(null);
  const [name, setName] = useState('');
  const [grade, setGrade] = useState('Kelas X');
  const [homeroomTeacher, setHomeroomTeacher] = useState('');
  const [academicYear, setAcademicYear] = useState(db.settings.academicYear);

  const openModal = (cls?: SchoolClass) => {
    if (cls) {
      setEditing(cls);
      setName(cls.name);
      setGrade(cls.grade);
      setHomeroomTeacher(cls.homeroomTeacher);
      setAcademicYear(cls.academicYear);
    } else {
      setEditing(null);
      setName('');
      setGrade('Kelas X');
      setHomeroomTeacher('');
      setAcademicYear(db.settings.academicYear);
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      await onUpdateClass(editing.id, { name, grade, homeroomTeacher, academicYear });
    } else {
      await onCreateClass({ name, grade, homeroomTeacher, academicYear });
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 font-display">Manajemen Data Kelas</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Total {db.classes.length} rombongan belajar aktif untuk tahun ajaran {db.settings.academicYear}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-sm shadow-pink-500/20"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Kelas</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {db.classes.map((cls) => {
          const count = db.students.filter(
            (s) =>
              s.classId === cls.id ||
              s.className.trim().toLowerCase() === cls.name.trim().toLowerCase()
          ).length;
          return (
            <div key={cls.id} className="cbt-surface rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 font-display">{cls.name}</h3>
                    <div className="text-xs text-slate-500">{cls.grade} · TA {cls.academicYear}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openModal(cls)}
                    className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteClass(cls.id)}
                    className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/70 flex items-center justify-between text-xs">
                <span className="text-slate-500">Wali: {cls.homeroomTeacher || '-'}</span>
                <span className="font-bold text-blue-700 tabular-nums">{count} siswa</span>
              </div>
            </div>
          );
        })}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <form
            onSubmit={handleSave}
            className="cbt-surface rounded-3xl w-full max-w-md p-6 space-y-4 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Kelas' : 'Tambah Kelas Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nama Kelas</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: XII IPA 1"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Tingkat</label>
              <input
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Wali Kelas</label>
              <input
                value={homeroomTeacher}
                onChange={(e) => setHomeroomTeacher(e.target.value)}
                placeholder="Nama guru wali kelas"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold cursor-pointer"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

/* ===================== DATA SISWA VIEW ===================== */

interface StudentSquarePhotoProps {
  photoUrl?: string;
  name: string;
  onClickMissing?: () => void;
  onClickPreview?: () => void;
  uploading?: boolean;
  sizeClass?: string;
}

const StudentSquarePhoto: React.FC<StudentSquarePhotoProps> = ({
  photoUrl,
  name,
  onClickMissing,
  onClickPreview,
  uploading = false,
  sizeClass = 'w-9 h-9',
}) => {
  const [imgBroken, setImgBroken] = useState(false);
  const validPhoto = isCloudinaryUrl(photoUrl) && !imgBroken;

  useEffect(() => {
    setImgBroken(false);
  }, [photoUrl]);

  if (uploading) {
    return (
      <div
        title="Mengunggah foto profil..."
        className={`${sizeClass} rounded-lg border border-sky-300 bg-sky-50 text-sky-600 flex items-center justify-center shrink-0`}
      >
        <Loader2 className="w-4 h-4 animate-spin" />
      </div>
    );
  }

  if (validPhoto) {
    if (onClickPreview) {
      return (
        <button
          type="button"
          onClick={onClickPreview}
          title={`Klik untuk perbesar foto ${name || 'siswa'}`}
          aria-label={`Perbesar foto ${name || 'siswa'}`}
          className={`${sizeClass} group relative rounded-lg overflow-hidden border border-slate-200 hover:border-blue-400 hover:ring-2 hover:ring-blue-400/35 shadow-xs shrink-0 bg-slate-100 cursor-zoom-in transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`}
        >
          <img
            src={photoUrl}
            alt={name || 'Foto Siswa'}
            onError={() => setImgBroken(true)}
            className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
          />
          <span className="pointer-events-none absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/30 transition-colors flex items-center justify-center">
            <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
          </span>
        </button>
      );
    }

    return (
      <img
        src={photoUrl}
        alt={name || 'Foto Siswa'}
        onError={() => setImgBroken(true)}
        className={`${sizeClass} rounded-lg object-cover object-top border border-slate-200 shadow-xs shrink-0 bg-slate-100`}
      />
    );
  }

  if (onClickMissing) {
    return (
      <button
        type="button"
        onClick={onClickMissing}
        title="Belum ada foto profil — klik untuk unggah foto"
        className={`${sizeClass} rounded-lg border border-dashed border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-600 flex items-center justify-center shrink-0 cursor-pointer transition-colors`}
      >
        <Camera className="w-4 h-4" />
      </button>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-lg border border-dashed border-amber-400 bg-amber-50 text-amber-600 flex items-center justify-center shrink-0`}
    >
      <Camera className="w-4 h-4" />
    </div>
  );
};

/* ===================== STUDENT PHOTO LIGHTBOX MODAL ===================== */

const LIGHTBOX_MIN_ZOOM = 0.5;
const LIGHTBOX_MAX_ZOOM = 4;
const LIGHTBOX_ZOOM_STEP = 0.25;

export function isDisplayablePhotoUrl(value?: string | null): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return (
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\//i.test(trimmed) ||
    trimmed.startsWith('/')
  );
}

export interface PhotoLightboxMetaItem {
  label: string;
  value: string;
  mono?: boolean;
  tone?: 'white' | 'sky' | 'emerald' | 'pink';
}

export interface StudentPhotoPreviewTarget {
  id: string;
  name: string;
  nisn?: string;
  className?: string;
  username?: string;
  photoUrl?: string;
  metaItems?: PhotoLightboxMetaItem[];
}

export interface StudentPhotoLightboxModalProps {
  student: StudentPhotoPreviewTarget | null;
  hideUsername?: boolean;
  canReplacePhoto?: boolean;
  uploading?: boolean;
  errorMessage?: string;
  disableEscape?: boolean;
  onClose: () => void;
  onReplacePhoto?: (student: StudentPhotoPreviewTarget) => void;
}

export const StudentPhotoLightboxModal: React.FC<StudentPhotoLightboxModalProps> = ({
  student,
  hideUsername = false,
  canReplacePhoto = false,
  uploading = false,
  errorMessage = '',
  disableEscape = false,
  onClose,
  onReplacePhoto,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragOriginRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const dragMovedRef = useRef(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const clampZoom = (val: number) =>
    Math.round(Math.min(LIGHTBOX_MAX_ZOOM, Math.max(LIGHTBOX_MIN_ZOOM, val)) * 100) / 100;

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, [student?.id, student?.photoUrl]);

  useEffect(() => {
    if (!student) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (disableEscape) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => clampZoom(z + LIGHTBOX_ZOOM_STEP));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => {
          const next = clampZoom(z - LIGHTBOX_ZOOM_STEP);
          if (next <= 1) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        e.preventDefault();
        resetView();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [student, disableEscape, onClose]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !student) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.2 : -0.2;
      setZoom((z) => {
        const next = clampZoom(z + delta);
        if (next <= 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [student]);

  if (!student || !isDisplayablePhotoUrl(student.photoUrl)) return null;

  const handleZoomIn = () => {
    setZoom((z) => clampZoom(z + LIGHTBOX_ZOOM_STEP));
  };

  const handleZoomOut = () => {
    setZoom((z) => {
      const next = clampZoom(z - LIGHTBOX_ZOOM_STEP);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (e.button !== 0) return;
    dragMovedRef.current = false;
    if (zoom > 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);
      dragOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLImageElement>) => {
    if (!isDragging) return;
    const dx = e.clientX - dragOriginRef.current.x;
    const dy = e.clientY - dragOriginRef.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragMovedRef.current = true;
    }
    setPan({
      x: dragOriginRef.current.panX + dx,
      y: dragOriginRef.current.panY + dy,
    });
  };

  const handlePointerUp = () => {
    if (isDragging) {
      setIsDragging(false);
    }
  };

  const handleImageClick = () => {
    if (dragMovedRef.current) {
      dragMovedRef.current = false;
      return;
    }
    if (zoom < 1.9) {
      setZoom(2);
    } else {
      resetView();
    }
  };

  const zoomPercent = Math.round(zoom * 100);
  const isDefaultView = zoom === 1 && pan.x === 0 && pan.y === 0;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview foto profil ${student.name}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl overflow-hidden bg-slate-900 border border-slate-700/80 shadow-2xl flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with student identity */}
        <div className="px-5 py-4 bg-slate-900/95 border-b border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-white font-display truncate">
              {student.name}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-300">
              {student.metaItems && student.metaItems.length > 0 ? (
                student.metaItems.map((item, idx) => {
                  const toneClass =
                    item.tone === 'sky'
                      ? 'text-sky-300'
                      : item.tone === 'emerald'
                        ? 'text-emerald-300'
                        : item.tone === 'pink'
                          ? 'text-pink-300'
                          : 'text-white';
                  return (
                    <React.Fragment key={`${item.label}-${idx}`}>
                      {idx > 0 && <span className="text-slate-600">•</span>}
                      <span>
                        {item.label}:{' '}
                        <span
                          className={`${item.mono ? 'font-mono ' : ''}font-semibold ${toneClass}`}
                        >
                          {item.value || '-'}
                        </span>
                      </span>
                    </React.Fragment>
                  );
                })
              ) : (
                <>
                  <span>
                    NISN:{' '}
                    <span className="font-mono font-semibold text-white">
                      {student.nisn || '-'}
                    </span>
                  </span>
                  <span className="text-slate-600">•</span>
                  <span>
                    Kelas:{' '}
                    <span className="font-semibold text-sky-300">{student.className || '-'}</span>
                  </span>
                  {!hideUsername && (
                    <>
                      <span className="text-slate-600">•</span>
                      <span>
                        Username:{' '}
                        <span className="font-mono font-semibold text-emerald-300">
                          {student.username || '-'}
                        </span>
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau foto"
            title="Tutup (Esc)"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Center Zoomable Photo Viewport */}
        <div
          ref={viewportRef}
          className="relative flex-1 min-h-[300px] sm:min-h-[420px] max-h-[64vh] bg-slate-950 flex items-center justify-center overflow-hidden select-none p-4"
        >
          <img
            src={student.photoUrl}
            alt={student.name}
            draggable={false}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onClick={handleImageClick}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            }}
            className={`max-h-[58vh] max-w-full object-contain rounded-xl shadow-2xl ${
              isDragging
                ? 'cursor-grabbing transition-none'
                : zoom > 1
                  ? 'cursor-grab transition-transform duration-150 ease-out'
                  : 'cursor-zoom-in transition-transform duration-150 ease-out'
            }`}
          />

          <div className="pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-slate-900/75 border border-slate-700/70 text-[10px] text-slate-300">
            {zoom > 1
              ? 'Geser foto untuk melihat detail · Klik untuk reset'
              : 'Klik foto atau gulir mouse untuk memperbesar'}
          </div>

          {uploading && (
            <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-white">
              <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
              <span className="text-xs font-semibold">Mengunggah foto profil baru...</span>
            </div>
          )}
        </div>

        {errorMessage && (
          <div className="px-5 py-2.5 bg-rose-950/80 border-t border-rose-800/70 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Bottom Zoom Controls & Actions */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-900/95 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
          {/* Zoom Toolbar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= LIGHTBOX_MIN_ZOOM}
              title="Perkecil (-)"
              aria-label="Perkecil foto"
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ZoomOut className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={resetView}
              title="Reset zoom ke 100% (0)"
              className="min-w-[62px] px-2.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-xs font-mono font-semibold text-white border border-slate-700 tabular-nums cursor-pointer transition-colors"
            >
              {zoomPercent}%
            </button>

            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= LIGHTBOX_MAX_ZOOM}
              title="Perbesar (+)"
              aria-label="Perbesar foto"
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ZoomIn className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={resetView}
              disabled={isDefaultView}
              title="Kembalikan ke ukuran 100%"
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset (100%)</span>
            </button>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2 ml-auto">
            {canReplacePhoto && onReplacePhoto && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => onReplacePhoto(student)}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-sm"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Mengunggah...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>Ganti Foto</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-semibold cursor-pointer transition-colors"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface DataSiswaViewProps {
  db: CbtDatabase;
  session?: AuthSession | null;
  onCreateStudent?: (stu: Omit<Student, 'id'>) => Promise<void>;
  onBulkImportStudents?: (students: Array<Omit<Student, 'id'>>) => Promise<void>;
  onUpdateStudent?: (id: string, patch: Partial<Student>) => Promise<void>;
  onDeleteStudent?: (id: string) => Promise<void>;
}

export const DataSiswaView: React.FC<DataSiswaViewProps> = ({
  db,
  session,
  onCreateStudent,
  onBulkImportStudents,
  onUpdateStudent,
  onDeleteStudent,
}) => {
  const isSuperAdmin = useMemo(
    () => hasSuperAdminPrivileges(session, db.teachers),
    [session, db.teachers]
  );
  const isStudentViewer = session?.role === 'student';
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [missingPhotoOnly, setMissingPhotoOnly] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [notice, setNotice] = useState('');
  const [formError, setFormError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Lightbox preview & quick direct photo upload state
  const [previewStudentId, setPreviewStudentId] = useState<string | null>(null);
  const [quickUploadStudent, setQuickUploadStudent] = useState<Student | null>(null);
  const [uploadingStudentId, setUploadingStudentId] = useState<string | null>(null);
  const [directUploadError, setDirectUploadError] = useState('');

  // Pending Excel import staging queue when any imported student lacks a Cloudinary photo
  const [pendingImportRows, setPendingImportRows] = useState<Array<Omit<Student, 'id'>>>([]);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importError, setImportError] = useState('');
  const [importingBusy, setImportingBusy] = useState(false);
  const [uploadingImportIdx, setUploadingImportIdx] = useState<number | null>(null);
  const [pendingCropTask, setPendingCropTask] = useState<{
    file: File;
    mode: 'form' | 'import' | 'student-direct';
    importIndex?: number;
    targetStudent?: Student;
  } | null>(null);

  const [nisn, setNisn] = useState('');
  const [name, setName] = useState('');
  const [classId, setClassId] = useState(db.classes[0]?.id ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState(DEFAULT_STUDENT_PASSWORD);
  const [photoUrl, setPhotoUrl] = useState('');
  const [status, setStatus] = useState<'active' | 'suspended'>('active');

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 4200);
  };

  const missingPhotoCount = useMemo(
    () => db.students.filter((s) => !isCloudinaryUrl(s.photoUrl)).length,
    [db.students]
  );

  const openCreateModal = () => {
    if (!isSuperAdmin) return;
    setEditingStudent(null);
    setFormError('');
    setPhotoError('');
    setNisn('');
    setName('');
    setClassId(db.classes[0]?.id ?? '');
    setUsername('');
    setPassword(DEFAULT_STUDENT_PASSWORD);
    setPhotoUrl('');
    setStatus('active');
    setModalOpen(true);
  };

  const openEditModal = (stu: Student) => {
    if (!isSuperAdmin) return;
    const matchedClass =
      db.classes.find((c) => c.id === stu.classId) ??
      db.classes.find(
        (c) => c.name.trim().toLowerCase() === stu.className.trim().toLowerCase()
      );
    setEditingStudent(stu);
    setFormError('');
    setPhotoError('');
    setNisn(stu.nisn);
    setName(stu.name);
    setClassId(matchedClass?.id ?? db.classes[0]?.id ?? '');
    setUsername(stu.username);
    setPassword(stu.password || DEFAULT_STUDENT_PASSWORD);
    setPhotoUrl(stu.photoUrl && isCloudinaryUrl(stu.photoUrl) ? stu.photoUrl : '');
    setStatus(stu.status);
    setModalOpen(true);
  };

  const previewStudent = useMemo(
    () => (previewStudentId ? db.students.find((s) => s.id === previewStudentId) ?? null : null),
    [previewStudentId, db.students]
  );

  const triggerDirectStudentPhotoUpload = (stu: Student) => {
    if (!isSuperAdmin || !onUpdateStudent) return;
    setDirectUploadError('');
    setQuickUploadStudent(stu);
    if (quickPhotoInputRef.current) {
      quickPhotoInputRef.current.value = '';
      quickPhotoInputRef.current.click();
    }
  };

  const handleQuickStudentPhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (quickPhotoInputRef.current) quickPhotoInputRef.current.value = '';
    const target = quickUploadStudent;
    setQuickUploadStudent(null);
    if (!file || !target) return;
    setDirectUploadError('');
    setPendingCropTask({ file, mode: 'student-direct', targetStudent: target });
  };

  const handleStudentPhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (photoInputRef.current) photoInputRef.current.value = '';
    if (!file) return;
    setPhotoError('');
    setFormError('');
    setPendingCropTask({ file, mode: 'form' });
  };

  const handleConfirmCroppedStudentPhoto = async (croppedFile: File) => {
    const task = pendingCropTask;
    setPendingCropTask(null);
    if (!task) return;

    if (task.mode === 'student-direct' && task.targetStudent) {
      const target = task.targetStudent;
      setDirectUploadError('');
      setUploadingStudentId(target.id);
      try {
        const secureUrl = await uploadStudentPhotoToCloudinary(croppedFile, db.settings);
        await onUpdateStudent?.(target.id, { photoUrl: secureUrl });
        showNotice(`Foto profil "${target.name}" berhasil diperbarui.`);
      } catch (err) {
        setDirectUploadError(
          err instanceof Error
            ? `Gagal mengunggah foto "${target.name}": ${err.message}`
            : `Gagal mengunggah foto "${target.name}". Silakan coba lagi.`
        );
      } finally {
        setUploadingStudentId(null);
      }
      return;
    }

    if (task.mode === 'import' && typeof task.importIndex === 'number') {
      const idx = task.importIndex;
      setImportError('');
      setUploadingImportIdx(idx);
      try {
        const secureUrl = await uploadStudentPhotoToCloudinary(croppedFile, db.settings);
        setPendingImportRows((prev) =>
          prev.map((row, rowIdx) => (rowIdx === idx ? { ...row, photoUrl: secureUrl } : row))
        );
      } catch (err) {
        setImportError(
          err instanceof Error
            ? `Gagal mengunggah foto siswa: ${err.message}`
            : 'Gagal mengunggah foto siswa.'
        );
      } finally {
        setUploadingImportIdx(null);
      }
      return;
    }

    setPhotoError('');
    setFormError('');
    setUploadingPhoto(true);
    try {
      const secureUrl = await uploadStudentPhotoToCloudinary(croppedFile, db.settings);
      setPhotoUrl(secureUrl);
    } catch (err) {
      setPhotoUrl('');
      setPhotoError(
        err instanceof Error
          ? `Gagal mengunggah foto: ${err.message}`
          : 'Gagal mengunggah foto siswa. Silakan coba lagi.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const autoUsernamePreview = useMemo(() => {
    if (!name.trim()) return '';
    const otherUsernames = db.students
      .filter((s) => !editingStudent || s.id !== editingStudent.id)
      .map((s) => s.username);
    return generateUniqueFirstNameUsername(name, otherUsernames);
  }, [name, db.students, editingStudent]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const selectedClass =
      classFilter !== 'ALL' ? db.classes.find((c) => c.id === classFilter) : undefined;
    return db.students.filter((s) => {
      if (isSuperAdmin && missingPhotoOnly && isCloudinaryUrl(s.photoUrl)) {
        return false;
      }
      if (classFilter !== 'ALL') {
        const matchesId = s.classId === classFilter;
        const matchesName =
          Boolean(selectedClass) &&
          (s.className ?? '').trim().toLowerCase() === selectedClass!.name.trim().toLowerCase();
        if (!matchesId && !matchesName) return false;
      }
      if (q) {
        const matchesName = (s.name ?? '').toLowerCase().includes(q);
        const matchesNisn = (s.nisn ?? '').toLowerCase().includes(q);
        const matchesClass = (s.className ?? '').toLowerCase().includes(q);
        const matchesUsername = !isStudentViewer && (s.username ?? '').toLowerCase().includes(q);
        if (!matchesName && !matchesNisn && !matchesClass && !matchesUsername) {
          return false;
        }
      }
      return true;
    });
  }, [db.students, db.classes, classFilter, search, isStudentViewer, isSuperAdmin, missingPhotoOnly]);

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const cls = db.classes.find((c) => c.id === classId) ?? db.classes[0];
    if (!name.trim() || !cls) {
      setFormError('Nama lengkap dan kelas siswa wajib diisi.');
      return;
    }

    if (uploadingPhoto) {
      setFormError('Proses unggah foto masih berlangsung. Harap tunggu selesai.');
      return;
    }

    if (!photoUrl.trim() || !isCloudinaryUrl(photoUrl)) {
      setPhotoError(
        'Foto profil siswa wajib diunggah sebelum data siswa dapat disimpan.'
      );
      setFormError(
        'Foto profil siswa wajib diunggah terlebih dahulu agar dapat disimpan.'
      );
      return;
    }

    const otherStudents = db.students.filter(
      (s) => !editingStudent || s.id !== editingStudent.id
    );
    const cleanUsername = username.trim().toLowerCase();
    const finalUsername =
      cleanUsername ||
      generateUniqueFirstNameUsername(
        name.trim(),
        otherStudents.map((s) => s.username)
      );

    if (cleanUsername) {
      const duplicateUser = otherStudents.find(
        (s) => s.username.trim().toLowerCase() === finalUsername
      );
      if (duplicateUser) {
        setFormError(
          `Username "${finalUsername}" sudah digunakan oleh ${duplicateUser.name}. Gunakan username lain.`
        );
        return;
      }
    }

    const finalPassword = password.trim() || DEFAULT_STUDENT_PASSWORD;
    setSaving(true);
    try {
      if (editingStudent) {
        await onUpdateStudent?.(editingStudent.id, {
          nisn: nisn.trim() || editingStudent.nisn,
          name: name.trim(),
          classId: cls.id,
          className: cls.name,
          username: finalUsername,
          password: finalPassword,
          photoUrl: photoUrl.trim(),
          status,
        });
        showNotice(`Akun siswa "${name.trim()}" (${finalUsername}) dan foto profil berhasil diperbarui.`);
      } else {
        await onCreateStudent?.({
          nisn: nisn.trim() || `0086${Date.now().toString().slice(-5)}`,
          name: name.trim(),
          classId: cls.id,
          className: cls.name,
          username: finalUsername,
          password: finalPassword,
          photoUrl: photoUrl.trim(),
          status,
        });
        showNotice(`Akun siswa "${name.trim()}" (${finalUsername}) berhasil ditambahkan dengan foto profil.`);
      }
      setModalOpen(false);
      setEditingStudent(null);
      setNisn('');
      setName('');
      setUsername('');
      setPassword(DEFAULT_STUDENT_PASSWORD);
      setPhotoUrl('');
      setPhotoError('');
      setStatus('active');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal menyimpan data akun siswa.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isSuperAdmin) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const fallback = db.classes[0] ?? { id: 'cls-1', name: 'Kelas 7' };
    try {
      const parsed = await parseStudentsFromExcelFile(
        file,
        fallback.id,
        fallback.name,
        db.students.map((s) => s.username)
      );
      if (parsed.length === 0) return;

      const allHavePhoto = parsed.every((row) => isCloudinaryUrl(row.photoUrl));
      if (allHavePhoto) {
        await onBulkImportStudents?.(parsed);
        showNotice(`${parsed.length} data siswa berhasil diimpor dari Excel beserta foto profil.`);
      } else {
        // Require completing photo uploads before importing
        setPendingImportRows(
          parsed.map((row) => ({
            ...row,
            photoUrl: isCloudinaryUrl(row.photoUrl) ? row.photoUrl : undefined,
          }))
        );
        setImportError('');
        setImportModalOpen(true);
      }
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleUploadImportRowPhoto = (index: number, file?: File) => {
    if (!file) return;
    setImportError('');
    setPendingCropTask({ file, mode: 'import', importIndex: index });
  };

  const handleConfirmPendingImport = async () => {
    setImportError('');
    if (pendingImportRows.length === 0) {
      setImportModalOpen(false);
      return;
    }
    const missingRows = pendingImportRows.filter((r) => !isCloudinaryUrl(r.photoUrl));
    if (missingRows.length > 0) {
      setImportError(
        `Masih ada ${missingRows.length} siswa yang belum memiliki foto profil. Foto wajib diunggah untuk seluruh siswa sebelum impor disimpan.`
      );
      return;
    }
    setImportingBusy(true);
    try {
      await onBulkImportStudents?.(pendingImportRows);
      showNotice(
        `${pendingImportRows.length} data siswa berhasil diimpor dengan foto profil.`
      );
      setPendingImportRows([]);
      setImportModalOpen(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal menyimpan hasil impor siswa.');
    } finally {
      setImportingBusy(false);
    }
  };

  const pendingReadyCount = pendingImportRows.filter((r) => isCloudinaryUrl(r.photoUrl)).length;

  return (
    <div className="space-y-5">
      <div className="cbt-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 font-display">Data Peserta Ujian</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isSuperAdmin
              ? `${db.students.length} siswa terdaftar. Foto profil wajib diunggah untuk setiap siswa baru atau saat melengkapi data.`
              : `${db.students.length} siswa terdaftar. Daftar peserta ujian tersedia dalam mode lihat saja.`}
          </p>
        </div>

        {isSuperAdmin && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={downloadStudentExcelTemplate}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Template Excel</span>
            </button>

            <label className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
              <FileSpreadsheet className="w-4 h-4" />
              <span>Import Siswa Excel</span>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportExcel}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm shadow-pink-500/20"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Siswa</span>
            </button>
          </div>
        )}
      </div>

      {!isSuperAdmin && !isStudentViewer && (
        <div className="rounded-2xl bg-sky-50/90 border border-sky-200 px-4 py-3 text-xs text-sky-900 flex items-start gap-2.5">
          <Eye className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong>Mode Lihat Saja</strong> — Penambahan, pengeditan, dan penghapusan data siswa hanya dapat dilakukan oleh Super Admin.
          </div>
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-700">
          {notice}
        </div>
      )}

      {directUploadError && !previewStudent && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{directUploadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setDirectUploadError('')}
            aria-label="Tutup pesan error"
            className="p-1 rounded-lg hover:bg-rose-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Hidden direct file input for uploading/replacing student profile photo */}
      {isSuperAdmin && onUpdateStudent && (
        <input
          ref={quickPhotoInputRef}
          type="file"
          accept="image/*"
          onChange={handleQuickStudentPhotoChange}
          className="hidden"
        />
      )}

      {isSuperAdmin && missingPhotoCount > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">
                {missingPhotoCount} siswa belum memiliki foto profil.
              </span>{' '}
              Klik kotak foto di sebelah nama siswa atau tombol <strong>Edit</strong> untuk mengunggah foto profil.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMissingPhotoOnly((prev) => !prev)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
              missingPhotoOnly
                ? 'bg-amber-600 text-white hover:bg-amber-700'
                : 'bg-white border border-amber-300 text-amber-800 hover:bg-amber-100'
            }`}
          >
            {missingPhotoOnly ? 'Tampilkan Semua Siswa' : 'Filter Belum Punya Foto'}
          </button>
        </div>
      )}

      {/* Search & Class Filter */}
      <div className="cbt-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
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
              isStudentViewer
                ? 'Cari nama lengkap atau NISN siswa...'
                : 'Cari nama, NISN, atau username...'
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
        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && missingPhotoOnly && (
            <button
              type="button"
              onClick={() => setMissingPhotoOnly(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 text-[11px] font-semibold hover:bg-amber-200 cursor-pointer"
            >
              <span>Belum Punya Foto</span>
              <X className="w-3 h-3" />
            </button>
          )}
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Kelas ({db.students.length})</option>
            {db.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="cbt-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500">
                <th className="py-3 px-4 font-semibold w-12 text-center">No</th>
                <th className="py-3 px-4 font-semibold">Nama Lengkap</th>
                <th className="py-3 px-4 font-semibold">NISN</th>
                <th className="py-3 px-4 font-semibold">Kelas</th>
                {!isStudentViewer && (
                  <th className="py-3 px-4 font-semibold">Username</th>
                )}
                {isSuperAdmin && <th className="py-3 px-4 font-semibold">Password</th>}
                <th className="py-3 px-4 font-semibold">Status</th>
                {isSuperAdmin && (
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={isSuperAdmin ? 8 : isStudentViewer ? 5 : 6}
                    className="py-10 px-4 text-center text-slate-500"
                  >
                    {db.students.length === 0
                      ? 'Belum ada data siswa terdaftar.'
                      : 'Tidak ada data siswa yang sesuai dengan pencarian atau filter yang dipilih.'}
                  </td>
                </tr>
              ) : (
                filtered.map((stu, idx) => (
                <tr key={stu.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 text-center font-mono tabular-nums text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <StudentSquarePhoto
                        photoUrl={stu.photoUrl}
                        name={stu.name}
                        uploading={uploadingStudentId === stu.id}
                        onClickPreview={() => {
                          setDirectUploadError('');
                          setPreviewStudentId(stu.id);
                        }}
                        onClickMissing={
                          isSuperAdmin && onUpdateStudent
                            ? () => triggerDirectStudentPhotoUpload(stu)
                            : undefined
                        }
                        sizeClass="w-9 h-9"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800">{stu.name}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{stu.nisn}</td>
                  <td className="py-3 px-4 text-slate-600">{stu.className}</td>
                  {!isStudentViewer && (
                    <td className="py-3 px-4 font-mono text-blue-700">{stu.username}</td>
                  )}
                  {isSuperAdmin && (
                    <td className="py-3 px-4 font-mono text-slate-500">{stu.password}</td>
                  )}
                  <td className="py-3 px-4">
                    <span
                      className={`font-semibold ${
                        stu.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {stu.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  {isSuperAdmin && (
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(stu)}
                        title="Edit data, foto, username & password siswa"
                        className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStudent?.(stu.id, {
                            status: stu.status === 'active' ? 'suspended' : 'active',
                          })
                        }
                        title={stu.status === 'active' ? 'Nonaktifkan siswa' : 'Aktifkan siswa'}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                      >
                        {stu.status === 'active' ? (
                          <UserX className="w-4 h-4 text-amber-600" />
                        ) : (
                          <UserCheck className="w-4 h-4 text-emerald-600" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteStudent?.(stu.id)}
                        title="Hapus siswa"
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Student Modal */}
      {isSuperAdmin && modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <form
            onSubmit={handleSaveStudent}
            className="cbt-surface rounded-3xl w-full max-w-md p-6 space-y-4 bg-white shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingStudent ? 'Edit Akun Siswa' : 'Tambah Akun Siswa'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingStudent(null);
                  setFormError('');
                  setPhotoError('');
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

            {/* Mandatory Cloudinary Square Student Photo Section */}
            <div
              className={`rounded-2xl p-3.5 border space-y-2.5 transition-colors ${
                photoError
                  ? 'bg-rose-50/70 border-rose-300'
                  : isCloudinaryUrl(photoUrl)
                    ? 'bg-emerald-50/50 border-emerald-200'
                    : 'bg-amber-50/60 border-amber-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <StudentSquarePhoto
                  photoUrl={photoUrl}
                  name={name || 'Foto Siswa'}
                  sizeClass="w-10 h-10"
                />

                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <span>Foto Profil Siswa</span>
                    <span className="text-[10px] font-bold text-rose-600 uppercase">*Wajib</span>
                  </div>
                  {isCloudinaryUrl(photoUrl) ? (
                    <div className="text-[11px] text-emerald-700 font-medium flex items-center gap-1 mt-0.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Foto profil siap disimpan</span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      Foto profil wajib diunggah sebelum data siswa disimpan.
                    </p>
                  )}
                </div>

                <label className="px-3 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
                  {uploadingPhoto ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Mengunggah...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isCloudinaryUrl(photoUrl) ? 'Ganti Foto' : 'Unggah Foto'}</span>
                    </>
                  )}
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleStudentPhotoChange}
                    disabled={uploadingPhoto}
                    className="hidden"
                  />
                </label>
              </div>

              {photoError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] font-medium text-rose-700">
                  {photoError}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">NISN</label>
              <input
                value={nisn}
                onChange={(e) => setNisn(e.target.value)}
                placeholder="Contoh: 0350"
                className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nama Lengkap</label>
              <div className="flex items-center gap-2.5">
                <StudentSquarePhoto
                  photoUrl={photoUrl}
                  name={name || 'Pratinjau'}
                  sizeClass="w-9 h-9"
                />
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama lengkap siswa"
                  className="flex-1 px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Kelas</label>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
                >
                  {db.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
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

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Username</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={autoUsernamePreview || 'Nama depan otomatis'}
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
                <input
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={DEFAULT_STUDENT_PASSWORD}
                  className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingStudent(null);
                  setFormError('');
                  setPhotoError('');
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
                  : uploadingPhoto
                    ? 'Mengunggah Foto...'
                    : editingStudent
                      ? 'Simpan Perubahan'
                      : 'Simpan Siswa'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mandatory Cloudinary Photo Staging Modal for Excel Student Import */}
      {isSuperAdmin && importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-3xl w-full max-w-2xl p-6 space-y-4 shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 font-display">
                  Lengkapi Foto Profil Siswa Sebelum Impor
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Foto profil wajib tersedia untuk setiap siswa sebelum data impor disimpan ({pendingReadyCount}/{pendingImportRows.length} siap).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setImportModalOpen(false);
                  setPendingImportRows([]);
                  setImportError('');
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {importError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {importError}
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-2xl">
              {pendingImportRows.map((row, idx) => {
                const ready = isCloudinaryUrl(row.photoUrl);
                const isUploading = uploadingImportIdx === idx;
                return (
                  <div
                    key={`${row.nisn}-${row.name}-${idx}`}
                    className="p-3 flex items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {ready ? (
                        <img
                          src={row.photoUrl}
                          alt={row.name}
                          className="w-9 h-9 rounded-lg object-cover object-top border border-emerald-300 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg border border-dashed border-amber-400 bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                          <Camera className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 truncate">
                          {row.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          NISN {row.nisn} · {row.className} · @{row.username}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                          ready
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white hover:from-[#DB2777] hover:to-[#0284C7]'
                        }`}
                      >
                        {isUploading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Unggah...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5" />
                            <span>{ready ? 'Ganti Foto' : 'Unggah Foto'}</span>
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          disabled={isUploading}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            void handleUploadImportRowPhoto(idx, f);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          setPendingImportRows((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Hapus baris dari antrean impor"
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <span className="text-xs text-slate-500">
                {pendingReadyCount === pendingImportRows.length && pendingImportRows.length > 0
                  ? 'Semua siswa sudah memiliki foto profil.'
                  : 'Unggah foto profil untuk semua baris agar tombol simpan aktif.'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportModalOpen(false);
                    setPendingImportRows([]);
                    setImportError('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={
                    importingBusy ||
                    uploadingImportIdx !== null ||
                    pendingImportRows.length === 0
                  }
                  onClick={handleConfirmPendingImport}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {importingBusy
                    ? 'Menyimpan...'
                    : `Simpan & Impor (${pendingReadyCount}/${pendingImportRows.length})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <StudentPhotoLightboxModal
        student={previewStudent}
        hideUsername={isStudentViewer}
        canReplacePhoto={isSuperAdmin && Boolean(onUpdateStudent)}
        uploading={Boolean(previewStudent && uploadingStudentId === previewStudent.id)}
        errorMessage={directUploadError}
        disableEscape={Boolean(pendingCropTask)}
        onClose={() => {
          setPreviewStudentId(null);
          setDirectUploadError('');
        }}
        onReplacePhoto={(target) => {
          const matched = db.students.find((s) => s.id === target.id);
          if (matched) triggerDirectStudentPhotoUpload(matched);
        }}
      />

      <ProfilePhotoCropModal
        file={pendingCropTask?.file ?? null}
        title="Atur Posisi & Zoom Foto Siswa"
        subtitle="Geser foto hingga wajah siswa tepat di tengah bingkai, lalu klik Terapkan Foto."
        onCancel={() => setPendingCropTask(null)}
        onConfirm={handleConfirmCroppedStudentPhoto}
      />
    </div>
  );
};
