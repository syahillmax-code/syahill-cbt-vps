import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  Building2,
  CalendarDays,
  Camera,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Database,
  FileCheck2,
  FileText,
  GraduationCap,
  Info,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Settings,
  Sparkles,
  SquarePen,
  UserCheck,
  UserCog,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AdminTab,
  AuthSession,
  Exam,
  ExamCategory,
  SchoolSettings,
  Teacher,
} from '../types';
import type { CloudConnectionStatus, TeachersCloudStatus } from '../lib/supabaseDb';
import { isSuperAdminTeacher } from '../data/teachersSeed';
import {
  canUseAiCameraProctoring,
  canUseAiQuestionGenerator,
  hasSuperAdminPrivileges,
  isSuperAdminSession,
  resolveSessionTeacher,
} from '../utils/accessControl';
import { detectExamCategory } from '../utils/examCategories';
import { formatIndonesianDateTime } from '../utils/mathAndText';
import {
  StudentPhotoLightboxModal,
  type PhotoLightboxMetaItem,
  type StudentPhotoPreviewTarget,
} from './ClassAndStudentViews';
import { SchoolLogo } from './SchoolLogo';

interface AdminLayoutProps {
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  session: AuthSession;
  settings: SchoolSettings;
  teachers?: Teacher[];
  exams?: Exam[];
  cloudStatus?: CloudConnectionStatus;
  teachersCloudStatus?: TeachersCloudStatus;
  onOpenCloudStatus?: () => void;
  onLogout: () => void;
  onPreviewStudentPortal: () => void;
  children: React.ReactNode;
}

const TAB_TITLES: Record<AdminTab, string> = {
  dashboard: 'Dashboard Admin',
  schedule: 'Jadwal Ujian',
  cat_ulangan_harian: 'Kategori Ujian — Ulangan Harian',
  cat_asas: 'Kategori Ujian — ASAS',
  cat_pas: 'Kategori Ujian — PAS',
  cat_uas: 'Kategori Ujian — UAS',
  cat_asat: 'Kategori Ujian — ASAT',
  cat_remedial_test: 'Kategori Ujian — Remedial Test',
  classes: 'Data Kelas',
  exams: 'Kelola Ujian',
  builder: 'Buat Soal',
  ai_generator: 'Generator Soal AI',
  ai_camera: 'Proctoring AI',
  bank: 'Bank Soal Terpusat',
  blueprints: 'Kisi-Kisi Ujian',
  students: 'Data Siswa',
  teachers: 'Data Guru',
  exam_cards: 'Administrasi Ujian',
  announcements: 'Pengumuman',
  results: 'Rekapitulasi Nilai',
  settings: 'Pengaturan',
  about: 'Tentang Aplikasi',
  profile: 'Pengaturan Profil & Sekolah',
};

