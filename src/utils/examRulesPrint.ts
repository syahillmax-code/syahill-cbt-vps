import { DEFAULT_SCHOOL_LOGO_URL } from '../components/SchoolLogo';
import { escapeHtml, parseIndonesianDateParts } from './examAdminPrint';

export type RulesDocType = 'peserta' | 'pengawas';

export interface ExamRulesConfig {
  assessmentName: string;
  academicYear: string;
  signerTitle: string;
  signerName: string;
  signerNip?: string;
  signerSignatureUrl?: string;
  printCity?: string;
  printDateIso?: string;
  schoolLogoUrl?: string;
}

export const RULES_CONFIG_STORAGE_KEY = 'cbt_exam_rules_print_config_v1';

export const DEFAULT_RULES_ASSESSMENT_NAME = 'Asesmen Sumatif Akhir Semester';
export const DEFAULT_RULES_ACADEMIC_YEAR = 'Tahun Ajaran 2026-2027';

export const RULES_OFFICIAL_KOP_LINES = {
  line1: "PIMPINAN DAERAH 'AISYIYAH KABUPATEN MALANG",
  line2: 'MAJELIS PENDIDIKAN ANAK USIA DINI, DASAR DAN MENENGAH',
  line3: 'SMP AISYIYAH BOARDING SCHOOL MALANG',
  line4:
    'Jl. Argomoyo No. 35, Kelurahan Lawang - Kec. Lawang - Kab. Malang - Jawa Timur - Indonesia',
} as const;

export interface RulesSectionItem {
  title: string;
  items?: string[]; // Inline tokens: **bold** and *italic*
  paragraph?: string;
}

export interface InlineTextSegment {
  type: 'text' | 'bold' | 'italic';
  text: string;
}

