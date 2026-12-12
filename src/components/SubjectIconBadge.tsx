import React from 'react';
import {
  BookMarked,
  BookOpen,
  Calculator,
  Compass,
  FlaskConical,
  Landmark,
  Laptop,
  Palette,
  Trophy,
} from 'lucide-react';
import { normalizeSubjectKey } from '../utils/examCategories';

interface SubjectIconBadgeProps {
  subject: string;
  paletteIndex: number;
  size?: 'sm' | 'md';
}

type IconComponent = React.ComponentType<{ className?: string }>;

/** Ikon Kaligrafi Huruf Arab "ض" (Dhad) — simbol khas Bahasa Arab */
const ArabicDhadIcon: IconComponent = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <circle cx="15.8" cy="5.2" r="1.65" fill="currentColor" />
    <path
      d="M11.6 13.8 C13.2 10.6 15.8 8.8 18.3 9.1 C20.4 9.4 21.1 11.0 20.5 12.7 C19.8 14.4 17.2 15.2 13.4 14.9 C12.1 14.8 11.3 14.4 10.8 13.4 C10.3 15.9 9.0 18.6 6.3 19.2 C4.0 19.7 2.8 18.0 3.0 15.5 C3.1 14.1 3.6 12.8 4.4 11.8"
      stroke="currentColor"
      strokeWidth="2.15"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Ikon Siluet Peta Kepulauan Indonesia (Sabang sampai Merauke) */
const IndonesiaMapIcon: IconComponent = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Sumatra */}
    <path
      d="M1.6 7.5 L3.1 7.2 L5.9 10.7 L6.5 12.7 L5.5 13.5 L3.8 11.4 L1.8 8.6 Z"
      fill="currentColor"
    />
    {/* Jawa */}
    <path
      d="M6.3 14.3 L9.9 14.6 L11.4 15.3 L11.1 16.3 L7.8 15.9 L6.1 15.1 Z"
      fill="currentColor"
    />
    {/* Bali & Nusa Tenggara */}
    <path d="M11.9 15.5 L13.1 15.7 L12.9 16.5 L11.8 16.3 Z" fill="currentColor" />
    <path d="M13.6 15.7 L15.9 15.9 L15.7 16.7 L13.5 16.5 Z" fill="currentColor" />
    <path d="M15.4 17.0 L16.8 16.6 L17.0 17.3 L15.5 17.7 Z" fill="currentColor" />
    {/* Kalimantan */}
    <path
      d="M8.2 9.4 L10.3 8.1 L12.1 8.8 L12.4 11.0 L11.2 12.9 L9.0 12.8 L8.0 11.2 Z"
      fill="currentColor"
    />
    {/* Sulawesi */}
    <path
      d="M13.3 9.5 L15.1 9.0 L15.3 9.8 L14.2 10.2 L14.4 11.4 L15.6 11.0 L15.8 11.7 L14.5 12.3 L14.9 13.8 L14.1 14.1 L13.5 12.7 L13.1 13.8 L12.5 13.5 L13.0 11.5 Z"
      fill="currentColor"
    />
    {/* Maluku */}
    <path d="M16.5 9.8 L17.4 9.5 L17.6 11.2 L16.7 11.5 Z" fill="currentColor" />
    <path d="M16.6 12.4 L18.1 12.5 L18.0 13.2 L16.5 13.1 Z" fill="currentColor" />
    {/* Papua */}
    <path
      d="M18.3 11.2 L19.7 10.7 L20.4 11.6 L22.5 11.9 L22.5 14.9 L21.4 15.3 L20.3 14.0 L19.1 13.3 L18.4 12.4 Z"
      fill="currentColor"
    />
  </svg>
);

