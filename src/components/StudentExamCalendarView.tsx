import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar as CalendarIcon,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  QrCode,
  Sparkles,
} from 'lucide-react';
import type { Exam, ExamResult } from '../types';

export interface ScheduledExamRowItem {
  exam: Exam;
  categoryLabel: string;
  attemptCount: number;
  maxAttempts: number;
  latestAttempt: ExamResult | null;
  scheduleBadge: 'done' | 'ongoing' | 'upcoming' | 'closed';
  scheduleLabel: string;
  sortOrder: number;
}

interface StudentExamCalendarViewProps {
  studentClassName: string;
  scheduledExamRows: ScheduledExamRowItem[];
  scheduleSummary: {
    total: number;
    ongoing: number;
    upcoming: number;
    done: number;
  };
  startingExamId: string | null;
  formatIndonesianDateTime: (iso?: string) => string;
  onStartExam: (exam: Exam, options?: { autoOpenQr?: boolean }) => void | Promise<void>;
  onOpenReview: (
    exam: Exam,
    result: ExamResult,
    attemptCount: number,
    maxAttempts: number
  ) => void | Promise<void>;
}

interface CalendarMappedItem extends ScheduledExamRowItem {
  dateKey: string;
  isAnytime: boolean;
}

interface CalendarDayCell {
  date: Date;
  dateKey: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
}

const WEEKDAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

const INDONESIAN_MONTHS = [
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
] as const;

const toLocalDateKey = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const parseDateKeyToDate = (dateKey: string): Date => {
  const [y, m, d] = dateKey.split('-').map((part) => Number(part));
  return new Date(y, (m || 1) - 1, d || 1);
};

const formatFullIndonesianDate = (date: Date): string =>
  date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

const formatShortIndonesianDate = (date: Date): string =>
  date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

