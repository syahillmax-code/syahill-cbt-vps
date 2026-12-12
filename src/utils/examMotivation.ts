import type { AuthSession, Student, ViolationLogEntry } from '../types';

const STUDENT_META_OVERRIDES_KEY = 'cbt_student_meta_overrides_v1';

export interface ExamViolationBreakdownBadge {
  key: string;
  label: string;
  count: number;
  tone: 'rose' | 'amber';
}

export interface ExamViolationCardSummary {
  totalCount: number;
  isClean: boolean;
  headlineText: string;
  subText: string;
  badges: ExamViolationBreakdownBadge[];
}

export function summarizeExamViolationCard(input: {
  violations?: number;
  tabSwitches?: number;
  violationLogs?: ViolationLogEntry[];
}): ExamViolationCardSummary {
  const logs: ViolationLogEntry[] = Array.isArray(input.violationLogs) ? input.violationLogs : [];
  let tabCount = 0;
  let fullscreenCount = 0;
  let resizeCount = 0;
  let aiAwayCount = 0;
  let aiDrowsyCount = 0;
  const customMap = new Map<string, number>();

  for (const entry of logs) {
    const desc = String(entry.description ?? '').trim();
    if (entry.type === 'fullscreen_exit' || /layar penuh|fullscreen/i.test(desc)) {
      fullscreenCount += 1;
    } else if (
      entry.type === 'window_resize' ||
      /split-screen|floating|mengambang|ukuran jendela/i.test(desc)
    ) {
      resizeCount += 1;
    } else if (
      entry.type === 'ai_drowsy' ||
      /terpejam|tertidur|mengantuk|kantuk/i.test(desc)
    ) {
      aiDrowsyCount += 1;
    } else if (entry.type === 'ai_away' || /wajah|menoleh|tidak menghadap/i.test(desc)) {
      aiAwayCount += 1;
    } else if (entry.type === 'tab_switch' || /pindah tab|fokus layar|aplikasi/i.test(desc)) {
      tabCount += 1;
    } else {
      const cleanDesc = desc || 'Pelanggaran Proctoring';
      customMap.set(cleanDesc, (customMap.get(cleanDesc) ?? 0) + 1);
    }
  }

  const rawTabSwitches = Math.max(0, Number(input.tabSwitches ?? 0));
  const loggedFocusTotal = tabCount + fullscreenCount + resizeCount;
  if (rawTabSwitches > loggedFocusTotal) {
    tabCount += rawTabSwitches - loggedFocusTotal;
  }

  let customSum = 0;
  for (const c of customMap.values()) {
    customSum += c;
  }

  const loggedAllTotal =
    tabCount + fullscreenCount + resizeCount + aiAwayCount + aiDrowsyCount + customSum;
  const rawViolations = Math.max(0, Number(input.violations ?? 0), rawTabSwitches, logs.length);
  if (rawViolations > loggedAllTotal) {
    aiAwayCount += rawViolations - loggedAllTotal;
  }

  const totalCount = Math.max(
    rawViolations,
    tabCount + fullscreenCount + resizeCount + aiAwayCount + aiDrowsyCount + customSum
  );

  if (totalCount === 0) {
    return {
      totalCount: 0,
      isClean: true,
      headlineText: '0x (Aman / Bersih)',
      subText: 'Tidak terdeteksi pelanggaran selama ujian',
      badges: [],
    };
  }

  const badges: ExamViolationBreakdownBadge[] = [];
  if (tabCount > 0) {
    badges.push({
      key: 'tab_switch',
      label: 'Pindah Tab',
      count: tabCount,
      tone: 'amber',
    });
  }
  if (fullscreenCount > 0) {
    badges.push({
      key: 'fullscreen_exit',
      label: 'Keluar Fullscreen',
      count: fullscreenCount,
      tone: 'amber',
    });
  }
  if (resizeCount > 0) {
    badges.push({
      key: 'window_resize',
      label: 'Split-Screen / Fokus',
      count: resizeCount,
      tone: 'amber',
    });
  }
  if (aiAwayCount > 0) {
    badges.push({
      key: 'ai_away',
      label: 'Wajah Menoleh Kiri/Kanan',
      count: aiAwayCount,
      tone: 'rose',
    });
  }
  if (aiDrowsyCount > 0) {
    badges.push({
      key: 'ai_drowsy',
      label: 'Mengantuk / Tertidur',
      count: aiDrowsyCount,
      tone: 'rose',
    });
  }
  for (const [desc, count] of customMap.entries()) {
    badges.push({
      key: `custom_${desc}`,
      label: desc,
      count,
      tone: 'amber',
    });
  }

  return {
    totalCount,
    isClean: false,
    headlineText: `${totalCount}x Pelanggaran`,
    subText: '',
    badges,
  };
}

export interface ExamMotivationFeedback {
  tier: 'very_low' | 'below_kkm' | 'passed' | 'excellent';
  headline: string;
  message: string;
  containerClassName: string;
  headlineClassName: string;
  textClassName: string;
  badgeText: string;
  badgeClassName: string;
}