/** Ikon Hati dengan Pancaran Sinar Cahaya Iman — simbol khas Aqidah */
const AqidahHeartLightIcon: IconComponent = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Pancaran sinar cahaya di atas hati */}
    <path
      d="M12 2.4 V4.9 M6.6 3.9 L8.0 5.7 M17.4 3.9 L16.0 5.7 M3.0 8.3 L4.8 9.0 M21.0 8.3 L19.2 9.0"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    {/* Hati */}
    <path
      d="M12 20.5 C12 20.5 5.2 16.0 5.2 11.4 C5.2 9.0 7.0 7.3 9.2 7.3 C10.6 7.3 11.5 8.1 12 9.0 C12.5 8.1 13.4 7.3 14.8 7.3 C17.0 7.3 18.8 9.0 18.8 11.4 C18.8 16.0 12 20.5 12 20.5 Z"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Kilau cahaya iman di dalam hati */}
    <path
      d="M12 10.8 L12.6 12.5 L14.3 13.1 L12.6 13.7 L12 15.4 L11.4 13.7 L9.7 13.1 L11.4 12.5 Z"
      fill="currentColor"
    />
  </svg>
);

/** Ikon Perisai Segilima Berbingkai dengan Bintang di Tengah — simbol khas Pendidikan Pancasila */
const PancasilaShieldStarIcon: IconComponent = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Perisai segilima luar */}
    <path
      d="M12 2.2 L20.2 5.0 V11.4 C20.2 16.5 16.7 20.0 12 21.8 C7.3 20.0 3.8 16.5 3.8 11.4 V5.0 Z"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    {/* Bingkai dalam perisai */}
    <path
      d="M12 4.3 L18.2 6.4 V11.3 C18.2 15.2 15.5 18.0 12 19.5 C8.5 18.0 5.8 15.2 5.8 11.3 V6.4 Z"
      stroke="currentColor"
      strokeWidth="1.15"
      strokeOpacity="0.45"
      strokeLinejoin="round"
    />
    {/* Bintang 5-sudut di tengah perisai */}
    <path
      d="M12 7.5 L13.18 10.05 L15.95 10.35 L13.88 12.22 L14.44 14.95 L12 13.58 L9.56 14.95 L10.12 12.22 L8.05 10.35 L10.82 10.05 Z"
      fill="currentColor"
    />
  </svg>
);

/** Ikon Masjid — simbol khas mata pelajaran Al-Islam */
const AlIslamMosqueIcon: IconComponent = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Puncak kubah & sabit kecil */}
    <path
      d="M12 2.4 V5.4 M10.9 3.6 C11.4 2.9 12.6 2.9 13.1 3.6"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Kubah utama masjid */}
    <path
      d="M7.2 12.6 C7.2 9.2 9.4 7.0 12 5.4 C14.6 7.0 16.8 9.2 16.8 12.6"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Badan utama masjid */}
    <path
      d="M6.4 12.6 H17.6 V20.5 H6.4 Z"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
    {/* Pintu lengkung tengah */}
    <path
      d="M10.1 20.5 V17.2 C10.1 15.9 11.0 15.1 12 14.5 C13.0 15.1 13.9 15.9 13.9 17.2 V20.5"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Menara kiri */}
    <path
      d="M3.4 20.5 V10.4 C3.4 9.2 4.1 8.4 4.8 7.6 C5.5 8.4 6.2 9.2 6.2 10.4 V20.5"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M4.8 6.0 V7.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    {/* Menara kanan */}
    <path
      d="M17.8 20.5 V10.4 C17.8 9.2 18.5 8.4 19.2 7.6 C19.9 8.4 20.6 9.2 20.6 10.4 V20.5"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M19.2 6.0 V7.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    {/* Garis lantai dasar */}
    <path
      d="M2.2 20.5 H21.8"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

const MUHAMMADIYAH_MAIN_RAY_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

