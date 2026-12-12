import React, { useEffect, useState } from 'react';
import {
  FileText,
  Image,
  Link2,
  Sparkles,
  Table,
  Video,
  Volume2,
  X,
} from 'lucide-react';

export type RadialMediaAction = 'image' | 'video' | 'audio' | 'link' | 'table';

interface RadialMediaMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAction: (action: RadialMediaAction) => void;
  targetDescription?: string;
}

interface RadialItemDef {
  action: RadialMediaAction;
  title: string;
  badge: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  angleDeg: number;
  gradientClass: string;
  glowClass: string;
}

const RADIAL_ITEMS: RadialItemDef[] = [
  {
    action: 'image',
    title: 'Foto / Gambar',
    badge: 'Foto (Cloudinary)',
    description: 'Sisipkan foto atau ilustrasi',
    icon: Image,
    angleDeg: -90, // Top (12:00)
    gradientClass: 'from-pink-500 to-rose-600',
    glowClass: 'shadow-pink-500/30 group-hover:shadow-pink-500/50',
  },
  {
    action: 'video',
    title: 'Video Pembelajaran',
    badge: 'Video (Folder Video)',
    description: 'Video MP4 / WebM / URL',
    icon: Video,
    angleDeg: -18, // Top-Right (02:24)
    gradientClass: 'from-purple-500 to-indigo-600',
    glowClass: 'shadow-purple-500/30 group-hover:shadow-purple-500/50',
  },
  {
    action: 'audio',
    title: 'Rekaman Suara / Audio',
    badge: 'Audio (Folder Audio)',
    description: 'Audio MP3 / Listening',
    icon: Volume2,
    angleDeg: 54, // Bottom-Right (04:48)
    gradientClass: 'from-amber-500 to-orange-600',
    glowClass: 'shadow-amber-500/30 group-hover:shadow-amber-500/50',
  },
  {
    action: 'table',
    title: 'Tabel Terstruktur',
    badge: 'Tabel HTML',
    description: 'Tabel baris & kolom rapi',
    icon: Table,
    angleDeg: 126, // Bottom-Left (07:12)
    gradientClass: 'from-emerald-500 to-teal-600',
    glowClass: 'shadow-emerald-500/30 group-hover:shadow-emerald-500/50',
  },
  {
    action: 'link',
    title: 'Tautan URL / Web',
    badge: 'Hyperlink URL',
    description: 'Tautan sumber atau rujukan',
    icon: Link2,
    angleDeg: 198, // Top-Left (09:36)
    gradientClass: 'from-sky-500 to-blue-600',
    glowClass: 'shadow-sky-500/30 group-hover:shadow-sky-500/50',
  },
];

const RADIUS_PX = 122;

