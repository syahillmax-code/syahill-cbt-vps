import React from 'react';
import { Camera, ChevronRight, Folder, Loader2, Trash2, X } from 'lucide-react';
import type { SubjectBannerToast } from '../hooks/useSubjectBanners';
import { SubjectIconBadge } from './SubjectIconBadge';

export interface SubjectFolderPalette {
  iconBg: string;
  badge: string;
  hoverBorder: string;
}

interface SubjectBannerUploaderHostProps {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void> | void;
  toast: SubjectBannerToast | null;
  onDismissToast: () => void;
}

export const SubjectBannerUploaderHost: React.FC<SubjectBannerUploaderHostProps> = ({
  fileInputRef,
  onFileChange,
  toast,
  onDismissToast,
}) => (
  <>
    <input
      ref={fileInputRef}
      type="file"
      accept="image/jpeg,image/png,image/webp,image/gif"
      onChange={(e) => {
        void onFileChange(e);
      }}
      className="hidden"
    />
    {toast && (
      <div
        className={`rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-3 border ${
          toast.type === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border-rose-200 text-rose-700'
        }`}
      >
        <span>{toast.message}</span>
        <button
          type="button"
          onClick={onDismissToast}
          className="p-1 rounded-md hover:bg-black/5 transition-colors cursor-pointer shrink-0"
          aria-label="Tutup notifikasi"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    )}
  </>
);

interface SubjectBannerHeaderControlsProps {
  folderName: string;
  bannerUrl?: string;
  canEdit: boolean;
  isUploading?: boolean;
  isDeleting?: boolean;
  onUpload: () => void;
  onDelete: () => void;
}

export const SubjectBannerHeaderControls: React.FC<SubjectBannerHeaderControlsProps> = ({
  folderName,
  bannerUrl = '',
  canEdit,
  isUploading = false,
  isDeleting = false,
  onUpload,
  onDelete,
}) => {
  if (!canEdit) return null;
  const isBusy = isUploading || isDeleting;

  if (!bannerUrl) {
    return (
      <button
        type="button"
        disabled={isBusy}
        onClick={onUpload}
        title={`Upload banner untuk folder "${folderName}"`}
        className="px-3 py-2 rounded-xl bg-white hover:bg-pink-50 border border-slate-200 hover:border-pink-200 text-slate-700 hover:text-pink-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-colors disabled:opacity-60"
      >
        {isUploading ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Mengunggah Banner...</span>
          </>
        ) : (
          <>
            <Camera className="w-3.5 h-3.5" />
            <span>Upload Banner Mapel</span>
          </>
        )}
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div
        className="hidden sm:block w-14 h-7 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 shrink-0 shadow-xs"
        title={`Banner aktif: ${folderName}`}
      >
        <img
          src={bannerUrl}
          alt={`Preview banner ${folderName}`}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
      <button
        type="button"
        disabled={isBusy}
        onClick={onUpload}
        title={`Ganti banner untuk folder "${folderName}"`}
        className="px-3 py-2 rounded-xl bg-white hover:bg-pink-50 border border-slate-200 hover:border-pink-200 text-slate-700 hover:text-pink-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-colors disabled:opacity-60"
      >
        {isUploading ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Mengunggah...</span>
          </>
        ) : (
          <>
            <Camera className="w-3.5 h-3.5" />
            <span>Ganti Banner</span>
          </>
        )}
      </button>
      <button
        type="button"
        disabled={isBusy}
        onClick={onDelete}
        title={`Hapus banner folder "${folderName}"`}
        className="px-2.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-rose-600 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-colors disabled:opacity-60"
      >
        {isDeleting ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Menghapus...</span>
          </>
        ) : (
          <>
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Banner</span>
          </>
        )}
      </button>
    </div>
  );
};

interface SubjectFolderCardProps {
  folderName: string;
  paletteIndex: number;
  palette: SubjectFolderPalette;
  bannerUrl?: string;
  onBannerError?: (url: string) => void;
  onClick: () => void;
  borderClassName?: string;
  compact?: boolean;
  topBadges?: React.ReactNode;
  extraActions?: React.ReactNode;
  bottomBadges: React.ReactNode;
}

export const SubjectFolderCard: React.FC<SubjectFolderCardProps> = ({
  folderName,
  paletteIndex,
  palette,
  bannerUrl = '',
  onBannerError,
  onClick,
  borderClassName = 'border-slate-200/80',
  compact = false,
  topBadges,
  extraActions,
  bottomBadges,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick();
    }
  };

  if (bannerUrl) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={handleKeyDown}
        className={`group text-left bg-white rounded-2xl overflow-hidden border ${borderClassName} ${palette.hoverBorder} shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col`}
      >
        <div className="w-full rounded-t-2xl overflow-hidden bg-slate-50 shrink-0">
          <img
            src={bannerUrl}
            alt={`Banner ${folderName}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => onBannerError?.(bannerUrl)}
            className="w-full h-auto block object-contain group-hover:scale-[1.015] transition-transform duration-300"
          />
        </div>

        <div
          className={`bg-white ${
            compact ? 'p-3.5 gap-2' : 'p-4 gap-2.5'
          } flex-1 flex flex-col justify-between`}
        >
          <div className="flex items-start justify-between gap-2">
            <h3
              className={`${
                compact ? 'text-sm' : 'text-sm sm:text-base'
              } font-bold text-slate-900 font-display line-clamp-2 group-hover:text-pink-700 transition-colors`}
            >
              {folderName}
            </h3>
            <div className="flex items-center gap-1 shrink-0 pt-0.5">
              {extraActions}
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 group-hover:translate-x-0.5 transition-all" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
            {bottomBadges}
            {topBadges}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className={`group text-left cbt-surface rounded-2xl ${
        compact ? 'p-4 gap-3.5' : 'p-5 gap-4'
      } border ${borderClassName} ${palette.hoverBorder} hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className={`flex items-center ${compact ? 'gap-2' : 'gap-2.5'} shrink-0`}>
          <div
            className={`${
              compact ? 'w-11 h-11' : 'w-12 h-12'
            } rounded-2xl ${palette.iconBg} shadow-md flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform`}
          >
            <Folder className={compact ? 'w-5 h-5' : 'w-6 h-6'} />
          </div>
          <SubjectIconBadge
            subject={folderName}
            paletteIndex={paletteIndex}
            size={compact ? 'sm' : 'md'}
          />
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          {topBadges}
          {extraActions}
          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 group-hover:translate-x-0.5 transition-all" />
        </div>
      </div>

      <div>
        <h3
          className={`${
            compact ? 'text-sm' : 'text-sm sm:text-base'
          } font-bold text-slate-900 font-display line-clamp-2 group-hover:text-pink-700 transition-colors`}
        >
          {folderName}
        </h3>
        <div
          className={`${
            compact ? 'mt-2 gap-1.5' : 'mt-2.5 gap-2'
          } flex flex-wrap items-center text-[11px] font-semibold tabular-nums`}
        >
          {bottomBadges}
        </div>
      </div>
    </div>
  );
};