/** Logo Muhammadiyah — Matahari bersinar putih/hijau dengan 12 sinar utama & kaligrafi di tengah */
const MuhammadiyahLogoIcon: IconComponent = ({ className }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Latar lingkaran hijau khas Muhammadiyah */}
    <circle cx="32" cy="32" r="30.5" fill="#047857" />
    <circle
      cx="32"
      cy="32"
      r="29"
      stroke="#A7F3D0"
      strokeOpacity="0.45"
      strokeWidth="1.1"
    />

    {/* 12 Sinar sekunder halus di sela-sela sinar utama */}
    {MUHAMMADIYAH_MAIN_RAY_ANGLES.map((deg) => (
      <polygon
        key={`sub-${deg}`}
        points="32,10.5 33.1,20.2 30.9,20.2"
        fill="#FFFFFF"
        fillOpacity="0.72"
        transform={`rotate(${deg + 15} 32 32)`}
      />
    ))}

    {/* 12 Sinar matahari utama putih khas Muhammadiyah */}
    {MUHAMMADIYAH_MAIN_RAY_ANGLES.map((deg) => (
      <polygon
        key={`main-${deg}`}
        points="32,4.2 34.4,19.2 29.6,19.2"
        fill="#FFFFFF"
        transform={`rotate(${deg} 32 32)`}
      />
    ))}

    {/* Cakram inti matahari & lingkaran syahadatain */}
    <circle cx="32" cy="32" r="15.2" fill="#047857" stroke="#FFFFFF" strokeWidth="1.6" />
    <circle
      cx="32"
      cy="32"
      r="12.2"
      stroke="#FFFFFF"
      strokeOpacity="0.88"
      strokeWidth="1.15"
      strokeDasharray="2.2 1.6"
    />
    <circle cx="32" cy="32" r="9.8" fill="#065F46" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="0.7" />

    {/* Kaligrafi Arab "محمدية" di tengah */}
    <text
      x="32"
      y="34.8"
      textAnchor="middle"
      fill="#FFFFFF"
      fontSize="8.4"
      fontWeight="700"
      fontFamily="'Amiri', serif"
      direction="rtl"
    >
      محمدية
    </text>
  </svg>
);

