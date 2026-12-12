import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Edit3,
  Eye,
  FileSignature,
  Filter,
  Loader2,
  PenLine,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { AuthSession, CbtDatabase, ExamMinuteRecord } from '../types';
import {
  deleteExamMinuteFromSupabase,
  EXAM_MINUTES_SETUP_SQL,
  fetchExamMinutesFromSupabase,
  saveExamMinuteToSupabase,
} from '../lib/supabaseDb';
import {
  buildMinutesPrintHtml,
  getTodayIsoDate,
  OFFICIAL_KOP_LINES,
  parseIndonesianDateParts,
  type AdminPrintCommonConfig,
  type MinutesPrintConfig,
  type SeatAssignedStudent,
} from '../utils/examAdminPrint';
import { DEFAULT_SCHOOL_LOGO_URL } from './SchoolLogo';
import { SignaturePadField } from './SignaturePadField';

interface ExamMinutesWorkspaceProps {
  db: CbtDatabase;
  session?: AuthSession;
  isSuperAdmin?: boolean;
  readOnlyStudentView?: boolean;
  commonConfig: AdminPrintCommonConfig;
  assignedStudents: SeatAssignedStudent[];
  subjectSuggestions: string[];
  roomPresets: string[];
  isPrinting: boolean;
  onPrintHtml: (htmlDoc: string) => Promise<void>;
  onActivePrintBuilderChange?: (builder: () => string) => void;
}

const DEFAULT_INCIDENT_NOTE =
  'Pelaksanaan ujian berlangsung dengan tertib, aman, dan lancar.';

const QUICK_ROOM_OPTIONS = ['Ruang 01', 'Ruang 02', 'Ruang 03', 'Ruang 04', 'Ruang 05', 'Lab Komputer'];

/* ============================================================================
 * OFFICIAL SCHOOL KOP (IDENTICAL TO SMP 'AISYIYAH BOARDING SCHOOL MALANG)
 * ========================================================================== */

const OfficialKopHeader: React.FC<{ logoUrl: string }> = ({ logoUrl }) => {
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

        <div className="hidden sm:block w-14 shrink-0" aria-hidden="true" />
      </div>

      <div className="mt-2.5">
        <div className="border-t-[3px] border-slate-900" />
        <div className="border-t border-slate-900 mt-[2.5px]" />
      </div>
    </header>
  );
};

/* ============================================================================
 * REUSABLE OFFICIAL BERITA ACARA SHEET PREVIEW (WITH DIGITAL SIGNATURES)
 * ========================================================================== */

