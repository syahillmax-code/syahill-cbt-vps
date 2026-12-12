import React from 'react';

type StudyIconKind =
  | 'trophy'
  | 'book'
  | 'ruler'
  | 'pencil'
  | 'medal'
  | 'graduation'
  | 'note'
  | 'paperplane'
  | 'bulb'
  | 'compass'
  | 'star';

interface FallingStudyItem {
  id: string;
  kind: StudyIconKind;
  leftPercent: number;
  size: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
  rotateStart: number;
  rotateEnd: number;
  tone: 'pink' | 'sky';
  opacity: number;
}

const FALLING_STUDY_ITEMS: FallingStudyItem[] = [
  { id: 'f1', kind: 'trophy', leftPercent: 3, size: 24, durationSec: 20, delaySec: -2, swayPx: 16, rotateStart: -14, rotateEnd: 14, tone: 'pink', opacity: 0.36 },
  { id: 'f2', kind: 'pencil', leftPercent: 8, size: 21, durationSec: 17, delaySec: -9, swayPx: -14, rotateStart: -24, rotateEnd: 20, tone: 'sky', opacity: 0.34 },
  { id: 'f3', kind: 'book', leftPercent: 13, size: 23, durationSec: 23, delaySec: -14, swayPx: 18, rotateStart: 10, rotateEnd: -16, tone: 'pink', opacity: 0.33 },
  { id: 'f4', kind: 'ruler', leftPercent: 18, size: 22, durationSec: 25, delaySec: -5, swayPx: -16, rotateStart: -18, rotateEnd: 24, tone: 'sky', opacity: 0.32 },
  { id: 'f5', kind: 'medal', leftPercent: 23, size: 21, durationSec: 19, delaySec: -12, swayPx: 15, rotateStart: -10, rotateEnd: 16, tone: 'pink', opacity: 0.36 },
  { id: 'f6', kind: 'star', leftPercent: 28, size: 17, durationSec: 16, delaySec: -7, swayPx: -13, rotateStart: 0, rotateEnd: 75, tone: 'sky', opacity: 0.35 },
  { id: 'f7', kind: 'graduation', leftPercent: 33, size: 25, durationSec: 24, delaySec: -18, swayPx: 20, rotateStart: 12, rotateEnd: -14, tone: 'pink', opacity: 0.34 },
  { id: 'f8', kind: 'note', leftPercent: 38, size: 20, durationSec: 21, delaySec: -4, swayPx: -18, rotateStart: -12, rotateEnd: 18, tone: 'sky', opacity: 0.31 },
  { id: 'f9', kind: 'compass', leftPercent: 43, size: 22, durationSec: 22, delaySec: -15, swayPx: 17, rotateStart: 14, rotateEnd: -20, tone: 'pink', opacity: 0.32 },
  { id: 'f10', kind: 'paperplane', leftPercent: 48, size: 21, durationSec: 18, delaySec: -8, swayPx: 22, rotateStart: -8, rotateEnd: 20, tone: 'sky', opacity: 0.34 },
  { id: 'f11', kind: 'trophy', leftPercent: 53, size: 23, durationSec: 26, delaySec: -11, swayPx: -16, rotateStart: 10, rotateEnd: -15, tone: 'sky', opacity: 0.35 },
  { id: 'f12', kind: 'bulb', leftPercent: 58, size: 20, durationSec: 20, delaySec: -19, swayPx: 14, rotateStart: -14, rotateEnd: 16, tone: 'pink', opacity: 0.34 },
  { id: 'f13', kind: 'pencil', leftPercent: 63, size: 22, durationSec: 19, delaySec: -6, swayPx: -19, rotateStart: 18, rotateEnd: -22, tone: 'pink', opacity: 0.35 },
  { id: 'f14', kind: 'book', leftPercent: 68, size: 22, durationSec: 24, delaySec: -13, swayPx: 15, rotateStart: -16, rotateEnd: 12, tone: 'sky', opacity: 0.32 },
  { id: 'f15', kind: 'medal', leftPercent: 73, size: 21, durationSec: 21, delaySec: -3, swayPx: -15, rotateStart: 12, rotateEnd: -18, tone: 'sky', opacity: 0.35 },
  { id: 'f16', kind: 'ruler', leftPercent: 78, size: 22, durationSec: 25, delaySec: -17, swayPx: 16, rotateStart: -20, rotateEnd: 18, tone: 'pink', opacity: 0.31 },
  { id: 'f17', kind: 'graduation', leftPercent: 83, size: 24, durationSec: 22, delaySec: -10, swayPx: -18, rotateStart: -10, rotateEnd: 15, tone: 'sky', opacity: 0.35 },
  { id: 'f18', kind: 'star', leftPercent: 87, size: 16, durationSec: 16, delaySec: -15, swayPx: 13, rotateStart: 10, rotateEnd: 85, tone: 'pink', opacity: 0.36 },
  { id: 'f19', kind: 'note', leftPercent: 91, size: 20, durationSec: 23, delaySec: -7, swayPx: -15, rotateStart: 8, rotateEnd: -16, tone: 'pink', opacity: 0.32 },
  { id: 'f20', kind: 'trophy', leftPercent: 95, size: 23, durationSec: 21, delaySec: -13, swayPx: -14, rotateStart: -12, rotateEnd: 14, tone: 'sky', opacity: 0.35 },
  { id: 'f21', kind: 'bulb', leftPercent: 15, size: 19, durationSec: 27, delaySec: -21, swayPx: 14, rotateStart: 10, rotateEnd: -14, tone: 'pink', opacity: 0.3 },
  { id: 'f22', kind: 'compass', leftPercent: 35, size: 20, durationSec: 26, delaySec: -20, swayPx: -16, rotateStart: -16, rotateEnd: 18, tone: 'sky', opacity: 0.3 },
  { id: 'f23', kind: 'paperplane', leftPercent: 60, size: 20, durationSec: 24, delaySec: -22, swayPx: 18, rotateStart: -12, rotateEnd: 16, tone: 'pink', opacity: 0.31 },
  { id: 'f24', kind: 'pencil', leftPercent: 80, size: 20, durationSec: 18, delaySec: -16, swayPx: -17, rotateStart: -22, rotateEnd: 20, tone: 'sky', opacity: 0.33 },
];