export function parseRuleInlineSegments(raw: string): InlineTextSegment[] {
  const segments: InlineTextSegment[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(raw);

  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: raw.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      segments.push({ type: 'bold', text: token.slice(2, -2) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      segments.push({ type: 'italic', text: token.slice(1, -1) });
    }
    lastIndex = match.index + token.length;
    match = pattern.exec(raw);
  }

  if (lastIndex < raw.length) {
    segments.push({ type: 'text', text: raw.slice(lastIndex) });
  }
  return segments;
}

function renderRuleSegmentsToHtml(raw: string): string {
  return parseRuleInlineSegments(raw)
    .map((seg) => {
      const safe = escapeHtml(seg.text);
      if (seg.type === 'bold') return `<strong>${safe}</strong>`;
      if (seg.type === 'italic') return `<em>${safe}</em>`;
      return safe;
    })
    .join('');
}

export const PESERTA_RULES_SECTIONS: RulesSectionItem[] = [
  {
    title: 'Sebelum Memasuki Ruang',
    items: [
      'Peserta hadir di sekolah paling lambat 15 menit sebelum tanda masuk dibunyikan.',
      'Peserta memasuki ruang setelah tanda masuk dan menempati tempat duduk sesuai denah/nomor peserta.',
      'Peserta mengenakan seragam sesuai ketentuan hari pelaksanaan yang diumumkan panitia.',
      'Peserta membawa perangkat ujian (tablet/HP) dalam kondisi baterai terisi penuh (minimal 80%) dan memastikan aplikasi **Syahill CBT** versi terbaru sudah terpasang (alat tulis kertas tidak diperlukan kecuali kertas buram resmi dari pengawas untuk mata pelajaran hitungan).',
      'Peserta meletakkan tas dan barang yang tidak diperlukan di tempat yang ditentukan. Perangkat komunikasi tambahan selain perangkat ujian harus dimatikan dan disimpan sesuai arahan pengawas.',
      'Peserta wajib mengisi dan menandatangani daftar hadir serta menunjukkan kartu peserta apabila diminta.',
    ],
  },
  {
    title: 'Saat Asesmen Berlangsung',
    items: [
      'Peserta membuka aplikasi **Syahill CBT**, memilih jadwal ujian yang sesuai, dan memulai pengerjaan setelah mendapatkan **Token Masuk Ujian** serta instruksi dari pengawas.',
      'Peserta memeriksa kesesuaian identitas akun dan mata pelajaran yang tertera di layar sebelum menekan tombol mulai.',
      'Peserta wajib memberikan izin akses kamera (*Allow Camera*) apabila ujian mengaktifkan fitur **AI Camera Pengawas**, serta menjaga posisi wajah tetap menghadap layar dan tidak tertidur/memejamkan mata selama ujian berlangsung.',
      'Peserta yang membutuhkan penjelasan teknis mengangkat tangan dan menunggu pengawas; pengawas tidak memberikan petunjuk jawaban.',
      'Peserta yang datang terlambat hanya dapat mengikuti asesmen setelah mendapat izin pengawas/panitia dan tidak memperoleh tambahan waktu, kecuali ada keputusan khusus ketua panitia atau penambahan waktu resmi dari pengawas.',
      'Peserta hanya boleh meninggalkan ruang dengan izin dan pengawasan pengawas. Peserta yang meninggalkan ruang setelah asesmen dimulai dan tidak kembali sampai waktu berakhir dianggap telah mengakhiri keikutsertaannya.',
      'Aplikasi **Syahill CBT** mengunci layar dalam mode penuh (*Full-Screen Lock*). Peserta dilarang keluar dari aplikasi, membuka *split-screen* / jendela mengambang (*floating window*), berpindah tab, atau menekan tombol navigasi keluar tanpa izin.',
      'Peserta dilarang bekerja sama, bertukar informasi, memberi atau menerima bantuan, memotret/merekam layar soal, maupun melihat layar perangkat peserta lain.',
      'Jika terjadi kendala perangkat, jaringan, atau layar terkunci (*locked*), peserta segera melapor dengan mengangkat tangan dan tidak melakukan *restart* atau keluar paksa tanpa instruksi serta **PIN Pengawas**.',
    ],
  },
  {
    title: 'Setelah Waktu Berakhir',
    items: [
      'Peserta berhenti mengerjakan secara otomatis saat hitung mundur waktu di aplikasi **Syahill CBT** berakhir, atau menekan tombol **Selesai / Kumpulkan** setelah seluruh soal dipastikan terjawab.',
      'Peserta wajib memastikan status pengiriman di layar menunjukkan **Jawaban Tersimpan / Terkirim ke Cloud** sebelum menutup halaman ujian.',
      'Peserta keluar dari aplikasi **Syahill CBT** hanya setelah pengawas menyatakan prosedur penutupan selesai dan memasukkan **PIN Keluar APK**.',
      'Peserta meninggalkan ruang ujian dengan tertib dan tenang.',
    ],
  },
  {
    title: 'Larangan',
    items: [
      'Menanyakan jawaban kepada siapa pun atau memberi isyarat yang berkaitan dengan jawaban.',
      'Bekerja sama atau berkomunikasi dengan peserta lain selama asesmen.',
      'Membuka jendela mengambang (*floating app*), *split-screen*, mesin pencari, catatan digital, atau sumber lain di luar aplikasi **Syahill CBT**.',
      'Menggantikan atau meminta orang lain menggantikan dirinya.',
      'Mengambil foto (*screenshot*), menyalin, menyebarkan, atau merekam soal dan pembahasan.',
      'Merusak perangkat ujian, mengganggu ketenangan, atau tidak mematuhi instruksi pengawas.',
    ],
  },
  {
    title: 'Konsekuensi Pelanggaran',
    paragraph:
      'Setiap percobaan keluar aplikasi, perpindahan fokus layar, atau pelanggaran yang terdeteksi sistem Proctoring AI tercatat otomatis di panel pengawas. Pengawas memberikan teguran dan mencatat kejadian. Untuk dugaan kecurangan serius atau penguncian layar berulang, pengawas berhak menghentikan aktivitas peserta, mengamankan bukti log pelanggaran, dan melapor kepada ketua panitia. Penetapan tindak lanjut dilakukan oleh ketua panitia bersama kepala sekolah sesuai tingkat pelanggaran dan prinsip keadilan; setiap keputusan dicatat dalam berita acara.',
  },
];

export const PENGAWAS_RULES_SECTIONS: RulesSectionItem[] = [
  {
    title: 'SOP Pengawas Sebelum Asesmen',
    items: [
      'Pengawas hadir di ruang panitia paling lambat 20 menit sebelum asesmen dimulai dan mengisi daftar hadir petugas.',
      'Pengawas menerima jadwal, daftar peserta, berita acara, serta akun pengawas/token ujian dan kode keamanan (**Token Masuk**, **PIN Pengawas Buka Kunci**, dan **PIN Keluar APK**).',
      'Pengawas memasuki ruang 5 menit sebelum asesmen dimulai.',
      'Pengawas memeriksa kesesuaian kartu peserta dengan daftar/denah, kesiapan perangkat tablet/HP peserta (aplikasi **Syahill CBT** terbuka, koneksi Wi-Fi stabil, mode *Do Not Disturb* aktif), penempatan tas, dan kondisi ruang.',
      'Pengawas memastikan peserta mengisi daftar hadir dan memilih akun/identitas yang benar pada aplikasi.',
      'Pengawas membacakan tata tertib, petunjuk teknis penggunaan aplikasi (termasuk peringatan larangan *floating window* dan fungsi kamera pengawas), serta larangan tanpa membahas isi atau jawaban soal.',
      'Pengawas memastikan halaman ujian dapat diakses peserta, membagikan **Token Masuk Ujian**, dan memberikan instruksi mulai tepat pada waktunya.',
    ],
  },
  {
    title: 'SOP Pengawas Selama Asesmen',
    items: [
      'Menjaga ketertiban, ketenangan, dan suasana kondusif di ruang ujian.',
      'Melakukan pengawasan aktif baik secara langsung di ruangan maupun melalui panel **Proctoring AI** di perangkat pengawas (memantau status *online* siswa, peringatan pelanggaran pindah tab/layar, serta deteksi wajah/kantuk); dilarang mengobrol, membaca untuk kepentingan pribadi, atau melakukan kegiatan yang mengurangi konsentrasi pengawasan.',
      'Tidak memberi petunjuk, isyarat, bantuan, atau penjelasan yang mengarah pada jawaban.',
      'Melarang pihak yang tidak berkepentingan memasuki ruang ujian.',
      'Memberi peringatan lisan kepada peserta saat waktu tersisa 5 menit.',
      'Menangani kendala teknis peserta (seperti layar terkunci akibat notifikasi sistem atau gangguan jaringan): memverifikasi alasan penguncian layar sebelum memasukkan **PIN Pengawas (Buka Kunci)** pada perangkat peserta, serta memberikan tambahan waktu (**+5** / **+10** / **+15** menit) melalui panel pengawas hanya apabila keterlambatan murni disebabkan kendala teknis server/jaringan dan mencatatnya dalam berita acara.',
      'Melaporkan dugaan pelanggaran berat kepada ketua panitia dan mencatat detail log pelanggarannya dalam berita acara.',
    ],
  },
  {
    title: 'SOP Pengawas Setelah Asesmen',
    items: [
      'Memastikan seluruh peserta menghentikan pengerjaan pada waktu yang ditetapkan.',
      'Memeriksa panel monitoring pengawas untuk memastikan status seluruh peserta hadir telah berubah menjadi **Selesai / Terkirim** dan jawaban tersinkronisasi ke *cloud*.',
      'Memberikan instruksi kepada peserta untuk keluar dari aplikasi **Syahill CBT** menggunakan **PIN Keluar APK** secara tertib.',
      'Melengkapi berita acara, daftar hadir, catatan kejadian khusus (termasuk daftar peserta yang diberi buka kunci atau ujian ulang), dan dokumentasi pelaksanaan.',
      'Menyerahkan berkas berita acara dan daftar hadir kepada panitia di tempat yang ditentukan serta meminta konfirmasi penerimaan.',
    ],
  },
];

export function readStoredRulesConfig(): Partial<ExamRulesConfig> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(RULES_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      assessmentName:
        typeof parsed.assessmentName === 'string' && parsed.assessmentName.trim()
          ? parsed.assessmentName
          : undefined,
      academicYear:
        typeof parsed.academicYear === 'string' && parsed.academicYear.trim()
          ? parsed.academicYear
          : undefined,
      signerTitle:
        typeof parsed.signerTitle === 'string' && parsed.signerTitle.trim()
          ? parsed.signerTitle
          : undefined,
      signerName: typeof parsed.signerName === 'string' ? parsed.signerName : undefined,
      signerNip: typeof parsed.signerNip === 'string' ? parsed.signerNip : undefined,
    };
  } catch {
    return {};
  }
}

