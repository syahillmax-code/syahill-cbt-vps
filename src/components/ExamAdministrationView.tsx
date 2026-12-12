import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  ClipboardList,
  FileCheck2,
  FileText,
  IdCard,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Printer,
  RotateCcw,
  Scissors,
  ScrollText,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type { AuthSession, CbtDatabase, SchoolSettings } from '../types';
import {
  DEFAULT_SMP_SUBJECTS,
  cleanSubjectDisplayName,
  collectUniqueSubjects,
  readLocalCustomSubjects,
} from '../utils/examCategories';
import { DEFAULT_SCHOOL_LOGO_URL, SchoolLogo } from './SchoolLogo';
import { ExamRulesDocumentView } from './ExamRulesDocumentView';
import { ExamMinutesWorkspace } from './ExamMinutesWorkspace';
import { buildExamRulesPrintHtml } from '../utils/examRulesPrint';
import {
  buildAssignedStudents,
  buildAttendancePrintHtml,
  buildDeskCardsPrintHtml,
  buildExamCardsPrintHtml,
  buildSeatingGridRows,
  buildSeatingPlanPrintHtml,
  chunkArray,
  compressSignatureImageFileToDataUrl,
  DEFAULT_ADMIN_SIGNER_SIGNATURE_URL,
  deriveRoomCode,
  distributeStudentsIntoThreeMixedRooms,
  getTodayIsoDate,
  LEGACY_ADMIN_SIGNER_SIGNATURE_URL,
  OFFICIAL_KOP_LINES,
  parseIndonesianDateParts,
  printStandaloneHtml,
  readLocalSharedExamAdminConfig,
  readLocalStudentPhotoOverrides,
  saveLocalSharedExamAdminConfig,
  type AdminPrintCommonConfig,
  type AttendancePrintConfig,
  type ExamAdminSubTab,
  type ExamRoomSelectId,
  type PaperSize,
  type SeatAssignedStudent,
  type SeatingPlanPrintConfig,
} from '../utils/examAdminPrint';

interface ExamAdministrationViewProps {
  db: CbtDatabase;
  session?: AuthSession;
  isSuperAdmin?: boolean;
  readOnlyStudentView?: boolean;
  onUpdateSettings?: (patch: Partial<SchoolSettings>) => Promise<void>;
}

const ROOM_PRESETS = [
  'Ruang 01',
  'Ruang 02',
  'Ruang 03',
  'Ruang 04',
  'Ruang 05',
  'Lab Komputer',
];

const DESK_GRID_COL_CLASSES: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-6',
};

/* ============================================================================
 * REUSABLE OFFICIAL SCHOOL LETTERHEAD (KOP SURAT RESMI SEKOLAH)
 * ========================================================================== */

