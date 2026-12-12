import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar as CalendarIcon,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileEdit,
  KeyRound,
  List,
  Plus,
  QrCode,
  Sparkles,
  SquarePen,
  UserCheck,
} from 'lucide-react';
import { isSuperAdminTeacher } from '../data/teachersSeed';
import type { AuthSession, CbtDatabase, Exam, ExamCategory } from '../types';
import { isSuperAdminSession, resolveSessionTeacher } from '../utils/accessControl';
import {
  EXAM_CATEGORIES,
  detectExamCategory,
  getExamCategoryLabel,
  isExamScopedToTeacher,
} from '../utils/examCategories';
import { getExamScheduleStatus, normalizeExamToken } from '../utils/examProtector';
import { formatIndonesianDateTime } from '../utils/mathAndText';
import { QrCodeTokenModal } from './ExamProtectorPanel';

interface AdminExamScheduleCalendarViewProps {
  db: CbtDatabase;
  session: AuthSession;
  onCreateExamForDate: (dateKey: string) => void;
  onEditExam: (examId: string) => void;
  onOpenBuilderForExam: (examId: string) => void;
  onOpenResults: () => void;
  onUpdateExam: (id: string, patch: Partial<Exam>) => Promise<void>;
}

type AdminScheduleBadge = 'ongoing' | 'upcoming' | 'draft' | 'closed';