const OfficialMinutesDocumentSheet: React.FC<{
  logoUrl: string;
  schoolName: string;
  examTitle: string;
  academicYearLabel: string;
  dayName: string;
  examDateIso: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  roomLabel: string;
  expectedCount: number;
  presentCount: number;
  absentCount: number;
  absentNumbersText: string;
  incidentNotes: string;
  printCity: string;
  proctor1Name: string;
  proctor1Nip: string;
  proctor1Signature: string;
  proctor2Name: string;
  proctor2Nip: string;
  proctor2Signature: string;
  signerTitle: string;
  signerName: string;
  signerNip: string;
  signerSignatureUrl?: string;
}> = ({
  logoUrl,
  schoolName,
  examTitle,
  academicYearLabel,
  dayName,
  examDateIso,
  startTime,
  endTime,
  subjectName,
  roomLabel,
  expectedCount,
  presentCount,
  absentCount,
  absentNumbersText,
  incidentNotes,
  printCity,
  proctor1Name,
  proctor1Nip,
  proctor1Signature,
  proctor2Name,
  proctor2Nip,
  proctor2Signature,
  signerTitle,
  signerName,
  signerNip,
  signerSignatureUrl = '',
}) => {
  const parts = useMemo(() => parseIndonesianDateParts(examDateIso), [examDateIso]);
  const displayDay = dayName.trim() || parts.dayName;
  const resolvedSignerSigUrl = signerSignatureUrl.trim();
  const [signerSigBroken, setSignerSigBroken] = useState(false);

  useEffect(() => {
    setSignerSigBroken(false);
  }, [resolvedSignerSigUrl]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-10 max-w-4xl mx-auto font-serif text-slate-900 space-y-4 text-sm leading-relaxed">
      <OfficialKopHeader logoUrl={logoUrl} />

      <div className="text-center my-4">
        <h3 className="text-base sm:text-lg font-extrabold uppercase tracking-wide underline underline-offset-4">
          BERITA ACARA PENYELENGGARAAN UJIAN
        </h3>
        <p className="text-xs sm:text-sm font-bold mt-1">
          {[examTitle.trim(), academicYearLabel.trim()].filter(Boolean).join(' · ')}
        </p>
      </div>

      <p className="text-justify">
        Pada hari ini <strong>{displayDay}</strong> tanggal{' '}
        <strong>{parts.dayNum}</strong> bulan{' '}
        <strong>{parts.monthName}</strong> tahun{' '}
        <strong>{parts.yearNum}</strong>, telah diselenggarakan{' '}
        <strong>{examTitle.trim() || 'Asesmen Sumatif Akhir Semester'}</strong>
        {academicYearLabel.trim() ? (
          <>
            {' '}
            <strong>{academicYearLabel.trim()}</strong>
          </>
        ) : null}{' '}
        di <strong>{schoolName}</strong> mulai pukul{' '}
        <strong>{startTime.trim() || '07.30'}</strong> sampai dengan pukul{' '}
        <strong>{endTime.trim() || '09.00'}</strong> WIB, dengan rincian sebagai berikut:
      </p>

      <div className="space-y-1.5">
        {[
          ['1.', 'Mata Pelajaran', subjectName.trim() || '..................................................'],
          ['2.', 'Ruang Ujian / Kelas', roomLabel.trim() || 'Ruang 01'],
          ['3.', 'Jumlah Peserta Seharusnya', `${expectedCount} orang`],
          ['4.', 'Jumlah Peserta Hadir', `${presentCount} orang`],
          ['5.', 'Jumlah Peserta Tidak Hadir', `${absentCount} orang`],
          ['6.', 'Nomor / Nama Peserta Tidak Hadir', absentNumbersText.trim() || '-'],
        ].map(([num, label, val]) => (
          <div
            key={num}
            className="grid grid-cols-[24px_215px_14px_1fr] items-baseline gap-y-1"
          >
            <span>{num}</span>
            <span>{label}</span>
            <span>:</span>
            <span className="font-bold border-b border-dotted border-slate-400 pb-0.5 break-words">
              {val}
            </span>
          </div>
        ))}
      </div>

      <div className="pt-1">
        <div className="font-bold mb-1.5">
          7. Catatan Kejadian Selama Pelaksanaan Ujian:
        </div>
        <div className="border border-slate-900 min-h-[96px] p-3 whitespace-pre-wrap">
          {incidentNotes.trim() ? (
            incidentNotes
          ) : (
            <div className="space-y-6 pt-3">
              <div className="border-b border-dotted border-slate-400" />
              <div className="border-b border-dotted border-slate-400" />
              <div className="border-b border-dotted border-slate-400" />
            </div>
          )}
        </div>
      </div>

      <p className="text-justify">
        Demikian berita acara penyelenggaraan ujian ini dibuat dengan sebenar-benarnya untuk dapat dipergunakan sebagaimana mestinya.
      </p>

      <div className="text-right pt-2 pr-4">
        {printCity.trim() || 'Malang'}, {parts.longDate}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-2 text-center leading-snug">
        <div className="relative">
          <div className="relative z-10 font-bold">Pengawas Ruang I</div>
          <div className="relative h-14 overflow-visible">
            {proctor1Signature && proctor1Signature.startsWith('data:image/') ? (
              <img
                src={proctor1Signature}
                alt="Tanda Tangan Pengawas Ruang I"
                className="pointer-events-none absolute left-1/2 top-[65%] -translate-x-1/2 -translate-y-1/2 z-[1] h-[80px] max-w-[210px] w-auto object-contain mix-blend-multiply"
              />
            ) : null}
          </div>
          <div className="relative z-10 font-bold underline underline-offset-2">
            {proctor1Name.trim() || '( ......................................... )'}
          </div>
          <div className="relative z-10 text-xs mt-0.5">
            NIP/NBM. {proctor1Nip.trim() || '...................................'}
          </div>
        </div>

        <div className="relative">
          <div className="relative z-10 font-bold">Pengawas Ruang II</div>
          <div className="relative h-14 overflow-visible">
            {proctor2Signature && proctor2Signature.startsWith('data:image/') ? (
              <img
                src={proctor2Signature}
                alt="Tanda Tangan Pengawas Ruang II"
                className="pointer-events-none absolute left-1/2 top-[65%] -translate-x-1/2 -translate-y-1/2 z-[1] h-[80px] max-w-[210px] w-auto object-contain mix-blend-multiply"
              />
            ) : null}
          </div>
          <div className="relative z-10 font-bold underline underline-offset-2">
            {proctor2Name.trim() || '( ......................................... )'}
          </div>
          <div className="relative z-10 text-xs mt-0.5">
            NIP/NBM. {proctor2Nip.trim() || '...................................'}
          </div>
        </div>
      </div>

      {signerName.trim() && (
        <div className="pt-5 relative text-center leading-snug">
          <div className="relative z-10">Mengetahui,</div>
          <div className="relative z-10 font-bold">{signerTitle.trim() || 'Kepala Sekolah'}</div>
          <div
            className={`relative overflow-visible ${
              resolvedSignerSigUrl && !signerSigBroken ? 'h-[50px]' : 'h-14'
            }`}
          >
            {resolvedSignerSigUrl && !signerSigBroken && (
              <img
                src={resolvedSignerSigUrl}
                alt="Tanda Tangan dan Stempel Penandatangan"
                onError={() => setSignerSigBroken(true)}
                className="pointer-events-none absolute left-1/2 top-[68%] -translate-x-1/2 -translate-y-1/2 z-[1] h-[88px] max-w-[260px] w-auto object-contain mix-blend-multiply"
              />
            )}
          </div>
          <div className="relative z-10 font-bold underline underline-offset-2">
            {signerName.trim()}
          </div>
          {signerNip.trim() && (
            <div className="relative z-10 text-xs mt-0.5">NIP/NBM. {signerNip.trim()}</div>
          )}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * MAIN INTERACTIVE WORKSPACE: MODE 1 (ONLINE FORM + TTD) & MODE 2 (ARCHIVE)
 * ========================================================================== */

export const ExamMinutesWorkspace: React.FC<ExamMinutesWorkspaceProps> = ({
  db,
  session,
  isSuperAdmin = false,
  readOnlyStudentView = false,
  commonConfig,
  assignedStudents,
  subjectSuggestions,
  roomPresets,
  isPrinting,
  onPrintHtml,
  onActivePrintBuilderChange,
}) => {
  const [workspaceMode, setWorkspaceMode] = useState<'form' | 'archive'>('form');

  // Identify current staff member for creator ownership & auto-prefill
  const matchedTeacher = useMemo(() => {
    if (!session) return null;
    return (
      db.teachers.find(
        (t) =>
          (session.teacherId && t.id === session.teacherId) ||
          (session.username && t.username.toLowerCase() === session.username.toLowerCase()) ||
          (session.name && t.name.toLowerCase() === session.name.toLowerCase())
      ) ?? null
    );
  }, [db.teachers, session]);

  const currentUserId = useMemo(() => {
    if (matchedTeacher?.id) return matchedTeacher.id;
    if (session?.teacherId) return session.teacherId;
    if (session?.username) return session.username;
    return session?.name || 'admin';
  }, [matchedTeacher, session]);

  const currentUserName = useMemo(() => {
    if (matchedTeacher?.name) return matchedTeacher.name;
    return session?.name || db.settings.adminName || 'Pengawas';
  }, [matchedTeacher, session, db.settings.adminName]);

  // Mode 1 Form State
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [editingRecordExamName, setEditingRecordExamName] = useState<string>('');
  const [examDateIso, setExamDateIso] = useState<string>(() => commonConfig.printDateIso || getTodayIsoDate());
  const [dayName, setDayName] = useState<string>(
    () => parseIndonesianDateParts(commonConfig.printDateIso || getTodayIsoDate()).dayName
  );
  const [startTime, setStartTime] = useState<string>('07.30');
  const [endTime, setEndTime] = useState<string>('09.00');
  const [subjectName, setSubjectName] = useState<string>(() => subjectSuggestions[0] || '');
  const [roomName, setRoomName] = useState<string>(
    () =>
      commonConfig.roomName && !commonConfig.roomName.startsWith('Semua')
        ? commonConfig.roomName
        : 'Ruang 01'
  );
  const [roomManuallyEdited, setRoomManuallyEdited] = useState<boolean>(false);

  const [expectedCountStr, setExpectedCountStr] = useState<string>(() =>
    String(assignedStudents.length || 20)
  );
  const [presentCountStr, setPresentCountStr] = useState<string>(() =>
    String(assignedStudents.length || 20)
  );
  const [absentCountStr, setAbsentCountStr] = useState<string>('0');
  const [absentStudentsText, setAbsentStudentsText] = useState<string>('-');
  const [selectedAbsentIds, setSelectedAbsentIds] = useState<string[]>([]);
  const [countsManuallyEdited, setCountsManuallyEdited] = useState<boolean>(false);
  const [incidentNotes, setIncidentNotes] = useState<string>(DEFAULT_INCIDENT_NOTE);

  const [proctor1Name, setProctor1Name] = useState<string>(() =>
    !isSuperAdmin && matchedTeacher?.name ? matchedTeacher.name : ''
  );
  const [proctor1Nip, setProctor1Nip] = useState<string>(() =>
    !isSuperAdmin && matchedTeacher?.nip ? matchedTeacher.nip : ''
  );
  const [proctor1Signature, setProctor1Signature] = useState<string>('');

  const [proctor2Name, setProctor2Name] = useState<string>('');
  const [proctor2Nip, setProctor2Nip] = useState<string>('');
  const [proctor2Signature, setProctor2Signature] = useState<string>('');

  // Archive State (Mode 2)
  const [archives, setArchives] = useState<ExamMinuteRecord[]>([]);
  const [loadingArchives, setLoadingArchives] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteRecord, setConfirmDeleteRecord] = useState<ExamMinuteRecord | null>(null);
  const [previewArchiveRecord, setPreviewArchiveRecord] = useState<ExamMinuteRecord | null>(null);

  // Filters for Archive Mode
  const [filterRoom, setFilterRoom] = useState<string>('ALL');
  const [filterSubject, setFilterSubject] = useState<string>('ALL');
  const [archiveSearch, setArchiveSearch] = useState<string>('');

  // Status / SQL setup notice
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [needsTableSetup, setNeedsTableSetup] = useState<boolean>(false);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);

  // Sync room & default counts when top room selector changes (unless user already edited or is editing archive)
  useEffect(() => {
    if (editingRecordId) return;
    if (!roomManuallyEdited && commonConfig.roomName) {
      setRoomName(
        commonConfig.roomName.startsWith('Semua') ? 'Ruang 01' : commonConfig.roomName
      );
    }
    if (!countsManuallyEdited) {
      const total = assignedStudents.length;
      setExpectedCountStr(String(total));
      setPresentCountStr(String(total));
      setAbsentCountStr('0');
      setSelectedAbsentIds([]);
      setAbsentStudentsText('-');
    }
  }, [
    commonConfig.roomName,
    assignedStudents.length,
    editingRecordId,
    roomManuallyEdited,
    countsManuallyEdited,
  ]);

  const loadArchives = useCallback(async () => {
    setLoadingArchives(true);
    try {
      const res = await fetchExamMinutesFromSupabase();
      setArchives(res.items);
      if (res.needsTableSetup) {
        setNeedsTableSetup(true);
      } else {
        setNeedsTableSetup(false);
        if (res.cloudError) {
          setStatusMessage({
            tone: 'warning',
            text: `Gagal memuat arsip dari Supabase (exam_minutes): ${res.cloudError}`,
          });
        }
      }
    } finally {
      setLoadingArchives(false);
    }
  }, []);

  useEffect(() => {
    if (!readOnlyStudentView) {
      void loadArchives();
    }
  }, [loadArchives, readOnlyStudentView]);

  useEffect(() => {
    if (!statusMessage) return;
    const t = window.setTimeout(() => setStatusMessage(null), 7000);
    return () => window.clearTimeout(t);
  }, [statusMessage]);

  const parsedExpected = Math.max(0, Math.round(Number(expectedCountStr) || 0));
  const parsedPresent = Math.max(0, Math.round(Number(presentCountStr) || 0));
  const parsedAbsent = Math.max(0, Math.round(Number(absentCountStr) || 0));

  const examDateParts = useMemo(() => parseIndonesianDateParts(examDateIso), [examDateIso]);

  const handleDateChange = (nextIso: string) => {
    setExamDateIso(nextIso);
    const nextParts = parseIndonesianDateParts(nextIso);
    setDayName(nextParts.dayName);
  };

  const handleExpectedChange = (val: string) => {
    setCountsManuallyEdited(true);
    setExpectedCountStr(val);
    const exp = Math.max(0, Math.round(Number(val) || 0));
    const pres = Math.max(0, Math.min(exp, Math.round(Number(presentCountStr) || 0)));
    setPresentCountStr(String(pres));
    setAbsentCountStr(String(Math.max(0, exp - pres)));
  };

  const handlePresentChange = (val: string) => {
    setCountsManuallyEdited(true);
    setPresentCountStr(val);
    const exp = Math.max(0, Math.round(Number(expectedCountStr) || 0));
    const pres = Math.max(0, Math.round(Number(val) || 0));
    setAbsentCountStr(String(Math.max(0, exp - pres)));
  };

  const handleAbsentCountChange = (val: string) => {
    setCountsManuallyEdited(true);
    setAbsentCountStr(val);
  };

  const toggleAbsentStudentChip = (item: SeatAssignedStudent) => {
    setCountsManuallyEdited(true);
    const exists = selectedAbsentIds.includes(item.student.id);
    const nextIds = exists
      ? selectedAbsentIds.filter((id) => id !== item.student.id)
      : [...selectedAbsentIds, item.student.id];
    setSelectedAbsentIds(nextIds);

    const absentItems = assignedStudents.filter((st) => nextIds.includes(st.student.id));
    const exp = Math.max(parsedExpected, assignedStudents.length);
    const absCnt = absentItems.length;
    setExpectedCountStr(String(exp));
    setAbsentCountStr(String(absCnt));
    setPresentCountStr(String(Math.max(0, exp - absCnt)));
    setAbsentStudentsText(
      absCnt === 0
        ? '-'
        : absentItems.map((st) => `${st.participantNumber} (${st.student.name})`).join(', ')
    );
  };

  const handleTeacherAutofill = (slot: 1 | 2, typedName: string) => {
    if (slot === 1) {
      setProctor1Name(typedName);
      const found = db.teachers.find(
        (t) => t.name.trim().toLowerCase() === typedName.trim().toLowerCase()
      );
      if (found?.nip && !proctor1Nip.trim()) {
        setProctor1Nip(found.nip);
      }
    } else {
      setProctor2Name(typedName);
      const found = db.teachers.find(
        (t) => t.name.trim().toLowerCase() === typedName.trim().toLowerCase()
      );
      if (found?.nip && !proctor2Nip.trim()) {
        setProctor2Nip(found.nip);
      }
    }
  };

  const buildCurrentPrintHtml = useCallback(
    (forceA4 = true) => {
      const effectiveCommon: AdminPrintCommonConfig = {
        ...commonConfig,
        paperSize: forceA4 ? 'A4' : commonConfig.paperSize,
        roomName: roomName.trim() || commonConfig.roomName || 'Ruang 01',
        printDateIso: examDateIso || commonConfig.printDateIso,
      };
      const minutesCfg: MinutesPrintConfig = {
        dayName: dayName.trim() || examDateParts.dayName,
        dateNumber: examDateParts.dayNum,
        monthName: examDateParts.monthName,
        yearNumber: examDateParts.yearNum,
        longDateLabel: examDateParts.longDate,
        startTime: startTime.trim() || '07.30',
        endTime: endTime.trim() || '09.00',
        subjectName: subjectName.trim(),
        roomLabel: roomName.trim() || 'Ruang 01',
        expectedCount: parsedExpected,
        presentCount: parsedPresent,
        absentCount: parsedAbsent,
        absentNumbersText: absentStudentsText.trim() || '-',
        incidentNotes,
        proctor1Name,
        proctor1Nip,
        proctor1Signature,
        proctor2Name,
        proctor2Nip,
        proctor2Signature,
      };
      return buildMinutesPrintHtml(effectiveCommon, minutesCfg);
    },
    [
      commonConfig,
      roomName,
      examDateIso,
      dayName,
      examDateParts,
      startTime,
      endTime,
      subjectName,
      parsedExpected,
      parsedPresent,
      parsedAbsent,
      absentStudentsText,
      incidentNotes,
      proctor1Name,
      proctor1Nip,
      proctor1Signature,
      proctor2Name,
      proctor2Nip,
      proctor2Signature,
    ]
  );

  const buildRecordPrintHtml = useCallback(
    (record: ExamMinuteRecord) => {
      const parts = parseIndonesianDateParts(record.examDate);
      const effectiveCommon: AdminPrintCommonConfig = {
        ...commonConfig,
        paperSize: 'A4',
        examTitle: record.examTitle || commonConfig.examTitle,
        academicYearLabel: record.academicYear || commonConfig.academicYearLabel,
        roomName: record.roomName || 'Ruang 01',
        signerTitle: record.signerTitle || commonConfig.signerTitle,
        signerName: record.signerName || commonConfig.signerName,
        signerNip: record.signerNip || commonConfig.signerNip,
        printCity: record.printCity || commonConfig.printCity,
        printDateIso: record.examDate || commonConfig.printDateIso,
      };
      const minutesCfg: MinutesPrintConfig = {
        dayName: record.dayName || parts.dayName,
        dateNumber: parts.dayNum,
        monthName: parts.monthName,
        yearNumber: parts.yearNum,
        longDateLabel: parts.longDate,
        startTime: record.startTime || '07.30',
        endTime: record.endTime || '09.00',
        subjectName: record.subjectName,
        roomLabel: record.roomName || 'Ruang 01',
        expectedCount: record.expectedCount,
        presentCount: record.presentCount,
        absentCount: record.absentCount,
        absentNumbersText: record.absentStudents || '-',
        incidentNotes: record.incidentNotes,
        proctor1Name: record.proctor1Name,
        proctor1Nip: record.proctor1Nip,
        proctor1Signature: record.proctor1Signature,
        proctor2Name: record.proctor2Name,
        proctor2Nip: record.proctor2Nip,
        proctor2Signature: record.proctor2Signature,
      };
      return buildMinutesPrintHtml(effectiveCommon, minutesCfg);
    },
    [commonConfig]
  );

  // Sync top-bar primary Print button with active Berita Acara state
  useEffect(() => {
    if (!onActivePrintBuilderChange) return;
    onActivePrintBuilderChange(() =>
      previewArchiveRecord ? buildRecordPrintHtml(previewArchiveRecord) : buildCurrentPrintHtml(false)
    );
  }, [onActivePrintBuilderChange, buildCurrentPrintHtml, buildRecordPrintHtml, previewArchiveRecord]);

  const resetFormToNew = () => {
    const today = getTodayIsoDate();
    setEditingRecordId(null);
    setEditingRecordExamName('');
    setExamDateIso(today);
    setDayName(parseIndonesianDateParts(today).dayName);
    setStartTime('07.30');
    setEndTime('09.00');
    setSubjectName(subjectSuggestions[0] || '');
    setRoomManuallyEdited(false);
    setRoomName(
      commonConfig.roomName && !commonConfig.roomName.startsWith('Semua')
        ? commonConfig.roomName
        : 'Ruang 01'
    );
    setCountsManuallyEdited(false);
    setExpectedCountStr(String(assignedStudents.length || 20));
    setPresentCountStr(String(assignedStudents.length || 20));
    setAbsentCountStr('0');
    setSelectedAbsentIds([]);
    setAbsentStudentsText('-');
    setIncidentNotes(DEFAULT_INCIDENT_NOTE);
    setProctor1Name(!isSuperAdmin && matchedTeacher?.name ? matchedTeacher.name : '');
    setProctor1Nip(!isSuperAdmin && matchedTeacher?.nip ? matchedTeacher.nip : '');
    setProctor1Signature('');
    setProctor2Name('');
    setProctor2Nip('');
    setProctor2Signature('');
  };

  const handleSaveToArchive = async () => {
    if (!subjectName.trim()) {
      setStatusMessage({
        tone: 'error',
        text: 'Mohon isi Mata Pelajaran terlebih dahulu sebelum menyimpan berita acara.',
      });
      return;
    }
    if (!roomName.trim()) {
      setStatusMessage({
        tone: 'error',
        text: 'Mohon isi Ruang Ujian / Kelas terlebih dahulu.',
      });
      return;
    }

    setSaving(true);
    setStatusMessage(null);
    try {
      const resolvedExamName =
        editingRecordExamName.trim() ||
        commonConfig.examTitle.trim() ||
        'SUMATIF AKHIR TAHUN';
      const result = await saveExamMinuteToSupabase({
        id: editingRecordId ?? undefined,
        examName: resolvedExamName,
        examTitle: resolvedExamName,
        academicYear: commonConfig.academicYearLabel.trim(),
        examDate: examDateIso.trim() || getTodayIsoDate(),
        dayName: dayName.trim() || examDateParts.dayName,
        startTime: startTime.trim() || '07.30',
        endTime: endTime.trim() || '09.00',
        subjectName: subjectName.trim() || 'Umum',
        roomName: roomName.trim() || 'Ruang 01',
        expectedCount: parsedExpected,
        presentCount: parsedPresent,
        absentCount: parsedAbsent,
        absentStudents: absentStudentsText.trim() || '-',
        incidentNotes,
        proctor1Name: proctor1Name.trim(),
        proctor1Nip: proctor1Nip.trim(),
        proctor1Signature,
        proctor2Name: proctor2Name.trim(),
        proctor2Nip: proctor2Nip.trim(),
        proctor2Signature,
        signerTitle: commonConfig.signerTitle.trim() || 'Kepala Sekolah',
        signerName: commonConfig.signerName.trim(),
        signerNip: commonConfig.signerNip.trim(),
        printCity: commonConfig.printCity.trim() || 'Malang',
        createdById: currentUserId,
        createdByName: currentUserName,
      });

      setArchives((prev) => {
        const filtered = prev.filter((item) => item.id !== result.record.id);
        return [result.record, ...filtered].sort((a, b) =>
          (b.examDate + b.createdAt).localeCompare(a.examDate + a.createdAt)
        );
      });

      const wasEditing = Boolean(editingRecordId);
      setEditingRecordId(result.record.id);

      if (result.syncedToCloud) {
        setNeedsTableSetup(false);
        setStatusMessage({
          tone: 'success',
          text: wasEditing
            ? 'Berhasil! Revisi Berita Acara & tanda tangan digital telah diperbarui di Supabase (exam_minutes).'
            : 'Berhasil! Berita Acara & tanda tangan digital telah tersimpan ke Arsip Supabase (exam_minutes).',
        });
      } else {
        setNeedsTableSetup(Boolean(result.needsTableSetup));
        setStatusMessage({
          tone: result.needsTableSetup ? 'warning' : 'error',
          text: result.needsTableSetup
            ? `Tabel Supabase "exam_minutes" belum ditemukan (${result.cloudError || '42P01'}). Data disimpan sementara di perangkat — salin & jalankan SQL di bawah.`
            : `Gagal sinkron ke Supabase (exam_minutes): ${result.cloudError || 'Periksa izin RLS / koneksi Supabase.'} Data diamankan sementara di perangkat ini.`,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleEditArchiveRecord = (record: ExamMinuteRecord) => {
    setEditingRecordId(record.id);
    setEditingRecordExamName(record.examTitle?.trim() || '');
    setExamDateIso(record.examDate || getTodayIsoDate());
    setDayName(record.dayName || parseIndonesianDateParts(record.examDate).dayName);
    setStartTime(record.startTime || '07.30');
    setEndTime(record.endTime || '09.00');
    setSubjectName(record.subjectName || '');
    setRoomManuallyEdited(true);
    setRoomName(record.roomName || 'Ruang 01');
    setCountsManuallyEdited(true);
    setExpectedCountStr(String(record.expectedCount));
    setPresentCountStr(String(record.presentCount));
    setAbsentCountStr(String(record.absentCount));
    setSelectedAbsentIds([]);
    setAbsentStudentsText(record.absentStudents || '-');
    setIncidentNotes(record.incidentNotes || '');
    setProctor1Name(record.proctor1Name || '');
    setProctor1Nip(record.proctor1Nip || '');
    setProctor1Signature(record.proctor1Signature || '');
    setProctor2Name(record.proctor2Name || '');
    setProctor2Nip(record.proctor2Nip || '');
    setProctor2Signature(record.proctor2Signature || '');
    setPreviewArchiveRecord(null);
    setWorkspaceMode('form');
    setStatusMessage({
      tone: 'success',
      text: `Memuat arsip Berita Acara "${record.subjectName}" (${record.roomName}) untuk direvisi.`,
    });
  };

  const canDeleteRecord = (record: ExamMinuteRecord): boolean => {
    if (isSuperAdmin) return true;
    const creatorId = record.createdById.trim().toLowerCase();
    const creatorName = record.createdByName.trim().toLowerCase();
    const myId = currentUserId.trim().toLowerCase();
    const myName = currentUserName.trim().toLowerCase();
    const myUsername = (session?.username || '').trim().toLowerCase();
    if (creatorId && (creatorId === myId || (myUsername && creatorId === myUsername))) {
      return true;
    }
    if (creatorName && creatorName === myName) return true;
    return false;
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteRecord) return;
    const target = confirmDeleteRecord;
    setDeletingId(target.id);
    try {
      const res = await deleteExamMinuteFromSupabase(target.id);
      setArchives((prev) => prev.filter((item) => item.id !== target.id));
      if (editingRecordId === target.id) {
        setEditingRecordId(null);
      }
      if (previewArchiveRecord?.id === target.id) {
        setPreviewArchiveRecord(null);
      }
      setStatusMessage({
        tone: res.syncedToCloud ? 'success' : 'warning',
        text: res.syncedToCloud
          ? `Arsip Berita Acara "${target.subjectName}" (${target.roomName}) berhasil dihapus.`
          : `Arsip dihapus dari daftar lokal (${res.cloudError || 'cloud tidak terjangkau'}).`,
      });
    } finally {
      setDeletingId(null);
      setConfirmDeleteRecord(null);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(EXAM_MINUTES_SETUP_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 3000);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Dynamic room & subject options for archive filters
  const archiveRoomOptions = useMemo(() => {
    const set = new Set<string>(QUICK_ROOM_OPTIONS);
    for (const r of roomPresets) if (r.trim()) set.add(r.trim());
    for (const item of archives) if (item.roomName.trim()) set.add(item.roomName.trim());
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [roomPresets, archives]);

  const archiveSubjectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of archives) {
      if (item.subjectName.trim()) set.add(item.subjectName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [archives]);

  const filteredArchives = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return archives.filter((item) => {
      if (filterRoom !== 'ALL' && item.roomName.trim() !== filterRoom) return false;
      if (filterSubject !== 'ALL' && item.subjectName.trim() !== filterSubject) return false;
      if (!q) return true;
      return (
        item.subjectName.toLowerCase().includes(q) ||
        item.roomName.toLowerCase().includes(q) ||
        item.proctor1Name.toLowerCase().includes(q) ||
        item.proctor2Name.toLowerCase().includes(q) ||
        item.examDate.toLowerCase().includes(q) ||
        item.dayName.toLowerCase().includes(q) ||
        item.incidentNotes.toLowerCase().includes(q)
      );
    });
  }, [archives, filterRoom, filterSubject, archiveSearch]);

  // Student read-only view keeps clean official preview only
  if (readOnlyStudentView) {
    return (
      <OfficialMinutesDocumentSheet
        logoUrl={commonConfig.schoolLogoUrl}
        schoolName={commonConfig.schoolName}
        examTitle={commonConfig.examTitle}
        academicYearLabel={commonConfig.academicYearLabel}
        dayName={dayName}
        examDateIso={examDateIso}
        startTime={startTime}
        endTime={endTime}
        subjectName={subjectName}
        roomLabel={`${commonConfig.roomName} (${commonConfig.classFilterLabel})`}
        expectedCount={assignedStudents.length}
        presentCount={assignedStudents.length}
        absentCount={0}
        absentNumbersText="-"
        incidentNotes={DEFAULT_INCIDENT_NOTE}
        printCity={commonConfig.printCity}
        proctor1Name=""
        proctor1Nip=""
        proctor1Signature=""
        proctor2Name=""
        proctor2Nip=""
        proctor2Signature=""
        signerTitle={commonConfig.signerTitle}
        signerName={commonConfig.signerName}
        signerNip={commonConfig.signerNip}
        signerSignatureUrl={commonConfig.signerSignatureUrl}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* =====================================================================
          SUB-TAB SWITCHER: MODE 1 (ISI BARU) vs MODE 2 (ARSIP TERSIMPAN)
         ===================================================================== */}
      <div className="cbt-surface rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50/90 p-1 gap-1 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setWorkspaceMode('form')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              workspaceMode === 'form'
                ? 'bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] text-white shadow-sm'
                : 'text-slate-600 hover:bg-white hover:text-slate-900'
            }`}
          >
            <PenLine className="w-3.5 h-3.5 shrink-0" />
            <span>{editingRecordId ? 'Revisi Berita Acara' : 'Isi Berita Acara Baru'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setWorkspaceMode('archive');
              void loadArchives();
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              workspaceMode === 'archive'
                ? 'bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] text-white shadow-sm'
                : 'text-slate-600 hover:bg-white hover:text-slate-900'
            }`}
          >
            <Archive className="w-3.5 h-3.5 shrink-0" />
            <span>Arsip Berita Acara Tersimpan</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                workspaceMode === 'archive'
                  ? 'bg-white/25 text-white'
                  : 'bg-pink-100 text-pink-700'
              }`}
            >
              {archives.length}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
            <FileSignature className="w-3.5 h-3.5 text-[#DB2777]" />
            <span>Pengisi: {currentUserName}</span>
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
      {statusMessage && (
        <div
          role="status"
          className={`rounded-2xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 border ${
            statusMessage.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : statusMessage.tone === 'warning'
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] font-bold underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Optional Supabase SQL Setup Helper Banner if exam_minutes table hasn't been created yet */}
      {needsTableSetup && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
              <Database className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Tabel Supabase `exam_minutes` belum tersedia — Jalankan SQL berikut di Supabase SQL Editor</span>
            </div>
            <button
              type="button"
              onClick={handleCopySql}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold cursor-pointer shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedSql ? 'SQL Disalin!' : 'Salin SQL Tabel exam_minutes'}</span>
            </button>
          </div>
          <p className="text-[11px] text-amber-900/90">
            Data yang Anda simpan tetap aman tersimpan sementara di browser ini, dan akan otomatis tersinkron ke cloud setelah tabel <code className="font-mono font-bold">exam_minutes</code> dibuat.
          </p>
        </div>
      )}

      {/* =====================================================================
          MODE 1: FORMULIR INPUT BERITA ACARA ONLINE + TTD DIGITAL + LIVE PREVIEW
         ===================================================================== */}
      {workspaceMode === 'form' && (
        <div className="space-y-5">
          <div className="cbt-surface rounded-2xl p-4 sm:p-6 space-y-5">
            {/* Form Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200/80">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <FileSignature className="w-4 h-4 text-[#DB2777]" />
                  <span>
                    {editingRecordId
                      ? 'Mode Revisi Berita Acara Tersimpan'
                      : 'Formulir Input Berita Acara Ujian Online (Manual & TTD Digital)'}
                  </span>
                </h3>
                <p className="text-[11.5px] text-slate-500 mt-0.5">
                  Ketik rincian pelaksanaan ujian secara manual, bubuhkan tanda tangan digital pengawas, lalu simpan ke arsip Supabase atau langsung cetak A4.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {editingRecordId && (
                  <button
                    type="button"
                    onClick={resetFormToNew}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Batal Revisi / Buat Baru</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveToArchive}
                  className="relative z-10 pointer-events-auto inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {saving
                      ? 'Menyimpan...'
                      : editingRecordId
                        ? 'Perbarui Arsip Berita Acara'
                        : 'Simpan ke Arsip Berita Acara'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isPrinting}
                  onClick={() => void onPrintHtml(buildCurrentPrintHtml(true))}
                  className="relative z-10 pointer-events-auto inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] hover:from-[#DB2777] hover:via-[#7C3AED] hover:to-[#2563EB] text-white text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isPrinting ? 'Menyiapkan PDF...' : 'Cetak Berita Acara (A4)'}</span>
                </button>
              </div>
            </div>

            {/* Section A: Waktu, Mata Pelajaran, Ruang */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5">
              {/* Tanggal Ujian */}
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Tanggal Ujian
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    value={examDateIso}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                  />
                </div>
              </div>

              {/* Nama Hari (otomatis atau manual) */}
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Nama Hari
                </label>
                <input
                  type="text"
                  value={dayName}
                  onChange={(e) => setDayName(e.target.value)}
                  placeholder="Senin"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                />
              </div>

              {/* Jam Mulai */}
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Jam Mulai (WIB)
                </label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    placeholder="07.30"
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
              </div>

              {/* Jam Selesai */}
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Jam Selesai (WIB)
                </label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    placeholder="09.00"
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
              </div>

              {/* Mata Pelajaran (Dropdown cepat + ketik manual) */}
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Mata Pelajaran (Pilih / Ketik Manual)
                </label>
                <input
                  type="text"
                  list="minutes-subject-suggestions"
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  placeholder="Pilih atau ketik mata pelajaran..."
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                />
                <datalist id="minutes-subject-suggestions">
                  {subjectSuggestions.map((subj) => (
                    <option key={subj} value={subj} />
                  ))}
                </datalist>
              </div>

              {/* Ruang Ujian / Kelas */}
              <div className="sm:col-span-2 lg:col-span-6">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Ruang Ujian / Kelas (Pilih Cepat atau Ketik Manual)
                </label>
                <input
                  type="text"
                  list="minutes-room-suggestions"
                  value={roomName}
                  onChange={(e) => {
                    setRoomManuallyEdited(true);
                    setRoomName(e.target.value);
                  }}
                  placeholder="Contoh: Ruang 01 atau Ruang 02 (Kelas 7, 8 & 9)"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                />
                <datalist id="minutes-room-suggestions">
                  {archiveRoomOptions.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {['Ruang 01', 'Ruang 02', 'Ruang 03', 'Lab Komputer'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setRoomManuallyEdited(true);
                        setRoomName(preset);
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer ${
                        roomName.trim() === preset
                          ? 'bg-pink-600 border-pink-600 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-pink-50 hover:border-pink-200'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Jumlah Peserta Seharusnya / Hadir / Tidak Hadir */}
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Peserta Seharusnya
                </label>
                <input
                  type="number"
                  min={0}
                  value={expectedCountStr}
                  onChange={(e) => handleExpectedChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Peserta Hadir
                </label>
                <input
                  type="number"
                  min={0}
                  value={presentCountStr}
                  onChange={(e) => handlePresentChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-mono font-extrabold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Tidak Hadir
                </label>
                <input
                  type="number"
                  min={0}
                  value={absentCountStr}
                  onChange={(e) => handleAbsentCountChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-rose-200 text-xs font-mono font-extrabold text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-400/40"
                />
              </div>

              {/* Nomor / Nama Peserta Tidak Hadir */}
              <div className="sm:col-span-2 lg:col-span-6">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Nomor / Nama Peserta Tidak Hadir
                </label>
                <input
                  type="text"
                  value={absentStudentsText}
                  onChange={(e) => setAbsentStudentsText(e.target.value)}
                  placeholder="Contoh: 01-004 (Aisyah), atau ketik - jika nihil"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                />
                {assignedStudents.length > 0 && (
                  <div className="mt-1.5">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">
                      Klik cepat siswa yang tidak hadir di ruang aktif (opsional):
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                      {assignedStudents.map((item) => {
                        const isAbsent = selectedAbsentIds.includes(item.student.id);
                        return (
                          <button
                            key={item.student.id}
                            type="button"
                            onClick={() => toggleAbsentStudentChip(item)}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                              isAbsent
                                ? 'bg-rose-100 border-rose-300 text-rose-800'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-pink-50'
                            }`}
                          >
                            {item.participantNumber} · {item.student.name.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Catatan Kejadian */}
              <div className="sm:col-span-2 lg:col-span-6">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-600">
                    Catatan Kejadian Selama Pelaksanaan Ujian
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setIncidentNotes(DEFAULT_INCIDENT_NOTE)}
                      className="text-[10.5px] font-bold text-sky-700 hover:underline cursor-pointer"
                    >
                      Isi Default Lancar
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setIncidentNotes('')}
                      className="text-[10.5px] font-bold text-slate-500 hover:underline cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={incidentNotes}
                  onChange={(e) => setIncidentNotes(e.target.value)}
                  placeholder="Ketik catatan kejadian selama ujian berlangsung..."
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                />
              </div>
            </div>

            {/* Section B: Data & Kanvas Tanda Tangan Digital Pengawas I & II */}
            <div className="pt-3 border-t border-slate-200/80 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Pengawas Ruang I */}
              <div className="rounded-2xl border border-pink-200/80 bg-gradient-to-br from-pink-50/40 via-white to-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900">
                    Pengawas Ruang I
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-pink-100 text-pink-700 text-[10px] font-extrabold">
                    Utama
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Nama Lengkap Pengawas I
                    </label>
                    <input
                      type="text"
                      list="minutes-teacher-list"
                      value={proctor1Name}
                      onChange={(e) => handleTeacherAutofill(1, e.target.value)}
                      placeholder="Ketik atau pilih nama guru..."
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      NIP / NBM Pengawas I
                    </label>
                    <input
                      type="text"
                      value={proctor1Nip}
                      onChange={(e) => setProctor1Nip(e.target.value)}
                      placeholder="Opsional"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-800"
                    />
                  </div>
                </div>

                <SignaturePadField
                  label="Tanda Tangan Digital Pengawas I"
                  helperText="Otomatis tampil di dokumen pratinjau & cetakan A4"
                  value={proctor1Signature}
                  onChange={setProctor1Signature}
                />
              </div>

              {/* Pengawas Ruang II (Opsional) */}
              <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-sky-50/40 via-white to-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900">
                    Pengawas Ruang II
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-700 text-[10px] font-bold">
                    Opsional
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Nama Lengkap Pengawas II
                    </label>
                    <input
                      type="text"
                      list="minutes-teacher-list"
                      value={proctor2Name}
                      onChange={(e) => handleTeacherAutofill(2, e.target.value)}
                      placeholder="Kosongkan jika 1 pengawas"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      NIP / NBM Pengawas II
                    </label>
                    <input
                      type="text"
                      value={proctor2Nip}
                      onChange={(e) => setProctor2Nip(e.target.value)}
                      placeholder="Opsional"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-800"
                    />
                  </div>
                </div>

                <SignaturePadField
                  label="Tanda Tangan Digital Pengawas II (Opsional)"
                  helperText="Isi jika terdapat pengawas ruang kedua"
                  value={proctor2Signature}
                  onChange={setProctor2Signature}
                />
              </div>

              <datalist id="minutes-teacher-list">
                {db.teachers.map((t) => (
                  <option key={t.id} value={t.name} />
                ))}
              </datalist>
            </div>

            {/* Bottom Action Bar */}
            <div className="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={resetFormToNew}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Formulir</span>
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveToArchive}
                  className="relative z-10 pointer-events-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>
                    {saving
                      ? 'Menyimpan ke Arsip...'
                      : editingRecordId
                        ? 'Perbarui Arsip Berita Acara'
                        : 'Simpan ke Arsip Berita Acara'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isPrinting}
                  onClick={() => void onPrintHtml(buildCurrentPrintHtml(true))}
                  className="relative z-10 pointer-events-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] hover:from-[#DB2777] hover:via-[#7C3AED] hover:to-[#2563EB] text-white text-xs font-extrabold shadow-md shadow-pink-500/20 cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" />
                  <span>{isPrinting ? 'Menyiapkan PDF...' : 'Cetak Berita Acara (A4)'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Official Preview Below Form */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wide">
                Pratinjau Dokumen Resmi A4 (Otomatis Mengikuti Isian &amp; Tanda Tangan)
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                Kop Surat Resmi SMP ‘Aisyiyah Boarding School Malang
              </span>
            </div>

            <OfficialMinutesDocumentSheet
              logoUrl={commonConfig.schoolLogoUrl}
              schoolName={commonConfig.schoolName}
              examTitle={commonConfig.examTitle}
              academicYearLabel={commonConfig.academicYearLabel}
              dayName={dayName}
              examDateIso={examDateIso}
              startTime={startTime}
              endTime={endTime}
              subjectName={subjectName}
              roomLabel={roomName}
              expectedCount={parsedExpected}
              presentCount={parsedPresent}
              absentCount={parsedAbsent}
              absentNumbersText={absentStudentsText}
              incidentNotes={incidentNotes}
              printCity={commonConfig.printCity}
              proctor1Name={proctor1Name}
              proctor1Nip={proctor1Nip}
              proctor1Signature={proctor1Signature}
              proctor2Name={proctor2Name}
              proctor2Nip={proctor2Nip}
              proctor2Signature={proctor2Signature}
              signerTitle={commonConfig.signerTitle}
              signerName={commonConfig.signerName}
              signerNip={commonConfig.signerNip}
              signerSignatureUrl={commonConfig.signerSignatureUrl}
            />
          </div>
        </div>
      )}

      {/* =====================================================================
          MODE 2: ARSIP BERITA ACARA TERSIMPAN (SUPABASE exam_minutes)
         ===================================================================== */}
      {workspaceMode === 'archive' && (
        <div className="cbt-surface rounded-2xl p-4 sm:p-5 space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={archiveSearch}
                  onChange={(e) => setArchiveSearch(e.target.value)}
                  placeholder="Cari mapel, pengawas, ruang, tanggal..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                />
              </div>

              <div className="inline-flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  aria-label="Filter Ruang Ujian Arsip"
                  value={filterRoom}
                  onChange={(e) => setFilterRoom(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">Semua Ruang Ujian</option>
                  {archiveRoomOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <select
                aria-label="Filter Mata Pelajaran Arsip"
                value={filterSubject}
                onChange={(e) => setFilterSubject(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Semua Mata Pelajaran</option>
                {archiveSubjectOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingArchives}
                onClick={() => void loadArchives()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingArchives ? 'animate-spin' : ''}`} />
                <span>Muat Ulang</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  resetFormToNew();
                  setWorkspaceMode('form');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#3B82F6] text-white text-xs font-extrabold shadow-xs cursor-pointer"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span>Buat Berita Acara Baru</span>
              </button>
            </div>
          </div>

          {/* Archive Table */}
          {loadingArchives && archives.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-pink-500" />
              <span>Memuat arsip berita acara dari Supabase...</span>
            </div>
          ) : filteredArchives.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 py-12 px-4 text-center space-y-2.5">
              <Archive className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-extrabold text-slate-700">
                {archives.length === 0
                  ? 'Belum Ada Arsip Berita Acara Tersimpan'
                  : 'Tidak ada arsip yang cocok dengan filter'}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {archives.length === 0
                  ? 'Isi formulir Berita Acara Ujian dan bubuhkan tanda tangan digital pengawas, lalu klik "Simpan ke Arsip Berita Acara".'
                  : 'Coba ubah filter Ruang Ujian, Mata Pelajaran, atau kata kunci pencarian.'}
              </p>
              {archives.length === 0 && (
                <button
                  type="button"
                  onClick={() => setWorkspaceMode('form')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer mt-1"
                >
                  <PenLine className="w-3.5 h-3.5" />
                  <span>Isi Berita Acara Sekarang</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-600 uppercase tracking-wide">
                    <th className="py-3 px-3.5">Tanggal</th>
                    <th className="py-3 px-3.5">Ruang</th>
                    <th className="py-3 px-3.5">Mata Pelajaran</th>
                    <th className="py-3 px-3.5">Hadir / Tidak Hadir</th>
                    <th className="py-3 px-3.5">Pengawas Ruang</th>
                    <th className="py-3 px-3.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredArchives.map((item) => {
                    const parts = parseIndonesianDateParts(item.examDate);
                    const hasSig1 = Boolean(item.proctor1Signature?.startsWith('data:image/'));
                    const hasSig2 = Boolean(item.proctor2Signature?.startsWith('data:image/'));
                    const allowDelete = canDeleteRecord(item);

                    return (
                      <tr key={item.id} className="hover:bg-pink-50/30 transition-colors">
                        <td className="py-3 px-3.5 whitespace-nowrap align-top">
                          <div className="font-bold text-slate-900">
                            {item.dayName || parts.dayName}, {parts.longDate}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {item.startTime || '07.30'} – {item.endTime || '09.00'} WIB
                          </div>
                        </td>

                        <td className="py-3 px-3.5 whitespace-nowrap align-top">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 font-bold text-[11px]">
                            {item.roomName}
                          </span>
                          {item.localOnly && (
                            <div className="text-[10px] font-semibold text-amber-700 mt-1">
                              Tersimpan lokal
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3.5 align-top min-w-[180px]">
                          <div className="font-extrabold text-slate-900">
                            {item.subjectName || '-'}
                          </div>
                          <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                            {item.examTitle}
                          </div>
                        </td>

                        <td className="py-3 px-3.5 whitespace-nowrap align-top">
                          <div className="flex items-center gap-1.5 font-mono font-bold">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700">
                              {item.presentCount} Hadir
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md border ${
                                item.absentCount > 0
                                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                                  : 'bg-slate-50 border-slate-200 text-slate-500'
                              }`}
                            >
                              {item.absentCount} Absen
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-500 mt-1 inline-flex items-center gap-1">
                            <Users className="w-3 h-3" />
                            <span>Seharusnya: {item.expectedCount} siswa</span>
                          </div>
                        </td>

                        <td className="py-3 px-3.5 align-top min-w-[180px]">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-800">
                                1. {item.proctor1Name || '-'}
                              </span>
                              {hasSig1 && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-bold">
                                  TTD
                                </span>
                              )}
                            </div>
                            {(item.proctor2Name || hasSig2) && (
                              <div className="flex items-center gap-1.5 text-slate-600">
                                <span>2. {item.proctor2Name || '-'}</span>
                                {hasSig2 && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-bold">
                                    TTD
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3.5 whitespace-nowrap align-top text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewArchiveRecord(item)}
                              className="relative z-10 pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-[#DB2777] text-white text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Lihat / Cetak A4</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleEditArchiveRecord(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>

                            {allowDelete && (
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => setConfirmDeleteRecord(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          MODAL PRATINJAU RESMI & CETAK A4 ARSIP BERITA ACARA
         ===================================================================== */}
      {previewArchiveRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-slate-100 rounded-3xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="bg-white px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm font-extrabold text-slate-900 truncate">
                  Pratinjau Arsip Berita Acara — {previewArchiveRecord.subjectName}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {previewArchiveRecord.roomName} · {previewArchiveRecord.dayName},{' '}
                  {parseIndonesianDateParts(previewArchiveRecord.examDate).longDate} ·{' '}
                  {previewArchiveRecord.startTime}–{previewArchiveRecord.endTime} WIB
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEditArchiveRecord(previewArchiveRecord)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-bold cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>

                <button
                  type="button"
                  disabled={isPrinting}
                  onClick={() => void onPrintHtml(buildRecordPrintHtml(previewArchiveRecord))}
                  className="relative z-10 pointer-events-auto inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] hover:from-[#DB2777] hover:via-[#7C3AED] hover:to-[#2563EB] text-white text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" />
                  <span>{isPrinting ? 'Menyiapkan PDF...' : 'Cetak Berita Acara (A4)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewArchiveRecord(null)}
                  aria-label="Tutup pratinjau"
                  className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <OfficialMinutesDocumentSheet
                logoUrl={commonConfig.schoolLogoUrl}
                schoolName={commonConfig.schoolName}
                examTitle={previewArchiveRecord.examTitle || commonConfig.examTitle}
                academicYearLabel={
                  previewArchiveRecord.academicYear || commonConfig.academicYearLabel
                }
                dayName={previewArchiveRecord.dayName}
                examDateIso={previewArchiveRecord.examDate}
                startTime={previewArchiveRecord.startTime}
                endTime={previewArchiveRecord.endTime}
                subjectName={previewArchiveRecord.subjectName}
                roomLabel={previewArchiveRecord.roomName}
                expectedCount={previewArchiveRecord.expectedCount}
                presentCount={previewArchiveRecord.presentCount}
                absentCount={previewArchiveRecord.absentCount}
                absentNumbersText={previewArchiveRecord.absentStudents}
                incidentNotes={previewArchiveRecord.incidentNotes}
                printCity={previewArchiveRecord.printCity || commonConfig.printCity}
                proctor1Name={previewArchiveRecord.proctor1Name}
                proctor1Nip={previewArchiveRecord.proctor1Nip}
                proctor1Signature={previewArchiveRecord.proctor1Signature}
                proctor2Name={previewArchiveRecord.proctor2Name}
                proctor2Nip={previewArchiveRecord.proctor2Nip}
                proctor2Signature={previewArchiveRecord.proctor2Signature}
                signerTitle={previewArchiveRecord.signerTitle || commonConfig.signerTitle}
                signerName={previewArchiveRecord.signerName || commonConfig.signerName}
                signerNip={previewArchiveRecord.signerNip || commonConfig.signerNip}
                signerSignatureUrl={commonConfig.signerSignatureUrl}
              />
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          IN-APP DELETE CONFIRMATION MODAL (NO window.confirm)
         ===================================================================== */}
      {confirmDeleteRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  Hapus Arsip Berita Acara?
                </h4>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Arsip Berita Acara <strong>{confirmDeleteRecord.subjectName}</strong> di{' '}
                  <strong>{confirmDeleteRecord.roomName}</strong> tanggal{' '}
                  <strong>
                    {parseIndonesianDateParts(confirmDeleteRecord.examDate).longDate}
                  </strong>{' '}
                  akan dihapus secara permanen.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingId === confirmDeleteRecord.id}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {deletingId === confirmDeleteRecord.id ? 'Menghapus...' : 'Ya, Hapus Arsip'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
