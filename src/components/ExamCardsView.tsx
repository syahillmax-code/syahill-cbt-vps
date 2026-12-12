import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  FileText,
  IdCard,
  Printer,
  QrCode,
  Scissors,
  Search,
  Users,
} from 'lucide-react';
import type { CbtDatabase, Student } from '../types';
import { SchoolLogo } from './SchoolLogo';

interface ExamCardsViewProps {
  db: CbtDatabase;
}

type PaperSize = 'A4' | 'F4';

const STUDENT_META_OVERRIDES_KEY = 'cbt_student_meta_overrides_v1';
const KOP_GRADIENT_CSS = 'linear-gradient(135deg, #ec4899 0%, #8b5cf6 50%, #3b82f6 100%)';

function chunkArray<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function getStudentInitials(name: string): string {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function escapeHtml(raw: string | number | undefined | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readLocalStudentPhotoOverrides(): Record<string, { photoUrl?: string }> {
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

function resolveStudentPhotoUrl(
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

function getStudentQrSignature(student: Student): string {
  return `${student.id}:${student.username}:${student.password}:${student.nisn}`;
}

async function generateQrForStudent(student: Student, appName: string): Promise<string> {
  const payload = JSON.stringify({
    app: appName || 'Syahill CBT',
    u: student.username || student.nisn,
    p: student.password,
    nisn: student.nisn,
  });
  return QRCode.toDataURL(payload, {
    width: 140,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

function waitForImagesInDocument(doc: Document, timeoutMs = 2500): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();

  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const timer = window.setTimeout(done, timeoutMs);
    let remaining = imgs.length;

    const checkOne = () => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearTimeout(timer);
        done();
      }
    };

    for (const img of imgs) {
      if (img.complete) {
        checkOne();
      } else {
        img.addEventListener('load', checkOne, { once: true });
        img.addEventListener('error', checkOne, { once: true });
      }
    }
  });
}

function buildExamCardsPrintHtml(params: {
  students: Student[];
  paperSize: PaperSize;
  appName: string;
  schoolName: string;
  schoolLogoUrl: string;
  examPeriodLabel: string;
  qrLookup: Record<string, string>;
  localOverrides: Record<string, { photoUrl?: string }>;
}): string {
  const {
    students,
    paperSize,
    appName,
    schoolName,
    schoolLogoUrl,
    examPeriodLabel,
    qrLookup,
    localOverrides,
  } = params;

  const cardsPerPage = paperSize === 'A4' ? 10 : 12;
  const pageRule = paperSize === 'A4' ? 'A4 portrait' : '215mm 330mm';
  const pageMargin = paperSize === 'A4' ? '6mm 8mm' : '2.5mm 8mm';
  const rowGapMm = paperSize === 'A4' ? '3mm' : '0.2mm';
  const pages = chunkArray(students, cardsPerPage);

  const logoHtml = schoolLogoUrl
    ? `<img src="${escapeHtml(schoolLogoUrl)}" alt="${escapeHtml(appName)}" class="kop-logo-img" onerror="this.style.display='none';" />`
    : `<span class="kop-logo-fallback">SC</span>`;

  const pagesHtml = pages
    .map((pageStudents) => {
      const cardsHtml = pageStudents
        .map((student) => {
          const sig = getStudentQrSignature(student);
          const qrUrl = qrLookup[sig] || '';
          const photoUrl = resolveStudentPhotoUrl(student, localOverrides);
          const initials = getStudentInitials(student.name);
          const isSuspended = student.status === 'suspended';

          const photoHtml = photoUrl
            ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(student.name)}" class="photo-img" onerror="this.style.display='none';if(this.nextElementSibling){this.nextElementSibling.style.display='flex';}" />
               <div class="photo-fallback" style="display:none;">${escapeHtml(initials)}</div>`
            : `<div class="photo-fallback" style="display:flex;">${escapeHtml(initials)}</div>`;

          const qrHtml = qrUrl
            ? `<img src="${escapeHtml(qrUrl)}" alt="QR Login" class="qr-img" />`
            : `<div class="qr-empty">QR</div>`;

          return `
            <div class="card">
              <div class="kop">
                <div class="kop-logo-wrap">${logoHtml}</div>
                <div class="kop-text">
                  <div class="kop-school">${escapeHtml(appName)} — ${escapeHtml(schoolName)}</div>
                  <div class="kop-title-row">
                    <span class="kop-title">KARTU PESERTA UJIAN</span>
                    ${
                      examPeriodLabel.trim()
                        ? `<span class="kop-period">${escapeHtml(examPeriodLabel.trim())}</span>`
                        : ''
                    }
                  </div>
                </div>
              </div>

              <div class="card-body">
                <div class="photo-col">
                  <div class="photo-box">${photoHtml}</div>
                  <div class="status-tag ${isSuspended ? 'status-off' : 'status-on'}">
                    ${isSuspended ? 'NONAKTIF' : 'PESERTA'}
                  </div>
                </div>

                <div class="info-col">
                  <div class="bio-rows">
                    <div class="bio-row">
                      <span class="bio-label">Nama</span>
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

                  <div class="cred-grid">
                    <div class="cred-box cred-user">
                      <div class="cred-lbl cred-lbl-user">USERNAME</div>
                      <div class="cred-val">${escapeHtml(student.username || student.nisn || '-')}</div>
                    </div>
                    <div class="cred-box cred-pass">
                      <div class="cred-lbl cred-lbl-pass">PASSWORD</div>
                      <div class="cred-val">${escapeHtml(student.password || '-')}</div>
                    </div>
                  </div>
                </div>

                <div class="qr-col">
                  <div class="qr-box">${qrHtml}</div>
                  <div class="qr-lbl">QR LOGIN</div>
                </div>
              </div>

              <div class="card-footer">
                <strong>Tata Tertib:</strong> Bawa kartu saat ujian, dilarang berpindah tab/aplikasi &amp; jaga kerahasiaan akun login.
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
  <title>Kartu Peserta Ujian — ${escapeHtml(appName)}</title>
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
      grid-template-columns: repeat(2, 85.6mm);
      justify-content: center;
      column-gap: 5mm;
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
      width: 85.6mm;
      height: 54mm;
      border-radius: 3.2mm;
      border: 0.75pt dashed #94a3b8;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kop {
      background: ${KOP_GRADIENT_CSS};
      color: #ffffff;
      padding: 1.7mm 2.4mm;
      display: flex;
      align-items: center;
      gap: 1.8mm;
      flex-shrink: 0;
    }
    .kop-logo-wrap {
      width: 6.8mm;
      height: 6.8mm;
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
    .kop-logo-fallback {
      font-size: 6.5pt;
      font-weight: 800;
      color: #db2777;
    }
    .kop-text {
      flex: 1;
      min-width: 0;
      line-height: 1.15;
    }
    .kop-school {
      font-size: 5.8pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .kop-title-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 1.5mm;
      margin-top: 0.4mm;
    }
    .kop-title {
      font-size: 8pt;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #ffffff;
      white-space: nowrap;
    }
    .kop-period {
      font-size: 5.3pt;
      font-weight: 600;
      color: #ffffff;
      opacity: 0.95;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 34mm;
    }
    .card-body {
      flex: 1;
      min-height: 0;
      padding: 1.6mm 2.4mm 1.2mm 2.4mm;
      display: flex;
      align-items: center;
      gap: 2.1mm;
    }
    .photo-col {
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.8mm;
    }
    .photo-box {
      width: 17.5mm;
      height: 23.3mm;
      border-radius: 1.6mm;
      border: 0.6pt solid #cbd5e1;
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
      font-size: 11pt;
      font-weight: 800;
      color: #be185d;
    }
    .status-tag {
      padding: 0.4mm 1.5mm;
      border-radius: 1mm;
      font-size: 5pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      line-height: 1;
    }
    .status-on {
      background: #dcfce7;
      color: #166534;
    }
    .status-off {
      background: #fee2e2;
      color: #b91c1c;
    }
    .info-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 1.2mm;
    }
    .bio-rows {
      display: flex;
      flex-direction: column;
      gap: 0.5mm;
      font-size: 6.7pt;
      line-height: 1.2;
    }
    .bio-row {
      display: grid;
      grid-template-columns: 9.5mm 1.6mm 1fr;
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
      font-weight: 800;
      color: #0f172a;
    }
    .bio-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .cred-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.3mm;
    }
    .cred-box {
      border-radius: 1.3mm;
      padding: 0.8mm 1.4mm;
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
      letter-spacing: 0.04em;
      line-height: 1;
    }
    .cred-lbl-user { color: #0369a1; }
    .cred-lbl-pass { color: #be185d; }
    .cred-val {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 6.9pt;
      font-weight: 800;
      color: #0f172a;
      margin-top: 0.5mm;
      line-height: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .qr-col {
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.7mm;
    }
    .qr-box {
      width: 16.5mm;
      height: 16.5mm;
      border-radius: 1.5mm;
      border: 0.6pt solid #cbd5e1;
      background: #ffffff;
      padding: 0.6mm;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .qr-img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
    .qr-empty {
      font-size: 7pt;
      color: #94a3b8;
      font-weight: 700;
    }
    .qr-lbl {
      font-size: 5pt;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: #64748b;
      line-height: 1;
    }
    .card-footer {
      padding: 1mm 2.4mm 1.3mm 2.4mm;
      border-top: 0.5pt dashed #cbd5e1;
      font-size: 5.2pt;
      color: #475569;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      background: #f8fafc;
      flex-shrink: 0;
    }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;
}

interface ExamCardPhotoProps {
  photoUrl: string;
  name: string;
}

const ExamCardPhoto: React.FC<ExamCardPhotoProps> = ({ photoUrl, name }) => {
  const [imgBroken, setImgBroken] = useState(false);

  useEffect(() => {
    setImgBroken(false);
  }, [photoUrl]);

  const showPhoto = Boolean(photoUrl) && !imgBroken;

  return (
    <div
      style={{ width: '17.5mm', height: '23.3mm' }}
      className="shrink-0 rounded-[1.6mm] border border-slate-300 bg-gradient-to-br from-pink-50 via-white to-sky-50 overflow-hidden flex items-center justify-center relative"
    >
      {showPhoto ? (
        <img
          src={photoUrl}
          alt={name || 'Foto Siswa'}
          onError={() => setImgBroken(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-pink-100/80 to-sky-100/80">
          <span className="text-[13px] font-extrabold text-[#BE185D] font-display tracking-tight">
            {getStudentInitials(name)}
          </span>
        </div>
      )}
    </div>
  );
};

export const ExamCardsView: React.FC<ExamCardsViewProps> = ({ db }) => {
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [examPeriodLabel, setExamPeriodLabel] = useState<string>(
    () => `TA ${db.settings.academicYear} · Sem. ${db.settings.semester}`
  );
  const [singlePrintStudentId, setSinglePrintStudentId] = useState<string | null>(null);
  const [isPreparingPrint, setIsPreparingPrint] = useState<boolean>(false);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  // Standard ID Card (85.6mm x 54mm): A4 = 2x5 (10 cards/page), F4/Folio = 2x6 (12 cards/page)
  const cardsPerPage = paperSize === 'A4' ? 10 : 12;
  const schoolName = db.settings.schoolName || "SMP 'Aisyiyah Boarding School Malang";
  const appName = db.settings.appName || 'Syahill CBT';
  const schoolLogoUrl = db.settings.schoolLogoUrl || '';

  const localPhotoOverrides = useMemo(
    () => readLocalStudentPhotoOverrides(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db.students]
  );

  // Class list combining db.classes and student class names
  const classOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of db.classes) {
      if (c.name.trim()) set.add(c.name.trim());
    }
    for (const s of db.students) {
      if (s.className?.trim()) set.add(s.className.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [db.classes, db.students]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...db.students]
      .filter((st) => {
        if (classFilter !== 'ALL' && st.className !== classFilter) return false;
        if (!q) return true;
        return (
          st.name.toLowerCase().includes(q) ||
          st.nisn.toLowerCase().includes(q) ||
          (st.username ?? '').toLowerCase().includes(q) ||
          (st.className ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const clsCmp = (a.className ?? '').localeCompare(b.className ?? '', 'id');
        if (clsCmp !== 0) return clsCmp;
        return a.name.localeCompare(b.name, 'id');
      });
  }, [db.students, classFilter, searchQuery]);

  // Pre-generate QR codes for visible students so screen preview is crisp
  useEffect(() => {
    let cancelled = false;
    const pending = filteredStudents.filter((st) => !qrMap[getStudentQrSignature(st)]);
    if (pending.length === 0) return;

    const generateAll = async () => {
      const updates: Record<string, string> = {};
      for (const st of pending) {
        if (cancelled) return;
        const sig = getStudentQrSignature(st);
        try {
          updates[sig] = await generateQrForStudent(st, appName);
        } catch {
          // Ignore single QR error
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setQrMap((prev) => ({ ...prev, ...updates }));
      }
    };

    void generateAll();
    return () => {
      cancelled = true;
    };
  }, [filteredStudents, qrMap, appName]);

  // Reset fallback single-print mode after print dialog finishes
  useEffect(() => {
    const handleAfterPrint = () => {
      setSinglePrintStudentId(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);

  // Ensure every target student has a generated QR data URL before opening print document
  const ensureQrCodesReady = async (targets: Student[]): Promise<Record<string, string>> => {
    const merged: Record<string, string> = { ...qrMap };
    const newlyGenerated: Record<string, string> = {};

    for (const st of targets) {
      const sig = getStudentQrSignature(st);
      if (!merged[sig]) {
        try {
          const dataUrl = await generateQrForStudent(st, appName);
          merged[sig] = dataUrl;
          newlyGenerated[sig] = dataUrl;
        } catch {
          // Ignore single error
        }
      }
    }

    if (Object.keys(newlyGenerated).length > 0) {
      setQrMap((prev) => ({ ...prev, ...newlyGenerated }));
    }
    return merged;
  };

  // Dedicated print pipeline:
  // 1) Try window.open('', '_blank') with full standalone print HTML + wait for images -> focus() & print()
  // 2) If popup blocked, try hidden print iframe with exact standalone HTML -> focus() & print()
  // 3) Final fallback: current-page window.print()
  const triggerPrintStudents = async (targets: Student[], singleId: string | null) => {
    if (targets.length === 0 || isPreparingPrint) return;
    setIsPreparingPrint(true);

    try {
      const fullQrLookup = await ensureQrCodesReady(targets);
      const htmlDoc = buildExamCardsPrintHtml({
        students: targets,
        paperSize,
        appName,
        schoolName,
        schoolLogoUrl,
        examPeriodLabel,
        qrLookup: fullQrLookup,
        localOverrides: localPhotoOverrides,
      });

      // Primary path: dedicated print window via window.open('', '_blank')
      let openedWin: Window | null = null;
      try {
        openedWin = window.open('', '_blank', 'width=980,height=760');
      } catch {
        openedWin = null;
      }

      if (openedWin && !openedWin.closed) {
        try {
          openedWin.document.open();
          openedWin.document.write(htmlDoc);
          openedWin.document.close();

          await waitForImagesInDocument(openedWin.document, 2500);
          window.setTimeout(() => {
            try {
              openedWin?.focus();
              openedWin?.print();
            } catch {
              // Ignore print error
            }
          }, 120);
          return;
        } catch {
          try {
            openedWin.close();
          } catch {
            // Ignore close error
          }
        }
      }

      // Secondary path (when browser blocks popups): hidden print iframe with identical HTML
      let iframePrinted = false;
      try {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        iframe.style.visibility = 'hidden';
        document.body.appendChild(iframe);

        const cleanupIframe = () => {
          window.setTimeout(() => {
            if (iframe.parentNode) {
              iframe.parentNode.removeChild(iframe);
            }
          }, 1200);
        };

        const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
        if (iframeDoc && iframe.contentWindow) {
          iframeDoc.open();
          iframeDoc.write(htmlDoc);
          iframeDoc.close();

          await waitForImagesInDocument(iframeDoc, 2500);
          iframe.contentWindow.onafterprint = cleanupIframe;
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          iframePrinted = true;
          window.setTimeout(cleanupIframe, 60_000);
        } else {
          cleanupIframe();
        }
      } catch {
        iframePrinted = false;
      }

      if (iframePrinted) return;

      // Final fallback: window.print() on current page
      setSinglePrintStudentId(singleId);
      window.setTimeout(() => {
        window.print();
        if (singleId) {
          window.setTimeout(() => {
            setSinglePrintStudentId((prev) => (prev === singleId ? null : prev));
          }, 1500);
        }
      }, 120);
    } finally {
      setIsPreparingPrint(false);
    }
  };

  const handlePrintAll = () => {
    void triggerPrintStudents(filteredStudents, null);
  };

  const handlePrintSingle = (student: Student) => {
    void triggerPrintStudents([student], student.id);
  };

  const studentsForPreviewPages = useMemo(() => {
    if (singlePrintStudentId) {
      const target = filteredStudents.find((s) => s.id === singlePrintStudentId);
      return target ? [target] : filteredStudents;
    }
    return filteredStudents;
  }, [filteredStudents, singlePrintStudentId]);

  const cardPages = useMemo(
    () => chunkArray(studentsForPreviewPages, cardsPerPage),
    [studentsForPreviewPages, cardsPerPage]
  );

  const previewPagesCount = Math.max(1, Math.ceil(filteredStudents.length / cardsPerPage));

  // Fallback @media print CSS on current page (in case popup & iframe are both unavailable)
  const dynamicPrintCss = useMemo(() => {
    const pageRule = paperSize === 'A4' ? 'A4 portrait' : '215mm 330mm';
    const pageMargin = paperSize === 'A4' ? '6mm 8mm' : '2.5mm 8mm';
    const rowGapMm = paperSize === 'A4' ? '3mm' : '0.2mm';
    const colGapMm = '5mm';

    return `
      @page {
        size: ${pageRule};
        margin: ${pageMargin};
      }
      @media print {
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        html, body {
          background: #ffffff !important;
          background-image: none !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        aside,
        header,
        .cbt-falling-backdrop,
        .exam-cards-no-print {
          display: none !important;
        }
        main {
          padding: 0 !important;
          margin: 0 !important;
        }
        .exam-cards-sheet-wrapper {
          background: transparent !important;
          border: none !important;
          box-shadow: none !important;
          padding: 0 !important;
          margin: 0 !important;
        }
        .exam-cards-print-page {
          display: grid !important;
          grid-template-columns: repeat(2, 85.6mm) !important;
          justify-content: center !important;
          column-gap: ${colGapMm} !important;
          row-gap: ${rowGapMm} !important;
          width: 100% !important;
          break-after: page !important;
          page-break-after: always !important;
        }
        .exam-cards-print-page:last-child {
          break-after: auto !important;
          page-break-after: auto !important;
        }
        .exam-card-slot {
          width: 85.6mm !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .exam-card-cut-wrap,
        .exam-card-item {
          width: 85.6mm !important;
          height: 54mm !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
          box-shadow: none !important;
          overflow: hidden !important;
          box-sizing: border-box !important;
        }
      }
    `;
  }, [paperSize]);

  const renderCard = (student: Student, globalIndex: number) => {
    const sig = getStudentQrSignature(student);
    const qrUrl = qrMap[sig];
    const resolvedPhoto = resolveStudentPhotoUrl(student, localPhotoOverrides);

    return (
      <div
        key={student.id}
        className="exam-card-slot flex flex-col items-center gap-1.5"
        style={{ width: '85.6mm' }}
      >
        {/* Clean screen-only single-card action strip placed ABOVE card so it NEVER overlaps the card kop */}
        <div className="exam-cards-no-print w-full flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold text-slate-500 truncate">
            #{globalIndex + 1} · {student.name}
          </span>
          <button
            type="button"
            disabled={isPreparingPrint}
            onClick={() => handlePrintSingle(student)}
            title={`Cetak kartu satuan — ${student.name}`}
            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-[#DB2777] text-white text-[10px] font-bold inline-flex items-center gap-1 shadow-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Printer className="w-3 h-3" />
            <span>Cetak</span>
          </button>
        </div>

        {/* Standard KTP / ID-1 Card (85.6mm x 54mm) with dashed cut guide */}
        <div
          className="exam-card-cut-wrap relative mx-auto"
          style={{ width: '85.6mm', height: '54mm' }}
        >
          <div
            style={{ width: '85.6mm', height: '54mm' }}
            className="exam-card-item relative w-full h-full rounded-[3.2mm] border border-dashed border-slate-400 bg-white text-slate-900 flex flex-col justify-between overflow-hidden shadow-sm box-border"
          >
            {/* 1. Kop / Header Kartu Gradien Pink Kebiruan dengan Teks Putih Kontras Tinggi */}
            <div
              style={{
                background: KOP_GRADIENT_CSS,
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
                padding: '1.7mm 2.4mm',
              }}
              className="relative z-10 flex items-center gap-[1.8mm] text-white shrink-0"
            >
              <div className="w-[6.8mm] h-[6.8mm] rounded-[1.5mm] bg-white/95 p-[0.5mm] flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                <SchoolLogo
                  src={schoolLogoUrl}
                  alt={appName}
                  className="w-full h-full rounded-[1mm]"
                  iconClassName="w-3.5 h-3.5 text-[#DB2777]"
                  paddingClassName="p-0"
                />
              </div>

              <div className="min-w-0 flex-1 leading-tight text-white">
                <div className="text-[5.8pt] font-bold uppercase tracking-wider text-white truncate">
                  {appName} — {schoolName}
                </div>
                <div className="flex items-baseline justify-between gap-1.5 mt-[0.4mm]">
                  <span className="text-[8pt] font-black uppercase tracking-wide text-white whitespace-nowrap">
                    KARTU PESERTA UJIAN
                  </span>
                  {examPeriodLabel.trim() && (
                    <span className="text-[5.3pt] font-semibold text-white/95 truncate max-w-[34mm]">
                      {examPeriodLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* 2. Body Kartu: Pas Foto 3:4 Kiri | Biodata & Akun Tengah | QR Code Kanan */}
            <div
              style={{ padding: '1.6mm 2.4mm 1.2mm 2.4mm' }}
              className="relative z-10 flex items-center gap-[2.1mm] flex-1 min-h-0"
            >
              {/* Pas Foto 3:4 Portrait */}
              <div className="shrink-0 flex flex-col items-center gap-[0.8mm]">
                <ExamCardPhoto photoUrl={resolvedPhoto} name={student.name} />
                <span
                  className={`px-[1.5mm] py-[0.4mm] rounded-[1mm] text-[5pt] font-extrabold uppercase tracking-wider leading-none ${
                    student.status === 'suspended'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {student.status === 'suspended' ? 'NONAKTIF' : 'PESERTA'}
                </span>
              </div>

              {/* Biodata + Kotak Username & Password */}
              <div className="flex-1 min-w-0 flex flex-col justify-center gap-[1.1mm]">
                <div className="space-y-[0.5mm] text-[6.7pt] leading-[1.2]">
                  <div className="grid grid-cols-[9.5mm_1.6mm_1fr] items-baseline">
                    <span className="text-slate-500 font-semibold">Nama</span>
                    <span className="text-slate-400">:</span>
                    <span className="font-extrabold text-slate-900 truncate" title={student.name}>
                      {student.name}
                    </span>
                  </div>
                  <div className="grid grid-cols-[9.5mm_1.6mm_1fr] items-baseline">
                    <span className="text-slate-500 font-semibold">NISN</span>
                    <span className="text-slate-400">:</span>
                    <span className="font-mono font-bold text-slate-800 truncate">
                      {student.nisn || '-'}
                    </span>
                  </div>
                  <div className="grid grid-cols-[9.5mm_1.6mm_1fr] items-baseline">
                    <span className="text-slate-500 font-semibold">Kelas</span>
                    <span className="text-slate-400">:</span>
                    <span className="font-bold text-slate-800 truncate">
                      {student.className || '-'}
                    </span>
                  </div>
                </div>

                {/* Kotak Username & Password */}
                <div className="grid grid-cols-2 gap-[1.3mm]">
                  <div className="rounded-[1.3mm] bg-sky-50 border border-sky-200 px-[1.4mm] py-[0.8mm] min-w-0">
                    <div className="text-[5pt] font-extrabold uppercase tracking-wider text-sky-700 leading-none">
                      Username
                    </div>
                    <div className="font-mono font-extrabold text-[6.9pt] text-slate-900 truncate mt-[0.5mm] leading-none">
                      {student.username || student.nisn}
                    </div>
                  </div>
                  <div className="rounded-[1.3mm] bg-pink-50 border border-pink-200 px-[1.4mm] py-[0.8mm] min-w-0">
                    <div className="text-[5pt] font-extrabold uppercase tracking-wider text-pink-700 leading-none">
                      Password
                    </div>
                    <div className="font-mono font-extrabold text-[6.9pt] text-slate-900 truncate mt-[0.5mm] leading-none">
                      {student.password || '-'}
                    </div>
                  </div>
                </div>
              </div>

              {/* QR Code Login Ringkas di Kanan */}
              <div className="shrink-0 flex flex-col items-center justify-center gap-[0.7mm]">
                <div
                  style={{ width: '16.5mm', height: '16.5mm' }}
                  className="rounded-[1.5mm] border border-slate-300 bg-white p-[0.6mm] flex items-center justify-center"
                >
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt={`QR Login ${student.name}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <QrCode className="w-6 h-6 text-slate-300" />
                  )}
                </div>
                <span className="text-[5pt] font-extrabold uppercase tracking-wider text-slate-500 leading-none">
                  QR Login
                </span>
              </div>
            </div>

            {/* 3. Catatan Tata Tertib Singkat di Bawah */}
            <div
              style={{ padding: '1mm 2.4mm 1.3mm 2.4mm' }}
              className="relative z-10 border-t border-dashed border-slate-300 bg-slate-50 text-[5.2pt] text-slate-600 leading-tight truncate shrink-0"
            >
              <strong className="text-slate-700">Tata Tertib:</strong> Bawa kartu saat ujian,
              dilarang berpindah tab/aplikasi &amp; jaga kerahasiaan akun login.
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Fallback Dynamic Print Styles on Current Page */}
      <style>{dynamicPrintCss}</style>

      {/* Top Controls & Paper Size Picker (Hidden when printing) */}
      <div className="exam-cards-no-print cbt-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 font-display flex items-center gap-2">
              <IdCard className="w-5 h-5 text-[#DB2777]" />
              <span>Kartu Peserta Ujian</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Format proporsional standar KTP / ID Card (85,6 × 54 mm) lengkap dengan kop gradien pink kebiruan, garis potong tipis, foto asli siswa, kredensial, dan QR Code login.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Dropdown Ukuran Kertas A4 / F4 */}
            <select
              aria-label="Pilih Ukuran Kertas Cetak"
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as PaperSize)}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
            >
              <option value="A4">Kertas A4 (210 x 297 mm) · 10 Kartu/Hal (2×5)</option>
              <option value="F4">Kertas F4 / Folio (215 x 330 mm) · 12 Kartu/Hal (2×6)</option>
            </select>

            {/* Tombol Cetak / Simpan PDF */}
            <button
              type="button"
              disabled={filteredStudents.length === 0 || isPreparingPrint}
              onClick={handlePrintAll}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] hover:from-[#DB2777] hover:via-[#7C3AED] hover:to-[#2563EB] text-white text-xs font-bold shadow-md shadow-pink-500/20 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>
                {isPreparingPrint
                  ? 'Menyiapkan Cetak...'
                  : `Cetak / Simpan PDF (${filteredStudents.length})`}
              </span>
            </button>
          </div>
        </div>

        {/* Filter Bar: Kelas, Pencarian, dan Sub-judul Periode Kartu */}
        <div className="pt-3 border-t border-slate-200/80 grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Filter Kelas
            </label>
            <select
              aria-label="Filter Kelas Kartu Ujian"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Kelas ({db.students.length} siswa)</option>
              {classOptions.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Cari Siswa (Nama / NISN)
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ketik nama siswa atau NISN..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
            </div>
          </div>

          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Keterangan Periode / Tahun Ajaran di Kop Kartu
            </label>
            <input
              type="text"
              value={examPeriodLabel}
              onChange={(e) => setExamPeriodLabel(e.target.value)}
              placeholder="Contoh: TA 2026/2027 · Sem. Ganjil"
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
            />
          </div>
        </div>

        {/* Summary Info Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50/90 border border-slate-200/80 rounded-xl px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Users className="w-3.5 h-3.5 text-sky-600" />
              <span>
                Menampilkan <strong>{filteredStudents.length}</strong> kartu peserta
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Scissors className="w-3.5 h-3.5 text-violet-600" />
              <span>
                Ukuran Kartu: <strong>85,6 × 54 mm (ID Card / KTP)</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <FileText className="w-3.5 h-3.5 text-pink-600" />
              <span>
                Layout:{' '}
                <strong>
                  {paperSize === 'A4' ? 'A4 (2 × 5 = 10/hal)' : 'F4 / Folio (2 × 6 = 12/hal)'}
                </strong>{' '}
                · Estimasi <strong>{filteredStudents.length > 0 ? previewPagesCount : 0}</strong>{' '}
                halaman cetak
              </span>
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Tips: Aktifkan <strong>Background graphics</strong> &amp; skala <strong>100%</strong>{' '}
            pada dialog cetak browser.
          </span>
        </div>
      </div>

      {/* Print Preview & Printable Sheets */}
      {filteredStudents.length === 0 ? (
        <div className="exam-cards-no-print cbt-surface rounded-2xl p-12 text-center space-y-2">
          <IdCard className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">Tidak ada siswa yang ditemukan</div>
          <p className="text-xs text-slate-500">
            Ubah filter kelas atau kata kunci pencarian, atau tambahkan siswa terlebih dahulu di menu
            Data Siswa.
          </p>
        </div>
      ) : (
        <div className="space-y-6 print:space-y-0">
          {cardPages.map((pageStudents, pageIdx) => (
            <div
              key={`page-${pageIdx}-${paperSize}`}
              className="exam-cards-sheet-wrapper cbt-surface rounded-2xl p-5 space-y-3 overflow-x-auto"
            >
              <div className="exam-cards-no-print flex items-center justify-between text-xs border-b border-slate-200/80 pb-2">
                <span className="font-bold text-slate-700">
                  Halaman {pageIdx + 1} dari {cardPages.length}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {paperSize === 'A4'
                    ? 'Kertas A4 (210 × 297 mm) · 2 kolom × 5 baris (Maks 10 kartu)'
                    : 'Kertas F4 / Folio (215 × 330 mm) · 2 kolom × 6 baris (Maks 12 kartu)'}{' '}
                  · {pageStudents.length} kartu terisi
                </span>
              </div>

              <div className="exam-cards-print-page grid grid-cols-1 md:grid-cols-2 gap-4 justify-items-center max-w-[186mm] mx-auto">
                {pageStudents.map((student, idxInPage) =>
                  renderCard(student, pageIdx * cardsPerPage + idxInPage)
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