const StudyGlyph: React.FC<{ kind: StudyIconKind; size: number; stroke: string; fill: string }> = ({
  kind,
  size,
  stroke,
  fill,
}) => {
  switch (kind) {
    case 'trophy':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M7 4h10v5a5 5 0 0 1-10 0V4Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M7 6H4.5a1.5 1.5 0 0 0-1.5 1.5v1A3.5 3.5 0 0 0 6.5 12H7M17 6h2.5A1.5 1.5 0 0 1 21 7.5v1a3.5 3.5 0 0 1-3.5 3.5H17"
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M12 14v4M8.5 20h7M9.5 18h5"
            stroke={stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'medal':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M7.5 3h3l1.5 5 1.5-5h3l-2.5 6.5h-4L7.5 3Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="15" r="5" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <path
            d="M12 12.6l.8 1.6 1.8.25-1.3 1.25.3 1.8L12 16.6l-1.6.9.3-1.8-1.3-1.25 1.8-.25.8-1.6Z"
            stroke={stroke}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'graduation':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M2.5 9.5 12 5l9.5 4.5L12 14 2.5 9.5Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M6.5 11.5v4.2c0 1.6 2.5 2.8 5.5 2.8s5.5-1.2 5.5-2.8v-4.2"
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path d="M20 10.5v5" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'pencil':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M16.862 3.487a2.1 2.1 0 0 1 2.97 2.97L8.25 18.04 4 19.25l1.21-4.25L16.862 3.487Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M14.5 5.85 17.47 8.82" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'book':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M3.5 6.5A2.5 2.5 0 0 1 6 4h5.2a.8.8 0 0 1 .8.8v14.4a.8.8 0 0 1-.8.8H6a2.5 2.5 0 0 0-2.5 2V6.5Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M20.5 6.5A2.5 2.5 0 0 0 18 4h-5.2a.8.8 0 0 0-.8.8v14.4a.8.8 0 0 0 .8.8H18a2.5 2.5 0 0 1 2.5 2V6.5Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'ruler':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="4"
            y="8"
            width="16"
            height="7"
            rx="1.5"
            transform="rotate(-30 12 11.5)"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <path
            d="M8.5 11.5l1.2 2M11.6 9.7l1.2 2M14.7 7.9l1.2 2"
            stroke={stroke}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'compass':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="6.5" r="2" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <path
            d="M12 3v1.5M10.7 8.2 6 20M13.3 8.2 18 20M7.8 15h8.4"
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'bulb':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M9 17h6M10 20h4M12 3a6 6 0 0 0-3.8 10.6c.6.5 1.1 1.3 1.3 2.1h5c.2-.8.7-1.6 1.3-2.1A6 6 0 0 0 12 3Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'note':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="5"
            y="4"
            width="14"
            height="16"
            rx="2.5"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <path
            d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5"
            stroke={stroke}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'paperplane':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M20.5 4.5 10.2 14.8M20.5 4.5 14 20l-3.8-5.2L4 11.2 20.5 4.5Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'star':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3.5 14.3 8.9 20 9.6 15.6 13.4 16.9 19.1 12 16.1 7.1 19.1 8.4 13.4 4 9.6 9.7 8.9 12 3.5Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};

interface FallingStudyBackdropProps {
  subtle?: boolean;
}

export const FallingStudyBackdrop: React.FC<FallingStudyBackdropProps> = ({ subtle = false }) => {
  return (
    <div
      aria-hidden="true"
      className={`cbt-falling-backdrop fixed inset-0 overflow-hidden pointer-events-none select-none z-0 ${
        subtle ? 'opacity-50' : 'opacity-100'
      }`}
    >
      {FALLING_STUDY_ITEMS.map((item) => {
        const stroke = item.tone === 'pink' ? '#EC4899' : '#0EA5E9';
        const fill = item.tone === 'pink' ? 'rgba(244, 114, 182, 0.24)' : 'rgba(56, 189, 248, 0.24)';
        const style = {
          left: `${item.leftPercent}%`,
          ['--cbt-fall-duration' as string]: `${item.durationSec}s`,
          ['--cbt-fall-delay' as string]: `${item.delaySec}s`,
          ['--cbt-sway-x' as string]: `${item.swayPx}px`,
          ['--cbt-rot-start' as string]: `${item.rotateStart}deg`,
          ['--cbt-rot-end' as string]: `${item.rotateEnd}deg`,
          ['--cbt-item-opacity' as string]: `${item.opacity}`,
        } as React.CSSProperties;

        return (
          <span key={item.id} className="cbt-falling-item" style={style}>
            <StudyGlyph kind={item.kind} size={item.size} stroke={stroke} fill={fill} />
          </span>
        );
      })}
    </div>
  );
};
