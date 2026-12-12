import type { Student } from '../types';
import { DEFAULT_SCHOOL_LOGO_URL } from '../components/SchoolLogo';

export type PaperSize = 'A4' | 'F4';
export type ExamAdminSubTab =
  | 'kartu'
  | 'daftar_hadir'
  | 'berita_acara'
  | 'denah'
  | 'kartu_meja'
  | 'tata_tertib_peserta'
  | 'tata_tertib_pengawas';

export const LEGACY_ADMIN_SIGNER_SIGNATURE_URL =
  'https://res.cloudinary.com/h4bmtwx2/image/upload/v1796557017/Gemini_Generated_Image_pwxv3fpwxv3fpwxv.jpg';

export const DEFAULT_ADMIN_SIGNER_SIGNATURE_URL =
  'https://res.cloudinary.com/h4bmtwx2/image/upload/v1796558288/Code_Generated_Image.png';

export const SHARED_ADMIN_CONFIG_KEY = 'cbt_exam_admin_shared_config_v1';

export interface SharedExamAdminStoredConfig {
  examTitle?: string;
  academicYearLabel?: string;
  signerTitle?: string;
  signerName?: string;
  signerNip?: string;
  signerSignatureUrl?: string;
  printCity?: string;
}

export function readLocalSharedExamAdminConfig(): SharedExamAdminStoredConfig {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(SHARED_ADMIN_CONFIG_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      ...(typeof parsed.examTitle === 'string' ? { examTitle: parsed.examTitle } : {}),
      ...(typeof parsed.academicYearLabel === 'string'
        ? { academicYearLabel: parsed.academicYearLabel }
        : {}),
      ...(typeof parsed.signerTitle === 'string' ? { signerTitle: parsed.signerTitle } : {}),
      ...(typeof parsed.signerName === 'string' ? { signerName: parsed.signerName } : {}),
      ...(typeof parsed.signerNip === 'string' ? { signerNip: parsed.signerNip } : {}),
      ...(typeof parsed.signerSignatureUrl === 'string'
        ? {
            signerSignatureUrl:
              parsed.signerSignatureUrl.trim() === LEGACY_ADMIN_SIGNER_SIGNATURE_URL
                ? DEFAULT_ADMIN_SIGNER_SIGNATURE_URL
                : parsed.signerSignatureUrl,
          }
        : {}),
      ...(typeof parsed.printCity === 'string' ? { printCity: parsed.printCity } : {}),
    };
  } catch {
    return {};
  }
}

export function saveLocalSharedExamAdminConfig(config: SharedExamAdminStoredConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const prev = readLocalSharedExamAdminConfig();
    const merged: SharedExamAdminStoredConfig = {
      ...prev,
      ...config,
    };
    localStorage.setItem(SHARED_ADMIN_CONFIG_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

export async function compressSignatureImageFileToDataUrl(file: File): Promise<string> {
  const validMimeTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  const lowerName = (file.name || '').toLowerCase();
  const hasValidExt = /\.(png|jpe?g|webp)$/i.test(lowerName);
  if (!validMimeTypes.includes((file.type || '').toLowerCase()) && !hasValidExt) {
    throw new Error('Format file harus PNG, JPG/JPEG, atau WebP.');
  }
  const MAX_FILE_BYTES = 5 * 1024 * 1024;
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Ukuran file gambar maksimal 5 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
      el.src = objectUrl;
    });

    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);
    const maxW = 540;
    const maxH = 260;
    const scale = Math.min(1, maxW / srcW, maxH / srcH);
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = drawW;
    workCanvas.height = drawH;
    const workCtx = workCanvas.getContext('2d');
    if (!workCtx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }
    workCtx.clearRect(0, 0, drawW, drawH);
    workCtx.drawImage(img, 0, 0, drawW, drawH);

    // Trim transparent outer margins so uploaded signatures sit cleanly without empty gaps
    let cropX = 0;
    let cropY = 0;
    let cropW = drawW;
    let cropH = drawH;
    try {
      const { data } = workCtx.getImageData(0, 0, drawW, drawH);
      let minX = drawW;
      let minY = drawH;
      let maxX = -1;
      let maxY = -1;
      let hasTransparentBorder = false;

      for (let y = 0; y < drawH; y++) {
        for (let x = 0; x < drawW; x++) {
          const alpha = data[(y * drawW + x) * 4 + 3];
          if (alpha >= 14) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          } else {
            hasTransparentBorder = true;
          }
        }
      }

      if (hasTransparentBorder && maxX >= minX && maxY >= minY) {
        const pad = 4;
        cropX = Math.max(0, minX - pad);
        cropY = Math.max(0, minY - pad);
        cropW = Math.min(drawW - cropX, maxX - minX + 1 + pad * 2);
        cropH = Math.min(drawH - cropY, maxY - minY + 1 + pad * 2);
      }
    } catch {
      // Ignore pixel inspection errors
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(1, cropW);
    outCanvas.height = Math.max(1, cropH);
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }
    outCtx.clearRect(0, 0, outCanvas.width, outCanvas.height);
    outCtx.drawImage(
      workCanvas,
      cropX,
      cropY,
      cropW,
      cropH,
      0,
      0,
      outCanvas.width,
      outCanvas.height
    );

    const pngUrl = outCanvas.toDataURL('image/png');
    if (pngUrl.length <= 160_000) {
      return pngUrl;
    }

    const webpUrl = outCanvas.toDataURL('image/webp', 0.9);
    if (webpUrl.startsWith('data:image/webp') && webpUrl.length < pngUrl.length) {
      return webpUrl;
    }

    // Fallback: further scale down moderately if still large
    const smallerCanvas = document.createElement('canvas');
    smallerCanvas.width = Math.max(1, Math.round(outCanvas.width * 0.72));
    smallerCanvas.height = Math.max(1, Math.round(outCanvas.height * 0.72));
    const smallerCtx = smallerCanvas.getContext('2d');
    if (smallerCtx) {
      smallerCtx.drawImage(outCanvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
      const compactWebp = smallerCanvas.toDataURL('image/webp', 0.88);
      if (compactWebp.startsWith('data:image/webp')) {
        return compactWebp;
      }
      return smallerCanvas.toDataURL('image/png');
    }
    return pngUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface AdminPrintCommonConfig {
  paperSize: PaperSize;
  appName: string;
  schoolName: string;
  schoolLogoUrl: string;
  examTitle: string;
  academicYearLabel: string;
  roomName: string;
  roomCode: string;
  classFilterLabel: string;
  signerTitle: string;
  signerName: string;
  signerNip: string;
  signerSignatureUrl?: string;
  printCity: string;
  printDateIso: string;
}

function buildSignerSignatureImgHtml(url: string | undefined, className: string): string {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) return '';
  if (
    !/^(https?:\/\/|data:image\/|\/)/i.test(cleanUrl)
  ) {
    return '';
  }
  return `<img src="${escapeHtml(cleanUrl)}" alt="Tanda Tangan dan Stempel Penandatangan" class="${className}" onerror="this.style.display='none';" />`;
}

export interface AttendancePrintConfig {
  dayDateLabel: string;
  subjectName: string;
  sessionTime: string;
  proctorName: string;
  proctorNip: string;
}

export interface MinutesPrintConfig {
  dayName: string;
  dateNumber: string;
  monthName: string;
  yearNumber: string;
  longDateLabel?: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  roomLabel?: string;
  expectedCount: number;
  presentCount: number;
  absentCount: number;
  absentNumbersText: string;
  incidentNotes: string;
  proctor1Name: string;
  proctor1Nip: string;
  proctor1Signature?: string;
  proctor2Name: string;
  proctor2Nip: string;
  proctor2Signature?: string;
}

export interface SeatingPlanPrintConfig {
  columns: number;
  snakeOrder: boolean;
  proctorLabel: string;
}

export interface SeatAssignedStudent {
  student: Student;
  seatNumber: number;
  participantNumber: string;
  roomName: string;
  photoUrl: string;
  initials: string;
}

export type ExamRoomSelectId = 'Ruang 01' | 'Ruang 02' | 'Ruang 03' | 'ALL_ROOMS';

export interface DistributedExamRoom {
  roomName: 'Ruang 01' | 'Ruang 02' | 'Ruang 03';
  roomCode: '01' | '02' | '03';
  items: SeatAssignedStudent[];
  gradeCounts: Record<'7' | '8' | '9' | 'other', number>;
}

export const OFFICIAL_KOP_LINES = {
  line1: 'PIMPINAN DAERAH AISYIYAH KABUPATEN MALANG',
  line2: 'MAJELIS PENDIDIKAN DASAR DAN MENENGAH',
  line3: 'SMP ‘AISYIYAH BOARDING SCHOOL MALANG',
  line4Left: 'NSS: 202051827012',
  line4Right: 'NPSN: 69824965',
  line5: 'Jl. Argomoyo No. 35 Telp. (0341) 427282 Lawang, Malang 65153 Jawa Timur',
  line6Left: 'Email: smp.absm@gmail.com',
  line6Right: 'Website: absmalang.sch.id',
} as const;

export const CARD_KOP_GRADIENT_CSS =
  'linear-gradient(135deg, #ec4899 0%, #8b5cf6 50%, #3b82f6 100%)';

const STUDENT_META_OVERRIDES_KEY = 'cbt_student_meta_overrides_v1';

const ID_DAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

const ID_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIndonesianDateParts(isoDate: string): {
  dayName: string;
  dayNum: string;
  monthName: string;
  yearNum: string;
  longDate: string;
  fullDayDate: string;
} {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dateObj = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const dayName = ID_DAYS[safeDate.getDay()] ?? 'Senin';
  const dayNum = String(safeDate.getDate());
  const monthName = ID_MONTHS[safeDate.getMonth()] ?? 'Januari';
  const yearNum = String(safeDate.getFullYear());
  const longDate = `${dayNum} ${monthName} ${yearNum}`;
  return {
    dayName,
    dayNum,
    monthName,
    yearNum,
    longDate,
    fullDayDate: `${dayName}, ${longDate}`,
  };
}