interface NavSection {
  title: string;
  items: Array<{
    id: AdminTab;
    label: string;
    categoryId?: ExamCategory;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Utama',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'schedule', label: 'Jadwal Ujian', icon: CalendarDays },
    ],
  },
  {
    title: 'Kategori Ujian',
    items: [
      {
        id: 'cat_ulangan_harian',
        label: 'Ulangan Harian',
        categoryId: 'ulangan_harian',
        icon: FileText,
      },
      { id: 'cat_asas', label: 'ASAS', categoryId: 'asas', icon: ClipboardList },
      { id: 'cat_pas', label: 'PAS', categoryId: 'pas', icon: BookMarked },
      { id: 'cat_uas', label: 'UAS', categoryId: 'uas', icon: GraduationCap },
      { id: 'cat_asat', label: 'ASAT', categoryId: 'asat', icon: Layers },
      {
        id: 'cat_remedial_test',
        label: 'Remedial Test',
        categoryId: 'remedial_test',
        icon: RotateCcw,
      },
    ],
  },
  {
    title: 'Manajemen',
    items: [
      { id: 'classes', label: 'Data Kelas', icon: Building2 },
      { id: 'exams', label: 'Kelola Ujian', icon: ClipboardList },
      { id: 'builder', label: 'Buat Soal', icon: SquarePen },
      { id: 'ai_generator', label: 'Generator Soal AI', icon: Sparkles },
      { id: 'ai_camera', label: 'Proctoring AI', icon: Camera },
      { id: 'bank', label: 'Bank Soal', icon: Database },
      { id: 'blueprints', label: 'Kisi-Kisi Ujian', icon: ClipboardCheck },
      { id: 'students', label: 'Data Siswa', icon: Users },
      { id: 'teachers', label: 'Data Guru', icon: UserCheck },
      { id: 'exam_cards', label: 'Administrasi Ujian', icon: FileCheck2 },
    ],
  },
  {
    title: 'Komunikasi',
    items: [{ id: 'announcements', label: 'Pengumuman', icon: Megaphone }],
  },
  {
    title: 'Laporan',
    items: [{ id: 'results', label: 'Rekapitulasi Nilai', icon: BarChart3 }],
  },
  {
    title: 'Sistem',
    items: [
      { id: 'settings', label: 'Pengaturan', icon: Settings },
      { id: 'about', label: 'Tentang Aplikasi', icon: Info },
    ],
  },
];

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  activeTab,
  onSelectTab,
  session,
  settings,
  teachers = [],
  exams = [],
  cloudStatus = 'connected',
  teachersCloudStatus = 'synced',
  onOpenCloudStatus,
  onLogout,
  onPreviewStudentPortal,
  children,
}) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [headerPhotoPreviewOpen, setHeaderPhotoPreviewOpen] = useState(false);
  const [headerAvatarBroken, setHeaderAvatarBroken] = useState(false);
  const [clockLabel, setClockLabel] = useState(() => formatIndonesianDateTime());
  const profileDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setClockLabel(formatIndonesianDateTime());
    }, 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        profileDropdownRef.current &&
        !profileDropdownRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [profileMenuOpen]);

  const matchedTeacher = resolveSessionTeacher(session, teachers);
  const isSuperAdmin = hasSuperAdminPrivileges(session, teachers);
  const isPrimarySettingsAdmin =
    !matchedTeacher && session.accountType === 'admin' && !isSuperAdminSession(session);
  const displayName = matchedTeacher
    ? matchedTeacher.name
    : isPrimarySettingsAdmin
      ? settings.adminName || session.name
      : session.name;
  const displayRole = matchedTeacher
    ? isSuperAdminTeacher(matchedTeacher)
      ? 'Super Admin'
      : matchedTeacher.subject
        ? `Guru · ${matchedTeacher.subject}`
        : 'Guru Pengajar'
    : isPrimarySettingsAdmin
      ? settings.adminRoleLabel || session.subtitle
      : session.subtitle;
  const displayAvatar = matchedTeacher
    ? matchedTeacher.photoUrl || ''
    : isPrimarySettingsAdmin
      ? settings.adminAvatarUrl || session.avatarUrl || ''
      : session.avatarUrl || '';
  const displayNip = matchedTeacher ? matchedTeacher.nip : settings.adminNip;
  const displayAppName = settings.appName || 'Syahill CBT';
  const displayLogo = settings.schoolLogoUrl || '';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'S';

  useEffect(() => {
    setHeaderAvatarBroken(false);
  }, [displayAvatar]);

  const headerPreviewTarget = useMemo<StudentPhotoPreviewTarget | null>(() => {
    if (!headerPhotoPreviewOpen || !displayAvatar.trim() || headerAvatarBroken) return null;
    const metaItems: PhotoLightboxMetaItem[] = [
      {
        label: 'Jabatan',
        value: displayRole,
        tone: isSuperAdmin ? 'pink' : 'sky',
      },
    ];
    if (
      matchedTeacher?.subject &&
      !displayRole.toLowerCase().includes(matchedTeacher.subject.toLowerCase())
    ) {
      metaItems.push({
        label: 'Mata Pelajaran',
        value: matchedTeacher.subject,
        tone: 'sky',
      });
    }
    if (displayNip && (matchedTeacher || isPrimarySettingsAdmin)) {
      metaItems.push({
        label: 'NIP',
        value: displayNip,
        mono: true,
        tone: 'white',
      });
    }
    const displayUsername = matchedTeacher?.username || session.username || '';
    if (displayUsername) {
      metaItems.push({
        label: 'Username',
        value: displayUsername,
        mono: true,
        tone: 'emerald',
      });
    }
    return {
      id: matchedTeacher?.id || session.teacherId || session.username || 'header-staff',
      name: displayName,
      photoUrl: displayAvatar,
      metaItems,
    };
  }, [
    headerPhotoPreviewOpen,
    displayAvatar,
    headerAvatarBroken,
    displayRole,
    isSuperAdmin,
    matchedTeacher,
    displayNip,
    isPrimarySettingsAdmin,
    session.teacherId,
    session.username,
    displayName,
  ]);

  const scopedExams = useMemo(() => exams, [exams]);

  const categoryCounts = useMemo(() => {
    const counts: Record<ExamCategory, number> = {
      ulangan_harian: 0,
      asas: 0,
      pas: 0,
      uas: 0,
      asat: 0,
      remedial_test: 0,
    };
    for (const ex of scopedExams) {
      const cat = detectExamCategory(ex);
      if (cat) counts[cat] += 1;
    }
    return counts;
  }, [scopedExams]);

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#F4FAFF]/95 via-[#FFF7FB]/95 to-[#EFF9FF]/95 backdrop-blur-xs border-r border-pink-200/60">
      {/* Brand Header */}
      <div className="px-5 py-5 flex items-center justify-between border-b border-pink-100/80">
        <div className="flex items-center gap-3 min-w-0">
          <SchoolLogo
            src={displayLogo}
            alt={displayAppName}
            className="w-10 h-10 rounded-xl"
            iconClassName="w-5 h-5 text-white"
            paddingClassName="p-0.5"
          />
          {(!sidebarCollapsed || isMobile) && (
            <span className="text-base font-extrabold tracking-tight text-slate-900 font-display truncate">
              {displayAppName}
            </span>
          )}
        </div>
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/60"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_SECTIONS.map((section) => {
          const visibleItems = section.items.filter((item) => {
            if (item.id === 'ai_camera') {
              return canUseAiCameraProctoring(session, settings);
            }
            if (item.id === 'settings' && !isSuperAdmin) {
              return false;
            }
            return true;
          });
          if (visibleItems.length === 0) return null;
          return (
            <div key={section.title}>
              {(!sidebarCollapsed || isMobile) && (
                <div className="px-3 mb-2 text-[11px] font-semibold text-slate-400 tracking-wider">
                  — {section.title}
                </div>
              )}
              <div className="space-y-1">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  const isAiGenerator = item.id === 'ai_generator';
                  const isAiCamera = item.id === 'ai_camera';
                  const isAiItem = isAiGenerator || isAiCamera;
                  const hasAiAccess = isAiCamera
                    ? canUseAiCameraProctoring(session, settings)
                    : canUseAiQuestionGenerator(session, settings, teachers);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      title={item.label}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap cursor-pointer ${
                        active
                          ? 'cbt-sidebar-active-item text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-pink-50/80'
                      }`}
                    >
                      {isAiItem && !hasAiAccess ? (
                        <Lock
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-amber-200' : 'text-amber-600'
                          }`}
                        />
                      ) : (
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active
                              ? 'text-white'
                              : isAiCamera
                                ? 'text-pink-600'
                                : isAiGenerator
                                  ? 'text-violet-600'
                                  : 'text-slate-500'
                          }`}
                        />
                      )}
                      {(!sidebarCollapsed || isMobile) && (
                        <>
                          <span className="truncate flex-1 text-left">{item.label}</span>
                          {item.categoryId !== undefined && (
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums shrink-0 ${
                                active
                                  ? 'bg-white/20 text-white'
                                  : categoryCounts[item.categoryId] > 0
                                    ? 'bg-pink-100/80 text-pink-700'
                                    : 'text-slate-400'
                              }`}
                            >
                              {categoryCounts[item.categoryId]}
                            </span>
                          )}
                          {item.id === 'schedule' && scopedExams.length > 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums shrink-0 ${
                                active
                                  ? 'bg-white/20 text-white'
                                  : 'bg-sky-100/80 text-sky-700'
                              }`}
                            >
                              {scopedExams.length}
                            </span>
                          )}
                          {isAiItem && (
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wide shrink-0 ${
                                hasAiAccess
                                  ? active
                                    ? 'bg-white/20 text-white'
                                    : isAiCamera
                                      ? 'bg-pink-100 text-pink-700'
                                      : 'bg-violet-100 text-violet-700'
                                  : 'bg-amber-100 text-amber-800 border border-amber-300'
                              }`}
                            >
                              {isAiCamera ? 'Live' : hasAiAccess ? 'AI' : 'ADMIN'}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom Quick Portal Switch & Logout */}
      <div className="p-3 border-t border-pink-100/80 space-y-2">
        {(!sidebarCollapsed || isMobile) && (
          <button
            type="button"
            onClick={onPreviewStudentPortal}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200/80 transition-colors whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Simulasi Portal Siswa</span>
          </button>
        )}
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-rose-600 bg-white hover:bg-rose-50 border border-pink-200/70 shadow-xs transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {(!sidebarCollapsed || isMobile) && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-transparent relative z-10 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-60'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] h-full z-10">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Floating Header Bar matching Screenshot 2 */}
        <header className="px-4 md:px-6 pt-4 pb-2">
          <div className="cbt-surface rounded-2xl px-4 md:px-6 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Buka Menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed((v) => !v)}
                className="hidden lg:inline-flex p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Toggle Sidebar"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
              <h1 className="text-base md:text-lg font-bold text-slate-800 font-display truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>

            <div className="flex items-center gap-3 md:gap-4 shrink-0">
              {cloudStatus === 'connected' &&
              (teachersCloudStatus === 'permission_error' ||
                teachersCloudStatus === 'missing_table') ? (
                <button
                  type="button"
                  onClick={onOpenCloudStatus}
                  title="Klik untuk melihat panduan aktivasi sinkronisasi data guru di Server Cloud"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
                >
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Sinkron Data Guru</span>
                </button>
              ) : cloudStatus === 'connected' ? (
                <span
                  title="Tersinkronisasi langsung dengan Server Cloud Sekolah"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold whitespace-nowrap"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>Cloud Terhubung</span>
                </span>
              ) : cloudStatus === 'checking' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-slate-400 animate-pulse" />
                  <span>Menghubungkan Cloud...</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCloudStatus}
                  title="Klik untuk melihat status koneksi Server Cloud"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
                >
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>
                    {cloudStatus === 'permission_error'
                      ? 'Perlu Akses Server'
                      : 'Cloud Offline'}
                  </span>
                </button>
              )}

              <span className="hidden sm:inline-block text-xs font-medium text-slate-500 tabular-nums">
                {clockLabel}
              </span>

              <div ref={profileDropdownRef} className="relative">
                <div className="flex items-center gap-1.5">
                  {displayAvatar && !headerAvatarBroken && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setHeaderPhotoPreviewOpen(true);
                      }}
                      title={`Klik untuk perbesar foto ${displayName}`}
                      aria-label={`Perbesar foto profil ${displayName}`}
                      className="group relative w-9 h-9 rounded-full overflow-hidden border border-slate-200 hover:border-sky-400 hover:ring-2 hover:ring-sky-400/40 shadow-sm shrink-0 bg-white cursor-zoom-in transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    >
                      <img
                        src={displayAvatar}
                        alt={displayName}
                        onError={() => setHeaderAvatarBroken(true)}
                        className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                      />
                      <span className="pointer-events-none absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center">
                        <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setProfileMenuOpen((v) => !v)}
                    aria-expanded={profileMenuOpen}
                    aria-haspopup="menu"
                    className="flex items-center gap-2 px-1.5 py-1 rounded-xl hover:bg-slate-100/80 transition-colors cursor-pointer text-left"
                  >
                    {(!displayAvatar || headerAvatarBroken) && (
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center text-sm font-bold shadow-sm shrink-0">
                        {initial}
                      </div>
                    )}
                    <div className="hidden md:block leading-tight">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-800 whitespace-nowrap max-w-[175px] truncate">
                          {displayName}
                        </span>
                        {isSuperAdmin && (
                          <span className="px-1.5 py-0.5 rounded-md bg-gradient-to-r from-pink-100 to-sky-100 border border-pink-200 text-pink-700 text-[9px] font-extrabold uppercase tracking-wide shrink-0">
                            Super Admin
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 whitespace-nowrap max-w-[190px] truncate">
                        {displayRole}
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform ${
                        profileMenuOpen ? 'rotate-180 text-slate-700' : ''
                      }`}
                    />
                  </button>
                </div>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-pink-200/70 shadow-xl py-2 z-40"
                  >
                    <div className="px-4 py-2.5 border-b border-pink-100/80">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {displayName}
                        </span>
                        {isSuperAdmin && (
                          <span className="px-1.5 py-0.5 rounded bg-pink-100 text-pink-700 text-[9px] font-bold uppercase shrink-0">
                            Super Admin
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{displayRole}</div>
                      {displayNip && (matchedTeacher || isPrimarySettingsAdmin) && (
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                          NIP/NUPTK: {displayNip}
                        </div>
                      )}
                    </div>

                    <div className="py-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onSelectTab('profile');
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-pink-50 hover:text-pink-700 flex items-center gap-2.5 cursor-pointer"
                      >
                        <UserCog className="w-4 h-4 text-pink-600 shrink-0" />
                        <span>
                          {isSuperAdmin ? 'Pengaturan Profil & Aplikasi' : 'Profil Saya'}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onLogout();
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4 shrink-0" />
                        <span>Logout</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 md:px-6 py-4">{children}</main>
      </div>

      <StudentPhotoLightboxModal
        student={headerPreviewTarget}
        canReplacePhoto={false}
        onClose={() => setHeaderPhotoPreviewOpen(false)}
      />
    </div>
  );
};
