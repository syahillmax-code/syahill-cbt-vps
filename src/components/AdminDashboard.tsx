import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Clock,
  Database,
  FileSpreadsheet,
  HelpCircle,
  PieChart,
  ShieldCheck,
  TrendingUp,
  Users,
  ZoomIn,
} from 'lucide-react';
import { isSuperAdminTeacher } from '../data/teachersSeed';
import type { ActiveStaffSession, AdminTab, AuthSession, CbtDatabase } from '../types';
import { isSuperAdminSession, resolveSessionTeacher } from '../utils/accessControl';
import { syncExamModeToAndroidBridge } from '../utils/examProtector';
import { ActiveStaffPresencePanel } from './ActiveStaffPresencePanel';
import {
  StudentPhotoLightboxModal,
  type PhotoLightboxMetaItem,
  type StudentPhotoPreviewTarget,
} from './ClassAndStudentViews';

interface AdminDashboardProps {
  db: CbtDatabase;
  session?: AuthSession;
  activeStaff?: ActiveStaffSession[];
  currentStaffUserId?: string;
  onNavigate: (tab: AdminTab) => void;
}

function getDynamicIndonesianGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'Selamat Pagi';
  if (hour >= 11 && hour < 15) return 'Selamat Siang';
  if (hour >= 15 && hour < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

function getInitials(name: string): string {
  const parts = name
    .replace(/,.*$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  db,
  session,
  activeStaff = [],
  currentStaffUserId,
  onNavigate,
}) => {
  const [nowTime, setNowTime] = useState<Date>(() => new Date());
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [bannerPhotoPreviewOpen, setBannerPhotoPreviewOpen] = useState(false);

  useEffect(() => {
    syncExamModeToAndroidBridge(false);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTime(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const staffIdentity = useMemo(() => {
    const matchedTeacher = resolveSessionTeacher(session, db.teachers);
    const isSuperAdmin = isSuperAdminSession(session) || isSuperAdminTeacher(matchedTeacher);
    const isPrimarySettingsAdmin =
      !matchedTeacher && session?.accountType === 'admin' && !isSuperAdmin;

    const fullName = matchedTeacher
      ? matchedTeacher.name
      : isPrimarySettingsAdmin
        ? db.settings.adminName || session?.name || 'Administrator'
        : session?.name || db.settings.adminName || 'Administrator';

    const roleLabel = isSuperAdmin
      ? 'Super Admin'
      : matchedTeacher
        ? matchedTeacher.subject
          ? `Guru Mata Pelajaran · ${matchedTeacher.subject}`
          : 'Guru Mata Pelajaran'
        : db.settings.adminRoleLabel || session?.subtitle || 'Administrator';

    const photoUrl = matchedTeacher
      ? matchedTeacher.photoUrl || ''
      : isPrimarySettingsAdmin
        ? db.settings.adminAvatarUrl || session?.avatarUrl || ''
        : session?.avatarUrl || db.settings.adminAvatarUrl || '';

    return {
      id: matchedTeacher?.id || session?.teacherId || session?.username || 'staff-current',
      fullName,
      roleLabel,
      photoUrl: photoUrl.trim(),
      initials: getInitials(fullName),
      isSuperAdmin,
      nip: matchedTeacher?.nip || (isPrimarySettingsAdmin ? db.settings.adminNip : '') || '',
      username: matchedTeacher?.username || session?.username || '',
      subject: matchedTeacher?.subject || '',
    };
  }, [session, db.teachers, db.settings]);

  const bannerPreviewTarget = useMemo<StudentPhotoPreviewTarget | null>(() => {
    if (!bannerPhotoPreviewOpen || !staffIdentity.photoUrl || avatarLoadError) return null;
    const metaItems: PhotoLightboxMetaItem[] = [
      {
        label: 'Jabatan',
        value: staffIdentity.roleLabel,
        tone: staffIdentity.isSuperAdmin ? 'pink' : 'sky',
      },
    ];
    if (
      staffIdentity.subject &&
      !staffIdentity.roleLabel.toLowerCase().includes(staffIdentity.subject.toLowerCase())
    ) {
      metaItems.push({
        label: 'Mata Pelajaran',
        value: staffIdentity.subject,
        tone: 'sky',
      });
    }
    if (staffIdentity.nip) {
      metaItems.push({
        label: 'NIP',
        value: staffIdentity.nip,
        mono: true,
        tone: 'white',
      });
    }
    if (staffIdentity.username) {
      metaItems.push({
        label: 'Username',
        value: staffIdentity.username,
        mono: true,
        tone: 'emerald',
      });
    }
    return {
      id: staffIdentity.id,
      name: staffIdentity.fullName,
      photoUrl: staffIdentity.photoUrl,
      metaItems,
    };
  }, [bannerPhotoPreviewOpen, staffIdentity, avatarLoadError]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [staffIdentity.photoUrl]);

  const greetingText = getDynamicIndonesianGreeting(nowTime);
  const formattedClock = nowTime.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const formattedDate = nowTime.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const schoolName = db.settings.schoolName || "SMP 'Aisyiyah Boarding School Malang";

  const activeExamsCount = db.exams.filter((e) => e.status === 'active').length;
  const totalResults = db.results.length;
  const passedCount = db.results.filter((r) => r.passed).length;
  const passRate = totalResults > 0 ? Math.round((passedCount / totalResults) * 100) : 0;

  // Compute average score per exam for bar chart
  const examAverages = db.exams.map((exam) => {
    const res = db.results.filter((r) => r.examId === exam.id);
    const avg =
      res.length > 0 ? Math.round(res.reduce((acc, r) => acc + r.score, 0) / res.length) : 0;
    return {
      id: exam.id,
      title: exam.title.length > 18 ? exam.title.slice(0, 18) + '…' : exam.title,
      avg,
      count: res.length,
    };
  });

  // Recent score trend (up to 6 results)
  const trendData = [...db.results].slice(0, 6).reverse();

  // Donut gauge geometry
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (passRate / 100) * circumference;

  return (
    <div className="space-y-6">
      {/* Personal Welcome Banner (Pink-Blue Gradient) */}
      <div className="rounded-3xl bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white p-6 md:p-7 shadow-xl shadow-pink-900/15 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-5 min-w-0 flex-1">
          {/* Rounded-Rectangle Staff Avatar */}
          <div className="shrink-0">
            {staffIdentity.photoUrl && !avatarLoadError ? (
              <button
                type="button"
                onClick={() => setBannerPhotoPreviewOpen(true)}
                title={`Klik untuk perbesar foto ${staffIdentity.fullName}`}
                aria-label={`Perbesar foto profil ${staffIdentity.fullName}`}
                className="group relative w-20 h-24 sm:w-[88px] sm:h-[104px] rounded-2xl border-2 border-white/30 hover:border-white/75 shadow-md overflow-hidden bg-white/15 cursor-zoom-in transition-all block focus:outline-none focus-visible:ring-4 focus-visible:ring-white/80"
              >
                <img
                  src={staffIdentity.photoUrl}
                  alt={staffIdentity.fullName}
                  onError={() => setAvatarLoadError(true)}
                  className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                />
                <span className="pointer-events-none absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/30 transition-colors flex items-center justify-center">
                  <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                </span>
              </button>
            ) : (
              <div className="w-20 h-24 sm:w-[88px] sm:h-[104px] rounded-2xl bg-white/20 backdrop-blur-xs border-2 border-white/30 shadow-md overflow-hidden flex items-center justify-center text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-white">
                {staffIdentity.initials}
              </div>
            )}
          </div>

          {/* Greeting, Identity, Badges & Quick Actions */}
          <div className="space-y-3 min-w-0 flex-1">
            <div>
              <div className="text-xs sm:text-[13px] font-medium text-pink-50/95">
                {greetingText}, Selamat Datang di Panel Pengawas &amp; Ujian
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold font-display tracking-tight text-white mt-0.5 leading-snug">
                {staffIdentity.fullName}
              </h2>

              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/20 border border-white/25 text-[11px] font-bold text-white backdrop-blur-xs">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{staffIdentity.roleLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/20 border border-white/15 text-[11px] font-semibold text-sky-50">
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{schoolName}</span>
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-pink-50/95 mt-2.5 tabular-nums">
                {activeExamsCount} ujian sedang berlangsung · Total {totalResults} hasil ujian
                tercatat
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              <button
                type="button"
                onClick={() => onNavigate('exams')}
                className="px-4 py-2 rounded-xl bg-white text-[#BE185D] text-xs font-semibold shadow-sm hover:bg-pink-50 transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>Kelola Ujian</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('bank')}
                className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-semibold transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <HelpCircle className="w-4 h-4" />
                <span>Bank Soal</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('builder')}
                className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-semibold transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Import Excel</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Side: Live Digital Clock, Date & Status Summary Card */}
        <div className="w-full lg:w-auto lg:min-w-[248px] rounded-2xl bg-white/15 backdrop-blur-xs border border-white/25 px-5 py-4 flex flex-row lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0">
          <div className="lg:text-right">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-100 uppercase tracking-wider">
              <Clock className="w-3.5 h-3.5" />
              <span>Waktu Server Lokal</span>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight tabular-nums text-white mt-0.5">
              {formattedClock}
              <span className="text-xs font-bold text-pink-100 ml-1.5">WIB</span>
            </div>
            <div className="text-xs font-medium text-pink-50/95 mt-0.5">{formattedDate}</div>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-row items-end sm:items-center gap-2 pt-0 lg:pt-2.5 lg:border-t lg:border-white/20 w-auto lg:w-full justify-end">
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Jadwal Ujian</span>
            </button>
            <span className="px-2.5 py-1.5 rounded-xl bg-slate-950/25 border border-white/15 text-[11px] font-semibold text-white tabular-nums whitespace-nowrap">
              {activeStaff.length > 0 ? `${activeStaff.length} Staf Online` : `${activeExamsCount} Aktif`}
            </span>
          </div>
        </div>
      </div>

      {/* 4 KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <button
          type="button"
          onClick={() => onNavigate('students')}
          className="cbt-surface rounded-2xl p-5 text-left hover:translate-y-[-2px] transition-transform cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F472B6] to-[#DB2777] text-white flex items-center justify-center shadow-md shadow-pink-500/20 mb-4">
            <Users className="w-5 h-5" />
          </div>
          <div className="text-xs font-medium text-slate-500">Total siswa</div>
          <div className="text-3xl font-extrabold text-slate-900 mt-1 tabular-nums font-display">
            {db.students.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('exams')}
          className="cbt-surface rounded-2xl p-5 text-left hover:translate-y-[-2px] transition-transform cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#22C55E] to-[#15803D] text-white flex items-center justify-center shadow-md shadow-emerald-600/20 mb-4">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div className="text-xs font-medium text-slate-500">Total ujian</div>
          <div className="text-3xl font-extrabold text-slate-900 mt-1 tabular-nums font-display">
            {db.exams.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('bank')}
          className="cbt-surface rounded-2xl p-5 text-left hover:translate-y-[-2px] transition-transform cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0EA5E9] to-[#0284C7] text-white flex items-center justify-center shadow-md shadow-sky-600/20 mb-4">
            <Database className="w-5 h-5" />
          </div>
          <div className="text-xs font-medium text-slate-500">Total soal</div>
          <div className="text-3xl font-extrabold text-slate-900 mt-1 tabular-nums font-display">
            {db.questions.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('results')}
          className="cbt-surface rounded-2xl p-5 text-left hover:translate-y-[-2px] transition-transform cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white flex items-center justify-center shadow-md shadow-amber-600/20 mb-4">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="text-xs font-medium text-slate-500">Hasil ujian</div>
          <div className="text-3xl font-extrabold text-slate-900 mt-1 tabular-nums font-display">
            {db.results.length}
          </div>
        </button>
      </div>

      {/* Real-Time Active Staff (Admin & Guru) Presence */}
      <ActiveStaffPresencePanel
        staff={activeStaff}
        currentUserId={currentStaffUserId}
        teachers={db.teachers}
        variant="card"
      />

      {/* 3 Analytics Charts Row matching Screenshot 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Bar Chart: Rata-rata Nilai per Ujian */}
        <div className="lg:col-span-5 cbt-surface rounded-2xl p-5 min-w-0 overflow-hidden">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-800 truncate">
                Rata-rata Nilai per Ujian
              </h3>
              <p className="text-[11px] text-slate-500">Skala penilaian 0–100</p>
            </div>
          </div>

          <div className="h-60 flex items-end gap-2 pt-3 pb-1 px-2 border-b border-l border-slate-200 relative min-w-0">
            {/* Y-axis scale hints */}
            <div className="flex flex-col justify-between h-40 mb-8 text-[10px] text-slate-400 tabular-nums pr-2 select-none shrink-0">
              <span>100</span>
              <span>80</span>
              <span>60</span>
              <span>40</span>
              <span>20</span>
              <span>0</span>
            </div>

            <div className="flex-1 min-w-0 h-full overflow-x-auto overflow-y-hidden pb-2">
              {examAverages.length === 0 ? (
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                  Belum ada data ujian
                </div>
              ) : (
                <div className="min-w-full w-max h-full flex items-end justify-around gap-3 px-1">
                  {examAverages.map((item) => (
                    <div
                      key={item.id}
                      className="flex-1 min-w-[68px] max-w-[92px] shrink-0 flex flex-col items-center h-full justify-end group"
                    >
                      <div className="text-[11px] font-bold text-slate-700 tabular-nums leading-4 mb-1">
                        {item.count > 0 ? item.avg : '0'}
                      </div>
                      <div className="w-full max-w-[44px] bg-slate-100 rounded-t-xl h-40 flex items-end overflow-hidden">
                        <div
                          className="w-full bg-gradient-to-t from-[#2563EB] to-[#60A5FA] rounded-t-xl transition-all duration-300"
                          style={{ height: `${Math.max(4, item.avg)}%` }}
                        />
                      </div>
                      <div
                        className="text-[10px] leading-4 text-slate-500 mt-2 text-center truncate w-full px-0.5"
                        title={item.title}
                      >
                        {item.title}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Donut Gauge: Kelulusan */}
        <div className="lg:col-span-3 cbt-surface rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <PieChart className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-800">Kelulusan</h3>
              <p className="text-[11px] text-slate-500">Berdasarkan KKM ujian</p>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center py-3">
            <div className="relative w-36 h-36 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 132 132">
                <circle
                  cx="66"
                  cy="66"
                  r={radius}
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="12"
                  opacity="0.22"
                />
                <circle
                  cx="66"
                  cy="66"
                  r={radius}
                  fill="none"
                  stroke={passRate > 0 ? '#16A34A' : '#EF4444'}
                  strokeWidth="12"
                  strokeDasharray={circumference}
                  strokeDashoffset={passRate > 0 ? strokeDashoffset : 0}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-extrabold text-slate-900 tabular-nums font-display">
                  {passRate}
                </span>
                <span className="text-xs text-slate-500">% lulus</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-600 pt-3 border-t border-slate-200/70 tabular-nums">
            <span>Lulus: {passedCount}</span>
            <span>Remedial: {Math.max(0, totalResults - passedCount)}</span>
          </div>
        </div>

        {/* Line Trend Chart: Tren Nilai Terakhir */}
        <div className="lg:col-span-4 cbt-surface rounded-2xl p-5">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-800">Tren Nilai Terakhir</h3>
              <p className="text-[11px] text-slate-500">{trendData.length} pengumpulan terbaru</p>
            </div>
          </div>

          {trendData.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-400">
              Belum ada nilai tercatat
            </div>
          ) : (
            <div className="h-52 flex flex-col justify-between">
              <svg viewBox="0 0 320 150" className="w-full h-40 overflow-visible">
                {/* Gridlines */}
                {[0, 25, 50, 75, 100].map((v) => {
                  const y = 135 - (v / 100) * 115;
                  return (
                    <g key={v}>
                      <line x1="28" y1={y} x2="308" y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                      <text x="4" y={y + 3} fontSize="9" fill="#94A3B8">
                        {v}
                      </text>
                    </g>
                  );
                })}

                {/* Polyline */}
                {trendData.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={trendData
                      .map((r, idx) => {
                        const x =
                          40 + (idx / Math.max(1, trendData.length - 1)) * 255;
                        const y = 135 - (r.score / 100) * 115;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                )}

                {/* Points */}
                {trendData.map((r, idx) => {
                  const x =
                    trendData.length === 1
                      ? 168
                      : 40 + (idx / (trendData.length - 1)) * 255;
                  const y = 135 - (r.score / 100) * 115;
                  return (
                    <g key={r.id}>
                      <circle cx={x} cy={y} r="5" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2.5" />
                      <text
                        x={x}
                        y={y - 10}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="#1E293B"
                      >
                        {r.score}
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-200/70">
                {trendData.map((r) => (
                  <span key={r.id} className="truncate max-w-[70px]" title={r.studentName}>
                    {r.studentName.split(' ')[0]}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <StudentPhotoLightboxModal
        student={bannerPreviewTarget}
        canReplacePhoto={false}
        onClose={() => setBannerPhotoPreviewOpen(false)}
      />
    </div>
  );
};