export function saveStoredRulesConfig(cfg: Partial<ExamRulesConfig>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(RULES_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildExamRulesPrintHtml(docType: RulesDocType, config: ExamRulesConfig): string {
  const isPengawas = docType === 'pengawas';
  const docTitle = isPengawas ? 'Tata Tertib Pengawas' : 'Tata Tertib Peserta';
  const assessmentName = config.assessmentName.trim() || DEFAULT_RULES_ASSESSMENT_NAME;
  const academicYear = config.academicYear.trim();
  const signerTitle = config.signerTitle.trim() || 'Kepala Sekolah';
  const signerName = config.signerName.trim() || '............................................';
  const signerNip = (config.signerNip || '').trim();
  const printCity = (config.printCity || 'Malang').trim() || 'Malang';
  const dateParts = parseIndonesianDateParts(config.printDateIso || '');
  const logoUrl = (config.schoolLogoUrl || '').trim() || DEFAULT_SCHOOL_LOGO_URL;
  const sections = isPengawas ? PENGAWAS_RULES_SECTIONS : PESERTA_RULES_SECTIONS;

  const sectionsHtml = sections
    .map((section) => {
      const bodyHtml = section.items
        ? `<ol class="rules-list">${section.items
            .map((item) => `<li>${renderRuleSegmentsToHtml(item)}</li>`)
            .join('')}</ol>`
        : `<p class="rules-paragraph">${escapeHtml(section.paragraph || '')}</p>`;
      return `
        <section class="rules-section">
          <h2 class="section-heading">${escapeHtml(section.title)}</h2>
          ${bodyHtml}
        </section>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)} — ${escapeHtml(assessmentName)}</title>
  <style>
    @page {
      size: 210mm 297mm;
      margin: ${isPengawas ? '11mm 13mm 11mm 13mm' : '12mm 14mm 12mm 14mm'};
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
      color: #000000;
      font-family: "Times New Roman", Times, Georgia, serif;
      font-size: ${isPengawas ? '9.6pt' : '10.4pt'};
      line-height: ${isPengawas ? '1.26' : '1.33'};
    }
    .kop-wrapper {
      width: 100%;
      margin-bottom: ${isPengawas ? '3mm' : '4mm'};
    }
    .kop-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 3.5mm;
    }
    .kop-logo-box {
      width: ${isPengawas ? '18mm' : '20mm'};
      height: ${isPengawas ? '18mm' : '20mm'};
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .kop-logo-box img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .kop-text {
      flex: 1;
      text-align: center;
      line-height: 1.24;
      color: #000000;
    }
    .kop-l1 {
      font-size: ${isPengawas ? '10.2pt' : '10.8pt'};
      font-weight: 700;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }
    .kop-l2 {
      font-size: ${isPengawas ? '9.8pt' : '10.4pt'};
      font-weight: 700;
      letter-spacing: 0.015em;
      text-transform: uppercase;
    }
    .kop-l3 {
      font-size: ${isPengawas ? '13.5pt' : '14.5pt'};
      font-weight: 800;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      margin-top: 0.6mm;
    }
    .kop-l4 {
      font-size: ${isPengawas ? '8.4pt' : '8.8pt'};
      font-weight: 400;
      margin-top: 0.8mm;
    }
    .kop-spacer {
      width: ${isPengawas ? '14mm' : '16mm'};
      flex-shrink: 0;
    }
    .kop-double-line {
      margin-top: 2.2mm;
      border-top: 2.4pt solid #000000;
      padding-top: 0.9mm;
      border-bottom: 0.9pt solid #000000;
    }
    .doc-title-block {
      text-align: center;
      margin: ${isPengawas ? '2.5mm 0 3.2mm 0' : '3.5mm 0 4.5mm 0'};
      color: #000000;
    }
    .doc-title-main {
      font-size: ${isPengawas ? '12.2pt' : '13pt'};
      font-weight: 700;
      line-height: 1.25;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    .doc-title-sub {
      font-size: ${isPengawas ? '10.8pt' : '11.5pt'};
      font-weight: 700;
      line-height: 1.25;
    }
    .rules-section {
      margin-bottom: ${isPengawas ? '2.4mm' : '3.2mm'};
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .section-heading {
      font-size: ${isPengawas ? '10pt' : '10.8pt'};
      font-weight: 700;
      margin: 0 0 ${isPengawas ? '0.9mm' : '1.2mm'} 0;
      color: #000000;
      break-after: avoid;
      page-break-after: avoid;
    }
    .rules-list {
      margin: 0;
      padding-left: 5.5mm;
      text-align: justify;
    }
    .rules-list li {
      margin-bottom: ${isPengawas ? '0.65mm' : '0.95mm'};
      padding-left: 0.8mm;
    }
    .rules-paragraph {
      margin: 0;
      text-align: justify;
    }
    .sign-wrapper {
      margin-top: ${isPengawas ? '2mm' : '5mm'};
      display: flex;
      justify-content: flex-end;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sign-block {
      position: relative;
      width: 76mm;
      text-align: left;
      font-size: ${isPengawas ? '9.6pt' : '10.4pt'};
      line-height: 1.28;
    }
    .sign-gap {
      position: relative;
      height: ${isPengawas ? '14mm' : '16mm'};
      overflow: visible;
    }
    .sign-gap.has-stamp {
      height: ${isPengawas ? '11.5mm' : '13.5mm'};
      overflow: visible;
    }
    .sign-stamp-img {
      position: absolute;
      left: 0;
      top: 68%;
      transform: translateY(-50%);
      height: ${isPengawas ? '18.5mm' : '23mm'};
      max-width: 68mm;
      width: auto;
      object-fit: contain;
      object-position: left center;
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
    .sign-nip {
      position: relative;
      z-index: 2;
      font-size: ${isPengawas ? '8.8pt' : '9.4pt'};
    }
  </style>
</head>
<body>
  <header class="kop-wrapper">
    <div class="kop-row">
      <div class="kop-logo-box">
        <img src="${escapeHtml(logoUrl)}" alt="Logo Sekolah" />
      </div>
      <div class="kop-text">
        <div class="kop-l1">${escapeHtml(RULES_OFFICIAL_KOP_LINES.line1)}</div>
        <div class="kop-l2">${escapeHtml(RULES_OFFICIAL_KOP_LINES.line2)}</div>
        <div class="kop-l3">${escapeHtml(RULES_OFFICIAL_KOP_LINES.line3)}</div>
        <div class="kop-l4">${escapeHtml(RULES_OFFICIAL_KOP_LINES.line4)}</div>
      </div>
      <div class="kop-spacer" aria-hidden="true"></div>
    </div>
    <div class="kop-double-line"></div>
  </header>

  <div class="doc-title-block">
    <div class="doc-title-main">${escapeHtml(docTitle)}</div>
    <div class="doc-title-sub">${escapeHtml(assessmentName)}</div>
    ${academicYear ? `<div class="doc-title-sub">${escapeHtml(academicYear)}</div>` : ''}
  </div>

  <main>
    ${sectionsHtml}
  </main>

  <div class="sign-wrapper">
    <div class="sign-block">
      <div style="position:relative;z-index:2;">${escapeHtml(printCity)}, ${escapeHtml(dateParts.longDate)}</div>
      <div style="position:relative;z-index:2;">${escapeHtml(signerTitle)},</div>
      ${
        config.signerSignatureUrl?.trim() &&
        /^(https?:\/\/|data:image\/|\/)/i.test(config.signerSignatureUrl.trim())
          ? `<div class="sign-gap has-stamp"><img class="sign-stamp-img" src="${escapeHtml(config.signerSignatureUrl.trim())}" alt="Tanda Tangan dan Stempel Penandatangan" onerror="this.style.display='none';if(this.parentElement){this.parentElement.classList.remove('has-stamp');}" /></div>`
          : '<div class="sign-gap"></div>'
      }
      <div class="sign-name">${escapeHtml(signerName)}</div>
      ${signerNip ? `<div class="sign-nip">NIP / NBM. ${escapeHtml(signerNip)}</div>` : ''}
    </div>
  </div>
</body>
</html>`;
}