/** Ikon Pita Merah "English" Menyilang dengan Pita Bendera Inggris (Union Jack) di atas Lingkaran Abu-abu Kebiruan Lembut */
const EnglishCrossedRibbonsIcon: IconComponent = ({ className }) => {
  const uid = React.useId().replace(/:/g, '');
  const ujClipId = `uj-ribbon-${uid}`;
  const redClipId = `red-ribbon-${uid}`;

  // Bentuk pita swallowtail horizontal berpusat di (32, 32): panjang x=2..62, tinggi y=23..41 (18px), lekuk V di kedua ujung
  const ribbonPath = 'M 2 23 H 62 L 56.5 32 L 62 41 H 2 L 7.5 32 Z';

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={ujClipId}>
          <path d={ribbonPath} />
        </clipPath>
        <clipPath id={redClipId}>
          <path d={ribbonPath} />
        </clipPath>
      </defs>

      {/* Lingkaran latar abu-abu kebiruan lembut (soft blue-grey circle) */}
      <circle cx="32" cy="32" r="24.5" fill="#D5DCE6" />
      <circle
        cx="32"
        cy="32"
        r="23.8"
        stroke="#B8C4D4"
        strokeOpacity="0.65"
        strokeWidth="1"
      />

      {/* PITA 1 (Bawah: Kiri-Atas ke Kanan-Bawah, rotasi +38 derajat) — Pita Bendera Inggris (Union Jack) */}
      <g transform="rotate(38 32 32)">
        {/* Bayangan lembut di bawah pita Union Jack */}
        <path
          d={ribbonPath}
          fill="#0F172A"
          fillOpacity="0.18"
          transform="translate(0, 1.8)"
        />

        {/* Lipatan belakang pita (3D ribbon fold) */}
        <polygon points="8,23 14,19.5 14,23" fill="#172554" />
        <polygon points="56,41 50,44.5 50,41" fill="#172554" />

        {/* Isi Bendera Union Jack terpotong rapi mengikuti bentuk pita swallowtail */}
        <g clipPath={`url(#${ujClipId})`}>
          {/* Latar Biru Navy Union Jack */}
          <rect x="0" y="21" width="64" height="22" fill="#1E3A8A" />

          {/* Diagonal Putih St. Andrew's Saltire */}
          <path
            d="M 4 21 L 60 43 M 60 21 L 4 43"
            stroke="#FFFFFF"
            strokeWidth="5.2"
          />
          {/* Diagonal Merah St. Patrick's Saltire */}
          <path
            d="M 4 21 L 60 43 M 60 21 L 4 43"
            stroke="#DC2626"
            strokeWidth="2.3"
          />

          {/* Salib Putih Tengah (St. George's Cross Border) */}
          <rect x="0" y="28.3" width="64" height="7.4" fill="#FFFFFF" />
          <rect x="27.3" y="20" width="9.4" height="24" fill="#FFFFFF" />

          {/* Salib Merah Tengah (St. George's Cross) */}
          <rect x="0" y="29.8" width="64" height="4.4" fill="#DC2626" />
          <rect x="29.3" y="20" width="5.4" height="24" fill="#DC2626" />
        </g>

        {/* Garis tepi halus pita Union Jack */}
        <path
          d={ribbonPath}
          stroke="#1E293B"
          strokeOpacity="0.28"
          strokeWidth="0.8"
        />
      </g>

      {/* PITA 2 (Atas: Kiri-Bawah ke Kanan-Atas, rotasi -38 derajat) — Pita Merah Bertuliskan "English" */}
      <g transform="rotate(-38 32 32)">
        {/* Bayangan jatuh di atas pita Union Jack */}
        <path
          d={ribbonPath}
          fill="#0F172A"
          fillOpacity="0.24"
          transform="translate(0, 2)"
        />

        {/* Lipatan belakang pita merah (3D crimson fold) */}
        <polygon points="8,23 14,19.5 14,23" fill="#881337" />
        <polygon points="56,41 50,44.5 50,41" fill="#881337" />

        {/* Badan utama pita merah */}
        <g clipPath={`url(#${redClipId})`}>
          <rect x="0" y="22" width="64" height="20" fill="#DC2626" />
          {/* Highlight gradasi halus di tepi atas & bawah pita merah */}
          <line
            x1="2"
            y1="24.3"
            x2="62"
            y2="24.3"
            stroke="#FCA5A5"
            strokeOpacity="0.55"
            strokeWidth="0.9"
          />
          <line
            x1="2"
            y1="39.7"
            x2="62"
            y2="39.7"
            stroke="#991B1B"
            strokeOpacity="0.6"
            strokeWidth="1"
          />
        </g>

        {/* Garis tepi pita merah */}
        <path
          d={ribbonPath}
          stroke="#991B1B"
          strokeOpacity="0.45"
          strokeWidth="0.85"
        />

        {/* Tulisan "English" putih tebal di tengah pita merah */}
        <text
          x="32"
          y="35.6"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="11.2"
          fontWeight="800"
          fontFamily="Georgia, 'Times New Roman', serif"
          letterSpacing="0.2"
        >
          English
        </text>
      </g>
    </svg>
  );
};

const SOFT_BADGE_THEMES = [
  'bg-pink-50/90 border-pink-200/80 text-pink-600',
  'bg-sky-50/90 border-sky-200/80 text-sky-600',
  'bg-emerald-50/90 border-emerald-200/80 text-emerald-600',
  'bg-violet-50/90 border-violet-200/80 text-violet-600',
  'bg-amber-50/90 border-amber-200/80 text-amber-600',
  'bg-cyan-50/90 border-cyan-200/80 text-cyan-600',
] as const;

function isKemuhammadiyahanSubject(key: string): boolean {
  return key.includes('kemuhammadiyahan') || key.includes('muhammadiyah');
}