interface AdminCalendarExamItem {
  exam: Exam;
  category: ExamCategory | null;
  categoryLabel: string;
  targetNames: string;
  dateKey: string;
  isAnytime: boolean;
  badge: AdminScheduleBadge;
  badgeLabel: string;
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

const formatTimeRangeLabel = (exam: Exam, isAnytime: boolean): string => {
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

const getStatusDotClass = (badge: AdminScheduleBadge): string => {
  switch (badge) {
    case 'ongoing':
      return 'bg-emerald-500';
    case 'upcoming':
      return 'bg-amber-500';
    case 'draft':
      return 'bg-violet-500';
    default:
      return 'bg-slate-400';
  }
};

const getChipClass = (badge: AdminScheduleBadge): string => {
  switch (badge) {
    case 'ongoing':
      return 'bg-emerald-50 border-emerald-200/90 text-emerald-800';
    case 'upcoming':
      return 'bg-amber-50 border-amber-200/90 text-amber-800';
    case 'draft':
      return 'bg-violet-50 border-violet-200/90 text-violet-800';
    default:
      return 'bg-slate-100 border-slate-200 text-slate-600';
  }
};

const getBadgeClass = (badge: AdminScheduleBadge): string => {
  switch (badge) {
    case 'ongoing':
      return 'bg-emerald-50 border-emerald-200 text-emerald-700';
    case 'upcoming':
      return 'bg-amber-50 border-amber-200 text-amber-700';
    case 'draft':
      return 'bg-violet-50 border-violet-200 text-violet-700';
    default:
      return 'bg-slate-100 border-slate-200 text-slate-600';
  }
};

export const AdminExamScheduleCalendarView: React.FC<AdminExamScheduleCalendarViewProps> = ({
  db,
  session,
  onCreateExamForDate,
  onEditExam,
  onOpenBuilderForExam,
  onOpenResults,
  onUpdateExam,
}) => {
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayKey = useMemo(() => toLocalDateKey(today), [today]);

  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [categoryFilter, setCategoryFilter] = useState<ExamCategory | 'all'>('all');
  const [displayedMonth, setDisplayedMonth] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => todayKey);
  const [qrModalExamId, setQrModalExamId] = useState<string | null>(null);

  const matchedTeacher = useMemo(
    () => resolveSessionTeacher(session, db.teachers),
    [session, db.teachers]
  );
  const isSuperAdmin = useMemo(
    () => isSuperAdminSession(session) || isSuperAdminTeacher(matchedTeacher),
    [session, matchedTeacher]
  );
  const isTeacherScoped = Boolean(matchedTeacher && !isSuperAdmin);

  const { examsByDateKey, mappedItems, summary } = useMemo(() => {
    const scoped = isTeacherScoped
      ? db.exams.filter((ex) => isExamScopedToTeacher(ex, matchedTeacher))
      : db.exams;

    const filtered =
      categoryFilter === 'all'
        ? scoped
        : scoped.filter((ex) => detectExamCategory(ex) === categoryFilter);

    const map = new Map<string, AdminCalendarExamItem[]>();
    const list: AdminCalendarExamItem[] = [];
    let ongoing = 0;
    let upcoming = 0;
    let draft = 0;

    for (const exam of filtered) {
      const sched = getExamScheduleStatus(exam);
      let badge: AdminScheduleBadge;
      let badgeLabel: string;

      if (exam.status === 'draft') {
        badge = 'draft';
        badgeLabel = 'Draft';
        draft += 1;
      } else if (exam.status === 'active' && sched.state === 'open') {
        badge = 'ongoing';
        badgeLabel = 'Sedang Berlangsung';
        ongoing += 1;
      } else if (exam.status === 'active' && sched.state === 'upcoming') {
        badge = 'upcoming';
        badgeLabel = 'Akan Datang';
        upcoming += 1;
      } else {
        badge = 'closed';
        badgeLabel = 'Ditutup';
      }

      let dateKey = todayKey;
      let isAnytime = false;
      if (exam.startDate) {
        const parsed = new Date(exam.startDate);
        if (!Number.isNaN(parsed.getTime())) {
          dateKey = toLocalDateKey(parsed);
        } else {
          isAnytime = true;
        }
      } else {
        isAnytime = true;
        if (badge === 'ongoing') {
          dateKey = todayKey;
        } else if (exam.createdAt) {
          const parsedCreated = new Date(exam.createdAt);
          dateKey = !Number.isNaN(parsedCreated.getTime())
            ? toLocalDateKey(parsedCreated)
            : todayKey;
        }
      }

      const category = detectExamCategory(exam);
      const targetNames = db.classes
        .filter((c) => exam.targetClassIds.includes(c.id))
        .map((c) => c.name)
        .join(', ');

      const item: AdminCalendarExamItem = {
        exam,
        category,
        categoryLabel: getExamCategoryLabel(category),
        targetNames: targetNames || 'Semua Kelas',
        dateKey,
        isAnytime,
        badge,
        badgeLabel,
      };
      list.push(item);
      const bucket = map.get(dateKey) ?? [];
      bucket.push(item);
      map.set(dateKey, bucket);
    }

    const sortedList = [...list].sort((a, b) => {
      const order: Record<AdminScheduleBadge, number> = {
        ongoing: 0,
        upcoming: 1,
        draft: 2,
        closed: 3,
      };
      if (order[a.badge] !== order[b.badge]) return order[a.badge] - order[b.badge];
      return a.dateKey.localeCompare(b.dateKey);
    });

    return {
      examsByDateKey: map,
      mappedItems: sortedList,
      summary: {
        total: list.length,
        ongoing,
        upcoming,
        draft,
      },
    };
  }, [categoryFilter, db.classes, db.exams, isTeacherScoped, matchedTeacher, todayKey]);

  const calendarCells = useMemo<CalendarDayCell[]>(() => {
    const year = displayedMonth.getFullYear();
    const month = displayedMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = startWeekday + daysInMonth <= 35 ? 35 : 42;

    const cells: CalendarDayCell[] = [];
    for (let i = 0; i < totalCells; i += 1) {
      const cellDate = new Date(year, month, i - startWeekday + 1);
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

  const displayedMonthExamCount = useMemo(() => {
    const y = displayedMonth.getFullYear();
    const m = displayedMonth.getMonth();
    return mappedItems.filter((item) => {
      const d = parseDateKeyToDate(item.dateKey);
      return d.getFullYear() === y && d.getMonth() === m;
    }).length;
  }, [displayedMonth, mappedItems]);

  const selectedDateObj = useMemo(() => parseDateKeyToDate(selectedDateKey), [selectedDateKey]);
  const selectedDateExams = useMemo(
    () => examsByDateKey.get(selectedDateKey) ?? [],
    [examsByDateKey, selectedDateKey]
  );

  const nearestExamDateKey = useMemo(() => {
    if (mappedItems.length === 0) return null;
    const activeFirst = mappedItems.find(
      (item) => item.badge === 'ongoing' || item.badge === 'upcoming'
    );
    return (activeFirst ?? mappedItems[0]).dateKey;
  }, [mappedItems]);

  const displayedMonthLabel = `${INDONESIAN_MONTHS[displayedMonth.getMonth()]} ${displayedMonth.getFullYear()}`;
  const activeQrModalExam = qrModalExamId
    ? db.exams.find((e) => e.id === qrModalExamId) ?? null
    : null;

  const handleSelectCell = (cell: CalendarDayCell) => {
    setSelectedDateKey(cell.dateKey);
    if (!cell.isCurrentMonth) {
      setDisplayedMonth(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
    }
  };

  const handleJumpToday = () => {
    setDisplayedMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelectedDateKey(todayKey);
  };

  const handleJumpToDateKey = (dateKey: string) => {
    const target = parseDateKeyToDate(dateKey);
    setDisplayedMonth(new Date(target.getFullYear(), target.getMonth(), 1));
    setSelectedDateKey(dateKey);
  };

  return (
    <section aria-label="Kalender Jadwal Ujian Admin dan Guru" className="space-y-5">
      {/* Header & Ringkasan + Switcher */}
      <div className="cbt-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-sky-700">
                Kalender Penjadwalan Ujian · Panel Admin &amp; Guru
              </span>
              {isTeacherScoped && matchedTeacher && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-700 text-[10.5px] font-semibold">
                  <UserCheck className="w-3 h-3" />
                  <span>{matchedTeacher.subject || matchedTeacher.name}</span>
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-display">
              Jadwal Ujian Interaktif
            </h2>
            <p className="text-xs text-slate-500">
              Klik tanggal untuk memeriksa, menambah jadwal baru, atau mengedit pengaturan dan soal
              ujian pada tanggal tersebut.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-slate-500">Total</div>
                <div className="text-base font-extrabold text-slate-900">{summary.total}</div>
              </div>
              <div className="pl-3.5 border-l border-slate-200">
                <div className="text-[11px] text-emerald-700">Berlangsung</div>
                <div className="text-base font-extrabold text-emerald-700">{summary.ongoing}</div>
              </div>
              <div className="pl-3.5 border-l border-slate-200">
                <div className="text-[11px] text-amber-700">Akan Datang</div>
                <div className="text-base font-extrabold text-amber-700">{summary.upcoming}</div>
              </div>
              <div className="pl-3.5 border-l border-slate-200">
                <div className="text-[11px] text-violet-700">Draft</div>
                <div className="text-base font-extrabold text-violet-700">{summary.draft}</div>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Mode tampilan jadwal"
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

        {/* Filter Kategori Ringkas + Tombol Tambah Cepat */}
        <div className="pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                categoryFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Semua Kategori
            </button>
            {EXAM_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  categoryFilter === cat.id
                    ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white border-transparent'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-pink-50/70'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onCreateExamForDate(selectedDateKey)}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Jadwal Ujian</span>
          </button>
        </div>
      </div>

      {/* MODE 1: KALENDER BULANAN INTERAKTIF */}
      {viewMode === 'calendar' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Grid Kalender 7 Hari */}
          <div className="xl:col-span-7 cbt-surface rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-pink-50/50 via-white to-sky-50/60 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  setDisplayedMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
                }
                aria-label="Bulan Sebelumnya"
                className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Bulan Sebelumnya</span>
              </button>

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
                  className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDisplayedMonth(
                      (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                    )
                  }
                  aria-label="Bulan Berikutnya"
                  className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span className="hidden sm:inline">Bulan Berikutnya</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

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

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/70 bg-white">
              {calendarCells.map((cell) => {
                const dayExams = examsByDateKey.get(cell.dateKey) ?? [];
                const isSelected = cell.dateKey === selectedDateKey;
                const isSunday = cell.date.getDay() === 0;
                const visibleChips = dayExams.slice(0, 2);
                const overflowCount = Math.max(0, dayExams.length - 2);
                const uniqueBadges = Array.from(new Set(dayExams.map((item) => item.badge))).slice(
                  0,
                  3
                );

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleSelectCell(cell)}
                    aria-pressed={isSelected}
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
                          {uniqueBadges.map((b) => (
                            <span
                              key={b}
                              className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full ${getStatusDotClass(
                                b
                              )}`}
                            />
                          ))}
                        </span>
                      )}
                    </div>

                    {dayExams.length > 0 && (
                      <div className="w-full space-y-1 mt-0.5">
                        {visibleChips.map((item) => (
                          <div
                            key={item.exam.id}
                            title={`${item.exam.subject} — ${item.exam.title}`}
                            className={`w-full px-1.5 py-0.5 rounded-md border text-[10px] sm:text-[10.5px] font-semibold leading-tight truncate ${getChipClass(
                              item.badge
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

            {/* Legenda Status */}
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
                  <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
                  <span>Draft</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                  <span>Ditutup</span>
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                Klik tanggal untuk kelola jadwal
              </span>
            </div>
          </div>

          {/* Panel Detail Agenda Tanggal Terpilih (Admin/Guru Controls) */}
          <aside className="xl:col-span-5 cbt-surface rounded-2xl overflow-hidden xl:sticky xl:top-20">
            <div className="px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-sky-50/70 via-white to-pink-50/50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
                  <CalendarIcon className="w-3.5 h-3.5" />
                  <span>Agenda Tanggal Terpilih</span>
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

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 font-display leading-snug">
                  Jadwal Ujian — {formatFullIndonesianDate(selectedDateObj)}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => onCreateExamForDate(selectedDateKey)}
                className="w-full px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Jadwal Ujian di Tanggal Ini</span>
              </button>
            </div>

            <div className="p-4 sm:p-5">
              {selectedDateExams.length === 0 ? (
                <div className="py-7 px-4 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200/80 flex items-center justify-center mx-auto">
                    <CalendarDays className="w-7 h-7 text-slate-400" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-slate-800">
                      Belum ada jadwal ujian pada tanggal ini
                    </div>
                    <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                      Klik tombol di atas untuk langsung menjadwalkan ujian pada{' '}
                      <strong>{formatShortIndonesianDate(selectedDateObj)}</strong>.
                    </p>
                  </div>

                  {nearestExamDateKey && nearestExamDateKey !== selectedDateKey && (
                    <button
                      type="button"
                      onClick={() => handleJumpToDateKey(nearestExamDateKey)}
                      className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        Lihat Jadwal Terdekat (
                        {formatShortIndonesianDate(parseDateKeyToDate(nearestExamDateKey))})
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {selectedDateExams.map((item) => {
                    const { exam, categoryLabel, targetNames, isAnytime, badge, badgeLabel } = item;
                    const cleanToken = normalizeExamToken(exam.token);

                    return (
                      <article
                        key={exam.id}
                        className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 hover:border-sky-300/80 transition-colors"
                      >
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
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border shrink-0 whitespace-nowrap ${getBadgeClass(
                              badge
                            )}`}
                          >
                            {badge === 'ongoing' && <Clock className="w-3.5 h-3.5" />}
                            {badge === 'upcoming' && <CalendarClock className="w-3.5 h-3.5" />}
                            {badge === 'draft' && <FileEdit className="w-3.5 h-3.5" />}
                            <span>{badgeLabel}</span>
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs tabular-nums">
                          <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                            <div className="text-[10.5px] font-medium text-slate-500">
                              Jam Buka – Tutup
                            </div>
                            <div className="font-semibold text-slate-800 mt-0.5 leading-snug">
                              {formatTimeRangeLabel(exam, isAnytime)}
                            </div>
                          </div>
                          <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                            <div className="text-[10.5px] font-medium text-slate-500">
                              Kelas &amp; Token
                            </div>
                            <div className="font-semibold text-slate-800 mt-0.5 leading-snug flex items-center justify-between gap-2">
                              <span className="truncate">{targetNames}</span>
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-extrabold text-pink-700 shrink-0">
                                <KeyRound className="w-3 h-3" />
                                {cleanToken}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {exam.durationMinutes} menit · {exam.questionIds.length} soal · KKM{' '}
                          {exam.kkm}
                        </div>

                        {/* Aksi Cepat Admin & Guru */}
                        <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onEditExam(exam.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit Jadwal</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenBuilderForExam(exam.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <SquarePen className="w-3 h-3" />
                            <span>Edit Soal</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrModalExamId(exam.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-100 border border-pink-200 text-pink-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <QrCode className="w-3 h-3" />
                            <span>QR Token</span>
                          </button>
                          <button
                            type="button"
                            onClick={onOpenResults}
                            className="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <BarChart3 className="w-3 h-3" />
                            <span>Rekap Nilai</span>
                          </button>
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
        /* MODE 2: TAMPILAN DAFTAR JADWAL ADMIN & GURU */
        <div className="cbt-surface rounded-2xl overflow-hidden">
          {mappedItems.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CalendarDays className="w-9 h-9 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                Belum ada jadwal ujian pada filter ini
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-3.5 px-5">Mata Pelajaran</th>
                    <th className="py-3.5 px-4">Judul &amp; Kategori</th>
                    <th className="py-3.5 px-4">Kelas Target</th>
                    <th className="py-3.5 px-4">Waktu Pelaksanaan</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 text-xs">
                  {mappedItems.map(
                    ({ exam, categoryLabel, targetNames, isAnytime, badge, badgeLabel }) => (
                      <tr
                        key={exam.id}
                        className="hover:bg-sky-50/40 transition-colors align-middle"
                      >
                        <td className="py-3.5 px-5 font-semibold text-sky-800">{exam.subject}</td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900">{exam.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {categoryLabel} · {exam.durationMinutes} menit ·{' '}
                            {exam.questionIds.length} soal
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-700">{targetNames}</td>
                        <td className="py-3.5 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                          {isAnytime
                            ? 'Tersedia Setiap Saat'
                            : formatIndonesianDateTime(exam.startDate)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${getBadgeClass(
                              badge
                            )}`}
                          >
                            {badgeLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onEditExam(exam.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Edit Jadwal
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenBuilderForExam(exam.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[11px] font-bold cursor-pointer"
                            >
                              Soal
                            </button>
                            <button
                              type="button"
                              onClick={() => setQrModalExamId(exam.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-pink-50 hover:bg-pink-100 border border-pink-200 text-pink-700 text-[11px] font-bold cursor-pointer"
                            >
                              QR
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeQrModalExam && (
        <QrCodeTokenModal
          exam={activeQrModalExam}
          settings={db.settings}
          onClose={() => setQrModalExamId(null)}
          onRegenerateToken={async (ex, nextToken) => {
            await onUpdateExam(ex.id, { token: nextToken });
          }}
        />
      )}
    </section>
  );
};