export function escapeHtml(raw: string | number | undefined | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function getStudentInitials(name: string): string {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function readLocalStudentPhotoOverrides(): Record<string, { photoUrl?: string }> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STUDENT_META_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, { photoUrl?: string }>)
      : {};
  } catch {
    return {};
  }
}

export function resolveStudentPhotoUrl(
  student: Student,
  localOverrides: Record<string, { photoUrl?: string }>
): string {
  const record = student as unknown as Record<string, unknown>;
  const cleanNisn = String(student.nisn ?? '').replace(/\D+/g, '');
  const overridePhoto =
    localOverrides[student.id]?.photoUrl ||
    (cleanNisn ? localOverrides[`nisn:${cleanNisn}`]?.photoUrl : undefined);

  const candidates: unknown[] = [
    student.photoUrl,
    record.photo_url,
    record.photo,
    record.avatar,
    record.avatarUrl,
    record.avatar_url,
    record.imageUrl,
    record.image_url,
    record.cloudinaryUrl,
    record.cloudinary_url,
    overridePhoto,
  ];

  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (
      /^https?:\/\//i.test(trimmed) ||
      /^data:image\//i.test(trimmed) ||
      trimmed.startsWith('/')
    ) {
      return trimmed;
    }
  }
  return '';
}

export function deriveRoomCode(roomName: string): string {
  const digits = String(roomName || '').match(/\d+/);
  if (digits) return digits[0].padStart(2, '0');
  const letters = String(roomName || '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 3)
    .toUpperCase();
  return letters || '01';
}

export function buildParticipantNumber(roomCode: string, seatNumber: number): string {
  const cleanCode = (roomCode || '01').trim().toUpperCase();
  return `${cleanCode}-${String(seatNumber).padStart(3, '0')}`;
}

export function detectStudentGradeBucket(className?: string): '7' | '8' | '9' | 'other' {
  const raw = String(className ?? '').trim().toUpperCase();
  if (!raw) return 'other';
  if (/\b(IX|9)\b/.test(raw) || raw.includes('KELAS 9') || raw.startsWith('9')) return '9';
  if (/\b(VIII|8)\b/.test(raw) || raw.includes('KELAS 8') || raw.startsWith('8')) return '8';
  if (/\b(VII|7)\b/.test(raw) || raw.includes('KELAS 7') || raw.startsWith('7')) return '7';
  return 'other';
}

export function buildAssignedStudents(
  students: Student[],
  roomCode: string,
  localOverrides: Record<string, { photoUrl?: string }>,
  roomName = 'Ruang 01'
): SeatAssignedStudent[] {
  return students.map((student, idx) => {
    const seatNumber = idx + 1;
    return {
      student,
      seatNumber,
      participantNumber: buildParticipantNumber(roomCode, seatNumber),
      roomName,
      photoUrl: resolveStudentPhotoUrl(student, localOverrides),
      initials: getStudentInitials(student.name),
    };
  });
}

/**
 * Automatically distribute all students across 3 exam rooms (Ruang 01, Ruang 02, Ruang 03)
 * with mixed grades (Kelas 7, Kelas 8, Kelas 9 interleaved) and ~20 seats per room.
 * - First divides each grade level evenly across the 3 rooms (respecting roomCapacity for
 *   Ruang 01 & Ruang 02, with any 61st+ overflow placed into Ruang 03).
 * - Within each room, interleaves students from Kelas 7, 8, and 9 in round-robin order so
 *   adjacent seats never cluster a single grade level together.
 */
export function distributeStudentsIntoThreeMixedRooms(
  allStudents: Student[],
  roomCapacity = 20,
  localOverrides: Record<string, { photoUrl?: string }> = {}
): DistributedExamRoom[] {
  const safeCap = Math.max(5, Math.min(60, Math.round(roomCapacity || 20)));
  const sortedByName = (list: Student[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name, 'id'));

  const grade7 = sortedByName(
    allStudents.filter((s) => detectStudentGradeBucket(s.className) === '7')
  );
  const grade8 = sortedByName(
    allStudents.filter((s) => detectStudentGradeBucket(s.className) === '8')
  );
  const grade9 = sortedByName(
    allStudents.filter((s) => detectStudentGradeBucket(s.className) === '9')
  );
  const gradeOther = sortedByName(
    allStudents.filter((s) => detectStudentGradeBucket(s.className) === 'other')
  );

  // Interleave all grades into a single mixed stream: 7 -> 8 -> 9 (-> other)
  const mixedGlobalStream: Student[] = [];
  const maxLen = Math.max(
    grade7.length,
    grade8.length,
    grade9.length,
    gradeOther.length
  );
  for (let i = 0; i < maxLen; i += 1) {
    if (i < grade7.length) mixedGlobalStream.push(grade7[i]);
    if (i < grade8.length) mixedGlobalStream.push(grade8[i]);
    if (i < grade9.length) mixedGlobalStream.push(grade9[i]);
    if (i < gradeOther.length) mixedGlobalStream.push(gradeOther[i]);
  }

  // Deal students round-robin across Ruang 01, Ruang 02, Ruang 03 so every room gets
  // an equal mix of Kelas 7, Kelas 8, and Kelas 9 up to safeCap (overflow goes to Ruang 03).
  const roomBuckets: [Student[], Student[], Student[]] = [[], [], []];
  let cursor = 0;

  for (const stu of mixedGlobalStream) {
    let placed = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const rIdx = (cursor + attempt) % 3;
      if (rIdx < 2 && roomBuckets[rIdx].length >= safeCap) {
        continue;
      }
      roomBuckets[rIdx].push(stu);
      cursor = (rIdx + 1) % 3;
      placed = true;
      break;
    }
    if (!placed) {
      roomBuckets[2].push(stu);
    }
  }

  const roomDefs: Array<{
    roomName: 'Ruang 01' | 'Ruang 02' | 'Ruang 03';
    roomCode: '01' | '02' | '03';
  }> = [
    { roomName: 'Ruang 01', roomCode: '01' },
    { roomName: 'Ruang 02', roomCode: '02' },
    { roomName: 'Ruang 03', roomCode: '03' },
  ];

  return roomDefs.map((def, idx) => {
    // Re-interleave inside each room by grade (7 -> 8 -> 9) so seat 1, 2, 3... strictly alternate grades
    const rawBucket = roomBuckets[idx];
    const r7 = rawBucket.filter((s) => detectStudentGradeBucket(s.className) === '7');
    const r8 = rawBucket.filter((s) => detectStudentGradeBucket(s.className) === '8');
    const r9 = rawBucket.filter((s) => detectStudentGradeBucket(s.className) === '9');
    const rO = rawBucket.filter((s) => detectStudentGradeBucket(s.className) === 'other');

    const interleavedRoomStudents: Student[] = [];
    const rMax = Math.max(r7.length, r8.length, r9.length, rO.length);
    for (let i = 0; i < rMax; i += 1) {
      if (i < r7.length) interleavedRoomStudents.push(r7[i]);
      if (i < r8.length) interleavedRoomStudents.push(r8[i]);
      if (i < r9.length) interleavedRoomStudents.push(r9[i]);
      if (i < rO.length) interleavedRoomStudents.push(rO[i]);
    }

    const items = buildAssignedStudents(
      interleavedRoomStudents,
      def.roomCode,
      localOverrides,
      def.roomName
    );

    return {
      roomName: def.roomName,
      roomCode: def.roomCode,
      items,
      gradeCounts: {
        '7': r7.length,
        '8': r8.length,
        '9': r9.length,
        other: rO.length,
      },
    };
  });
}

/**
 * Reorder flat student list into visual grid cells supporting standard row-major
 * or exam zig-zag (snake) seating from front to back.
 */
export function buildSeatingGridRows(
  items: SeatAssignedStudent[],
  columns: number,
  snakeOrder: boolean
): Array<Array<SeatAssignedStudent | null>> {
  const safeCols = Math.max(2, Math.min(6, Math.round(columns || 4)));
  const rows: Array<Array<SeatAssignedStudent | null>> = [];
  for (let i = 0; i < items.length; i += safeCols) {
    const slice: Array<SeatAssignedStudent | null> = items.slice(i, i + safeCols);
    while (slice.length < safeCols) slice.push(null);
    const rowIdx = Math.floor(i / safeCols);
    if (snakeOrder && rowIdx % 2 === 1) {
      slice.reverse();
    }
    rows.push(slice);
  }
  return rows;
}

function getPaperRule(paperSize: PaperSize): string {
  return paperSize === 'A4' ? 'A4 portrait' : '215mm 330mm';
}

function buildOfficialKopHtml(schoolLogoUrl: string): string {
  const logoSrc = schoolLogoUrl.trim() || DEFAULT_SCHOOL_LOGO_URL;
  return `
    <header class="official-kop">
      <div class="official-kop-row">
        <div class="official-kop-logo">
          <img src="${escapeHtml(logoSrc)}" alt="Logo Sekolah" onerror="this.style.display='none';" />
        </div>
        <div class="official-kop-text">
          <div class="kop-l1">${escapeHtml(OFFICIAL_KOP_LINES.line1)}</div>
          <div class="kop-l2">${escapeHtml(OFFICIAL_KOP_LINES.line2)}</div>
          <div class="kop-l3">${escapeHtml(OFFICIAL_KOP_LINES.line3)}</div>
          <div class="kop-l4">
            <span>${escapeHtml(OFFICIAL_KOP_LINES.line4Left)}</span>
            <span class="kop-spacer">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>
            <span>${escapeHtml(OFFICIAL_KOP_LINES.line4Right)}</span>
          </div>
          <div class="kop-l5">${escapeHtml(OFFICIAL_KOP_LINES.line5)}</div>
          <div class="kop-l6">
            <span>${escapeHtml(OFFICIAL_KOP_LINES.line6Left)}</span>
            <span class="kop-spacer">&nbsp;&nbsp;&nbsp;&nbsp;</span>
            <span>${escapeHtml(OFFICIAL_KOP_LINES.line6Right)}</span>
          </div>
        </div>
        <div class="official-kop-balance" aria-hidden="true"></div>
      </div>
      <div class="official-kop-divider">
        <div class="divider-thick"></div>
        <div class="divider-thin"></div>
      </div>
    </header>
  `;
}