function isEnglishSubject(key: string): boolean {
  return key.includes('inggris') || key.includes('english');
}

function resolveSubjectIcon(subject: string): IconComponent {
  const key = normalizeSubjectKey(subject);

  if (isKemuhammadiyahanSubject(key)) {
    return MuhammadiyahLogoIcon;
  }
  if (
    key.includes('al-islam') ||
    key.includes('al islam') ||
    key === 'pai' ||
    /\bpai\b/.test(key) ||
    key.includes('agama islam') ||
    key.includes('fiqih') ||
    key.includes('fikih')
  ) {
    return AlIslamMosqueIcon;
  }
  if (key.includes('aqidah') || key.includes('akidah') || key.includes('akhlak')) {
    return AqidahHeartLightIcon;
  }
  if (key.includes('sirah') || key.includes('nabawiyah')) {
    return Landmark;
  }
  if (key.includes('arab')) {
    return ArabicDhadIcon;
  }
  if (key.includes('indonesia')) {
    return IndonesiaMapIcon;
  }
  if (isEnglishSubject(key)) {
    return EnglishCrossedRibbonsIcon;
  }
  if (key.includes('informatika') || key.includes('komputer') || /\btik\b/.test(key)) {
    return Laptop;
  }
  if (
    key === 'ipa' ||
    /\bipa\b/.test(key) ||
    key.includes('fisika') ||
    key.includes('biologi') ||
    key.includes('kimia') ||
    key.includes('sains')
  ) {
    return FlaskConical;
  }
  if (
    key === 'ips' ||
    /\bips\b/.test(key) ||
    key.includes('geografi') ||
    key.includes('ekonomi') ||
    key.includes('sejarah') ||
    key.includes('sosiologi')
  ) {
    return Compass;
  }
  if (key.includes('matematika') || key.includes('mtk') || key.includes('math')) {
    return Calculator;
  }
  if (key.includes('pancasila') || key.includes('ppkn') || /\bpkn\b/.test(key)) {
    return PancasilaShieldStarIcon;
  }
  if (key.includes('pjok') || key.includes('penjas') || key.includes('olahraga')) {
    return Trophy;
  }
  if (key.includes('seni') || key.includes('budaya') || key.includes('sbk') || key.includes('prakarya')) {
    return Palette;
  }
  if (key.includes('tahfidz') || key.includes('tahfiz') || key.includes('quran') || key.includes("qur'an")) {
    return BookMarked;
  }

  return BookOpen;
}

export const SubjectIconBadge: React.FC<SubjectIconBadgeProps> = ({
  subject,
  paletteIndex,
  size = 'md',
}) => {
  const key = normalizeSubjectKey(subject);
  const isMuhammadiyah = isKemuhammadiyahanSubject(key);
  const isEnglish = isEnglishSubject(key);
  const isFullEmblem = isMuhammadiyah || isEnglish;
  const Icon = resolveSubjectIcon(subject);
  const themeClass = isMuhammadiyah
    ? 'bg-emerald-50/90 border-emerald-200/80 text-emerald-700'
    : isEnglish
      ? 'bg-slate-100/90 border-slate-200/90 text-slate-700'
      : SOFT_BADGE_THEMES[paletteIndex % SOFT_BADGE_THEMES.length];
  const boxSizeClass = size === 'sm' ? 'w-10 h-10 rounded-xl' : 'w-11 h-11 rounded-xl';
  const iconSizeClass = isFullEmblem
    ? size === 'sm'
      ? 'w-7 h-7'
      : 'w-8 h-8'
    : size === 'sm'
      ? 'w-5 h-5'
      : 'w-[22px] h-[22px]';

  return (
    <div
      aria-hidden="true"
      title={`Ikon ${subject}`}
      className={`${boxSizeClass} ${themeClass} border flex items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform`}
    >
      <Icon className={iconSizeClass} />
    </div>
  );
};