const OfficialSchoolKop: React.FC<{ logoUrl: string }> = ({ logoUrl }) => {
  const [logoBroken, setLogoBroken] = useState(false);
  const resolvedLogo = logoUrl.trim() || DEFAULT_SCHOOL_LOGO_URL;

  useEffect(() => {
    setLogoBroken(false);
  }, [resolvedLogo]);

  return (
    <header className="w-full mb-4 text-slate-950 font-serif">
      <div className="flex items-center justify-between gap-3">
        <div className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 flex items-center justify-center">
          {!logoBroken ? (
            <img
              src={resolvedLogo}
              alt="Logo Sekolah"
              onError={() => setLogoBroken(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="w-14 h-14 rounded-xl border border-slate-300 flex items-center justify-center text-xs font-bold text-slate-500">
              LOGO
            </div>
          )}
        </div>

        <div className="flex-1 text-center leading-snug">
          <div className="text-[11px] sm:text-xs font-bold tracking-wide uppercase">
            {OFFICIAL_KOP_LINES.line1}
          </div>
          <div className="text-[11px] sm:text-xs font-bold tracking-wide uppercase">
            {OFFICIAL_KOP_LINES.line2}
          </div>
          <div className="text-sm sm:text-lg font-extrabold tracking-wide uppercase mt-0.5">
            {OFFICIAL_KOP_LINES.line3}
          </div>
          <div className="text-[11px] sm:text-xs font-bold flex flex-wrap items-center justify-center gap-x-6">
            <span>{OFFICIAL_KOP_LINES.line4Left}</span>
            <span>{OFFICIAL_KOP_LINES.line4Right}</span>
          </div>
          <div className="text-[10.5px] sm:text-[11.5px] text-slate-800">
            {OFFICIAL_KOP_LINES.line5}
          </div>
          <div className="text-[10.5px] sm:text-[11px] italic text-slate-800 flex flex-wrap items-center justify-center gap-x-4">
            <span>{OFFICIAL_KOP_LINES.line6Left}</span>
            <span>{OFFICIAL_KOP_LINES.line6Right}</span>
          </div>
        </div>

        {/* Optical right spacer matching logo so text stays dead-center */}
        <div className="hidden sm:block w-14 shrink-0" aria-hidden="true" />
      </div>

      {/* Double thick-thin formal border */}
      <div className="mt-2.5">
        <div className="border-t-[3px] border-slate-900" />
        <div className="border-t border-slate-900 mt-[2.5px]" />
      </div>
    </header>
  );
};

/* ============================================================================
 * PROFILE PHOTO BOXES (STRICT object-cover object-top)
 * ========================================================================== */

const CardPhoto3x4: React.FC<{
  photoUrl: string;
  name: string;
  initials: string;
  compact?: boolean;
}> = ({ photoUrl, name, initials, compact = false }) => {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [photoUrl]);

  const showImg = Boolean(photoUrl) && !broken;

  return (
    <div
      className={`${
        compact ? 'w-[15mm] h-[20mm]' : 'w-[16.5mm] h-[22mm]'
      } shrink-0 rounded-[1.5mm] border border-slate-300 bg-gradient-to-br from-pink-50 via-white to-sky-50 overflow-hidden flex items-center justify-center`}
    >
      {showImg ? (
        <img
          src={photoUrl}
          alt={name}
          onError={() => setBroken(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-pink-100/80 to-sky-100/80">
          <span className="text-xs font-extrabold text-[#BE185D] font-display">
            {initials}
          </span>
        </div>
      )}
    </div>
  );
};

const DeskStickerPhoto: React.FC<{
  photoUrl: string;
  name: string;
  initials: string;
  compact?: boolean;
}> = ({ photoUrl, name, initials, compact = false }) => {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [photoUrl]);

  const showImg = Boolean(photoUrl) && !broken;

  return (
    <div
      className={`${
        compact ? 'w-[18mm] h-[23.5mm]' : 'w-[18.5mm] h-[24.5mm]'
      } shrink-0 rounded-[1.6mm] border border-slate-300 bg-gradient-to-br from-pink-50 via-white to-sky-50 overflow-hidden flex items-center justify-center shadow-2xs`}
    >
      {showImg ? (
        <img
          src={photoUrl}
          alt={name}
          onError={() => setBroken(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-pink-100/80 to-sky-100/80">
          <span className="text-xs font-extrabold text-[#BE185D] font-display">
            {initials}
          </span>
        </div>
      )}
    </div>
  );
};

const DeskStudentPhoto: React.FC<{
  photoUrl: string;
  name: string;
  initials: string;
}> = ({ photoUrl, name, initials }) => {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [photoUrl]);

  const showImg = Boolean(photoUrl) && !broken;

  return (
    <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl border border-slate-300 bg-gradient-to-br from-pink-50 via-white to-sky-50 overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
      {showImg ? (
        <img
          src={photoUrl}
          alt={name}
          onError={() => setBroken(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-pink-100 to-sky-100">
          <span className="text-sm font-extrabold text-[#BE185D] font-display">
            {initials}
          </span>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * MAIN UNIFIED "ADMINISTRASI UJIAN" MODULE
 * ========================================================================== */

export const ExamAdministrationView: React.FC<ExamAdministrationViewProps> = ({
  db,
  session,
  isSuperAdmin = true,
  readOnlyStudentView = false,
  onUpdateSettings,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<ExamAdminSubTab>(() =>
    !readOnlyStudentView && !isSuperAdmin ? 'berita_acara' : 'kartu'
  );
  const minutesPrintBuilderRef = useRef<(() => string) | null>(null);
  const signatureFileInputRef = useRef<HTMLInputElement | null>(null);
  const syncingFromDbRef = useRef(false);
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [isPrinting, setIsPrinting] = useState(false);
  const [printNotice, setPrintNotice] = useState<{
    type: 'info' | 'warning';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!printNotice) return;
    const timer = window.setTimeout(() => setPrintNotice(null), 8500);
    return () => window.clearTimeout(timer);
  }, [printNotice]);

  // Shared top controls & 3-room automatic mixed-grade distribution
  const [distributionMode, setDistributionMode] = useState<'auto_3_rooms' | 'by_class'>(
    'auto_3_rooms'
  );
  const [selectedAutoRoom, setSelectedAutoRoom] = useState<ExamRoomSelectId>('Ruang 01');
  const [autoRoomCapacity, setAutoRoomCapacity] = useState<number>(20);

  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [roomName, setRoomName] = useState<string>('Ruang 01');
  const [roomCodeCustom, setRoomCodeCustom] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const storedSharedAdmin = useMemo(() => readLocalSharedExamAdminConfig(), []);

  const [examTitle, setExamTitle] = useState<string>(
    () =>
      db.settings.examAdminTitle ??
      (typeof storedSharedAdmin.examTitle === 'string' && storedSharedAdmin.examTitle.trim()
        ? storedSharedAdmin.examTitle
        : 'Asesmen Sumatif Akhir Semester (ASAS)')
  );
  const [academicYearLabel, setAcademicYearLabel] = useState<string>(
    () =>
      db.settings.examAdminAcademicYear ??
      (typeof storedSharedAdmin.academicYearLabel === 'string' &&
      storedSharedAdmin.academicYearLabel.trim()
        ? storedSharedAdmin.academicYearLabel
        : `TA ${db.settings.academicYear || '2026/2027'} · Sem. ${db.settings.semester || 'Ganjil'}`)
  );
  const [signerTitle, setSignerTitle] = useState<string>(
    () =>
      db.settings.examAdminSignerTitle ??
      (typeof storedSharedAdmin.signerTitle === 'string' && storedSharedAdmin.signerTitle.trim()
        ? storedSharedAdmin.signerTitle
        : 'Kepala Sekolah')
  );
  const [signerName, setSignerName] = useState<string>(
    () =>
      db.settings.examAdminSignerName ??
      (typeof storedSharedAdmin.signerName === 'string'
        ? storedSharedAdmin.signerName
        : 'Heny Tri Hastutik, S.Pd., Gr.')
  );
  const [signerNip, setSignerNip] = useState<string>(
    () =>
      db.settings.examAdminSignerNip ??
      (typeof storedSharedAdmin.signerNip === 'string'
        ? storedSharedAdmin.signerNip
        : db.settings.adminNip || '')
  );
  const [signerSignatureUrl, setSignerSignatureUrl] = useState<string>(() => {
    const candidate =
      db.settings.examAdminSignerSignatureUrl !== undefined
        ? db.settings.examAdminSignerSignatureUrl
        : storedSharedAdmin.signerSignatureUrl;
    if (typeof candidate !== 'string') {
      return DEFAULT_ADMIN_SIGNER_SIGNATURE_URL;
    }
    if (candidate.trim() === LEGACY_ADMIN_SIGNER_SIGNATURE_URL) {
      return DEFAULT_ADMIN_SIGNER_SIGNATURE_URL;
    }
    return candidate;
  });
  const [signaturePreviewBroken, setSignaturePreviewBroken] = useState<boolean>(false);
  const [signatureUploading, setSignatureUploading] = useState<boolean>(false);
  const [signatureUploadError, setSignatureUploadError] = useState<string>('');
  const [printCity, setPrintCity] = useState<string>(
    () =>
      db.settings.examAdminPrintCity ??
      (typeof storedSharedAdmin.printCity === 'string' && storedSharedAdmin.printCity.trim()
        ? storedSharedAdmin.printCity
        : 'Malang')
  );
  const [printDateIso, setPrintDateIso] = useState<string>(() => getTodayIsoDate());

  // Sync state when settings update from cloud bootstrap or JSON backup restore
  useEffect(() => {
    const s = db.settings;
    if (
      s.examAdminTitle === undefined &&
      s.examAdminAcademicYear === undefined &&
      s.examAdminSignerTitle === undefined &&
      s.examAdminSignerName === undefined &&
      s.examAdminSignerNip === undefined &&
      s.examAdminSignerSignatureUrl === undefined &&
      s.examAdminPrintCity === undefined
    ) {
      return;
    }
    syncingFromDbRef.current = true;
    if (s.examAdminTitle !== undefined) setExamTitle(s.examAdminTitle);
    if (s.examAdminAcademicYear !== undefined) setAcademicYearLabel(s.examAdminAcademicYear);
    if (s.examAdminSignerTitle !== undefined) setSignerTitle(s.examAdminSignerTitle);
    if (s.examAdminSignerName !== undefined) setSignerName(s.examAdminSignerName);
    if (s.examAdminSignerNip !== undefined) setSignerNip(s.examAdminSignerNip);
    if (s.examAdminSignerSignatureUrl !== undefined) {
      setSignerSignatureUrl(
        s.examAdminSignerSignatureUrl.trim() === LEGACY_ADMIN_SIGNER_SIGNATURE_URL
          ? DEFAULT_ADMIN_SIGNER_SIGNATURE_URL
          : s.examAdminSignerSignatureUrl
      );
    }
    if (s.examAdminPrintCity !== undefined) setPrintCity(s.examAdminPrintCity);
    const timer = window.setTimeout(() => {
      syncingFromDbRef.current = false;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    db.settings.examAdminTitle,
    db.settings.examAdminAcademicYear,
    db.settings.examAdminSignerTitle,
    db.settings.examAdminSignerName,
    db.settings.examAdminSignerNip,
    db.settings.examAdminSignerSignatureUrl,
    db.settings.examAdminPrintCity,
  ]);

  useEffect(() => {
    setSignaturePreviewBroken(false);
  }, [signerSignatureUrl]);

  useEffect(() => {
    saveLocalSharedExamAdminConfig({
      examTitle,
      academicYearLabel,
      signerTitle,
      signerName,
      signerNip,
      signerSignatureUrl,
      printCity,
    });
  }, [
    examTitle,
    academicYearLabel,
    signerTitle,
    signerName,
    signerNip,
    signerSignatureUrl,
    printCity,
  ]);

  // Debounced cloud/settings sync for text/metadata edits
  useEffect(() => {
    if (!onUpdateSettings || syncingFromDbRef.current || readOnlyStudentView) return;
    const hasDiff =
      db.settings.examAdminTitle !== examTitle ||
      db.settings.examAdminAcademicYear !== academicYearLabel ||
      db.settings.examAdminSignerTitle !== signerTitle ||
      db.settings.examAdminSignerName !== signerName ||
      db.settings.examAdminSignerNip !== signerNip ||
      db.settings.examAdminPrintCity !== printCity;
    if (!hasDiff) return;
    const timer = window.setTimeout(() => {
      void onUpdateSettings({
        examAdminTitle: examTitle,
        examAdminAcademicYear: academicYearLabel,
        examAdminSignerTitle: signerTitle,
        examAdminSignerName: signerName,
        examAdminSignerNip: signerNip,
        examAdminPrintCity: printCity,
      }).catch(() => {});
    }, 700);
    return () => window.clearTimeout(timer);
  }, [
    examTitle,
    academicYearLabel,
    signerTitle,
    signerName,
    signerNip,
    printCity,
    onUpdateSettings,
    readOnlyStudentView,
    db.settings.examAdminTitle,
    db.settings.examAdminAcademicYear,
    db.settings.examAdminSignerTitle,
    db.settings.examAdminSignerName,
    db.settings.examAdminSignerNip,
    db.settings.examAdminPrintCity,
  ]);

  const persistSignatureValue = (nextValue: string) => {
    setSignerSignatureUrl(nextValue);
    saveLocalSharedExamAdminConfig({ signerSignatureUrl: nextValue });
    if (onUpdateSettings && !readOnlyStudentView) {
      void onUpdateSettings({
        examAdminTitle: examTitle,
        examAdminAcademicYear: academicYearLabel,
        examAdminSignerTitle: signerTitle,
        examAdminSignerName: signerName,
        examAdminSignerNip: signerNip,
        examAdminSignerSignatureUrl: nextValue,
        examAdminPrintCity: printCity,
      }).catch(() => {});
    }
  };

  const handleSignatureFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (signatureFileInputRef.current) {
      signatureFileInputRef.current.value = '';
    }
    if (!file) return;
    setSignatureUploadError('');
    setSignatureUploading(true);
    try {
      const compactDataUrl = await compressSignatureImageFileToDataUrl(file);
      persistSignatureValue(compactDataUrl);
    } catch (err) {
      setSignatureUploadError(
        err instanceof Error ? err.message : 'Gagal memproses file gambar tanda tangan.'
      );
    } finally {
      setSignatureUploading(false);
    }
  };

  const dateParts = useMemo(
    () => parseIndonesianDateParts(printDateIso),
    [printDateIso]
  );

  // Tab 2: Daftar Hadir controls
  const [attendanceDayDate, setAttendanceDayDate] = useState<string>(
    () => parseIndonesianDateParts(getTodayIsoDate()).fullDayDate
  );
  const [attendanceSubject, setAttendanceSubject] = useState<string>(
    () => cleanSubjectDisplayName(db.exams[0]?.subject) || ''
  );
  const [attendanceSessionTime, setAttendanceSessionTime] = useState<string>(
    'Sesi 1 / 07.30 – 09.00 WIB'
  );
  const [attendanceProctorName, setAttendanceProctorName] = useState<string>('');
  const [attendanceProctorNip, setAttendanceProctorNip] = useState<string>('');

  // Tab 4: Denah Ruang controls
  const [seatingColumns, setSeatingColumns] = useState<number>(4);
  const [seatingSnakeOrder, setSeatingSnakeOrder] = useState<boolean>(false);
  const [seatingProctorLabel, setSeatingProctorLabel] = useState<string>('Pengawas Ruang');

  // Sync Daftar Hadir day/date when user changes global Print Date
  useEffect(() => {
    setAttendanceDayDate(dateParts.fullDayDate);
  }, [dateParts.fullDayDate]);

  const schoolName = db.settings.schoolName || "SMP ‘Aisyiyah Boarding School Malang";
  const appName = db.settings.appName || 'Syahill CBT';
  const schoolLogoUrl = db.settings.schoolLogoUrl || DEFAULT_SCHOOL_LOGO_URL;

  const localPhotoOverrides = useMemo(
    () => readLocalStudentPhotoOverrides(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db.students]
  );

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

  const subjectSuggestions = useMemo(() => {
    const customSubjects = db.settings.customSubjects ?? readLocalCustomSubjects();
    return collectUniqueSubjects([
      ...DEFAULT_SMP_SUBJECTS,
      ...customSubjects,
      ...db.exams.map((ex) => ex.subject),
    ]);
  }, [db.exams, db.settings.customSubjects]);

  // Automatic 3-Room Mixed Distribution (Kelas 7, 8, 9 interleaved, ~20 students/room)
  const distributedRooms = useMemo(
    () =>
      distributeStudentsIntoThreeMixedRooms(
        db.students,
        autoRoomCapacity,
        localPhotoOverrides
      ),
    [db.students, autoRoomCapacity, localPhotoOverrides]
  );

  // Manual class-scoped students when distributionMode === 'by_class'
  const roomStudents = useMemo(() => {
    return [...db.students]
      .filter((st) => {
        if (classFilter !== 'ALL' && st.className !== classFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const clsCmp = (a.className ?? '').localeCompare(b.className ?? '', 'id');
        if (clsCmp !== 0) return clsCmp;
        return a.name.localeCompare(b.name, 'id');
      });
  }, [db.students, classFilter]);

  const effectiveRoomName = useMemo(() => {
    if (distributionMode === 'auto_3_rooms') {
      return selectedAutoRoom === 'ALL_ROOMS'
        ? 'Semua Ruang (Ruang 01 – 03)'
        : selectedAutoRoom;
    }
    return roomName.trim() || 'Ruang 01';
  }, [distributionMode, selectedAutoRoom, roomName]);

  const effectiveRoomCode = useMemo(() => {
    if (distributionMode === 'auto_3_rooms') {
      if (selectedAutoRoom === 'Ruang 01') return '01';
      if (selectedAutoRoom === 'Ruang 02') return '02';
      if (selectedAutoRoom === 'Ruang 03') return '03';
      return 'ALL';
    }
    return roomCodeCustom.trim() || deriveRoomCode(roomName);
  }, [distributionMode, selectedAutoRoom, roomCodeCustom, roomName]);

  const activeAutoRoomObj = useMemo(
    () =>
      distributedRooms.find((r) => r.roomName === selectedAutoRoom) ?? null,
    [distributedRooms, selectedAutoRoom]
  );

  // Assigned seat & participant number for every student in the selected room / class
  const assignedStudents = useMemo(() => {
    if (distributionMode === 'auto_3_rooms') {
      let baseItems: SeatAssignedStudent[] = [];
      if (selectedAutoRoom === 'ALL_ROOMS') {
        baseItems = distributedRooms.flatMap((r) => r.items);
      } else {
        baseItems =
          distributedRooms.find((r) => r.roomName === selectedAutoRoom)?.items ?? [];
      }
      if (classFilter !== 'ALL') {
        return baseItems.filter((item) => item.student.className === classFilter);
      }
      return baseItems;
    }
    return buildAssignedStudents(
      roomStudents,
      effectiveRoomCode,
      localPhotoOverrides,
      roomName.trim() || 'Ruang 01'
    );
  }, [
    distributionMode,
    selectedAutoRoom,
    distributedRooms,
    classFilter,
    roomStudents,
    effectiveRoomCode,
    localPhotoOverrides,
    roomName,
  ]);

  const effectiveClassFilterLabel = useMemo(() => {
    if (distributionMode === 'auto_3_rooms') {
      if (classFilter !== 'ALL') return `${classFilter} (Distribusi 3 Ruang)`;
      if (activeAutoRoomObj) {
        const g = activeAutoRoomObj.gradeCounts;
        const parts: string[] = [];
        if (g['7'] > 0) parts.push(`Kls 7: ${g['7']}`);
        if (g['8'] > 0) parts.push(`Kls 8: ${g['8']}`);
        if (g['9'] > 0) parts.push(`Kls 9: ${g['9']}`);
        if (g.other > 0) parts.push(`Lainnya: ${g.other}`);
        return parts.length > 0
          ? `Campuran Kelas 7, 8 & 9 (${parts.join(' · ')})`
          : 'Campuran Kelas 7, 8 & 9';
      }
      return 'Campuran Kelas 7, 8 & 9 (Semua Ruang)';
    }
    return classFilter === 'ALL' ? 'Semua Kelas' : classFilter;
  }, [distributionMode, classFilter, activeAutoRoomObj]);

  // Search-filtered list for Kartu Peserta Ujian tab
  const visibleCardStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return assignedStudents;
    return assignedStudents.filter(
      ({ student, participantNumber, roomName: stuRoom }) =>
        student.name.toLowerCase().includes(q) ||
        (student.nisn ?? '').toLowerCase().includes(q) ||
        (!readOnlyStudentView && (student.username ?? '').toLowerCase().includes(q)) ||
        (student.className ?? '').toLowerCase().includes(q) ||
        participantNumber.toLowerCase().includes(q) ||
        stuRoom.toLowerCase().includes(q)
    );
  }, [assignedStudents, searchQuery, readOnlyStudentView]);

  // Common print configuration shared across all tabs
  const commonConfig: AdminPrintCommonConfig = useMemo(
    () => ({
      paperSize,
      appName,
      schoolName,
      schoolLogoUrl,
      examTitle: examTitle.trim() || 'Asesmen Sumatif Akhir Semester',
      academicYearLabel: academicYearLabel.trim(),
      roomName: effectiveRoomName,
      roomCode: effectiveRoomCode,
      classFilterLabel: effectiveClassFilterLabel,
      signerTitle: signerTitle.trim() || 'Kepala Sekolah',
      signerName: signerName.trim(),
      signerNip: signerNip.trim(),
      signerSignatureUrl: signerSignatureUrl.trim(),
      printCity: printCity.trim() || 'Malang',
      printDateIso,
    }),
    [
      paperSize,
      appName,
      schoolName,
      schoolLogoUrl,
      examTitle,
      academicYearLabel,
      effectiveRoomName,
      effectiveRoomCode,
      effectiveClassFilterLabel,
      signerTitle,
      signerName,
      signerNip,
      signerSignatureUrl,
      printCity,
      printDateIso,
    ]
  );

  const attendanceConfig: AttendancePrintConfig = useMemo(
    () => ({
      dayDateLabel: attendanceDayDate,
      subjectName: attendanceSubject,
      sessionTime: attendanceSessionTime,
      proctorName: attendanceProctorName,
      proctorNip: attendanceProctorNip,
    }),
    [
      attendanceDayDate,
      attendanceSubject,
      attendanceSessionTime,
      attendanceProctorName,
      attendanceProctorNip,
    ]
  );

  const seatingConfig: SeatingPlanPrintConfig = useMemo(
    () => ({
      columns: seatingColumns,
      snakeOrder: seatingSnakeOrder,
      proctorLabel: seatingProctorLabel,
    }),
    [seatingColumns, seatingSnakeOrder, seatingProctorLabel]
  );

  const runPrintDispatch = async (htmlDoc: string) => {
    setPrintNotice(null);
    const result = await printStandaloneHtml(htmlDoc);
    if (result.mode === 'blocked' && result.message) {
      setPrintNotice({ type: 'warning', text: result.message });
    } else if (result.mode === 'inline-print' && result.message) {
      setPrintNotice({ type: 'info', text: result.message });
    }
  };

  const handlePrintActiveTab = async () => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      let htmlDoc = '';
      if (activeSubTab === 'kartu') {
        if (visibleCardStudents.length === 0) return;
        htmlDoc = buildExamCardsPrintHtml(visibleCardStudents, commonConfig);
      } else if (activeSubTab === 'kartu_meja') {
        if (visibleCardStudents.length === 0) return;
        htmlDoc = buildDeskCardsPrintHtml(visibleCardStudents, commonConfig);
      } else if (activeSubTab === 'daftar_hadir') {
        htmlDoc = buildAttendancePrintHtml(
          assignedStudents,
          commonConfig,
          attendanceConfig
        );
      } else if (activeSubTab === 'berita_acara') {
        const builder = minutesPrintBuilderRef.current;
        if (!builder) return;
        htmlDoc = builder();
      } else if (
        activeSubTab === 'tata_tertib_peserta' ||
        activeSubTab === 'tata_tertib_pengawas'
      ) {
        htmlDoc = buildExamRulesPrintHtml(
          activeSubTab === 'tata_tertib_pengawas' ? 'pengawas' : 'peserta',
          {
            assessmentName: commonConfig.examTitle,
            academicYear: commonConfig.academicYearLabel,
            signerTitle: commonConfig.signerTitle,
            signerName: commonConfig.signerName,
            signerNip: commonConfig.signerNip,
            signerSignatureUrl: commonConfig.signerSignatureUrl,
            printCity: commonConfig.printCity,
            printDateIso: commonConfig.printDateIso,
            schoolLogoUrl: commonConfig.schoolLogoUrl,
          }
        );
      } else {
        htmlDoc = buildSeatingPlanPrintHtml(
          assignedStudents,
          commonConfig,
          seatingConfig
        );
      }
      await runPrintDispatch(htmlDoc);
    } finally {
      setIsPrinting(false);
    }
  };

  const handlePrintSingleCard = async (item: SeatAssignedStudent) => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      const htmlDoc = buildExamCardsPrintHtml([item], commonConfig);
      await runPrintDispatch(htmlDoc);
    } finally {
      setIsPrinting(false);
    }
  };

  const handlePrintSingleDeskCard = async (item: SeatAssignedStudent) => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      const htmlDoc = buildDeskCardsPrintHtml([item], commonConfig);
      await runPrintDispatch(htmlDoc);
    } finally {
      setIsPrinting(false);
    }
  };

  // Pagination & Seating grid derived data for screen preview
  const cardsPerPage = paperSize === 'A4' ? 8 : 10;
  const cardPages = useMemo(
    () => chunkArray(visibleCardStudents, cardsPerPage),
    [visibleCardStudents, cardsPerPage]
  );

  const deskCardsPerPage = paperSize === 'A4' ? 10 : 12;
  const deskCardPages = useMemo(
    () => chunkArray(visibleCardStudents, deskCardsPerPage),
    [visibleCardStudents, deskCardsPerPage]
  );

  const seatingRows = useMemo(
    () => buildSeatingGridRows(assignedStudents, seatingColumns, seatingSnakeOrder),
    [assignedStudents, seatingColumns, seatingSnakeOrder]
  );

  const isRulesSubTab =
    activeSubTab === 'tata_tertib_peserta' || activeSubTab === 'tata_tertib_pengawas';

  const activeTabPrintLabel: Record<ExamAdminSubTab, string> = {
    kartu: `Kartu Peserta (${visibleCardStudents.length})`,
    daftar_hadir: 'Daftar Hadir',
    berita_acara: 'Berita Acara',
    denah: 'Denah Ruang',
    kartu_meja: `Kartu Meja (${visibleCardStudents.length})`,
    tata_tertib_peserta: 'Tata Tertib Peserta',
    tata_tertib_pengawas: 'Tata Tertib Pengawas',
  };

  const tabs: Array<{
    id: ExamAdminSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }> = [
    {
      id: 'kartu',
      label: 'Kartu Peserta Ujian',
      icon: IdCard,
      badge: `${visibleCardStudents.length}`,
    },
    {
      id: 'daftar_hadir',
      label: 'Daftar Hadir Peserta',
      icon: ClipboardList,
    },
    {
      id: 'berita_acara',
      label: 'Berita Acara Ujian',
      icon: FileText,
    },
    {
      id: 'denah',
      label: 'Denah Ruang Ujian',
      icon: LayoutGrid,
    },
    {
      id: 'kartu_meja',
      label: 'Kartu Meja',
      icon: Tag,
      badge: `${visibleCardStudents.length}`,
    },
    {
      id: 'tata_tertib_peserta',
      label: 'Tata Tertib Peserta',
      icon: ScrollText,
    },
    {
      id: 'tata_tertib_pengawas',
      label: 'Tata Tertib Pengawas',
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="space-y-5">
      {/* =====================================================================
          TOP UNIFIED CONTROL BAR & SHARED METADATA
         ===================================================================== */}
      <div className="cbt-surface rounded-2xl p-5 space-y-4 print:hidden">
        {/* Title + Paper Size + Primary Print Button */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 font-display flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-[#DB2777]" />
              <span>Administrasi Ujian</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {readOnlyStudentView
                ? 'Informasi pembagian Ruang Ujian (Ruang 01, 02, 03), Kartu Peserta, Daftar Hadir, Berita Acara, Denah Ruang, Kartu Meja, serta Tata Tertib Ujian.'
                : 'Pusat cetak berkas panitia terpadu: Kartu Peserta Ujian, Daftar Hadir, Berita Acara, Denah Ruang, Kartu Meja, Tata Tertib Peserta, dan Tata Tertib Pengawas siap cetak A4 & F4.'}
            </p>
          </div>

          {!readOnlyStudentView && (
            <div className="flex flex-wrap items-center gap-2.5">
              {!isRulesSubTab && (
                <select
                  aria-label="Pilih Ukuran Kertas Cetak"
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                >
                  <option value="A4">Kertas A4 (210 × 297 mm)</option>
                  <option value="F4">Kertas F4 / Folio (215 × 330 mm)</option>
                </select>
              )}

              <button
                type="button"
                disabled={
                  isPrinting ||
                  ((activeSubTab === 'kartu' || activeSubTab === 'kartu_meja') &&
                    visibleCardStudents.length === 0)
                }
                onClick={handlePrintActiveTab}
                className="relative z-10 pointer-events-auto px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] hover:from-[#DB2777] hover:via-[#7C3AED] hover:to-[#2563EB] text-white text-xs font-bold shadow-md shadow-pink-500/20 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-4 h-4" />
                <span>
                  {isPrinting
                    ? 'Menyiapkan PDF...'
                    : `Cetak / Simpan PDF (${isRulesSubTab ? 'A4' : paperSize}) · ${activeTabPrintLabel[activeSubTab]}`}
                </span>
              </button>
            </div>
          )}
        </div>

        {printNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-3 border ${
              printNotice.type === 'warning'
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <span>{printNotice.text}</span>
            <button
              type="button"
              onClick={() => setPrintNotice(null)}
              className="text-[11px] font-bold underline cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Automatic 3-Room Mixed Distribution Quick Switcher Bar */}
        <div className="pt-3 border-t border-slate-200/80 rounded-2xl bg-gradient-to-r from-pink-50/70 via-white to-sky-50/70 border border-pink-200/70 p-3.5 space-y-3">
          {!readOnlyStudentView ? (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#DB2777]" />
                  <span>Pembagian Ruang Ujian:</span>
                </span>

                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setDistributionMode('auto_3_rooms')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      distributionMode === 'auto_3_rooms'
                        ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Otomatis 3 Ruang (Campuran Kelas 7, 8 &amp; 9)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistributionMode('by_class')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      distributionMode === 'by_class'
                        ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Manual per Kelas / Ruang
                  </button>
                </div>
              </div>

              {distributionMode === 'auto_3_rooms' && (
                <div className="flex items-center gap-2 text-xs">
                  <label className="font-semibold text-slate-600 whitespace-nowrap">
                    Kapasitas per Ruang:
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={45}
                    value={autoRoomCapacity}
                    onChange={(e) =>
                      setAutoRoomCapacity(
                        Math.max(10, Math.min(45, Number(e.target.value) || 20))
                      )
                    }
                    className="w-16 px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-mono font-bold text-center text-slate-800"
                  />
                  <span className="text-[11px] text-slate-500">
                    siswa/ruang (sisa otomatis ke Ruang 03)
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-[#DB2777]" />
                <span>Pilih Ruang Ujian (Campuran Kelas 7, 8 &amp; 9):</span>
              </span>

              <select
                aria-label="Filter Kelas Administrasi Ujian"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
              >
                <option value="ALL">
                  Semua Kelas (Campuran 7, 8 &amp; 9 · {db.students.length} siswa)
                </option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          )}

          {distributionMode === 'auto_3_rooms' && (
            <div className="flex flex-wrap items-center gap-2">
              {distributedRooms.map((room) => {
                const isSelected = selectedAutoRoom === room.roomName;
                const g = room.gradeCounts;
                return (
                  <button
                    key={room.roomName}
                    type="button"
                    onClick={() => {
                      setSelectedAutoRoom(room.roomName);
                      setRoomName(room.roomName);
                    }}
                    className={`px-3.5 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      isSelected
                        ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white border-transparent shadow-md shadow-pink-500/15'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-pink-300 hover:bg-pink-50/40'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-extrabold flex items-center gap-1.5">
                        <span>{room.roomName}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : 'bg-pink-100 text-pink-700'
                          }`}
                        >
                          {room.items.length} Siswa
                        </span>
                      </div>
                      <div
                        className={`text-[10.5px] mt-0.5 font-medium ${
                          isSelected ? 'text-white/90' : 'text-slate-500'
                        }`}
                      >
                        Kls 7: {g['7']} · Kls 8: {g['8']} · Kls 9: {g['9']} (Meja 01–
                        {String(room.items.length).padStart(2, '0')})
                      </div>
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setSelectedAutoRoom('ALL_ROOMS')}
                className={`px-3.5 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                  selectedAutoRoom === 'ALL_ROOMS'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div>
                  <div className="text-xs font-extrabold flex items-center gap-1.5">
                    <span>Semua Ruang (01–03)</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                        selectedAutoRoom === 'ALL_ROOMS'
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {db.students.length} Siswa
                    </span>
                  </div>
                  <div
                    className={`text-[10.5px] mt-0.5 ${
                      selectedAutoRoom === 'ALL_ROOMS' ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    Gabungan Ruang 01, 02 &amp; 03
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Shared Filter & Signer Settings (Admin Only) */}
        {!readOnlyStudentView && (
          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            {/* Filter Kelas */}
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Filter Kelas / Peserta
              </label>
              <select
                aria-label="Filter Kelas Administrasi Ujian"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
              >
                <option value="ALL">
                  Semua Kelas (Campuran 7, 8 &amp; 9 · {db.students.length} siswa)
                </option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            {/* Ruang Ujian */}
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                {distributionMode === 'auto_3_rooms'
                  ? 'Pilih Ruang Ujian Aktif'
                  : 'Ruang Ujian & Kode Nomor'}
              </label>
              {distributionMode === 'auto_3_rooms' ? (
                <select
                  aria-label="Pilih Ruang Ujian Otomatis"
                  value={selectedAutoRoom}
                  onChange={(e) => {
                    const val = e.target.value as ExamRoomSelectId;
                    setSelectedAutoRoom(val);
                    if (val !== 'ALL_ROOMS') setRoomName(val);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-pink-700 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                >
                  {distributedRooms.map((r) => (
                    <option key={r.roomName} value={r.roomName}>
                      {r.roomName} ({r.items.length} siswa campuran Kls 7-9)
                    </option>
                  ))}
                  <option value="ALL_ROOMS">
                    Semua Ruang (Ruang 01 – 03 · {db.students.length} siswa)
                  </option>
                </select>
              ) : (
                <div className="flex gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      list="exam-room-presets"
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      placeholder="Ruang 01"
                      className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                    />
                    <datalist id="exam-room-presets">
                      {ROOM_PRESETS.map((r) => (
                        <option key={r} value={r} />
                      ))}
                    </datalist>
                  </div>
                  <input
                    type="text"
                    value={roomCodeCustom}
                    onChange={(e) => setRoomCodeCustom(e.target.value.slice(0, 6))}
                    placeholder={deriveRoomCode(roomName)}
                    title="Kode awalan nomor peserta (opsional, mis. 01 atau R01)"
                    className="w-16 px-2 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono font-bold text-center text-pink-700 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                  />
                </div>
              )}
            </div>

            {/* Nama Ujian */}
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Nama Ujian
              </label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                placeholder="Asesmen Sumatif Akhir Semester"
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
              />
            </div>

            {/* Tahun Ajaran */}
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Tahun Ajaran / Periode
              </label>
              <input
                type="text"
                value={academicYearLabel}
                onChange={(e) => setAcademicYearLabel(e.target.value)}
                placeholder="TA 2026/2027 · Sem. Ganjil"
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
            </div>

            {/* Jabatan Penandatangan */}
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Jabatan Penandatangan
              </label>
              <select
                value={signerTitle}
                onChange={(e) => setSignerTitle(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
              >
                <option value="Kepala Sekolah">Kepala Sekolah</option>
                <option value="Ketua Panitia">Ketua Panitia</option>
                <option value="Ketua Panitia Ujian">Ketua Panitia Ujian</option>
                <option value="Waka Kurikulum">Waka Kurikulum</option>
              </select>
            </div>

            {/* Nama Kepala Sekolah / Ketua Panitia */}
            <div className="lg:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Nama Kepala Sekolah / Ketua Panitia
              </label>
              <input
                type="text"
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder="Contoh: Ust. Ahmad Fauzi, M.Pd."
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
              />
            </div>

            {/* NIP / NBM */}
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                NIP / NBM (Opsional)
              </label>
              <input
                type="text"
                value={signerNip}
                onChange={(e) => setSignerNip(e.target.value)}
                placeholder="19850101..."
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
            </div>

            {/* Tempat & Tanggal Cetak */}
            <div className="lg:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Tempat &amp; Tanggal Cetak
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={printCity}
                  onChange={(e) => setPrintCity(e.target.value)}
                  placeholder="Malang"
                  className="w-28 px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                />
                <div className="relative flex-1 min-w-0">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    value={printDateIso}
                    onChange={(e) => setPrintDateIso(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Unggah Gambar Tanda Tangan / Stempel (Opsional) + Pratinjau */}
            <div className="sm:col-span-2 lg:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#DB2777]" />
                  <span>Tanda Tangan &amp; Stempel Penandatangan (Opsional)</span>
                </label>
                {signerSignatureUrl.trim() !== DEFAULT_ADMIN_SIGNER_SIGNATURE_URL && (
                  <button
                    type="button"
                    onClick={() => {
                      setSignatureUploadError('');
                      persistSignatureValue(DEFAULT_ADMIN_SIGNER_SIGNATURE_URL);
                    }}
                    className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#0284C7] hover:text-[#0369A1] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Gunakan Gambar Bawaan</span>
                  </button>
                )}
              </div>

              <input
                ref={signatureFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleSignatureFileUpload}
                className="hidden"
              />

              <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div
                  className="h-16 sm:w-44 shrink-0 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-2.5 py-1 flex items-center justify-center overflow-hidden"
                  title="Pratinjau Tanda Tangan & Stempel"
                >
                  {commonConfig.signerSignatureUrl && !signaturePreviewBroken ? (
                    <img
                      src={commonConfig.signerSignatureUrl}
                      alt="Pratinjau Tanda Tangan & Stempel"
                      onError={() => setSignaturePreviewBroken(true)}
                      className="max-h-full max-w-full w-auto object-contain mix-blend-multiply"
                    />
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-400 text-center leading-tight">
                      {commonConfig.signerSignatureUrl
                        ? 'Gambar tidak dapat ditampilkan'
                        : 'Belum ada gambar (Tanda tangan basah)'}
                    </span>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={signatureUploading}
                      onClick={() => {
                        setSignatureUploadError('');
                        signatureFileInputRef.current?.click();
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] disabled:opacity-60 text-white text-xs font-bold cursor-pointer shadow-xs"
                    >
                      {signatureUploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {signatureUploading
                          ? 'Memproses Gambar...'
                          : commonConfig.signerSignatureUrl
                            ? 'Ganti Gambar Tanda Tangan'
                            : 'Upload Tanda Tangan / Stempel'}
                      </span>
                    </button>

                    {commonConfig.signerSignatureUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setSignatureUploadError('');
                          persistSignatureValue('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 leading-snug">
                    Pilih file gambar PNG (disarankan berlatar transparan), JPG/JPEG, atau WebP
                    maksimal 5 MB. Tersimpan otomatis dan ikut tercadangkan pada Backup JSON.
                  </p>

                  {signatureUploadError && (
                    <div className="inline-flex items-center gap-1.5 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{signatureUploadError}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 4 Main Document Navigation Tabs */}
        <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center gap-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white shadow-md shadow-pink-500/20'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-pink-50/70 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-pink-100 text-pink-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* =====================================================================
          TAB 1: KARTU PESERTA UJIAN (Original Color Palette Preserved!)
         ===================================================================== */}
      {activeSubTab === 'kartu' && (
        <div className="space-y-4">
          {/* Search & Summary Strip */}
          <div className="cbt-surface rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  readOnlyStudentView
                    ? 'Cari siswa berdasarkan nama, NISN, atau no. peserta...'
                    : 'Cari siswa berdasarkan nama, NISN, username, atau no. peserta...'
                }
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Users className="w-3.5 h-3.5 text-sky-600" />
                <span>
                  <strong>{visibleCardStudents.length}</strong> kartu peserta
                </span>
              </span>
              {!readOnlyStudentView && (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Scissors className="w-3.5 h-3.5 text-violet-600" />
                  <span>
                    Grid Potong:{' '}
                    <strong>
                      {paperSize === 'A4'
                        ? '2×4 (8 kartu/hal A4)'
                        : '2×5 (10 kartu/hal F4)'}
                    </strong>
                  </span>
                </span>
              )}
            </div>
          </div>

          {visibleCardStudents.length === 0 ? (
            <div className="cbt-surface rounded-2xl p-10 text-center text-xs text-slate-500">
              Tidak ada siswa yang sesuai dengan filter kelas / kata kunci pencarian.
            </div>
          ) : (
            <div className="space-y-6">
              {cardPages.map((pageItems, pageIdx) => (
                <div
                  key={`card-page-${pageIdx}`}
                  className="cbt-surface rounded-2xl p-4 sm:p-6 bg-white space-y-4 overflow-x-auto"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pb-2 border-b border-slate-100">
                    <span className="font-bold text-slate-700">
                      Halaman {pageIdx + 1} dari {cardPages.length}
                    </span>
                    <span>
                      {paperSize === 'A4'
                        ? 'Kertas A4 (210 × 297 mm) · 2 kolom × 4 baris (Maks 8 kartu)'
                        : 'Kertas F4 / Folio (215 × 330 mm) · 2 kolom × 5 baris (Maks 10 kartu)'}{' '}
                      · {pageItems.length} kartu terisi
                    </span>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 justify-items-center">
                    {pageItems.map((item) => {
                      const {
                        student,
                        seatNumber,
                        participantNumber,
                        roomName: stuRoomName,
                        photoUrl,
                        initials,
                      } = item;
                      const displayRoom = stuRoomName || commonConfig.roomName;
                      const roomSeatText = `${displayRoom} / Meja ${String(seatNumber).padStart(2, '0')}`;
                      const examSub = [commonConfig.examTitle, commonConfig.academicYearLabel]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <div
                          key={student.id}
                          className="w-[94mm] max-w-full flex flex-col gap-1.5"
                        >
                          {/* Screen-only single card quick print bar */}
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[11px] font-semibold text-slate-500 truncate">
                              #{seatNumber} · {participantNumber} · {student.name}
                            </span>
                            {!readOnlyStudentView && (
                              <button
                                type="button"
                                disabled={isPrinting}
                                onClick={() => handlePrintSingleCard(item)}
                                title={`Cetak kartu satuan — ${student.name}`}
                                className="relative z-10 pointer-events-auto px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-[#DB2777] text-white text-[10px] font-bold inline-flex items-center gap-1 shadow-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Cetak</span>
                              </button>
                            )}
                          </div>

                          {/* Card with original gradient & dashed cut guide */}
                          <div
                            className={`w-[94mm] max-w-full ${
                              paperSize === 'F4' ? 'min-h-[61.5mm]' : 'min-h-[67.5mm]'
                            } rounded-[3mm] border border-dashed border-slate-400 bg-white text-slate-900 flex flex-col justify-between overflow-hidden shadow-sm`}
                          >
                            {/* Header Kartu (Original Pink-Violet-Blue Gradient Preserved) */}
                            <div className="bg-[linear-gradient(135deg,#ec4899_0%,#8b5cf6_50%,#3b82f6_100%)] px-[2.6mm] py-[1.4mm] flex items-center gap-[2mm] text-white shrink-0">
                              <div className="w-[7.4mm] h-[7.4mm] rounded-[1.5mm] bg-white/95 p-[0.5mm] flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                                <SchoolLogo
                                  src={schoolLogoUrl}
                                  alt={appName}
                                  className="w-full h-full rounded-[1mm]"
                                  iconClassName="w-4 h-4 text-[#DB2777]"
                                  paddingClassName="p-0"
                                />
                              </div>
                              <div className="min-w-0 flex-1 leading-tight">
                                <div className="text-[5.4pt] font-bold uppercase tracking-wider text-white/95 truncate">
                                  {schoolName}
                                </div>
                                <div className="text-[8.4pt] font-black uppercase tracking-wide text-white mt-[0.25mm]">
                                  KARTU PESERTA UJIAN
                                </div>
                                {examSub && (
                                  <div className="text-[5.4pt] font-semibold text-white/95 truncate mt-[0.2mm]">
                                    {examSub}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Body: Biodata + Username/Password + Bottom 3x4 Photo & Signer */}
                            <div className="flex-1 px-[2.6mm] py-[1.3mm] flex flex-col justify-between gap-[0.9mm]">
                              {/* Biodata */}
                              <div className="space-y-[0.3mm] text-[6.5pt] leading-[1.18]">
                                <div className="grid grid-cols-[16.5mm_1.8mm_1fr] items-baseline">
                                  <span className="text-slate-500 font-semibold">No. Peserta</span>
                                  <span className="text-slate-400">:</span>
                                  <span className="font-mono font-extrabold text-[#BE185D] truncate">
                                    {participantNumber}
                                  </span>
                                </div>
                                <div className="grid grid-cols-[16.5mm_1.8mm_1fr] items-baseline">
                                  <span className="text-slate-500 font-semibold">Nama Siswa</span>
                                  <span className="text-slate-400">:</span>
                                  <span className="font-extrabold text-slate-900 truncate" title={student.name}>
                                    {student.name}
                                  </span>
                                </div>
                                <div className="grid grid-cols-[1.15fr_0.85fr] gap-[1.5mm]">
                                  <div className="grid grid-cols-[16.5mm_1.8mm_1fr] items-baseline">
                                    <span className="text-slate-500 font-semibold">NISN</span>
                                    <span className="text-slate-400">:</span>
                                    <span className="font-mono font-bold text-slate-800 truncate">
                                      {student.nisn || '-'}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-[8.5mm_1.6mm_1fr] items-baseline">
                                    <span className="text-slate-500 font-semibold">Kelas</span>
                                    <span className="text-slate-400">:</span>
                                    <span className="font-bold text-slate-800 truncate">
                                      {student.className || '-'}
                                    </span>
                                  </div>
                                </div>
                                <div className="grid grid-cols-[16.5mm_1.8mm_1fr] items-baseline">
                                  <span className="text-slate-500 font-semibold">Ruang / Meja</span>
                                  <span className="text-slate-400">:</span>
                                  <span className="font-bold text-slate-800 truncate">
                                    {roomSeatText}
                                  </span>
                                </div>
                              </div>

                              {/* Username & Password (Hidden in Student Read-Only View) */}
                              {!readOnlyStudentView && (
                                <div className="grid grid-cols-2 gap-[1.5mm]">
                                  <div className="rounded-[1.3mm] bg-sky-50 border border-sky-200 px-[1.4mm] py-[0.6mm] flex items-baseline gap-[1mm] min-w-0">
                                    <span className="text-[5pt] font-extrabold uppercase text-sky-700 shrink-0">
                                      USER:
                                    </span>
                                    <span className="font-mono font-extrabold text-[6.5pt] text-slate-900 truncate">
                                      {student.username || student.nisn || '-'}
                                    </span>
                                  </div>
                                  <div className="rounded-[1.3mm] bg-pink-50 border border-pink-200 px-[1.4mm] py-[0.6mm] flex items-baseline gap-[1mm] min-w-0">
                                    <span className="text-[5pt] font-extrabold uppercase text-pink-700 shrink-0">
                                      PASS:
                                    </span>
                                    <span className="font-mono font-extrabold text-[6.5pt] text-slate-900 truncate">
                                      {student.password || '-'}
                                    </span>
                                  </div>
                                </div>
                              )}

                              {/* Bottom Row: Left 3x4 Photo | Right Date & Signer Block */}
                              <div className="flex items-end justify-between gap-[2.4mm] pt-[0.9mm] border-t border-dashed border-slate-300">
                                <CardPhoto3x4
                                  photoUrl={photoUrl}
                                  name={student.name}
                                  initials={initials}
                                  compact={paperSize === 'F4'}
                                />

                                <div className="ml-auto relative flex flex-col items-end text-right text-[5.8pt] leading-[1.18] text-slate-700 pl-[2mm] max-w-[calc(100%-19mm)]">
                                  <div className="relative z-10 text-slate-500">
                                    {commonConfig.printCity}, {dateParts.longDate}
                                  </div>
                                  <div className="relative z-10 font-bold text-slate-900">
                                    {commonConfig.signerTitle}
                                  </div>
                                  <div
                                    className={`relative w-full overflow-visible ${
                                      commonConfig.signerSignatureUrl && !signaturePreviewBroken
                                        ? paperSize === 'F4'
                                          ? 'h-[6.4mm]'
                                          : 'h-[7.5mm]'
                                        : paperSize === 'F4'
                                          ? 'h-[7mm]'
                                          : 'h-[8.2mm]'
                                    }`}
                                  >
                                    {commonConfig.signerSignatureUrl && !signaturePreviewBroken && (
                                      <img
                                        src={commonConfig.signerSignatureUrl}
                                        alt="Tanda Tangan dan Stempel Penandatangan"
                                        onError={() => setSignaturePreviewBroken(true)}
                                        className={`pointer-events-none absolute right-0 top-[68%] -translate-y-1/2 z-[1] ${
                                          paperSize === 'F4' ? 'h-[38px]' : 'h-[44px]'
                                        } max-w-[205px] w-auto object-contain object-right mix-blend-multiply`}
                                      />
                                    )}
                                  </div>
                                  <div className="relative z-10 font-extrabold text-slate-900 underline underline-offset-2">
                                    {commonConfig.signerName || '_______________________'}
                                  </div>
                                  {commonConfig.signerNip && (
                                    <div className="relative z-10 text-[5.2pt] text-slate-500 mt-[0.2mm]">
                                      NIP/NBM. {commonConfig.signerNip}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 2: DAFTAR HADIR PESERTA
         ===================================================================== */}
      {activeSubTab === 'daftar_hadir' && (
        <div className="space-y-4">
          {/* Editable Controls before Printing (Admin Only) */}
          {!readOnlyStudentView && (
            <div className="cbt-surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Hari / Tanggal Ujian
                </label>
                <input
                  type="text"
                  value={attendanceDayDate}
                  onChange={(e) => setAttendanceDayDate(e.target.value)}
                  placeholder="Senin, 23 November 2026"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Mata Pelajaran
                </label>
                <input
                  type="text"
                  list="admin-subject-options"
                  value={attendanceSubject}
                  onChange={(e) => setAttendanceSubject(e.target.value)}
                  placeholder="Contoh: Matematika"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700"
                />
                <datalist id="admin-subject-options">
                  {subjectSuggestions.map((subj) => (
                    <option key={subj} value={subj} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Sesi / Pukul
                </label>
                <input
                  type="text"
                  value={attendanceSessionTime}
                  onChange={(e) => setAttendanceSessionTime(e.target.value)}
                  placeholder="Sesi 1 / 07.30 – 09.00 WIB"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Nama Pengawas Ruang
                </label>
                <input
                  type="text"
                  list="admin-teacher-options"
                  value={attendanceProctorName}
                  onChange={(e) => setAttendanceProctorName(e.target.value)}
                  placeholder="Kosongkan untuk tulis tangan"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700"
                />
                <datalist id="admin-teacher-options">
                  {db.teachers.map((t) => (
                    <option key={t.id} value={t.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  NIP / NBM Pengawas
                </label>
                <input
                  type="text"
                  value={attendanceProctorNip}
                  onChange={(e) => setAttendanceProctorNip(e.target.value)}
                  placeholder="Opsional"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-700"
                />
              </div>
            </div>
          )}

          {/* Printable Formal Sheet Preview */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-10 max-w-4xl mx-auto font-serif text-slate-900">
            <OfficialSchoolKop logoUrl={schoolLogoUrl} />

            <div className="text-center my-4">
              <h3 className="text-base sm:text-lg font-extrabold uppercase tracking-wide underline underline-offset-4">
                DAFTAR HADIR PESERTA UJIAN
              </h3>
              <p className="text-xs sm:text-sm font-bold mt-1">
                {[commonConfig.examTitle, commonConfig.academicYearLabel].filter(Boolean).join(' · ')}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 text-xs sm:text-sm mb-4">
              <div className="grid grid-cols-[110px_12px_1fr]">
                <span className="font-bold">Ruang Ujian</span>
                <span>:</span>
                <span>{commonConfig.roomName}</span>
              </div>
              <div className="grid grid-cols-[110px_12px_1fr]">
                <span className="font-bold">Mata Pelajaran</span>
                <span>:</span>
                <span>{attendanceSubject || '....................................'}</span>
              </div>
              <div className="grid grid-cols-[110px_12px_1fr]">
                <span className="font-bold">Hari / Tanggal</span>
                <span>:</span>
                <span>{attendanceDayDate || dateParts.fullDayDate}</span>
              </div>
              <div className="grid grid-cols-[110px_12px_1fr]">
                <span className="font-bold">Sesi / Pukul</span>
                <span>:</span>
                <span>{attendanceSessionTime}</span>
              </div>
              <div className="grid grid-cols-[110px_12px_1fr]">
                <span className="font-bold">Kelas / Rombel</span>
                <span>:</span>
                <span>{commonConfig.classFilterLabel}</span>
              </div>
              <div className="grid grid-cols-[110px_12px_1fr]">
                <span className="font-bold">Jumlah Peserta</span>
                <span>:</span>
                <span>{assignedStudents.length} siswa</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs sm:text-[13px] border border-slate-900">
                <thead>
                  <tr className="bg-slate-100 text-center font-bold">
                    <th className="border border-slate-900 py-2 px-2 w-10">No</th>
                    <th className="border border-slate-900 py-2 px-2 w-28">No. Peserta</th>
                    <th className="border border-slate-900 py-2 px-3 text-left">Nama Peserta</th>
                    <th className="border border-slate-900 py-2 px-2 w-24">Kelas</th>
                    <th className="border border-slate-900 py-2 px-2" colSpan={2}>
                      Tanda Tangan
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {assignedStudents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="border border-slate-900 py-8 text-center italic text-slate-500"
                      >
                        Belum ada peserta pada kelas / ruang terpilih.
                      </td>
                    </tr>
                  ) : (
                    assignedStudents.map((item, idx) => {
                      const num = idx + 1;
                      const isOdd = num % 2 === 1;
                      return (
                        <tr key={item.student.id}>
                          <td className="border border-slate-900 py-2 px-2 text-center">
                            {num}
                          </td>
                          <td className="border border-slate-900 py-2 px-2 text-center font-mono font-bold text-xs">
                            {item.participantNumber}
                          </td>
                          <td className="border border-slate-900 py-2 px-3">
                            {item.student.name}
                          </td>
                          <td className="border border-slate-900 py-2 px-2 text-center">
                            {item.student.className || '-'}
                          </td>
                          <td className="border border-slate-900 py-2 px-2 w-28 text-[11px] text-slate-500 align-bottom">
                            {isOdd ? `${num}. ......................` : ''}
                          </td>
                          <td className="border border-slate-900 py-2 px-2 w-28 text-[11px] text-slate-500 align-bottom">
                            {!isOdd ? `${num}. ......................` : ''}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row items-start justify-between gap-6 text-xs sm:text-sm">
              <div className="border border-slate-900 p-3 min-w-[240px]">
                <div className="font-bold border-b border-slate-900 pb-1 mb-1.5">
                  Rekapitulasi Kehadiran
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between gap-4">
                    <span>Jumlah Seharusnya</span>
                    <span className="font-bold">: {assignedStudents.length} orang</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span>Jumlah Hadir</span>
                    <span>: .......... orang</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span>Jumlah Tidak Hadir</span>
                    <span>: .......... orang</span>
                  </div>
                </div>
              </div>

              <div className="text-center min-w-[230px] sm:ml-auto">
                <div>
                  {commonConfig.printCity}, {dateParts.longDate}
                </div>
                <div className="font-bold">Pengawas Ruang</div>
                <div className="h-16" />
                <div className="font-bold underline underline-offset-2">
                  {attendanceProctorName.trim() || '( ......................................... )'}
                </div>
                <div className="text-xs mt-0.5">
                  NIP/NBM. {attendanceProctorNip.trim() || '...................................'}
                </div>
              </div>
            </div>

            {commonConfig.signerName && (
              <div className="mt-6 relative text-center text-xs sm:text-sm leading-snug">
                <div className="relative z-10">Mengetahui,</div>
                <div className="relative z-10 font-bold">{commonConfig.signerTitle}</div>
                <div
                  className={`relative overflow-visible ${
                    commonConfig.signerSignatureUrl && !signaturePreviewBroken
                      ? 'h-[50px]'
                      : 'h-14'
                  }`}
                >
                  {commonConfig.signerSignatureUrl && !signaturePreviewBroken && (
                    <img
                      src={commonConfig.signerSignatureUrl}
                      alt="Tanda Tangan dan Stempel Penandatangan"
                      onError={() => setSignaturePreviewBroken(true)}
                      className="pointer-events-none absolute left-1/2 top-[68%] -translate-x-1/2 -translate-y-1/2 z-[1] h-[88px] max-w-[260px] w-auto object-contain mix-blend-multiply"
                    />
                  )}
                </div>
                <div className="relative z-10 font-bold underline underline-offset-2">
                  {commonConfig.signerName}
                </div>
                {commonConfig.signerNip && (
                  <div className="relative z-10 text-xs mt-0.5">NIP/NBM. {commonConfig.signerNip}</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: BERITA ACARA PENYELENGGARAAN UJIAN (FORM ONLINE, TTD & ARSIP)
         ===================================================================== */}
      {activeSubTab === 'berita_acara' && (
        <ExamMinutesWorkspace
          db={db}
          session={session}
          isSuperAdmin={isSuperAdmin}
          readOnlyStudentView={readOnlyStudentView}
          commonConfig={commonConfig}
          assignedStudents={assignedStudents}
          subjectSuggestions={subjectSuggestions}
          roomPresets={ROOM_PRESETS}
          isPrinting={isPrinting}
          onPrintHtml={async (htmlDoc) => {
            if (isPrinting) return;
            setIsPrinting(true);
            try {
              await runPrintDispatch(htmlDoc);
            } finally {
              setIsPrinting(false);
            }
          }}
          onActivePrintBuilderChange={(builder) => {
            minutesPrintBuilderRef.current = builder;
          }}
        />
      )}

      {/* =====================================================================
          TAB 4: DENAH RUANG UJIAN (DILENGKAPI FOTO PROFIL SISWA)
         ===================================================================== */}
      {activeSubTab === 'denah' && (
        <div className="space-y-4">
          {/* Seating Plan Controls (Admin Only) */}
          {!readOnlyStudentView && (
            <div className="cbt-surface rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Jumlah Kolom Meja (Ke Samping)
                  </label>
                  <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                    {[2, 3, 4, 5, 6].map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setSeatingColumns(col)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          seatingColumns === col
                            ? 'bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {col} Kolom
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Pola Urutan Tempat Duduk
                  </label>
                  <select
                    value={seatingSnakeOrder ? 'snake' : 'linear'}
                    onChange={(e) => setSeatingSnakeOrder(e.target.value === 'snake')}
                    className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    <option value="linear">Urut Kiri → Kanan per Baris</option>
                    <option value="snake">Pola Zig-Zag / Ular (Standar Ujian)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Label Meja Pengawas
                  </label>
                  <input
                    type="text"
                    value={seatingProctorLabel}
                    onChange={(e) => setSeatingProctorLabel(e.target.value)}
                    placeholder="Pengawas Ruang"
                    className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700"
                  />
                </div>
              </div>

              <div className="text-xs text-slate-500 font-semibold tabular-nums">
                Total: <strong className="text-slate-900">{assignedStudents.length}</strong> meja ·{' '}
                <strong className="text-slate-900">{seatingRows.length}</strong> baris ×{' '}
                <strong className="text-slate-900">{seatingColumns}</strong> kolom
              </div>
            </div>
          )}

          {/* Printable Formal Seating Plan Sheet Preview */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-9 max-w-5xl mx-auto">
            <OfficialSchoolKop logoUrl={schoolLogoUrl} />

            <div className="text-center my-4 font-serif">
              <h3 className="text-base sm:text-lg font-extrabold uppercase tracking-wide underline underline-offset-4 text-slate-950">
                DENAH TEMPAT DUDUK PESERTA UJIAN
              </h3>
              <p className="text-xs sm:text-sm font-bold text-slate-700 mt-1">
                {commonConfig.roomName} · {commonConfig.classFilterLabel} · {commonConfig.examTitle}
                {commonConfig.academicYearLabel ? ` (${commonConfig.academicYearLabel})` : ''}
              </p>
            </div>

            {/* Classroom Front Stage: Meja Pengawas (Left) | Papan Tulis (Center) | Pintu Masuk (Right) */}
            <div className="grid grid-cols-1 sm:grid-cols-4 items-center gap-3 mb-5">
              <div className="rounded-xl border-2 border-pink-500 bg-pink-50/80 px-3 py-2 text-center shadow-xs">
                <div className="text-xs font-extrabold uppercase tracking-wide text-pink-800">
                  MEJA PENGAWAS
                </div>
                <div className="text-[10.5px] text-slate-600 mt-0.5 truncate">
                  {seatingProctorLabel || 'Pengawas Ruang'}
                </div>
              </div>

              <div className="sm:col-span-2 rounded-xl border-2 border-slate-900 bg-slate-50 px-4 py-3 text-center text-xs sm:text-sm font-extrabold uppercase tracking-widest text-slate-900 shadow-xs">
                PAPAN TULIS (DEPAN)
              </div>

              <div className="rounded-xl border border-dashed border-slate-400 px-3 py-2.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500">
                PINTU MASUK
              </div>
            </div>

            {/* Student Desk Grid */}
            {assignedStudents.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-xs text-slate-500">
                Belum ada peserta pada kelas / ruang terpilih.
              </div>
            ) : (
              <div
                className={`grid gap-3 ${
                  DESK_GRID_COL_CLASSES[seatingColumns] || DESK_GRID_COL_CLASSES[4]
                }`}
              >
                {seatingRows.flat().map((cell, idx) => {
                  if (!cell) {
                    return (
                      <div
                        key={`empty-desk-${idx}`}
                        className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 min-h-[122px] flex items-center justify-center text-[11px] italic text-slate-400"
                      >
                        Meja Kosong
                      </div>
                    );
                  }
                  return (
                    <div
                      key={cell.student.id}
                      className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs flex flex-col"
                    >
                      <div className="bg-gradient-to-r from-pink-100/90 to-sky-100/90 border-b border-slate-200 px-2.5 py-1 flex items-center justify-between gap-1">
                        <span className="text-[10px] font-extrabold uppercase text-pink-800">
                          Meja {String(cell.seatNumber).padStart(2, '0')}
                        </span>
                        <span className="text-[10px] font-mono font-extrabold text-sky-800">
                          {cell.participantNumber}
                        </span>
                      </div>

                      <div className="p-2.5 flex flex-col items-center text-center gap-1.5">
                        <DeskStudentPhoto
                          photoUrl={cell.photoUrl}
                          name={cell.student.name}
                          initials={cell.initials}
                        />
                        <div className="w-full min-w-0">
                          <div
                            className="text-xs font-extrabold text-slate-900 leading-tight line-clamp-2"
                            title={cell.student.name}
                          >
                            {cell.student.name}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 mt-0.5 truncate">
                            {cell.student.className || '-'}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Signatory Footer */}
            <div className="mt-8 flex justify-end font-serif text-xs sm:text-sm text-slate-900">
              <div className="relative text-center min-w-[220px] leading-snug">
                <div className="relative z-10">
                  {commonConfig.printCity}, {dateParts.longDate}
                </div>
                <div className="relative z-10 font-bold">{commonConfig.signerTitle}</div>
                <div
                  className={`relative overflow-visible ${
                    commonConfig.signerSignatureUrl && !signaturePreviewBroken
                      ? 'h-[50px]'
                      : 'h-14'
                  }`}
                >
                  {commonConfig.signerSignatureUrl && !signaturePreviewBroken && (
                    <img
                      src={commonConfig.signerSignatureUrl}
                      alt="Tanda Tangan dan Stempel Penandatangan"
                      onError={() => setSignaturePreviewBroken(true)}
                      className="pointer-events-none absolute left-1/2 top-[68%] -translate-x-1/2 -translate-y-1/2 z-[1] h-[86px] max-w-[250px] w-auto object-contain mix-blend-multiply"
                    />
                  )}
                </div>
                <div className="relative z-10 font-bold underline underline-offset-2">
                  {commonConfig.signerName || '_______________________'}
                </div>
                {commonConfig.signerNip && (
                  <div className="relative z-10 text-xs mt-0.5">NIP/NBM. {commonConfig.signerNip}</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: KARTU MEJA PESERTA UJIAN (Matching Color Palette, Safe for Desk)
         ===================================================================== */}
      {activeSubTab === 'kartu_meja' && (
        <div className="space-y-4">
          {/* Search & Summary Strip */}
          <div className="cbt-surface rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kartu meja berdasarkan nama siswa, NISN, atau no. peserta..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Tag className="w-3.5 h-3.5 text-pink-600" />
                <span>
                  <strong>{visibleCardStudents.length}</strong> kartu meja siap tempel
                </span>
              </span>
              {!readOnlyStudentView && (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Scissors className="w-3.5 h-3.5 text-violet-600" />
                  <span>
                    Grid Potong:{' '}
                    <strong>
                      {paperSize === 'A4'
                        ? '2×5 (10 kartu meja/hal A4)'
                        : '2×6 (12 kartu meja/hal F4)'}
                    </strong>
                  </span>
                </span>
              )}
            </div>
          </div>

          {visibleCardStudents.length === 0 ? (
            <div className="cbt-surface rounded-2xl p-10 text-center text-xs text-slate-500">
              Tidak ada siswa yang sesuai dengan filter ruang / kelas / kata kunci pencarian.
            </div>
          ) : (
            <div className="space-y-6">
              {deskCardPages.map((pageItems, pageIdx) => (
                <div
                  key={`desk-card-page-${pageIdx}`}
                  className="cbt-surface rounded-2xl p-4 sm:p-6 bg-white space-y-4 overflow-x-auto"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pb-2 border-b border-slate-100">
                    <span className="font-bold text-slate-700">
                      Halaman {pageIdx + 1} dari {deskCardPages.length}
                    </span>
                    <span>
                      {paperSize === 'A4'
                        ? 'Kertas A4 (210 × 297 mm) · 2 kolom × 5 baris (Maks 10 kartu meja)'
                        : 'Kertas F4 / Folio (215 × 330 mm) · 2 kolom × 6 baris (Maks 12 kartu meja)'}{' '}
                      · {pageItems.length} kartu meja terisi
                    </span>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 justify-items-center">
                    {pageItems.map((item) => {
                      const {
                        student,
                        seatNumber,
                        participantNumber,
                        roomName: stuRoomName,
                        photoUrl,
                        initials,
                      } = item;
                      const displayRoom = (
                        stuRoomName ||
                        commonConfig.roomName ||
                        'Ruang 01'
                      ).toUpperCase();
                      const seatCode = String(seatNumber).padStart(2, '0');
                      const examSub = [commonConfig.examTitle, commonConfig.academicYearLabel]
                        .filter(Boolean)
                        .join(' · ');
                      const studentUsername =
                        student.username?.trim() || student.nisn?.trim() || '-';
                      const studentPassword = student.password?.trim() || '-';

                      return (
                        <div
                          key={`desk-${student.id}`}
                          className="w-[94mm] max-w-full flex flex-col gap-1.5"
                        >
                          {/* Screen-only single desk card quick print bar */}
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[11px] font-semibold text-slate-500 truncate">
                              Meja {seatCode} · {participantNumber} · {student.name}
                            </span>
                            {!readOnlyStudentView && (
                              <button
                                type="button"
                                disabled={isPrinting}
                                onClick={() => handlePrintSingleDeskCard(item)}
                                title={`Cetak kartu meja satuan — ${student.name}`}
                                className="relative z-10 pointer-events-auto px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-[#DB2777] text-white text-[10px] font-bold inline-flex items-center gap-1 shadow-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Cetak</span>
                              </button>
                            )}
                          </div>

                          {/* Desk Card with matching Pink-Violet-Blue Gradient & Dashed Cut Guide */}
                          <div
                            className={`w-[94mm] max-w-full ${
                              paperSize === 'A4' ? 'min-h-[52mm]' : 'min-h-[50mm]'
                            } rounded-[3mm] border border-dashed border-slate-400 bg-white text-slate-900 flex flex-col justify-between overflow-hidden shadow-sm`}
                          >
                            {/* Header Kartu Meja (Same Gradient Palette as Kartu Peserta Ujian) */}
                            <div className="bg-[linear-gradient(135deg,#ec4899_0%,#8b5cf6_50%,#3b82f6_100%)] px-[2.8mm] py-[1.4mm] flex items-center gap-[2.1mm] text-white shrink-0">
                              <div className="w-[7.4mm] h-[7.4mm] rounded-[1.5mm] bg-white/95 p-[0.55mm] flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                                <SchoolLogo
                                  src={schoolLogoUrl}
                                  alt={appName}
                                  className="w-full h-full rounded-[1mm]"
                                  iconClassName="w-4 h-4 text-[#DB2777]"
                                  paddingClassName="p-0"
                                />
                              </div>
                              <div className="min-w-0 flex-1 leading-tight">
                                <div className="text-[5.3pt] font-bold uppercase tracking-wider text-white/95 truncate">
                                  {schoolName}
                                </div>
                                <div className="text-[8.1pt] font-black uppercase tracking-wide text-white mt-[0.2mm]">
                                  KARTU MEJA PESERTA UJIAN
                                </div>
                                {examSub && (
                                  <div className="text-[5.3pt] font-semibold text-white/95 truncate mt-[0.15mm]">
                                    {examSub}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Body Kartu Meja: Top (Left Photo | Right Badges & Biodata) + Bottom (Username & Password) */}
                            <div className="flex-1 px-[2.8mm] pt-[1.5mm] pb-[1.3mm] flex flex-col justify-between gap-[1.2mm]">
                              <div className="flex items-center gap-[2.6mm]">
                                {/* Left: Student Profile Photo (object-cover object-top) */}
                                <div className="shrink-0 flex flex-col items-center">
                                  <DeskStickerPhoto
                                    photoUrl={photoUrl}
                                    name={student.name}
                                    initials={initials}
                                    compact={paperSize === 'F4'}
                                  />
                                </div>

                                {/* Right: Prominent MEJA & RUANG Badges + Identity */}
                                <div className="flex-1 min-w-0 flex flex-col justify-center gap-[1.1mm]">
                                  <div className="grid grid-cols-[1.15fr_0.85fr] gap-[1.4mm]">
                                    <div className="rounded-[1.5mm] bg-pink-50 border border-pink-400 px-[1.6mm] py-[0.75mm] flex flex-col">
                                      <span className="text-[4.5pt] font-extrabold uppercase tracking-wider text-pink-700 leading-none">
                                        NOMOR MEJA
                                      </span>
                                      <span className="text-[9.6pt] font-black text-pink-900 tracking-tight leading-tight mt-[0.3mm] whitespace-nowrap">
                                        MEJA {seatCode}
                                      </span>
                                    </div>

                                    <div className="rounded-[1.5mm] bg-sky-50 border border-sky-300 px-[1.6mm] py-[0.75mm] flex flex-col min-w-0">
                                      <span className="text-[4.5pt] font-extrabold uppercase tracking-wider text-sky-700 leading-none">
                                        RUANG UJIAN
                                      </span>
                                      <span className="text-[8pt] font-black text-sky-900 tracking-tight leading-tight mt-[0.35mm] truncate">
                                        {displayRoom}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="space-y-[0.42mm] text-[6.7pt] leading-[1.2]">
                                    <div className="grid grid-cols-[15.5mm_1.6mm_1fr] items-baseline">
                                      <span className="text-slate-500 font-semibold">No. Peserta</span>
                                      <span className="text-slate-400">:</span>
                                      <span className="font-mono font-black text-[7.1pt] text-[#BE185D] truncate">
                                        {participantNumber}
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-[15.5mm_1.6mm_1fr] items-baseline">
                                      <span className="text-slate-500 font-semibold">Nama Siswa</span>
                                      <span className="text-slate-400">:</span>
                                      <span
                                        className="font-extrabold text-[7.1pt] text-slate-900 truncate"
                                        title={student.name}
                                      >
                                        {student.name}
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-[15.5mm_1.6mm_1fr] items-baseline">
                                      <span className="text-slate-500 font-semibold">NISN</span>
                                      <span className="text-slate-400">:</span>
                                      <span className="font-mono font-bold text-slate-800 truncate">
                                        {student.nisn || '-'}
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-[15.5mm_1.6mm_1fr] items-baseline">
                                      <span className="text-slate-500 font-semibold">Kelas</span>
                                      <span className="text-slate-400">:</span>
                                      <span className="font-bold text-slate-800 truncate">
                                        {student.className || '-'}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Username & Password Login Strip (Hidden in Student Read-Only View) */}
                              {!readOnlyStudentView && (
                                <div className="grid grid-cols-2 gap-[1.6mm] shrink-0">
                                  <div className="rounded-[1.3mm] bg-sky-50 border border-sky-200 px-[1.6mm] py-[0.7mm] flex items-baseline gap-[1mm] min-w-0">
                                    <span className="text-[4.9pt] font-extrabold uppercase text-sky-700 shrink-0">
                                      USERNAME:
                                    </span>
                                    <span
                                      className="font-mono font-extrabold text-[6.7pt] text-slate-900 truncate"
                                      title={studentUsername}
                                    >
                                      {studentUsername}
                                    </span>
                                  </div>
                                  <div className="rounded-[1.3mm] bg-pink-50 border border-pink-200 px-[1.6mm] py-[0.7mm] flex items-baseline gap-[1mm] min-w-0">
                                    <span className="text-[4.9pt] font-extrabold uppercase text-pink-700 shrink-0">
                                      PASSWORD:
                                    </span>
                                    <span
                                      className="font-mono font-extrabold text-[6.7pt] text-slate-900 truncate"
                                      title={studentPassword}
                                    >
                                      {studentPassword}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Footer Strip */}
                            <div className="px-[2.8mm] py-[0.85mm] border-t border-dashed border-slate-300 bg-slate-50 text-[4.8pt] font-bold text-slate-500 tracking-wide flex items-center justify-between shrink-0">
                              <span>TEMPELKAN KARTU INI DI SUDUT MEJA PESERTA UJIAN</span>
                              <span className="font-mono font-extrabold text-slate-700">
                                {displayRoom} · MEJA {seatCode}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 6: TATA TERTIB PESERTA (SIAP CETAK A4 PORTRAIT)
         ===================================================================== */}
      {activeSubTab === 'tata_tertib_peserta' && (
        <ExamRulesDocumentView
          docType="peserta"
          assessmentName={commonConfig.examTitle}
          academicYear={commonConfig.academicYearLabel}
          signerTitle={commonConfig.signerTitle}
          signerName={commonConfig.signerName}
          signerNip={commonConfig.signerNip}
          signerSignatureUrl={commonConfig.signerSignatureUrl}
          printCity={commonConfig.printCity}
          printDateIso={commonConfig.printDateIso}
          schoolLogoUrl={commonConfig.schoolLogoUrl}
          readOnlyStudentView={readOnlyStudentView}
          isPrinting={isPrinting}
          onPrintA4={() => void handlePrintActiveTab()}
        />
      )}

      {/* =====================================================================
          TAB 7: TATA TERTIB PENGAWAS (SIAP CETAK 1 HALAMAN A4 PORTRAIT)
         ===================================================================== */}
      {activeSubTab === 'tata_tertib_pengawas' && (
        <ExamRulesDocumentView
          docType="pengawas"
          assessmentName={commonConfig.examTitle}
          academicYear={commonConfig.academicYearLabel}
          signerTitle={commonConfig.signerTitle}
          signerName={commonConfig.signerName}
          signerNip={commonConfig.signerNip}
          signerSignatureUrl={commonConfig.signerSignatureUrl}
          printCity={commonConfig.printCity}
          printDateIso={commonConfig.printDateIso}
          schoolLogoUrl={commonConfig.schoolLogoUrl}
          readOnlyStudentView={readOnlyStudentView}
          isPrinting={isPrinting}
          onPrintA4={() => void handlePrintActiveTab()}
        />
      )}
    </div>
  );
};