const OFFICIAL_KOP_CSS = `
  .official-kop {
    width: 100%;
    margin-bottom: 4.5mm;
    color: #0f172a;
    font-family: "Times New Roman", Times, Georgia, serif;
  }
  .official-kop-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 3mm;
  }
  .official-kop-logo {
    width: 21mm;
    height: 21mm;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .official-kop-logo img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .official-kop-balance {
    width: 14mm;
    flex-shrink: 0;
  }
  .official-kop-text {
    flex: 1;
    text-align: center;
    line-height: 1.24;
  }
  .kop-l1 {
    font-size: 10pt;
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  .kop-l2 {
    font-size: 10pt;
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  .kop-l3 {
    font-size: 13.5pt;
    font-weight: 800;
    letter-spacing: 0.02em;
    margin: 0.4mm 0;
  }
  .kop-l4 {
    font-size: 9.5pt;
    font-weight: 700;
  }
  .kop-l5 {
    font-size: 8.8pt;
    font-weight: 400;
  }
  .kop-l6 {
    font-size: 8.6pt;
    font-style: italic;
  }
  .official-kop-divider {
    margin-top: 2.2mm;
  }
  .divider-thick {
    border-top: 2.4pt solid #0f172a;
  }
  .divider-thin {
    border-top: 0.8pt solid #0f172a;
    margin-top: 0.7mm;
  }
`;

/* ============================================================================
 * 1. KARTU PESERTA UJIAN PRINT HTML (Preserves Existing Color Palette!)
 * ========================================================================== */