export const RadialMediaMenu: React.FC<RadialMediaMenuProps> = ({
  isOpen,
  onClose,
  onSelectAction,
  targetDescription = 'Editor Soal / Wacana',
}) => {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isAnimatingIn, setIsAnimatingIn] = useState(false);
  const [hoveredAction, setHoveredAction] = useState<RadialItemDef | null>(null);

  // Mount/Unmount transition lifecycle
  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      const timer = window.setTimeout(() => {
        setIsAnimatingIn(true);
      }, 20);
      return () => window.clearTimeout(timer);
    } else {
      setIsAnimatingIn(false);
      const timer = window.setTimeout(() => {
        setShouldRender(false);
        setHoveredAction(null);
      }, 260);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  // Handle ESC key to trigger smooth close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!shouldRender) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Menu Melingkar Media & Sisipan"
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 select-none transition-all duration-260 ease-out ${
        isAnimatingIn ? 'bg-slate-950/60 backdrop-blur-xs opacity-100' : 'bg-slate-950/0 backdrop-blur-none opacity-0'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`relative flex flex-col items-center justify-center transition-all duration-280 cubic-bezier(0.16, 1, 0.3, 1) ${
          isAnimatingIn ? 'scale-100 opacity-100' : 'scale-75 opacity-0'
        }`}
      >
        {/* Top Header Card */}
        <div className="mb-4 text-center pointer-events-none">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white text-[11px] font-extrabold tracking-wider uppercase shadow-lg">
            <Sparkles className="w-3.5 h-3.5 text-pink-300 animate-pulse" />
            <span>Radial Menu Media &amp; Sisipan</span>
          </div>
          <p className="mt-1.5 text-xs font-medium text-slate-200 drop-shadow-sm max-w-xs mx-auto">
            Target Sisipan: <strong className="text-white">{targetDescription}</strong>
          </p>
        </div>

        {/* The Wheel Area (fixed 320x320 canvas to keep petals perfectly positioned) */}
        <div className="relative w-80 h-80 flex items-center justify-center">
          {/* Subtle Outer Guide Ring */}
          <div
            className={`absolute inset-4 rounded-full border border-dashed border-white/20 pointer-events-none transition-all duration-300 ${
              isAnimatingIn ? 'opacity-80 scale-100' : 'opacity-0 scale-50'
            }`}
          />

          {/* Radial Petals */}
          {RADIAL_ITEMS.map((item, idx) => {
            const rad = (item.angleDeg * Math.PI) / 180;
            const targetX = Math.round(RADIUS_PX * Math.cos(rad));
            const targetY = Math.round(RADIUS_PX * Math.sin(rad));
            const Icon = item.icon;

            const transformStyle = isAnimatingIn
              ? `translate3d(${targetX}px, ${targetY}px, 0) scale(1)`
              : 'translate3d(0px, 0px, 0) scale(0.3)';

            return (
              <div
                key={item.action}
                style={{
                  transform: transformStyle,
                  transitionDelay: isAnimatingIn ? `${idx * 40}ms` : '0ms',
                }}
                className="absolute flex flex-col items-center justify-center transition-all duration-260 cubic-bezier(0.34, 1.56, 0.64, 1) z-20 group"
              >
                <button
                  type="button"
                  onMouseEnter={() => setHoveredAction(item)}
                  onMouseLeave={() => setHoveredAction(null)}
                  onClick={() => {
                    onSelectAction(item.action);
                    onClose();
                  }}
                  title={`${item.title} — ${item.description}`}
                  className={`w-14 h-14 rounded-2xl bg-gradient-to-tr ${item.gradientClass} text-white flex items-center justify-center shadow-lg ${item.glowClass} border-2 border-white/80 hover:scale-115 active:scale-95 transition-all duration-200 cursor-pointer`}
                >
                  <Icon className="w-6 h-6 transition-transform group-hover:scale-110" />
                </button>

                {/* Floating Label Badge */}
                <div className="mt-1.5 px-2.5 py-0.5 rounded-lg bg-slate-900/90 backdrop-blur-md border border-white/20 text-white text-[11px] font-bold whitespace-nowrap shadow-md pointer-events-none transition-transform group-hover:scale-105">
                  {item.title}
                </div>
              </div>
            );
          })}

          {/* Center Hub Core Button (Close / Indicator) */}
          <button
            type="button"
            onClick={onClose}
            title="Tutup Menu Melingkar (ESC)"
            className="relative z-30 w-16 h-16 rounded-full bg-gradient-to-tr from-[#EC4899] to-[#0EA5E9] text-white flex flex-col items-center justify-center shadow-2xl shadow-pink-500/40 border-2 border-white/90 hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer group"
          >
            <div className="relative w-6 h-6 flex items-center justify-center">
              <X className="w-5 h-5 absolute transition-all duration-200 group-hover:rotate-90 group-hover:scale-110" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-wider text-pink-100 mt-0.5">
              Tutup
            </span>
          </button>
        </div>

        {/* Dynamic Detail Card at Bottom */}
        <div className="mt-4 min-h-[52px] max-w-xs text-center">
          {hoveredAction ? (
            <div className="px-4 py-2 rounded-xl bg-white/95 text-slate-900 shadow-xl border border-white transition-all animate-in fade-in zoom-in-95 duration-150">
              <div className="text-xs font-bold text-slate-900">
                {hoveredAction.title}
              </div>
              <div className="text-[11px] text-slate-600 font-medium">
                {hoveredAction.description} · <span className="text-pink-600 font-bold">{hoveredAction.badge}</span>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-300 font-medium drop-shadow-sm">
              Klik salah satu ikon menu di atas untuk menyisipkan ke wacana/soal
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