export function getStudentInitials(name?: string | null): string {
  const cleaned = String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return 'S';
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function resolveStudentProfilePhotoUrl(
  student?: Student | null,
  fallbackAvatar?: string
): string {
  let overridePhoto: string | undefined;
  if (student && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STUDENT_META_OVERRIDES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, { photoUrl?: string }>;
        const cleanNisn = String(student.nisn ?? '').replace(/\D+/g, '');
        overridePhoto =
          parsed[student.id]?.photoUrl ||
          (cleanNisn ? parsed[`nisn:${cleanNisn}`]?.photoUrl : undefined);
      }
    } catch {
      // Ignore storage parse failure
    }
  }

  const record = (student ?? {}) as unknown as Record<string, unknown>;
  const candidates: unknown[] = [
    student?.photoUrl,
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
    fallbackAvatar,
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

export function resolveStudentDisplayMeta(
  session?: AuthSession | null,
  studentOverride?: Student | null
): {
  name: string;
  className: string;
  photoUrl: string;
  initials: string;
} {
  const stu = studentOverride ?? session?.student ?? null;
  const name = (stu?.name || session?.name || 'Peserta Ujian').trim();
  const className = (
    stu?.className ||
    (session?.role === 'student' ? session.subtitle : '') ||
    session?.subtitle ||
    ''
  ).trim();
  const photoUrl = resolveStudentProfilePhotoUrl(stu, session?.avatarUrl);
  const initials = getStudentInitials(name);
  return { name, className, photoUrl, initials };
}

export function getExamMotivationFeedback(
  score: number,
  kkmInput?: number,
  needsManualGrading = false
): ExamMotivationFeedback {
  const numericScore = Number.isFinite(Number(score)) ? Number(score) : 0;
  const effectiveKkm =
    Number.isFinite(Number(kkmInput)) && Number(kkmInput) > 0 ? Number(kkmInput) : 75;

  if (needsManualGrading) {
    return {
      tier: numericScore >= effectiveKkm ? 'passed' : 'below_kkm',
      headline: 'Terima Kasih Sudah Berusaha Maksimal!',
      message:
        'Jawaban ujianmu sudah diterima dengan aman. Beberapa soal esai sedang menunggu penilaian guru — tetap semangat dan terus jaga fokus belajarmu ya! ✨📘',
      containerClassName:
        'bg-gradient-to-br from-sky-50/95 via-white to-indigo-50/80 border-sky-200/90',
      headlineClassName: 'text-sky-900',
      textClassName: 'text-sky-800/90',
      badgeText: 'Menunggu Koreksi Esai',
      badgeClassName: 'bg-sky-100 text-sky-800 border-sky-200',
    };
  }

  if (numericScore >= 90 && numericScore >= effectiveKkm) {
    return {
      tier: 'excellent',
      headline: 'Prestasi Sangat Membanggakan!',
      message:
        'Luar biasa! Nilai yang sangat membanggakan. Kerja keras dan ketelitianmu membuahkan hasil terbaik. Terus pertahankan! 🏆🎉',
      containerClassName:
        'bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/90 border-emerald-200/90',
      headlineClassName: 'text-emerald-900',
      textClassName: 'text-emerald-800/95',
      badgeText: 'Nilai Istimewa',
      badgeClassName: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };
  }

  if (numericScore >= effectiveKkm) {
    return {
      tier: 'passed',
      headline: 'Selamat, Kamu Berhasil Melampaui KKM!',
      message:
        'Selamat! Kamu berhasil melampaui KKM dengan baik. Pertahankan semangat belajarmu dan terus tingkatkan prestasimu! 👏🌟',
      containerClassName:
        'bg-gradient-to-br from-emerald-50/85 via-white to-sky-50/80 border-emerald-200/80',
      headlineClassName: 'text-emerald-900',
      textClassName: 'text-slate-700',
      badgeText: 'Lulus KKM',
      badgeClassName: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };
  }

  if (numericScore >= 50) {
    return {
      tier: 'below_kkm',
      headline: 'Sedikit Lagi Mencapai KKM!',
      message:
        'Usaha yang bagus, sedikit lagi mencapai KKM! Pelajari kembali pembahasan soal di bawah ini agar pemahamanmu semakin kuat. Kamu pasti bisa! 🚀📚',
      containerClassName:
        'bg-gradient-to-br from-amber-50/95 via-white to-orange-50/80 border-amber-200/90',
      headlineClassName: 'text-amber-900',
      textClassName: 'text-amber-900/85',
      badgeText: 'Terus Berlatih',
      badgeClassName: 'bg-amber-100 text-amber-800 border-amber-200',
    };
  }

  return {
    tier: 'very_low',
    headline: 'Tetap Semangat, Ini Baru Langkah Awal!',
    message:
      'Jangan berkecil hati ya! Hasil hari ini bukan akhir dari segalanya, melainkan langkah awal untuk mengetahui materi mana yang perlu dipelajari lagi. Tetap semangat, terus berlatih, dan kamu pasti bisa memperbaikinya di kesempatan berikutnya! 💪✨',
    containerClassName:
      'bg-gradient-to-br from-amber-50/90 via-rose-50/50 to-white border-amber-200/90',
    headlineClassName: 'text-amber-950',
    textClassName: 'text-slate-700',
    badgeText: 'Semangat Belajar',
    badgeClassName: 'bg-amber-100 text-amber-800 border-amber-200',
  };
}