export function buildExamCardsPrintHtml(
  items: SeatAssignedStudent[],
  common: AdminPrintCommonConfig
): string {
  // 2 cols x 4 rows = 8 cards/page (A4) | 2 cols x 5 rows = 10 cards/page (F4)
  const cardsPerPage = common.paperSize === 'A4' ? 8 : 10;
  const pageRule = getPaperRule(common.paperSize);
  const pageMargin = common.paperSize === 'A4' ? '7mm 7mm' : '5mm 7mm';
  const cardHeightMm = common.paperSize === 'A4' ? '67.5mm' : '61.5mm';
  const rowGapMm = common.paperSize === 'A4' ? '3.5mm' : '2.4mm';
  const photoHeightMm = common.paperSize === 'A4' ? '22mm' : '19.5mm';
  const photoWidthMm = common.paperSize === 'A4' ? '16.5mm' : '14.5mm';

  const pages = chunkArray(items, cardsPerPage);
  const dateParts = parseIndonesianDateParts(common.printDateIso);
  const logoSrc = common.schoolLogoUrl.trim() || DEFAULT_SCHOOL_LOGO_URL;
  const logoHtml = `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(common.appName)}" class="kop-logo-img" onerror="this.style.display='none';" />`;

  const pagesHtml = pages
    .map((pageItems) => {
      const cardsHtml = pageItems
        .map((item) => {
          const { student, seatNumber, participantNumber, roomName, photoUrl, initials } = item;
          const photoHtml = photoUrl
            ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(student.name)}" class="photo-img" onerror="this.style.display='none';if(this.nextElementSibling){this.nextElementSibling.style.display='flex';}" />
               <div class="photo-fallback" style="display:none;">${escapeHtml(initials)}</div>`
            : `<div class="photo-fallback" style="display:flex;">${escapeHtml(initials)}</div>`;

          const displayRoom = roomName || common.roomName || 'Ruang 01';
          const roomSeatText = `${displayRoom} / Meja ${String(seatNumber).padStart(2, '0')}`;
          const examHeaderSubtitle = [common.examTitle.trim(), common.academicYearLabel.trim()]
            .filter(Boolean)
            .join(' · ');

          return `
            <div class="card">
              <div class="kop">
                <div class="kop-logo-wrap">${logoHtml}</div>
                <div class="kop-text">
                  <div class="kop-school">${escapeHtml(common.schoolName)}</div>
                  <div class="kop-title">KARTU PESERTA UJIAN</div>
                  ${
                    examHeaderSubtitle
                      ? `<div class="kop-period">${escapeHtml(examHeaderSubtitle)}</div>`
                      : ''
                  }
                </div>
              </div>

              <div class="card-body">
                <div class="bio-rows">
                  <div class="bio-row">
                    <span class="bio-label">No. Peserta</span>
                    <span class="bio-colon">:</span>
                    <span class="bio-val bio-mono bio-accent">${escapeHtml(participantNumber)}</span>
                  </div>
                  <div class="bio-row">
                    <span class="bio-label">Nama Siswa</span>
                    <span class="bio-colon">:</span>
                    <span class="bio-val bio-name">${escapeHtml(student.name)}</span>
                  </div>
                  <div class="bio-row-split">
                    <div class="bio-row">
                      <span class="bio-label">NISN</span>
                      <span class="bio-colon">:</span>
                      <span class="bio-val bio-mono">${escapeHtml(student.nisn || '-')}</span>
                    </div>
                    <div class="bio-row bio-row-right">
                      <span class="bio-label-sm">Kelas</span>
                      <span class="bio-colon">:</span>
                      <span class="bio-val">${escapeHtml(student.className || '-')}</span>
                    </div>
                  </div>
                  <div class="bio-row">
                    <span class="bio-label">Ruang / Meja</span>
                    <span class="bio-colon">:</span>
                    <span class="bio-val">${escapeHtml(roomSeatText)}</span>
                  </div>
                </div>

                <div class="cred-grid">
                  <div class="cred-box cred-user">
                    <span class="cred-lbl cred-lbl-user">USERNAME:</span>
                    <span class="cred-val">${escapeHtml(student.username || student.nisn || '-')}</span>
                  </div>
                  <div class="cred-box cred-pass">
                    <span class="cred-lbl cred-lbl-pass">PASSWORD:</span>
                    <span class="cred-val">${escapeHtml(student.password || '-')}</span>
                  </div>
                </div>

                <div class="bottom-row">
                  <div class="photo-box">${photoHtml}</div>
                  <div class="sign-block">
                    <div class="sign-date">${escapeHtml(common.printCity || 'Malang')}, ${escapeHtml(dateParts.longDate)}</div>
                    <div class="sign-role">${escapeHtml(common.signerTitle || 'Kepala Sekolah')}</div>
                    ${
                      buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sign-stamp-img')
                        ? `<div class="sign-space has-stamp">${buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sign-stamp-img')}</div>`
                        : '<div class="sign-space"></div>'
                    }
                    <div class="sign-name">${escapeHtml(common.signerName || '_______________________')}</div>
                    ${
                      common.signerNip.trim()
                        ? `<div class="sign-nip">NIP/NBM. ${escapeHtml(common.signerNip.trim())}</div>`
                        : ''
                    }
                  </div>
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      return `<section class="print-page">${cardsHtml}</section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Kartu Peserta Ujian — ${escapeHtml(common.appName)}</title>
  <style>
    @page {
      size: ${pageRule};
      margin: ${pageMargin};
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
    }
    .print-page {
      display: grid;
      grid-template-columns: repeat(2, 94mm);
      justify-content: center;
      column-gap: 4.5mm;
      row-gap: ${rowGapMm};
      width: 100%;
      page-break-after: always;
      break-after: page;
    }
    .print-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .card {
      width: 94mm;
      height: ${cardHeightMm};
      border-radius: 3mm;
      border: 0.85pt dashed #94a3b8;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kop {
      background: ${CARD_KOP_GRADIENT_CSS};
      color: #ffffff;
      padding: 1.4mm 2.6mm;
      display: flex;
      align-items: center;
      gap: 2mm;
      flex-shrink: 0;
    }
    .kop-logo-wrap {
      width: 7.4mm;
      height: 7.4mm;
      border-radius: 1.5mm;
      background: rgba(255, 255, 255, 0.96);
      padding: 0.5mm;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      overflow: hidden;
    }
    .kop-logo-img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
    .kop-text {
      flex: 1;
      min-width: 0;
      line-height: 1.12;
    }
    .kop-school {
      font-size: 5.4pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: rgba(255, 255, 255, 0.96);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .kop-title {
      font-size: 8.4pt;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #ffffff;
      margin-top: 0.25mm;
    }
    .kop-period {
      font-size: 5.4pt;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.95);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 0.2mm;
    }
    .card-body {
      flex: 1;
      min-height: 0;
      padding: 1.2mm 2.6mm 1.4mm 2.6mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 0.9mm;
    }
    .bio-rows {
      display: flex;
      flex-direction: column;
      gap: 0.3mm;
      font-size: 6.5pt;
      line-height: 1.18;
    }
    .bio-row {
      display: grid;
      grid-template-columns: 16.5mm 1.8mm 1fr;
      align-items: baseline;
    }
    .bio-row-split {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 1.5mm;
    }
    .bio-row-right {
      grid-template-columns: 8.5mm 1.6mm 1fr;
    }
    .bio-label, .bio-label-sm {
      color: #64748b;
      font-weight: 600;
    }
    .bio-colon {
      color: #94a3b8;
    }
    .bio-val {
      font-weight: 700;
      color: #1e293b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .bio-name {
      font-weight: 800;
      color: #0f172a;
    }
    .bio-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .bio-accent {
      color: #be185d;
      font-weight: 800;
    }
    .cred-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.6mm;
    }
    .cred-box {
      border-radius: 1.3mm;
      padding: 0.6mm 1.4mm;
      display: flex;
      align-items: baseline;
      gap: 1mm;
      min-width: 0;
    }
    .cred-user {
      background: #f0f9ff;
      border: 0.6pt solid #bae6fd;
    }
    .cred-pass {
      background: #fdf2f8;
      border: 0.6pt solid #fbcfe8;
    }
    .cred-lbl {
      font-size: 5pt;
      font-weight: 800;
      letter-spacing: 0.03em;
      flex-shrink: 0;
    }
    .cred-lbl-user { color: #0369a1; }
    .cred-lbl-pass { color: #be185d; }
    .cred-val {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 6.5pt;
      font-weight: 800;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .bottom-row {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 2.4mm;
      padding-top: 0.8mm;
      border-top: 0.5pt dashed #cbd5e1;
    }
    .photo-box {
      width: ${photoWidthMm};
      height: ${photoHeightMm};
      border-radius: 1.5mm;
      border: 0.65pt solid #cbd5e1;
      overflow: hidden;
      background: #fdf2f8;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .photo-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
      display: block;
    }
    .photo-fallback {
      width: 100%;
      height: 100%;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #fce7f3, #e0f2fe);
      font-size: 11pt;
      font-weight: 800;
      color: #be185d;
    }
    .sign-block {
      position: relative;
      margin-left: auto;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      text-align: right;
      font-size: 5.8pt;
      line-height: 1.18;
      color: #1e293b;
      padding-left: 2mm;
      max-width: calc(100% - ${photoWidthMm} - 2.4mm);
    }
    .sign-date {
      position: relative;
      z-index: 2;
      color: #475569;
    }
    .sign-role {
      position: relative;
      z-index: 2;
      font-weight: 700;
      color: #0f172a;
    }
    .sign-space {
      position: relative;
      width: 100%;
      height: ${common.paperSize === 'A4' ? '8.2mm' : '7mm'};
      overflow: visible;
    }
    .sign-space.has-stamp {
      height: ${common.paperSize === 'A4' ? '7.5mm' : '6.4mm'};
      overflow: visible;
    }
    .sign-stamp-img {
      position: absolute;
      right: 0;
      top: 68%;
      transform: translateY(-50%);
      height: ${common.paperSize === 'A4' ? '13.5mm' : '11.5mm'};
      max-width: 56mm;
      width: auto;
      object-fit: contain;
      object-position: right center;
      display: block;
      mix-blend-mode: multiply;
      pointer-events: none;
      z-index: 1;
    }
    .sign-name {
      position: relative;
      z-index: 2;
      font-weight: 800;
      color: #0f172a;
      text-decoration: underline;
      text-underline-offset: 1.5pt;
    }
    .sign-nip {
      position: relative;
      z-index: 2;
      font-size: 5.2pt;
      color: #475569;
      margin-top: 0.2mm;
    }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;
}

/* ============================================================================
 * 2. DAFTAR HADIR PESERTA PRINT HTML
 * ========================================================================== */

export function buildAttendancePrintHtml(
  items: SeatAssignedStudent[],
  common: AdminPrintCommonConfig,
  attendance: AttendancePrintConfig
): string {
  const pageRule = getPaperRule(common.paperSize);
  const dateParts = parseIndonesianDateParts(common.printDateIso);

  const rowsHtml =
    items.length > 0
      ? items
          .map((item, idx) => {
            const num = idx + 1;
            const isOdd = num % 2 === 1;
            return `
              <tr>
                <td class="c-center">${num}</td>
                <td class="c-center c-mono">${escapeHtml(item.participantNumber)}</td>
                <td class="c-name">${escapeHtml(item.student.name)}</td>
                <td class="c-center">${escapeHtml(item.student.className || '-')}</td>
                <td class="c-sign">${isOdd ? `${num}. .........................` : ''}</td>
                <td class="c-sign">${!isOdd ? `${num}. .........................` : ''}</td>
              </tr>
            `;
          })
          .join('')
      : `<tr><td colspan="6" class="c-empty">Belum ada peserta pada ruang / kelas terpilih.</td></tr>`;

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Daftar Hadir Peserta Ujian — ${escapeHtml(common.roomName)}</title>
  <style>
    @page {
      size: ${pageRule};
      margin: 12mm 14mm 14mm 14mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: "Times New Roman", Times, Georgia, serif;
      font-size: 10.5pt;
    }
    ${OFFICIAL_KOP_CSS}
    .doc-title-block {
      text-align: center;
      margin: 2.5mm 0 4mm 0;
    }
    .doc-title {
      font-size: 12.5pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      text-decoration: underline;
      text-underline-offset: 2.5pt;
    }
    .doc-subtitle {
      font-size: 10pt;
      font-weight: 700;
      margin-top: 1mm;
    }
    .meta-grid {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 4mm;
      font-size: 10pt;
    }
    .meta-grid td {
      padding: 0.8mm 1.5mm;
      vertical-align: top;
    }
    .meta-lbl { width: 26mm; font-weight: 700; }
    .meta-col { width: 3mm; }
    .meta-val { width: 60mm; }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.8pt;
    }
    .data-table thead {
      display: table-header-group;
    }
    .data-table th, .data-table td {
      border: 0.8pt solid #0f172a;
      padding: 1.7mm 2mm;
    }
    .data-table th {
      background: #f1f5f9;
      font-weight: 700;
      text-align: center;
    }
    .data-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .c-center { text-align: center; }
    .c-mono {
      font-family: "Courier New", Courier, monospace;
      font-weight: 700;
      font-size: 9.2pt;
    }
    .c-name { text-align: left; }
    .c-sign {
      width: 24mm;
      font-size: 8.8pt;
      color: #475569;
      vertical-align: bottom;
      height: 7.4mm;
    }
    .c-empty {
      text-align: center;
      padding: 8mm;
      font-style: italic;
      color: #64748b;
    }
    .footer-area {
      margin-top: 6mm;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10mm;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .rekap-box {
      border: 0.8pt solid #0f172a;
      padding: 2.5mm 3.5mm;
      font-size: 9.5pt;
      min-width: 68mm;
    }
    .rekap-box table {
      width: 100%;
      border-collapse: collapse;
    }
    .rekap-box td {
      padding: 0.7mm 0.5mm;
    }
    .sign-area {
      text-align: center;
      min-width: 66mm;
      font-size: 10pt;
      line-height: 1.35;
    }
    .sign-gap {
      height: 17mm;
    }
    .sign-name {
      position: relative;
      z-index: 2;
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 2pt;
    }
    .mengetahui-area {
      position: relative;
      margin-top: 7mm;
      text-align: center;
      font-size: 10pt;
      line-height: 1.32;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sign-stamp-space {
      position: relative;
      height: 16mm;
      overflow: visible;
    }
    .sign-stamp-space.has-stamp {
      height: 13mm;
      overflow: visible;
    }
    .sign-stamp-img {
      position: absolute;
      left: 50%;
      top: 68%;
      transform: translate(-50%, -50%);
      height: 24mm;
      max-width: 72mm;
      width: auto;
      object-fit: contain;
      object-position: center center;
      display: block;
      mix-blend-mode: multiply;
      pointer-events: none;
      z-index: 1;
    }
  </style>
</head>
<body>
  ${buildOfficialKopHtml(common.schoolLogoUrl)}

  <div class="doc-title-block">
    <div class="doc-title">DAFTAR HADIR PESERTA UJIAN</div>
    <div class="doc-subtitle">${escapeHtml([common.examTitle.trim(), common.academicYearLabel.trim()].filter(Boolean).join(' · '))}</div>
  </div>

  <table class="meta-grid">
    <tr>
      <td class="meta-lbl">Ruang Ujian</td>
      <td class="meta-col">:</td>
      <td class="meta-val">${escapeHtml(common.roomName || 'Ruang 01')}</td>
      <td class="meta-lbl">Mata Pelajaran</td>
      <td class="meta-col">:</td>
      <td>${escapeHtml(attendance.subjectName || '........................................')}</td>
    </tr>
    <tr>
      <td class="meta-lbl">Hari / Tanggal</td>
      <td class="meta-col">:</td>
      <td class="meta-val">${escapeHtml(attendance.dayDateLabel || dateParts.fullDayDate)}</td>
      <td class="meta-lbl">Sesi / Pukul</td>
      <td class="meta-col">:</td>
      <td>${escapeHtml(attendance.sessionTime || 'Sesi 1 / 07.30 – 09.00 WIB')}</td>
    </tr>
    <tr>
      <td class="meta-lbl">Kelas / Rombel</td>
      <td class="meta-col">:</td>
      <td class="meta-val">${escapeHtml(common.classFilterLabel)}</td>
      <td class="meta-lbl">Jumlah Peserta</td>
      <td class="meta-col">:</td>
      <td>${items.length} siswa</td>
    </tr>
  </table>

  <table class="data-table">
    <thead>
      <tr>
        <th style="width: 10mm;">No</th>
        <th style="width: 26mm;">No. Peserta</th>
        <th>Nama Peserta</th>
        <th style="width: 24mm;">Kelas</th>
        <th colspan="2" style="width: 48mm;">Tanda Tangan</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer-area">
    <div class="rekap-box">
      <div style="font-weight:700; margin-bottom:1.2mm; border-bottom:0.6pt solid #0f172a; padding-bottom:0.8mm;">Rekapitulasi Kehadiran</div>
      <table>
        <tr><td>Jumlah Peserta Seharusnya</td><td>:</td><td style="text-align:right; font-weight:700;">${items.length} orang</td></tr>
        <tr><td>Jumlah Peserta Hadir</td><td>:</td><td style="text-align:right;">.......... orang</td></tr>
        <tr><td>Jumlah Peserta Tidak Hadir</td><td>:</td><td style="text-align:right;">.......... orang</td></tr>
      </table>
    </div>

    <div class="sign-area">
      <div>${escapeHtml(common.printCity || 'Malang')}, ${escapeHtml(dateParts.longDate)}</div>
      <div style="font-weight:700;">Pengawas Ruang</div>
      <div class="sign-gap"></div>
      <div class="sign-name">${escapeHtml(attendance.proctorName.trim() || '( ......................................... )')}</div>
      ${
        attendance.proctorNip.trim()
          ? `<div style="font-size:9pt;">NIP/NBM. ${escapeHtml(attendance.proctorNip.trim())}</div>`
          : `<div style="font-size:9pt;">NIP/NBM. ...................................</div>`
      }
    </div>
  </div>

  ${
    common.signerName.trim()
      ? `<div class="mengetahui-area">
           <div style="position:relative;z-index:2;">Mengetahui,</div>
           <div style="position:relative;z-index:2;font-weight:700;">${escapeHtml(common.signerTitle || 'Kepala Sekolah')}</div>
           ${
             buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sign-stamp-img')
               ? `<div class="sign-stamp-space has-stamp">${buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sign-stamp-img')}</div>`
               : '<div class="sign-stamp-space"></div>'
           }
           <div class="sign-name">${escapeHtml(common.signerName.trim())}</div>
           ${
             common.signerNip.trim()
               ? `<div style="position:relative;z-index:2;font-size:9pt;">NIP/NBM. ${escapeHtml(common.signerNip.trim())}</div>`
               : ''
           }
         </div>`
      : ''
  }
</body>
</html>`;
}

/* ============================================================================
 * 3. BERITA ACARA PENYELENGGARAAN UJIAN PRINT HTML
 * ========================================================================== */

export function buildMinutesPrintHtml(
  common: AdminPrintCommonConfig,
  minutes: MinutesPrintConfig
): string {
  const pageRule = getPaperRule(common.paperSize);
  const dateParts = parseIndonesianDateParts(common.printDateIso);
  const notesLines = minutes.incidentNotes.trim();

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Berita Acara ${escapeHtml(common.examTitle)} — ${escapeHtml(common.roomName)}</title>
  <style>
    @page {
      size: ${pageRule};
      margin: 13mm 16mm 15mm 16mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: "Times New Roman", Times, Georgia, serif;
      font-size: 11pt;
      line-height: 1.5;
    }
    ${OFFICIAL_KOP_CSS}
    .doc-title-block {
      text-align: center;
      margin: 3mm 0 5mm 0;
    }
    .doc-title {
      font-size: 13pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      text-decoration: underline;
      text-underline-offset: 2.5pt;
    }
    .doc-subtitle {
      font-size: 10.5pt;
      font-weight: 700;
      margin-top: 1mm;
    }
    .para {
      text-align: justify;
      margin: 0 0 4mm 0;
    }
    .form-table {
      width: 100%;
      border-collapse: collapse;
      margin: 2mm 0 4.5mm 0;
    }
    .form-table td {
      padding: 1.3mm 1mm;
      vertical-align: top;
    }
    .f-num { width: 7mm; }
    .f-lbl { width: 64mm; }
    .f-col { width: 4mm; }
    .f-val {
      border-bottom: 0.6pt dotted #475569;
      font-weight: 700;
    }
    .notes-box {
      border: 0.8pt solid #0f172a;
      min-height: 30mm;
      padding: 2.5mm 3.5mm;
      margin: 2mm 0 5mm 0;
      white-space: pre-wrap;
      line-height: 1.55;
    }
    .notes-empty-lines {
      display: flex;
      flex-direction: column;
      gap: 6.5mm;
      padding-top: 3.5mm;
    }
    .notes-empty-line {
      border-bottom: 0.6pt dotted #64748b;
      height: 1px;
    }
    .date-line {
      text-align: right;
      margin: 6mm 8mm 3mm 0;
    }
    .sig-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14mm;
      margin-top: 2mm;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sig-role {
      position: relative;
      z-index: 2;
      font-weight: 700;
    }
    .sig-space {
      position: relative;
      height: 16mm;
      overflow: visible;
    }
    .sig-img {
      position: absolute;
      left: 50%;
      top: 65%;
      transform: translate(-50%, -50%);
      height: 21mm;
      max-width: 56mm;
      width: auto;
      object-fit: contain;
      display: block;
      mix-blend-mode: multiply;
      pointer-events: none;
      z-index: 1;
    }
    .sig-stamp-space {
      position: relative;
      height: 16mm;
      overflow: visible;
    }
    .sig-stamp-space.has-stamp {
      height: 13mm;
      overflow: visible;
    }
    .sig-stamp-img {
      position: absolute;
      left: 50%;
      top: 68%;
      transform: translate(-50%, -50%);
      height: 24mm;
      max-width: 72mm;
      width: auto;
      object-fit: contain;
      object-position: center center;
      display: block;
      mix-blend-mode: multiply;
      pointer-events: none;
      z-index: 1;
    }
    .sig-name {
      position: relative;
      z-index: 2;
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 2pt;
    }
    .sig-nip {
      position: relative;
      z-index: 2;
      font-size: 9.5pt;
      margin-top: 0.5mm;
    }
    .mengetahui {
      position: relative;
      margin-top: 8mm;
      text-align: center;
      line-height: 1.32;
      break-inside: avoid;
      page-break-inside: avoid;
    }
  </style>
</head>
<body>
  ${buildOfficialKopHtml(common.schoolLogoUrl)}

  <div class="doc-title-block">
    <div class="doc-title">BERITA ACARA PENYELENGGARAAN UJIAN</div>
    <div class="doc-subtitle">${escapeHtml([common.examTitle.trim(), common.academicYearLabel.trim()].filter(Boolean).join(' · '))}</div>
  </div>

  <p class="para">
    Pada hari ini <strong>${escapeHtml(minutes.dayName || dateParts.dayName)}</strong> tanggal
    <strong>${escapeHtml(minutes.dateNumber || dateParts.dayNum)}</strong> bulan
    <strong>${escapeHtml(minutes.monthName || dateParts.monthName)}</strong> tahun
    <strong>${escapeHtml(minutes.yearNumber || dateParts.yearNum)}</strong>, telah diselenggarakan
    <strong>${escapeHtml(common.examTitle)}</strong>${
      common.academicYearLabel.trim()
        ? ` <strong>${escapeHtml(common.academicYearLabel.trim())}</strong>`
        : ''
    } di <strong>${escapeHtml(common.schoolName)}</strong>
    mulai pukul <strong>${escapeHtml(minutes.startTime || '07.30')}</strong> sampai dengan pukul
    <strong>${escapeHtml(minutes.endTime || '09.00')}</strong> WIB, dengan rincian sebagai berikut:
  </p>

  <table class="form-table">
    <tr>
      <td class="f-num">1.</td>
      <td class="f-lbl">Mata Pelajaran</td>
      <td class="f-col">:</td>
      <td class="f-val">${escapeHtml(minutes.subjectName || '............................................................')}</td>
    </tr>
    <tr>
      <td class="f-num">2.</td>
      <td class="f-lbl">Ruang Ujian / Kelas</td>
      <td class="f-col">:</td>
      <td class="f-val">${escapeHtml(
        minutes.roomLabel?.trim() ||
          `${common.roomName || 'Ruang 01'}${common.classFilterLabel ? ` (${common.classFilterLabel})` : ''}`
      )}</td>
    </tr>
    <tr>
      <td class="f-num">3.</td>
      <td class="f-lbl">Jumlah Peserta Seharusnya</td>
      <td class="f-col">:</td>
      <td class="f-val">${escapeHtml(minutes.expectedCount)} orang</td>
    </tr>
    <tr>
      <td class="f-num">4.</td>
      <td class="f-lbl">Jumlah Peserta Hadir</td>
      <td class="f-col">:</td>
      <td class="f-val">${escapeHtml(minutes.presentCount)} orang</td>
    </tr>
    <tr>
      <td class="f-num">5.</td>
      <td class="f-lbl">Jumlah Peserta Tidak Hadir</td>
      <td class="f-col">:</td>
      <td class="f-val">${escapeHtml(minutes.absentCount)} orang</td>
    </tr>
    <tr>
      <td class="f-num">6.</td>
      <td class="f-lbl">Nomor / Nama Peserta Tidak Hadir</td>
      <td class="f-col">:</td>
      <td class="f-val">${escapeHtml(minutes.absentNumbersText.trim() || '-')}</td>
    </tr>
  </table>

  <div style="font-weight:700;">7. Catatan Kejadian Selama Pelaksanaan Ujian:</div>
  <div class="notes-box">
    ${
      notesLines
        ? escapeHtml(notesLines)
        : `<div class="notes-empty-lines">
             <div class="notes-empty-line"></div>
             <div class="notes-empty-line"></div>
             <div class="notes-empty-line"></div>
           </div>`
    }
  </div>

  <p class="para">
    Demikian berita acara penyelenggaraan ujian ini dibuat dengan sebenar-benarnya untuk dapat dipergunakan sebagaimana mestinya.
  </p>

  <div class="date-line">
    ${escapeHtml(common.printCity || 'Malang')}, ${escapeHtml(minutes.longDateLabel?.trim() || dateParts.longDate)}
  </div>

  <div class="sig-grid">
    <div>
      <div class="sig-role">Pengawas Ruang I</div>
      <div class="sig-space">
        ${
          minutes.proctor1Signature && minutes.proctor1Signature.startsWith('data:image/')
            ? `<img class="sig-img" src="${escapeHtml(minutes.proctor1Signature)}" alt="Tanda Tangan Pengawas Ruang I" />`
            : ''
        }
      </div>
      <div class="sig-name">${escapeHtml(minutes.proctor1Name.trim() || '( ......................................... )')}</div>
      <div class="sig-nip">NIP/NBM. ${escapeHtml(minutes.proctor1Nip.trim() || '...................................')}</div>
    </div>
    <div>
      <div class="sig-role">Pengawas Ruang II</div>
      <div class="sig-space">
        ${
          minutes.proctor2Signature && minutes.proctor2Signature.startsWith('data:image/')
            ? `<img class="sig-img" src="${escapeHtml(minutes.proctor2Signature)}" alt="Tanda Tangan Pengawas Ruang II" />`
            : ''
        }
      </div>
      <div class="sig-name">${escapeHtml(minutes.proctor2Name.trim() || '( ......................................... )')}</div>
      <div class="sig-nip">NIP/NBM. ${escapeHtml(minutes.proctor2Nip.trim() || '...................................')}</div>
    </div>
  </div>

  ${
    common.signerName.trim()
      ? `<div class="mengetahui">
           <div style="position:relative;z-index:2;">Mengetahui,</div>
           <div class="sig-role">${escapeHtml(common.signerTitle || 'Kepala Sekolah')}</div>
           ${
             buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sig-stamp-img')
               ? `<div class="sig-stamp-space has-stamp">${buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sig-stamp-img')}</div>`
               : '<div class="sig-stamp-space"></div>'
           }
           <div class="sig-name">${escapeHtml(common.signerName.trim())}</div>
           ${
             common.signerNip.trim()
               ? `<div class="sig-nip">NIP/NBM. ${escapeHtml(common.signerNip.trim())}</div>`
               : ''
           }
         </div>`
      : ''
  }
</body>
</html>`;
}

/* ============================================================================
 * 4. DENAH RUANG UJIAN PRINT HTML (With Student Profile Photos!)
 * ========================================================================== */

export function buildSeatingPlanPrintHtml(
  items: SeatAssignedStudent[],
  common: AdminPrintCommonConfig,
  seating: SeatingPlanPrintConfig
): string {
  const pageRule = getPaperRule(common.paperSize);
  const dateParts = parseIndonesianDateParts(common.printDateIso);
  const cols = Math.max(2, Math.min(6, Math.round(seating.columns || 4)));
  const gridRows = buildSeatingGridRows(items, cols, seating.snakeOrder);

  // Compact photo sizing when 5-6 columns so everything stays crisp on A4/F4
  const photoPx = cols >= 5 ? '11.5mm' : '14.5mm';
  const namePt = cols >= 5 ? '7pt' : '7.8pt';
  const subPt = cols >= 5 ? '6pt' : '6.6pt';

  const cellsHtml = gridRows
    .flat()
    .map((cell) => {
      if (!cell) {
        return `<div class="desk-empty">Meja Kosong</div>`;
      }
      const photoHtml = cell.photoUrl
        ? `<img src="${escapeHtml(cell.photoUrl)}" alt="${escapeHtml(cell.student.name)}" class="desk-photo-img" onerror="this.style.display='none';if(this.nextElementSibling){this.nextElementSibling.style.display='flex';}" />
           <div class="desk-photo-fallback" style="display:none;">${escapeHtml(cell.initials)}</div>`
        : `<div class="desk-photo-fallback" style="display:flex;">${escapeHtml(cell.initials)}</div>`;

      return `
        <div class="desk-card">
          <div class="desk-head">
            <span class="desk-seat">Meja ${String(cell.seatNumber).padStart(2, '0')}</span>
            <span class="desk-no">${escapeHtml(cell.participantNumber)}</span>
          </div>
          <div class="desk-body">
            <div class="desk-photo">${photoHtml}</div>
            <div class="desk-info">
              <div class="desk-name">${escapeHtml(cell.student.name)}</div>
              <div class="desk-class">${escapeHtml(cell.student.className || '-')}</div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Denah Tempat Duduk Peserta Ujian — ${escapeHtml(common.roomName)}</title>
  <style>
    @page {
      size: ${pageRule};
      margin: 10mm 11mm 12mm 11mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    }
    ${OFFICIAL_KOP_CSS}
    .doc-title-block {
      text-align: center;
      margin: 2mm 0 3.5mm 0;
      font-family: "Times New Roman", Times, Georgia, serif;
    }
    .doc-title {
      font-size: 12pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      text-decoration: underline;
      text-underline-offset: 2pt;
    }
    .doc-subtitle {
      font-size: 9.5pt;
      font-weight: 700;
      margin-top: 0.8mm;
      color: #334155;
    }
    .front-stage {
      display: grid;
      grid-template-columns: 1fr 2fr 1fr;
      align-items: center;
      gap: 3mm;
      margin-bottom: 4mm;
    }
    .door-tag {
      border: 0.8pt dashed #94a3b8;
      border-radius: 1.8mm;
      padding: 2mm 2.5mm;
      text-align: center;
      font-size: 7.5pt;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .whiteboard-box {
      border: 1.5pt solid #0f172a;
      background: #f8fafc;
      border-radius: 2mm;
      padding: 2.5mm 4mm;
      text-align: center;
      font-size: 9pt;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #0f172a;
    }
    .proctor-desk {
      border: 1.2pt solid #db2777;
      background: #fdf2f8;
      border-radius: 2mm;
      padding: 2mm 2.5mm;
      text-align: center;
    }
    .proctor-title {
      font-size: 7.8pt;
      font-weight: 800;
      text-transform: uppercase;
      color: #9d174d;
    }
    .proctor-sub {
      font-size: 6.5pt;
      color: #64748b;
      margin-top: 0.4mm;
    }
    .desk-grid {
      display: grid;
      grid-template-columns: repeat(${cols}, minmax(0, 1fr));
      gap: 2.6mm;
      width: 100%;
    }
    .desk-card {
      border: 0.8pt solid #94a3b8;
      border-radius: 2mm;
      overflow: hidden;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
      display: flex;
      flex-direction: column;
    }
    .desk-head {
      background: linear-gradient(135deg, #fce7f3 0%, #e0f2fe 100%);
      border-bottom: 0.6pt solid #cbd5e1;
      padding: 1mm 1.8mm;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1mm;
    }
    .desk-seat {
      font-size: 6.4pt;
      font-weight: 800;
      text-transform: uppercase;
      color: #9d174d;
    }
    .desk-no {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 6.4pt;
      font-weight: 800;
      color: #0369a1;
    }
    .desk-body {
      padding: 1.8mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 1.2mm;
    }
    .desk-photo {
      width: ${photoPx};
      height: ${photoPx};
      border-radius: 1.8mm;
      border: 0.6pt solid #cbd5e1;
      overflow: hidden;
      background: #fdf2f8;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .desk-photo-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
      display: block;
    }
    .desk-photo-fallback {
      width: 100%;
      height: 100%;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #fce7f3, #e0f2fe);
      font-size: 9pt;
      font-weight: 800;
      color: #be185d;
    }
    .desk-info {
      width: 100%;
      min-width: 0;
    }
    .desk-name {
      font-size: ${namePt};
      font-weight: 800;
      color: #0f172a;
      line-height: 1.18;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .desk-class {
      font-size: ${subPt};
      font-weight: 600;
      color: #475569;
      margin-top: 0.4mm;
    }
    .desk-empty {
      border: 0.7pt dashed #cbd5e1;
      border-radius: 2mm;
      background: #f8fafc;
      color: #94a3b8;
      font-size: 7pt;
      font-style: italic;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 24mm;
    }
    .footer-sign {
      margin-top: 6mm;
      display: flex;
      justify-content: flex-end;
      break-inside: avoid;
      page-break-inside: avoid;
      font-family: "Times New Roman", Times, Georgia, serif;
    }
    .sign-box {
      position: relative;
      text-align: center;
      min-width: 64mm;
      font-size: 9.5pt;
      line-height: 1.3;
    }
    .sign-gap {
      position: relative;
      height: 15mm;
      overflow: visible;
    }
    .sign-gap.has-stamp {
      height: 13mm;
      overflow: visible;
    }
    .sign-stamp-img {
      position: absolute;
      left: 50%;
      top: 68%;
      transform: translate(-50%, -50%);
      height: 23mm;
      max-width: 68mm;
      width: auto;
      object-fit: contain;
      object-position: center center;
      display: block;
      mix-blend-mode: multiply;
      pointer-events: none;
      z-index: 1;
    }
    .sign-name {
      position: relative;
      z-index: 2;
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 2pt;
    }
  </style>
</head>
<body>
  ${buildOfficialKopHtml(common.schoolLogoUrl)}

  <div class="doc-title-block">
    <div class="doc-title">DENAH TEMPAT DUDUK PESERTA UJIAN</div>
    <div class="doc-subtitle">
      ${escapeHtml(common.roomName || 'Ruang 01')} · ${escapeHtml(common.classFilterLabel)} · ${escapeHtml(common.examTitle)}${common.academicYearLabel.trim() ? ` (${escapeHtml(common.academicYearLabel.trim())})` : ''}
    </div>
  </div>

  <div class="front-stage">
    <div class="proctor-desk">
      <div class="proctor-title">MEJA PENGAWAS</div>
      <div class="proctor-sub">${escapeHtml(seating.proctorLabel || 'Pengawas Ruang')}</div>
    </div>
    <div class="whiteboard-box">PAPAN TULIS (DEPAN)</div>
    <div class="door-tag">PINTU MASUK</div>
  </div>

  <div class="desk-grid">
    ${cellsHtml || '<div class="desk-empty" style="grid-column:1/-1;">Belum ada peserta pada ruang / kelas terpilih.</div>'}
  </div>

  <div class="footer-sign">
    <div class="sign-box">
      <div style="position:relative;z-index:2;">${escapeHtml(common.printCity || 'Malang')}, ${escapeHtml(dateParts.longDate)}</div>
      <div style="position:relative;z-index:2;font-weight:700;">${escapeHtml(common.signerTitle || 'Kepala Sekolah')}</div>
      ${
        buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sign-stamp-img')
          ? `<div class="sign-gap has-stamp">${buildSignerSignatureImgHtml(common.signerSignatureUrl, 'sign-stamp-img')}</div>`
          : '<div class="sign-gap"></div>'
      }
      <div class="sign-name">${escapeHtml(common.signerName || '_______________________')}</div>
      ${
        common.signerNip.trim()
          ? `<div style="position:relative;z-index:2;font-size:8.5pt;">NIP/NBM. ${escapeHtml(common.signerNip.trim())}</div>`
          : ''
      }
    </div>
  </div>
</body>
</html>`;
}

/* ============================================================================
 * 5. KARTU MEJA PESERTA UJIAN PRINT HTML (Same Color Palette as Kartu Peserta!)
 * ========================================================================== */

export function buildDeskCardsPrintHtml(
  items: SeatAssignedStudent[],
  common: AdminPrintCommonConfig
): string {
  // 2 cols x 5 rows = 10 cards/page (A4) | 2 cols x 6 rows = 12 cards/page (F4)
  const cardsPerPage = common.paperSize === 'A4' ? 10 : 12;
  const pageRule = getPaperRule(common.paperSize);
  const pageMargin = common.paperSize === 'A4' ? '7mm 7mm' : '5mm 7mm';
  const cardHeightMm = common.paperSize === 'A4' ? '52mm' : '50mm';
  const rowGapMm = common.paperSize === 'A4' ? '4mm' : '3mm';
  const photoWidthMm = common.paperSize === 'A4' ? '18.5mm' : '17.5mm';
  const photoHeightMm = common.paperSize === 'A4' ? '24.5mm' : '23mm';

  const pages = chunkArray(items, cardsPerPage);
  const logoSrc = common.schoolLogoUrl.trim() || DEFAULT_SCHOOL_LOGO_URL;
  const logoHtml = `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(common.appName)}" class="kop-logo-img" onerror="this.style.display='none';" />`;

  const pagesHtml = pages
    .map((pageItems) => {
      const cardsHtml = pageItems
        .map((item) => {
          const { student, seatNumber, participantNumber, roomName, photoUrl, initials } = item;
          const photoHtml = photoUrl
            ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(student.name)}" class="photo-img" onerror="this.style.display='none';if(this.nextElementSibling){this.nextElementSibling.style.display='flex';}" />
               <div class="photo-fallback" style="display:none;">${escapeHtml(initials)}</div>`
            : `<div class="photo-fallback" style="display:flex;">${escapeHtml(initials)}</div>`;

          const displayRoom = (roomName || common.roomName || 'Ruang 01').toUpperCase();
          const seatCode = String(seatNumber).padStart(2, '0');
          const examHeaderSubtitle = [common.examTitle.trim(), common.academicYearLabel.trim()]
            .filter(Boolean)
            .join(' · ');
          const studentUsername = student.username?.trim() || student.nisn?.trim() || '-';
          const studentPassword = student.password?.trim() || '-';

          return `
            <div class="card">
              <div class="kop">
                <div class="kop-logo-wrap">${logoHtml}</div>
                <div class="kop-text">
                  <div class="kop-school">${escapeHtml(common.schoolName)}</div>
                  <div class="kop-title">KARTU MEJA PESERTA UJIAN</div>
                  ${
                    examHeaderSubtitle
                      ? `<div class="kop-period">${escapeHtml(examHeaderSubtitle)}</div>`
                      : ''
                  }
                </div>
              </div>

              <div class="card-body">
                <div class="card-main-row">
                  <div class="left-col">
                    <div class="photo-box">${photoHtml}</div>
                  </div>

                  <div class="right-col">
                    <div class="badge-grid">
                      <div class="badge-seat">
                        <span class="badge-lbl badge-lbl-seat">NOMOR MEJA</span>
                        <span class="badge-val-seat">MEJA ${escapeHtml(seatCode)}</span>
                      </div>
                      <div class="badge-room">
                        <span class="badge-lbl badge-lbl-room">RUANG UJIAN</span>
                        <span class="badge-val-room">${escapeHtml(displayRoom)}</span>
                      </div>
                    </div>

                    <div class="bio-rows">
                      <div class="bio-row">
                        <span class="bio-label">No. Peserta</span>
                        <span class="bio-colon">:</span>
                        <span class="bio-val bio-mono bio-accent">${escapeHtml(participantNumber)}</span>
                      </div>
                      <div class="bio-row">
                        <span class="bio-label">Nama Siswa</span>
                        <span class="bio-colon">:</span>
                        <span class="bio-val bio-name">${escapeHtml(student.name)}</span>
                      </div>
                      <div class="bio-row">
                        <span class="bio-label">NISN</span>
                        <span class="bio-colon">:</span>
                        <span class="bio-val bio-mono">${escapeHtml(student.nisn || '-')}</span>
                      </div>
                      <div class="bio-row">
                        <span class="bio-label">Kelas</span>
                        <span class="bio-colon">:</span>
                        <span class="bio-val">${escapeHtml(student.className || '-')}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="cred-grid">
                  <div class="cred-box cred-user">
                    <span class="cred-lbl cred-lbl-user">USERNAME:</span>
                    <span class="cred-val">${escapeHtml(studentUsername)}</span>
                  </div>
                  <div class="cred-box cred-pass">
                    <span class="cred-lbl cred-lbl-pass">PASSWORD:</span>
                    <span class="cred-val">${escapeHtml(studentPassword)}</span>
                  </div>
                </div>
              </div>

              <div class="card-footer">
                <span>TEMPELKAN KARTU INI DI SUDUT MEJA PESERTA UJIAN</span>
                <span class="footer-code">${escapeHtml(displayRoom)} · MEJA ${escapeHtml(seatCode)}</span>
              </div>
            </div>
          `;
        })
        .join('');

      return `<section class="print-page">${cardsHtml}</section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Kartu Meja Peserta Ujian — ${escapeHtml(common.roomName)}</title>
  <style>
    @page {
      size: ${pageRule};
      margin: ${pageMargin};
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
    }
    .print-page {
      display: grid;
      grid-template-columns: repeat(2, 94mm);
      justify-content: center;
      column-gap: 4.5mm;
      row-gap: ${rowGapMm};
      width: 100%;
      page-break-after: always;
      break-after: page;
    }
    .print-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .card {
      width: 94mm;
      height: ${cardHeightMm};
      border-radius: 3mm;
      border: 0.85pt dashed #94a3b8;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kop {
      background: ${CARD_KOP_GRADIENT_CSS};
      color: #ffffff;
      padding: 1.4mm 2.8mm;
      display: flex;
      align-items: center;
      gap: 2.1mm;
      flex-shrink: 0;
    }
    .kop-logo-wrap {
      width: 7.4mm;
      height: 7.4mm;
      border-radius: 1.5mm;
      background: rgba(255, 255, 255, 0.96);
      padding: 0.55mm;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      overflow: hidden;
    }
    .kop-logo-img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
    .kop-text {
      flex: 1;
      min-width: 0;
      line-height: 1.14;
    }
    .kop-school {
      font-size: 5.3pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: rgba(255, 255, 255, 0.96);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .kop-title {
      font-size: 8.1pt;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #ffffff;
      margin-top: 0.2mm;
    }
    .kop-period {
      font-size: 5.3pt;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.95);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 0.15mm;
    }
    .card-body {
      flex: 1;
      min-height: 0;
      padding: 1.5mm 2.8mm 1.3mm 2.8mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 1.2mm;
    }
    .card-main-row {
      display: flex;
      align-items: center;
      gap: 2.6mm;
      min-height: 0;
    }
    .left-col {
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .photo-box {
      width: ${photoWidthMm};
      height: ${photoHeightMm};
      border-radius: 1.6mm;
      border: 0.75pt solid #cbd5e1;
      overflow: hidden;
      background: #fdf2f8;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .photo-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
      display: block;
    }
    .photo-fallback {
      width: 100%;
      height: 100%;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #fce7f3, #e0f2fe);
      font-size: 12pt;
      font-weight: 800;
      color: #be185d;
    }
    .right-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 1.1mm;
    }
    .badge-grid {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 1.4mm;
    }
    .badge-seat {
      border-radius: 1.5mm;
      background: #fdf2f8;
      border: 0.75pt solid #f472b6;
      padding: 0.75mm 1.6mm;
      display: flex;
      flex-direction: column;
    }
    .badge-room {
      border-radius: 1.5mm;
      background: #f0f9ff;
      border: 0.75pt solid #7dd3fc;
      padding: 0.75mm 1.6mm;
      display: flex;
      flex-direction: column;
    }
    .badge-lbl {
      font-size: 4.5pt;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      line-height: 1;
    }
    .badge-lbl-seat { color: #be185d; }
    .badge-lbl-room { color: #0369a1; }
    .badge-val-seat {
      font-size: 9.6pt;
      font-weight: 900;
      color: #9d174d;
      letter-spacing: 0.02em;
      line-height: 1.1;
      margin-top: 0.3mm;
      white-space: nowrap;
    }
    .badge-val-room {
      font-size: 8pt;
      font-weight: 900;
      color: #075985;
      letter-spacing: 0.02em;
      line-height: 1.15;
      margin-top: 0.35mm;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .bio-rows {
      display: flex;
      flex-direction: column;
      gap: 0.42mm;
      font-size: 6.7pt;
      line-height: 1.2;
    }
    .bio-row {
      display: grid;
      grid-template-columns: 15.5mm 1.6mm 1fr;
      align-items: baseline;
    }
    .bio-label {
      color: #64748b;
      font-weight: 600;
    }
    .bio-colon {
      color: #94a3b8;
    }
    .bio-val {
      font-weight: 700;
      color: #1e293b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .bio-name {
      font-size: 7.1pt;
      font-weight: 800;
      color: #0f172a;
    }
    .bio-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .bio-accent {
      font-size: 7.1pt;
      color: #be185d;
      font-weight: 900;
    }
    .cred-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.6mm;
      flex-shrink: 0;
    }
    .cred-box {
      border-radius: 1.3mm;
      padding: 0.7mm 1.6mm;
      display: flex;
      align-items: baseline;
      gap: 1mm;
      min-width: 0;
    }
    .cred-user {
      background: #f0f9ff;
      border: 0.6pt solid #bae6fd;
    }
    .cred-pass {
      background: #fdf2f8;
      border: 0.6pt solid #fbcfe8;
    }
    .cred-lbl {
      font-size: 4.9pt;
      font-weight: 800;
      letter-spacing: 0.03em;
      flex-shrink: 0;
    }
    .cred-lbl-user { color: #0369a1; }
    .cred-lbl-pass { color: #be185d; }
    .cred-val {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 6.7pt;
      font-weight: 800;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .card-footer {
      padding: 0.85mm 2.8mm;
      border-top: 0.5pt dashed #cbd5e1;
      background: #f8fafc;
      font-size: 4.8pt;
      font-weight: 700;
      color: #64748b;
      letter-spacing: 0.03em;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .footer-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 800;
      color: #334155;
    }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;
}

/* ============================================================================
 * RELIABLE ANTI-IFRAME-BLOCK PRINT ENGINE (Popup Window + Inline Fallback)
 * ========================================================================== */

export interface PrintDispatchResult {
  mode: 'popup' | 'inline-print' | 'blocked';
  message?: string;
}

function waitForImagesInDocument(doc: Document, timeoutMs = 2500): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();

  const pendingImgs = imgs.filter((img) => !img.complete);
  if (pendingImgs.length === 0) return Promise.resolve();

  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const timer = window.setTimeout(done, timeoutMs);
    let remaining = pendingImgs.length;

    const checkOne = () => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearTimeout(timer);
        done();
      }
    };

    for (const img of pendingImgs) {
      img.addEventListener('load', checkOne, { once: true });
      img.addEventListener('error', checkOne, { once: true });
    }
  });
}

function collectActiveFontAndStylesheetLinks(): string {
  try {
    const links = Array.from(document.querySelectorAll('link[rel="stylesheet"]'));
    return links
      .map((el) => {
        const href = el.getAttribute('href');
        if (!href) return '';
        // Sertakan font Google / stylesheet eksternal agar tipografi identik di jendela cetak
        if (/fonts\.googleapis\.com/i.test(href)) {
          return `<link rel="stylesheet" href="${escapeHtml(href)}" />`;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n  ');
  } catch {
    return '';
  }
}

function enhanceHtmlForPrintPopup(htmlDoc: string): string {
  const extraLinks = collectActiveFontAndStylesheetLinks();
  const popupUiCss = `
    .cbt-popup-toolbar {
      position: sticky;
      top: 0;
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 16px;
      background: linear-gradient(90deg, #0f172a 0%, #1e293b 100%);
      color: #ffffff;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 12px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.25);
    }
    .cbt-popup-toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .cbt-popup-btn {
      border: none;
      border-radius: 8px;
      padding: 7px 14px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .cbt-popup-btn-primary {
      background: linear-gradient(90deg, #ec4899 0%, #3b82f6 100%);
      color: #ffffff;
    }
    .cbt-popup-btn-ghost {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
    }
    @media print {
      .cbt-popup-toolbar {
        display: none !important;
      }
    }
  `;

  const toolbarHtml = `
    <div class="cbt-popup-toolbar" role="region" aria-label="Kontrol Cetak">
      <div><strong>Pratinjau Cetak Siap PDF</strong> · Pastikan opsi "Background graphics" aktif bila mencetak kartu berwarna.</div>
      <div class="cbt-popup-toolbar-actions">
        <button type="button" class="cbt-popup-btn cbt-popup-btn-primary" onclick="window.focus(); window.print();">Cetak / Simpan PDF</button>
        <button type="button" class="cbt-popup-btn cbt-popup-btn-ghost" onclick="window.close();">Tutup</button>
      </div>
    </div>
  `;

  let enhanced = htmlDoc;
  if (enhanced.includes('</head>')) {
    enhanced = enhanced.replace(
      '</head>',
      `${extraLinks ? `${extraLinks}\n` : ''}<style>${popupUiCss}</style>\n</head>`
    );
  }
  if (/<body[^>]*>/i.test(enhanced)) {
    enhanced = enhanced.replace(/<body([^>]*)>/i, `<body$1>\n${toolbarHtml}`);
  }
  return enhanced;
}

const INLINE_PRINT_STYLE_ID = 'cbt-inline-print-style';
const INLINE_PRINT_ROOT_ID = 'cbt-inline-print-root';

function cleanupInlinePrintContainer(): void {
  const existingStyle = document.getElementById(INLINE_PRINT_STYLE_ID);
  if (existingStyle?.parentNode) existingStyle.parentNode.removeChild(existingStyle);
  const existingRoot = document.getElementById(INLINE_PRINT_ROOT_ID);
  if (existingRoot?.parentNode) existingRoot.parentNode.removeChild(existingRoot);
}

function splitAtPageRules(rawCss: string): { atPageCss: string; bodyCss: string } {
  const atPageMatches: string[] = [];
  const bodyCss = rawCss.replace(/@page\s*[^{]*\{[^}]*\}/gi, (match) => {
    atPageMatches.push(match);
    return '';
  });
  return {
    atPageCss: atPageMatches.join('\n'),
    bodyCss,
  };
}

function mountInlinePrintFallback(htmlDoc: string): HTMLElement {
  cleanupInlinePrintContainer();

  const parser = new DOMParser();
  const parsed = parser.parseFromString(htmlDoc, 'text/html');
  const rawStyles = Array.from(parsed.querySelectorAll('style'))
    .map((s) => s.textContent || '')
    .join('\n');
  const { atPageCss, bodyCss } = splitAtPageRules(rawStyles);

  const styleEl = document.createElement('style');
  styleEl.id = INLINE_PRINT_STYLE_ID;
  styleEl.textContent = `
    @media screen {
      #${INLINE_PRINT_ROOT_ID} {
        display: none !important;
      }
    }
    ${atPageCss}
    @media print {
      body > *:not(#${INLINE_PRINT_ROOT_ID}) {
        display: none !important;
      }
      #${INLINE_PRINT_ROOT_ID} {
        display: block !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
      }
      ${bodyCss}
    }
  `;
  document.head.appendChild(styleEl);

  const rootEl = document.createElement('div');
  rootEl.id = INLINE_PRINT_ROOT_ID;
  rootEl.innerHTML = parsed.body ? parsed.body.innerHTML : htmlDoc;
  document.body.appendChild(rootEl);

  return rootEl;
}

export async function printStandaloneHtml(htmlDoc: string): Promise<PrintDispatchResult> {
  // 1. Coba buka jendela cetak baru secara sinkron di dalam event klik pengguna
  let printWindow: Window | null = null;
  try {
    printWindow = window.open('', '_blank', 'width=960,height=1100');
  } catch {
    printWindow = null;
  }

  if (printWindow && !printWindow.closed) {
    try {
      const popupHtml = enhanceHtmlForPrintPopup(htmlDoc);
      printWindow.document.open();
      printWindow.document.write(popupHtml);
      printWindow.document.close();

      let printed = false;
      const triggerPrint = () => {
        if (printed || !printWindow || printWindow.closed) return;
        printed = true;
        try {
          printWindow.focus();
          printWindow.print();
        } catch {
          // Pengguna tetap dapat menekan tombol "Cetak / Simpan PDF" di bar atas jendela cetak
        }
      };

      printWindow.onload = () => {
        void waitForImagesInDocument(printWindow!.document, 2000).finally(triggerPrint);
      };

      await waitForImagesInDocument(printWindow.document, 2500);
      window.setTimeout(triggerPrint, 120);
      return { mode: 'popup' };
    } catch {
      try {
        printWindow.close();
      } catch {
        // Ignore
      }
    }
  }

  // 2. Fallback anti-blokir pop-up / iframe: pasang area cetak bersih ke halaman aktif lalu panggil window.print()
  try {
    const rootEl = mountInlinePrintFallback(htmlDoc);
    const pendingImgs = Array.from(rootEl.querySelectorAll('img')).filter((img) => !img.complete);
    if (pendingImgs.length > 0) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const t = window.setTimeout(done, 1000);
        let rem = pendingImgs.length;
        const onImg = () => {
          rem -= 1;
          if (rem <= 0) {
            window.clearTimeout(t);
            done();
          }
        };
        for (const img of pendingImgs) {
          img.addEventListener('load', onImg, { once: true });
          img.addEventListener('error', onImg, { once: true });
        }
      });
    }

    const onAfterPrint = () => {
      cleanupInlinePrintContainer();
    };
    window.addEventListener('afterprint', onAfterPrint, { once: true });
    window.setTimeout(cleanupInlinePrintContainer, 60_000);

    window.focus();
    window.print();

    return {
      mode: 'inline-print',
      message:
        'Pop-up jendela cetak diblokir browser/iframe. Mode cetak langsung telah dipicu — jika dialog cetak belum terbuka, izinkan pop-up atau tekan Ctrl+P (Cmd+P).',
    };
  } catch {
    cleanupInlinePrintContainer();
    return {
      mode: 'blocked',
      message:
        'Browser memblokir dialog cetak otomatis di dalam pratinjau ini. Silakan izinkan pop-up browser atau buka aplikasi di tab baru lalu tekan Ctrl+P.',
    };
  }
}