const formatTimeOnly = (iso?: string): string => {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

const formatTimeRangeLabel = (
  exam: Exam,
  isAnytime: boolean,
  formatIndonesianDateTime: (iso?: string) => string
): string => {
  if (isAnytime) {
    if (exam.endDate) {
      const endDt = new Date(exam.endDate);
      if (!Number.isNaN(endDt.getTime())) {
        return `Tersedia Setiap Saat · Tutup ${formatIndonesianDateTime(exam.endDate)}`;
      }
    }
    return 'Tersedia Setiap Saat';
  }

  const startDt = exam.startDate ? new Date(exam.startDate) : null;
  const endDt = exam.endDate ? new Date(exam.endDate) : null;
  const validStart = startDt && !Number.isNaN(startDt.getTime()) ? startDt : null;
  const validEnd = endDt && !Number.isNaN(endDt.getTime()) ? endDt : null;

  if (validStart && validEnd) {
    if (toLocalDateKey(validStart) === toLocalDateKey(validEnd)) {
      return `${formatTimeOnly(exam.startDate)} – ${formatTimeOnly(exam.endDate)} WIB`;
    }
    return `${formatIndonesianDateTime(exam.startDate)} – ${formatIndonesianDateTime(exam.endDate)}`;
  }

  if (validStart) {
    return `Mulai ${formatTimeOnly(exam.startDate)} WIB`;
  }

  return 'Tersedia Setiap Saat';
};

const getStatusDotClass = (badge: ScheduledExamRowItem['scheduleBadge']): string => {
  switch (badge) {
    case 'ongoing':
      return 'bg-emerald-500';
    case 'upcoming':
      return 'bg-amber-500';
    case 'done':
      return 'bg-sky-500';
    default:
      return 'bg-slate-400';
  }
};

const getChipClass = (badge: ScheduledExamRowItem['scheduleBadge']): string => {
  switch (badge) {
    case 'ongoing':
      return 'bg-emerald-50 border-emerald-200/90 text-emerald-800';
    case 'upcoming':
      return 'bg-amber-50 border-amber-200/90 text-amber-800';
    case 'done':
      return 'bg-sky-50 border-sky-200/90 text-sky-800';
    default:
      return 'bg-slate-100 border-slate-200 text-slate-600';
  }
};

const getStatusBadgeClass = (badge: ScheduledExamRowItem['scheduleBadge']): string => {
  switch (badge) {
    case 'ongoing':
      return 'bg-emerald-50 border-emerald-200 text-emerald-700';
    case 'upcoming':
      return 'bg-amber-50 border-amber-200 text-amber-700';
    case 'done':
      return 'bg-sky-50 border-sky-200 text-sky-700';
    default:
      return 'bg-slate-100 border-slate-200 text-slate-600';
  }
};

export const StudentExamCalendarView: React.FC<StudentExamCalendarViewProps> = ({
  studentClassName,
  scheduledExamRows,
  scheduleSummary,
  startingExamId,
  formatIndonesianDateTime,
  onStartExam,
  onOpenReview,
}) => {
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const todayKey = useMemo(() => toLocalDateKey(today), [today]);

  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [displayedMonth, setDisplayedMonth] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => todayKey);

  // Petakan setiap jadwal ujian ke tanggal kalender (YYYY-MM-DD)
  const { examsByDateKey, mappedItems } = useMemo(() => {
    const map = new Map<string, CalendarMappedItem[]>();
    const items: CalendarMappedItem[] = [];

    for (const row of scheduledExamRows) {
      let resolvedDateKey = todayKey;
      let isAnytime = false;

      if (row.exam.startDate) {
        const parsedStart = new Date(row.exam.startDate);
        if (!Number.isNaN(parsedStart.getTime())) {
          resolvedDateKey = toLocalDateKey(parsedStart);
        } else {
          isAnytime = true;
          resolvedDateKey = todayKey;
        }
      } else {
        isAnytime = true;
        if (row.scheduleBadge === 'ongoing') {
          resolvedDateKey = todayKey;
        } else if (row.latestAttempt?.submittedAt) {
          const parsedSub = new Date(row.latestAttempt.submittedAt);
          resolvedDateKey = !Number.isNaN(parsedSub.getTime())
            ? toLocalDateKey(parsedSub)
            : todayKey;
        } else if (row.exam.createdAt) {
          const parsedCreated = new Date(row.exam.createdAt);
          resolvedDateKey = !Number.isNaN(parsedCreated.getTime())
            ? toLocalDateKey(parsedCreated)
            : todayKey;
        } else {
          resolvedDateKey = todayKey;
        }
      }

      const mapped: CalendarMappedItem = {
        ...row,
        dateKey: resolvedDateKey,
        isAnytime,
      };
      items.push(mapped);
      const list = map.get(resolvedDateKey) ?? [];
      list.push(mapped);
      map.set(resolvedDateKey, list);
    }

    return { examsByDateKey: map, mappedItems: items };
  }, [scheduledExamRows, todayKey]);

  // Susun grid 6 minggu (atau 5 minggu penuh) untuk bulan aktif (Min - Sab)
  const calendarCells = useMemo<CalendarDayCell[]>(() => {
    const year = displayedMonth.getFullYear();
    const month = displayedMonth.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = firstDayOfMonth.getDay(); // 0 = Min .. 6 = Sab
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalNeeded = startWeekday + daysInMonth;
    const totalCells = totalNeeded <= 35 ? 35 : 42;

    const cells: CalendarDayCell[] = [];
    for (let i = 0; i < totalCells; i += 1) {
      const dayOffset = i - startWeekday + 1;
      const cellDate = new Date(year, month, dayOffset);
      const key = toLocalDateKey(cellDate);
      cells.push({
        date: cellDate,
        dateKey: key,
        dayNumber: cellDate.getDate(),
        isCurrentMonth: cellDate.getMonth() === month && cellDate.getFullYear() === year,
        isToday: key === todayKey,
      });
    }
    return cells;
  }, [displayedMonth, todayKey]);

  // Hitung jumlah ujian pada bulan yang sedang ditampilkan
  const displayedMonthExamCount = useMemo(() => {
    const year = displayedMonth.getFullYear();
    const month = displayedMonth.getMonth();
    let count = 0;
    for (const item of mappedItems) {
      const d = parseDateKeyToDate(item.dateKey);
      if (d.getFullYear() === year && d.getMonth() === month) {
        count += 1;
      }
    }
    return count;
  }, [displayedMonth, mappedItems]);

  const selectedDateObj = useMemo(
    () => parseDateKeyToDate(selectedDateKey),
    [selectedDateKey]
  );

  const selectedDateExams = useMemo(
    () => examsByDateKey.get(selectedDateKey) ?? [],
    [examsByDateKey, selectedDateKey]
  );

  // Cari tanggal terdekat yang memiliki ujian (untuk tombol bantu saat tanggal terpilih kosong)
  const nearestExamDateKey = useMemo(() => {
    if (mappedItems.length === 0) return null;
    const activeFirst = mappedItems.find(
      (item) => item.scheduleBadge === 'ongoing' || item.scheduleBadge === 'upcoming'
    );
    if (activeFirst) return activeFirst.dateKey;
    return mappedItems[0].dateKey;
  }, [mappedItems]);

  const displayedMonthLabel = `${INDONESIAN_MONTHS[displayedMonth.getMonth()]} ${displayedMonth.getFullYear()}`;

  const handlePrevMonth = () => {
    setDisplayedMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setDisplayedMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const handleJumpToday = () => {
    setDisplayedMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelectedDateKey(todayKey);
  };

  const handleSelectCell = (cell: CalendarDayCell) => {
    setSelectedDateKey(cell.dateKey);
    if (!cell.isCurrentMonth) {
      setDisplayedMonth(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
    }
  };

  const handleJumpToDateKey = (dateKey: string) => {
    const target = parseDateKeyToDate(dateKey);
    setDisplayedMonth(new Date(target.getFullYear(), target.getMonth(), 1));
    setSelectedDateKey(dateKey);
  };

  return (
    <section aria-label="Jadwal Ujian Kelas" className="space-y-5">
      {/* Header & Switcher Tampilan Kalender / Daftar */}
      <div className="cbt-surface rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-sky-700">
            Jadwal Resmi · Kelas {studentClassName}
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-display">
            Jadwal Ujian Siswa
          </h2>
          <p className="text-xs text-slate-500">
            Klik tanggal pada kalender untuk melihat rincian ujian, jam buka–tutup, serta memulai
            ujian secara langsung.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4">
          {/* Ringkasan Angka */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs tabular-nums">
            <div>
              <div className="text-[11px] text-slate-500">Total</div>
              <div className="text-base font-extrabold text-slate-900">
                {scheduleSummary.total}
              </div>
            </div>
            <div className="pl-3.5 border-l border-slate-200">
              <div className="text-[11px] text-emerald-700">Berlangsung</div>
              <div className="text-base font-extrabold text-emerald-700">
                {scheduleSummary.ongoing}
              </div>
            </div>
            <div className="pl-3.5 border-l border-slate-200">
              <div className="text-[11px] text-amber-700">Akan Datang</div>
              <div className="text-base font-extrabold text-amber-700">
                {scheduleSummary.upcoming}
              </div>
            </div>
            <div className="pl-3.5 border-l border-slate-200">
              <div className="text-[11px] text-sky-700">Selesai</div>
              <div className="text-base font-extrabold text-sky-700">
                {scheduleSummary.done}
              </div>
            </div>
          </div>

          {/* Toggle Switch: Tampilan Kalender / Tampilan Daftar */}
          <div
            role="tablist"
            aria-label="Mode tampilan jadwal ujian"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'calendar'
                  ? 'bg-white text-sky-700 shadow-sm border border-slate-200/70'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Tampilan Kalender</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-white text-sky-700 shadow-sm border border-slate-200/70'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Tampilan Daftar</span>
            </button>
          </div>
        </div>
      </div>

      {/* MODE 1: TAMPILAN KALENDER BULANAN INTERAKTIF */}
      {viewMode === 'calendar' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Kolom Kiri: Grid Kalender 7 Hari (Min - Sab) */}
          <div className="xl:col-span-7 cbt-surface rounded-2xl overflow-hidden">
            {/* Bar Navigasi Bulan & Tahun */}
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-pink-50/50 via-white to-sky-50/60 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Bulan Sebelumnya"
                  className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Bulan Sebelumnya</span>
                </button>
              </div>

              <div className="text-center">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 font-display tracking-tight">
                  {displayedMonthLabel}
                </h3>
                <div className="text-[11px] font-medium text-slate-500 tabular-nums">
                  {displayedMonthExamCount > 0
                    ? `${displayedMonthExamCount} jadwal ujian pada bulan ini`
                    : 'Belum ada jadwal di bulan ini'}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="Bulan Berikutnya"
                  className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="hidden sm:inline">Bulan Berikutnya</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Header Nama Hari (Min - Sab) */}
            <div className="grid grid-cols-7 border-b border-slate-200/80 bg-slate-50/80">
              {WEEKDAY_LABELS.map((day, idx) => (
                <div
                  key={day}
                  className={`py-2.5 text-center text-[11px] font-bold uppercase tracking-wider ${
                    idx === 0 ? 'text-rose-600' : 'text-slate-500'
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Grid Tanggal */}
            <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/70 bg-white">
              {calendarCells.map((cell) => {
                const dayExams = examsByDateKey.get(cell.dateKey) ?? [];
                const isSelected = cell.dateKey === selectedDateKey;
                const isSunday = cell.date.getDay() === 0;
                const visibleChips = dayExams.slice(0, 2);
                const overflowCount = Math.max(0, dayExams.length - 2);

                // Kumpulkan warna status unik (maks 3 titik)
                const uniqueBadges = Array.from(
                  new Set(dayExams.map((item) => item.scheduleBadge))
                ).slice(0, 3);

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleSelectCell(cell)}
                    aria-pressed={isSelected}
                    aria-label={`${formatFullIndonesianDate(cell.date)}${
                      dayExams.length > 0 ? `, ${dayExams.length} jadwal ujian` : ''
                    }`}
                    className={`group relative min-h-[76px] sm:min-h-[96px] p-1.5 sm:p-2 text-left flex flex-col justify-start gap-1 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
                      isSelected
                        ? 'bg-sky-50/90 ring-2 ring-inset ring-sky-500 z-10'
                        : cell.isToday
                          ? 'bg-pink-50/40 hover:bg-pink-50/70'
                          : cell.isCurrentMonth
                            ? 'bg-white hover:bg-slate-50/90'
                            : 'bg-slate-50/60 hover:bg-slate-100/70'
                    }`}
                  >
                    {/* Baris Atas: Angka Tanggal + Titik Status */}
                    <div className="w-full flex items-center justify-between gap-1">
                      <span
                        className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full inline-flex items-center justify-center text-xs font-bold tabular-nums transition-colors ${
                          cell.isToday
                            ? 'bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white shadow-sm'
                            : isSelected
                              ? 'bg-sky-600 text-white'
                              : !cell.isCurrentMonth
                                ? 'text-slate-400 font-medium'
                                : isSunday
                                  ? 'text-rose-600 group-hover:bg-rose-50'
                                  : 'text-slate-800 group-hover:bg-slate-100'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>

                      {uniqueBadges.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 pr-0.5">
                          {uniqueBadges.map((badge) => (
                            <span
                              key={badge}
                              className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full ${getStatusDotClass(
                                badge
                              )}`}
                            />
                          ))}
                        </span>
                      )}
                    </div>

                    {/* Chip Ujian Singkat (Maks 2 + '+N lainnya') */}
                    {dayExams.length > 0 && (
                      <div className="w-full space-y-1 mt-0.5">
                        {visibleChips.map((item) => (
                          <div
                            key={item.exam.id}
                            title={`${item.exam.subject} — ${item.exam.title}`}
                            className={`w-full px-1.5 py-0.5 rounded-md border text-[10px] sm:text-[10.5px] font-semibold leading-tight truncate ${getChipClass(
                              item.scheduleBadge
                            )} ${!cell.isCurrentMonth ? 'opacity-65' : ''}`}
                          >
                            {item.exam.subject || item.exam.title}
                          </div>
                        ))}
                        {overflowCount > 0 && (
                          <div className="px-1 text-[9.5px] sm:text-[10px] font-bold text-sky-700 tabular-nums leading-none">
                            +{overflowCount} lainnya
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Legenda Status di Bawah Kalender */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-200/80 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  <span>Berlangsung</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  <span>Akan Datang</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                  <span>Sudah Dikerjakan</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                  <span>Ditutup</span>
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                Tanggal hari ini ditandai lingkaran warna
              </span>
            </div>
          </div>

          {/* Kolom Kanan: Panel Detail Agenda Tanggal Terpilih */}
          <aside
            aria-label="Detail agenda tanggal terpilih"
            className="xl:col-span-5 cbt-surface rounded-2xl overflow-hidden xl:sticky xl:top-20"
          >
            {/* Header Panel Agenda */}
            <div className="px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-sky-50/70 via-white to-pink-50/50">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
                  <CalendarIcon className="w-3.5 h-3.5" />
                  <span>Detail Agenda</span>
                  {selectedDateKey === todayKey && (
                    <span className="ml-1 px-2 py-0.5 rounded-md bg-pink-100 text-pink-700 text-[10px] font-bold normal-case tracking-normal">
                      Hari Ini
                    </span>
                  )}
                </div>
                <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 tabular-nums whitespace-nowrap">
                  {selectedDateExams.length} Ujian
                </span>
              </div>

              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 font-display mt-1.5 leading-snug">
                Jadwal Ujian — {formatFullIndonesianDate(selectedDateObj)}
              </h3>
            </div>

            {/* Isi Daftar Agenda Tanggal Terpilih */}
            <div className="p-4 sm:p-5">
              {selectedDateExams.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200/80 flex items-center justify-center mx-auto">
                    <CalendarDays className="w-7 h-7 text-slate-400" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-slate-800">
                      Tidak ada jadwal ujian pada tanggal ini
                    </div>
                    <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                      Pilih tanggal lain yang memiliki titik warna pada kalender untuk melihat
                      detail jadwal ujian kelas {studentClassName}.
                    </p>
                  </div>

                  {nearestExamDateKey && nearestExamDateKey !== selectedDateKey && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => handleJumpToDateKey(nearestExamDateKey)}
                        className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          Lihat Jadwal Terdekat (
                          {formatShortIndonesianDate(parseDateKeyToDate(nearestExamDateKey))})
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {selectedDateExams.map((item) => {
                    const {
                      exam,
                      categoryLabel,
                      attemptCount,
                      maxAttempts,
                      latestAttempt,
                      scheduleBadge,
                      scheduleLabel,
                      isAnytime,
                    } = item;

                    const timeRangeText = formatTimeRangeLabel(
                      exam,
                      isAnytime,
                      formatIndonesianDateTime
                    );

                    return (
                      <article
                        key={exam.id}
                        className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 hover:border-sky-300/80 transition-colors"
                      >
                        {/* Baris Atas: Mapel + Kategori + Status */}
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                              <span className="text-sky-700">{exam.subject}</span>
                              <span className="text-slate-300">·</span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10.5px]">
                                {categoryLabel}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-slate-900 font-display mt-1 leading-snug">
                              {exam.title}
                            </h4>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border shrink-0 whitespace-nowrap ${getStatusBadgeClass(
                              scheduleBadge
                            )}`}
                          >
                            {scheduleBadge === 'done' && <CheckCircle2 className="w-3.5 h-3.5" />}
                            {scheduleBadge === 'ongoing' && <Clock className="w-3.5 h-3.5" />}
                            {scheduleBadge === 'upcoming' && (
                              <CalendarClock className="w-3.5 h-3.5" />
                            )}
                            <span>{scheduleLabel}</span>
                          </span>
                        </div>

                        {/* Metadata Waktu & Durasi */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs tabular-nums">
                          <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                            <div className="text-[10.5px] font-medium text-slate-500">
                              Jam Buka – Tutup
                            </div>
                            <div className="font-semibold text-slate-800 mt-0.5 leading-snug">
                              {timeRangeText}
                            </div>
                          </div>
                          <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                            <div className="text-[10.5px] font-medium text-slate-500">
                              Durasi &amp; Ketentuan
                            </div>
                            <div className="font-semibold text-slate-800 mt-0.5 leading-snug">
                              {exam.durationMinutes} menit · {exam.questionIds.length} soal · KKM{' '}
                              {exam.kkm}
                            </div>
                          </div>
                        </div>

                        {/* Ringkasan Nilai Jika Sudah Pernah Mengerjakan */}
                        {latestAttempt && attemptCount > 0 && (
                          <div className="rounded-xl bg-sky-50/70 border border-sky-200/70 px-3 py-2 flex items-center justify-between gap-2 text-xs tabular-nums">
                            <span className="text-slate-600 font-medium">
                              Percobaan {attemptCount}/{maxAttempts}
                            </span>
                            <span className="font-bold text-slate-900">
                              Nilai:{' '}
                              <span
                                className={
                                  latestAttempt.score >= exam.kkm
                                    ? 'text-emerald-700'
                                    : 'text-rose-600'
                                }
                              >
                                {latestAttempt.score}
                              </span>{' '}
                              <span className="text-[11px] font-semibold text-slate-500">
                                ({latestAttempt.score >= exam.kkm ? 'Lulus' : 'Remedial'})
                              </span>
                            </span>
                          </div>
                        )}

                        {/* Tombol Aksi */}
                        <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                          {scheduleBadge === 'ongoing' ? (
                            <>
                              <button
                                type="button"
                                disabled={
                                  exam.questionIds.length === 0 || startingExamId === exam.id
                                }
                                onClick={() => void onStartExam(exam)}
                                className="flex-1 min-w-[130px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-all"
                              >
                                <span>
                                  {startingExamId === exam.id ? 'Memuat...' : 'Mulai Ujian'}
                                </span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                              {exam.useToken && (
                                <button
                                  type="button"
                                  disabled={
                                    exam.questionIds.length === 0 || startingExamId === exam.id
                                  }
                                  onClick={() => void onStartExam(exam, { autoOpenQr: true })}
                                  className="px-3 py-2 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  <span>Scan QR Token</span>
                                </button>
                              )}
                            </>
                          ) : scheduleBadge === 'done' && latestAttempt ? (
                            <button
                              type="button"
                              onClick={() =>
                                void onOpenReview(exam, latestAttempt, attemptCount, maxAttempts)
                              }
                              className="w-full px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>Lihat Pembahasan</span>
                            </button>
                          ) : (
                            <div className="w-full text-[11.5px] font-medium text-slate-500 flex items-center justify-between">
                              <span>
                                {scheduleBadge === 'upcoming'
                                  ? 'Ujian belum dibuka'
                                  : 'Sesi ujian telah ditutup'}
                              </span>
                              {scheduleBadge === 'upcoming' && exam.startDate && (
                                <span className="font-semibold text-amber-700 tabular-nums">
                                  {formatTimeOnly(exam.startDate)} WIB
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      ) : (
        /* MODE 2: TAMPILAN DAFTAR LENGKAP (TABEL DESKTOP + KARTU MOBILE) */
        <>
          {scheduledExamRows.length === 0 ? (
            <div className="cbt-surface rounded-2xl p-10 text-center space-y-2">
              <CalendarDays className="w-9 h-9 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                Belum ada jadwal ujian untuk kelas Anda
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Jadwal ujian akan otomatis diperbarui di sini setelah panitia menjadwalkan ujian
                untuk kelas {studentClassName}.
              </p>
            </div>
          ) : (
            <>
              {/* Tampilan Tabel (Tablet Landscape / Laptop) */}
              <div className="hidden lg:block cbt-surface rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        <th className="py-3.5 px-5">Mata Pelajaran</th>
                        <th className="py-3.5 px-4">Judul &amp; Jenis Ujian</th>
                        <th className="py-3.5 px-4">Tanggal &amp; Jam Buka</th>
                        <th className="py-3.5 px-4">Tanggal &amp; Jam Tutup</th>
                        <th className="py-3.5 px-4">Durasi</th>
                        <th className="py-3.5 px-4">Status</th>
                        <th className="py-3.5 px-5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 text-xs">
                      {scheduledExamRows.map(
                        ({
                          exam,
                          categoryLabel,
                          attemptCount,
                          maxAttempts,
                          latestAttempt,
                          scheduleBadge,
                          scheduleLabel,
                        }) => (
                          <tr
                            key={exam.id}
                            className="hover:bg-sky-50/40 transition-colors align-middle"
                          >
                            <td className="py-3.5 px-5 font-semibold text-sky-800">
                              {exam.subject}
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-slate-900">{exam.title}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                {categoryLabel} · {exam.questionIds.length} soal · KKM {exam.kkm}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                              {exam.startDate
                                ? formatIndonesianDateTime(exam.startDate)
                                : 'Tersedia Setiap Saat'}
                            </td>
                            <td className="py-3.5 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                              {exam.endDate
                                ? formatIndonesianDateTime(exam.endDate)
                                : 'Sesuai Sesi'}
                            </td>
                            <td className="py-3.5 px-4 font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                              {exam.durationMinutes} menit
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${getStatusBadgeClass(
                                  scheduleBadge
                                )}`}
                              >
                                {scheduleBadge === 'done' && (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                                {scheduleBadge === 'ongoing' && <Clock className="w-3.5 h-3.5" />}
                                {scheduleBadge === 'upcoming' && (
                                  <CalendarClock className="w-3.5 h-3.5" />
                                )}
                                <span>{scheduleLabel}</span>
                              </span>
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              {scheduleBadge === 'ongoing' ? (
                                <div className="inline-flex items-center gap-1.5">
                                  {exam.useToken && (
                                    <button
                                      type="button"
                                      disabled={
                                        exam.questionIds.length === 0 ||
                                        startingExamId === exam.id
                                      }
                                      onClick={() =>
                                        void onStartExam(exam, { autoOpenQr: true })
                                      }
                                      className="px-2.5 py-2 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                      title="Scan QR Token"
                                    >
                                      <QrCode className="w-3.5 h-3.5" />
                                      <span>QR</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={
                                      exam.questionIds.length === 0 || startingExamId === exam.id
                                    }
                                    onClick={() => void onStartExam(exam)}
                                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                  >
                                    <span>Mulai Ujian</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : scheduleBadge === 'done' && latestAttempt ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onOpenReview(
                                      exam,
                                      latestAttempt,
                                      attemptCount,
                                      maxAttempts
                                    )
                                  }
                                  className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                >
                                  <BookOpen className="w-3.5 h-3.5" />
                                  <span>Pembahasan</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400 font-medium">
                                  {scheduleBadge === 'upcoming' ? 'Menunggu Jadwal' : 'Selesai'}
                                </span>
                              )}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tampilan Kartu Jadwal (Tablet Portrait & Mobile) */}
              <div className="lg:hidden space-y-3.5">
                {scheduledExamRows.map(
                  ({
                    exam,
                    categoryLabel,
                    attemptCount,
                    maxAttempts,
                    latestAttempt,
                    scheduleBadge,
                    scheduleLabel,
                  }) => (
                    <article
                      key={exam.id}
                      className="cbt-surface rounded-2xl p-4 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold text-sky-700">
                            {exam.subject} · {categoryLabel}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 font-display mt-0.5">
                            {exam.title}
                          </h3>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border shrink-0 ${getStatusBadgeClass(
                            scheduleBadge
                          )}`}
                        >
                          {scheduleLabel}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 tabular-nums text-[11.5px]">
                        <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                          <div className="text-[10.5px] text-slate-500">
                            Tanggal &amp; Jam Buka
                          </div>
                          <div className="font-semibold text-slate-800 mt-0.5">
                            {exam.startDate
                              ? formatIndonesianDateTime(exam.startDate)
                              : 'Tersedia Setiap Saat'}
                          </div>
                        </div>
                        <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                          <div className="text-[10.5px] text-slate-500">
                            Tanggal &amp; Jam Tutup
                          </div>
                          <div className="font-semibold text-slate-800 mt-0.5">
                            {exam.endDate
                              ? formatIndonesianDateTime(exam.endDate)
                              : 'Sesuai Sesi'}
                          </div>
                        </div>
                        <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                          <div className="text-[10.5px] text-slate-500">Durasi &amp; Soal</div>
                          <div className="font-semibold text-slate-800 mt-0.5">
                            {exam.durationMinutes} menit · {exam.questionIds.length} soal
                          </div>
                        </div>
                      </div>

                      {(scheduleBadge === 'ongoing' ||
                        (scheduleBadge === 'done' && latestAttempt)) && (
                        <div className="pt-2 border-t border-slate-200/70 flex flex-wrap justify-end gap-2">
                          {scheduleBadge === 'ongoing' ? (
                            <>
                              {exam.useToken && (
                                <button
                                  type="button"
                                  disabled={
                                    exam.questionIds.length === 0 || startingExamId === exam.id
                                  }
                                  onClick={() => void onStartExam(exam, { autoOpenQr: true })}
                                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  <span>Scan QR Token</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={
                                  exam.questionIds.length === 0 || startingExamId === exam.id
                                }
                                onClick={() => void onStartExam(exam)}
                                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                              >
                                <span>Mulai Ujian</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : latestAttempt ? (
                            <button
                              type="button"
                              onClick={() =>
                                void onOpenReview(exam, latestAttempt, attemptCount, maxAttempts)
                              }
                              className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>Lihat Pembahasan</span>
                            </button>
                          ) : null}
                        </div>
                      )}
                    </article>
                  )
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
};
