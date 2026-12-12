import React, { useEffect, useState } from 'react';
import { Users, ZoomIn } from 'lucide-react';
import type { ActiveStaffSession, Teacher } from '../types';
import {
  StudentPhotoLightboxModal,
  type PhotoLightboxMetaItem,
  type StudentPhotoPreviewTarget,
} from './ClassAndStudentViews';

interface ActiveStaffPresencePanelProps {
  staff: ActiveStaffSession[];
  currentUserId?: string;
  teachers?: Teacher[];
  variant?: 'card' | 'embedded';
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

const StaffAvatar: React.FC<{
  name: string;
  photoUrl?: string;
  role: 'Admin' | 'Guru';
  onPreview?: () => void;
}> = ({ name, photoUrl, role, onPreview }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const showPhoto = Boolean(photoUrl && photoUrl.trim() && !imgFailed);

  return (
    <div className="relative shrink-0">
      {showPhoto ? (
        onPreview ? (
          <button
            type="button"
            onClick={onPreview}
            title={`Klik untuk perbesar foto ${name}`}
            aria-label={`Perbesar foto profil ${name}`}
            className="group relative w-9 h-9 rounded-full overflow-hidden border border-slate-200 hover:border-sky-400 hover:ring-2 hover:ring-sky-400/35 bg-slate-100 cursor-zoom-in transition-all block focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <img
              src={photoUrl}
              alt={name}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
            />
            <span className="pointer-events-none absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center">
              <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
            </span>
          </button>
        ) : (
          <img
            src={photoUrl}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-9 h-9 rounded-full object-cover object-top border border-slate-200 bg-slate-100"
          />
        )
      ) : (
        <div
          className={`w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center border ${
            role === 'Admin'
              ? 'bg-gradient-to-br from-pink-100 to-rose-100 text-pink-700 border-pink-200/80'
              : 'bg-gradient-to-br from-sky-100 to-blue-100 text-sky-700 border-sky-200/80'
          }`}
        >
          {getInitials(name)}
        </div>
      )}
      <span
        className="pointer-events-none absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center"
        title="Online"
      >
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 ring-2 ring-white" />
      </span>
    </div>
  );
};

export const ActiveStaffPresencePanel: React.FC<ActiveStaffPresencePanelProps> = ({
  staff,
  currentUserId,
  teachers = [],
  variant = 'card',
}) => {
  const isEmbedded = variant === 'embedded';
  const [previewTarget, setPreviewTarget] = useState<StudentPhotoPreviewTarget | null>(null);

  const openMemberPreview = (member: ActiveStaffSession) => {
    if (!member.photoUrl?.trim()) return;
    const normalizedName = member.name.trim().toLowerCase();
    const matchedTeacher = teachers.find(
      (t) =>
        t.id === member.userId ||
        t.name.trim().toLowerCase() === normalizedName ||
        (member.photoUrl && t.photoUrl === member.photoUrl)
    );
    const metaItems: PhotoLightboxMetaItem[] = [
      {
        label: 'Jabatan',
        value: member.role,
        tone: member.role === 'Admin' ? 'pink' : 'sky',
      },
    ];
    if (matchedTeacher?.subject) {
      metaItems.push({
        label: 'Mata Pelajaran',
        value: matchedTeacher.subject,
        tone: 'sky',
      });
    }
    if (matchedTeacher?.nip) {
      metaItems.push({
        label: 'NIP',
        value: matchedTeacher.nip,
        mono: true,
        tone: 'white',
      });
    }
    if (member.activityLabel) {
      metaItems.push({
        label: 'Aktivitas',
        value: member.activityLabel,
        tone: 'emerald',
      });
    }

    setPreviewTarget({
      id: member.userId,
      name: member.name,
      photoUrl: member.photoUrl,
      metaItems,
    });
  };

  const content = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Users
            className={`w-4 h-4 shrink-0 ${isEmbedded ? 'text-emerald-600' : 'text-pink-600'}`}
          />
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 font-display truncate">
            Admin &amp; Guru Sedang Online
          </h3>
          <span className="text-xs font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
            · {staff.length} aktif
          </span>
        </div>
        <span className="text-[11px] text-slate-500 whitespace-nowrap">
          Pembaruan otomatis tiap 15 detik
        </span>
      </div>

      {staff.length === 0 ? (
        <div className="text-xs text-slate-500 py-1">
          Menghubungkan status kehadiran Admin &amp; Guru...
        </div>
      ) : (
        <div className="flex flex-wrap items-stretch gap-2.5">
          {staff.map((member) => {
            const isSelf = Boolean(currentUserId && member.userId === currentUserId);
            return (
              <div
                key={member.userId}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border transition-colors min-w-0 max-w-full sm:max-w-[290px] ${
                  isSelf
                    ? 'bg-emerald-50/60 border-emerald-200/90'
                    : 'bg-slate-50/70 border-slate-200/80 hover:border-slate-300'
                }`}
              >
                <StaffAvatar
                  name={member.name}
                  photoUrl={member.photoUrl}
                  role={member.role}
                  onPreview={() => openMemberPreview(member)}
                />
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="text-xs font-bold text-slate-900 truncate"
                      title={member.name}
                    >
                      {member.name}
                    </span>
                    {isSelf && (
                      <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                        (Anda)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500 min-w-0">
                    <span
                      className={`font-semibold shrink-0 ${
                        member.role === 'Admin' ? 'text-pink-700' : 'text-sky-700'
                      }`}
                    >
                      {member.role}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="truncate" title={member.activityLabel}>
                      {member.activityLabel}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <StudentPhotoLightboxModal
        student={previewTarget}
        hideUsername
        canReplacePhoto={false}
        onClose={() => setPreviewTarget(null)}
      />
    </>
  );

  if (isEmbedded) {
    return (
      <div className="pt-3.5 border-t border-slate-200/80 space-y-2.5">
        {content}
      </div>
    );
  }

  return (
    <section className="cbt-surface rounded-2xl p-4 sm:p-5 space-y-3">
      {content}
    </section>
  );
};
