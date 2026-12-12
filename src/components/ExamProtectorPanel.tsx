import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import type { AuthSession, CbtDatabase, Exam, SchoolSettings } from '../types';
import { canManageExam, hasSuperAdminPrivileges } from '../utils/accessControl';
import {
  buildExamQrPayload,
  DEFAULT_ENTRY_PIN,
  DEFAULT_EXIT_APK_PIN,
  DEFAULT_PROCTOR_PIN,
  fromDateTimeLocalInput,
  generateSixCharToken,
  getExamScheduleStatus,
  normalizeExamToken,
  resolveExamSecurityPins,
  resolveUniversalExitApkPin,
  syncExitPinToAndroidBridge,
  toDateTimeLocalInput,
} from '../utils/examProtector';
import { formatIndonesianDateTime } from '../utils/mathAndText';

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fallback below
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

/* ==================== Large Scannable QR Code Token Modal ==================== */

interface QrCodeTokenModalProps {
  exam: Exam;
  settings: SchoolSettings;
  onClose: () => void;
  onRegenerateToken?: (exam: Exam, nextToken: string) => Promise<void>;
}

export const QrCodeTokenModal: React.FC<QrCodeTokenModalProps> = ({
  exam,
  settings,
  onClose,
  onRegenerateToken,
}) => {
  const [qrMode, setQrMode] = useState<'token' | 'link'>('token');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedToken, setCopiedToken] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [showAdminPins, setShowAdminPins] = useState(false);

  const normalizedToken = normalizeExamToken(exam.token);
  const pins = resolveExamSecurityPins(exam, settings);
  const qrPayload = buildExamQrPayload(
    { id: exam.id, token: normalizedToken, entryPin: pins.entryPin },
    qrMode,
    pins.entryPin
  );
  const scheduleState = getExamScheduleStatus(exam);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrPayload, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const handleCopy = async () => {
    await copyTextToClipboard(normalizedToken);
    setCopiedToken(true);
    window.setTimeout(() => setCopiedToken(false), 2000);
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    const safeName = exam.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    link.download = `QR_Token_${normalizedToken}_${safeName}.png`;
    link.click();
  };

  const handleRegenerate = async () => {
    if (!onRegenerateToken) return;
    setRegenerating(true);
    try {
      const next = generateSixCharToken();
      await onRegenerateToken(exam, next);
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="cbt-surface rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl bg-white max-h-[94vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-pink-100">
                ABSM Exam Protector · QR Code Token
              </div>
              <h3 className="text-base font-bold font-display truncate">{exam.title}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 bg-[#FAFBFD]">
          {/* QR Mode Toggle */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200/80 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setQrMode('token')}
              className={`py-2 px-3 rounded-lg transition-all cursor-pointer ${
                qrMode === 'token'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Scan Token (Exambro)
            </button>
            <button
              type="button"
              onClick={() => setQrMode('link')}
              className={`py-2 px-3 rounded-lg transition-all cursor-pointer ${
                qrMode === 'link'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Link Ujian + Token
            </button>
          </div>

          {/* Large QR Canvas */}
          <div className="flex flex-col items-center">
            <div className="p-4 rounded-3xl bg-white border-2 border-pink-200/80 shadow-lg shadow-pink-500/10">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code Token ${normalizedToken}`}
                  className="w-60 h-60 sm:w-64 sm:h-64 object-contain rounded-xl"
                />
              ) : (
                <div className="w-60 h-60 sm:w-64 sm:h-64 flex items-center justify-center text-xs text-slate-400">
                  Menyiapkan QR Code...
                </div>
              )}
            </div>

            {/* Huge Monospace Token Display */}
            <div className="mt-4 text-center space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                Token Ujian 6 Karakter
              </div>
              <div className="text-4xl sm:text-5xl font-extrabold font-mono tracking-[0.22em] text-slate-900 select-all">
                {normalizedToken}
              </div>
              <div className="text-xs text-slate-500">
                {exam.subject} · {exam.durationMinutes} Menit · PIN Masuk:{' '}
                <span className="font-mono font-bold text-sky-700">{pins.entryPin}</span>
              </div>
              <div className="text-[11px] font-medium text-emerald-700">
                QR memuat Token 6 Karakter + PIN Masuk (siswa cukup sekali scan)
              </div>
            </div>
          </div>

          {/* Schedule Summary */}
          <div className="rounded-2xl bg-white border border-slate-200 p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700 inline-flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-pink-600" />
                Jadwal Ujian
              </span>
              <span
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                  scheduleState.state === 'open'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : scheduleState.state === 'upcoming'
                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                {scheduleState.label}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 pt-1">
              <div>
                <span className="text-slate-400 block">Buka:</span>
                <span className="font-semibold">
                  {exam.startDate ? formatIndonesianDateTime(exam.startDate) : 'Langsung Dibuka'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Tutup:</span>
                <span className="font-semibold">
                  {exam.endDate ? formatIndonesianDateTime(exam.endDate) : 'Tanpa Batas Tutup'}
                </span>
              </div>
            </div>
          </div>

          {/* Optional Proctor/Exit PIN Peek (Hidden by default for classroom projection safety) */}
          <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-600">
                PIN Pengawas &amp; PIN Keluar APK (Khusus Guru)
              </span>
              <button
                type="button"
                onClick={() => setShowAdminPins((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                {showAdminPins ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Sembunyikan</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>Tampilkan</span>
                  </>
                )}
              </button>
            </div>
            {showAdminPins && (
              <div className="grid grid-cols-3 gap-2 mt-2.5 text-center">
                <div className="rounded-xl bg-sky-50 border border-sky-200/80 p-2">
                  <div className="text-[10px] font-semibold text-sky-700">PIN Masuk</div>
                  <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                    {pins.entryPin}
                  </div>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200/80 p-2">
                  <div className="text-[10px] font-semibold text-amber-700">PIN Pengawas</div>
                  <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                    {pins.proctorPin}
                  </div>
                </div>
                <div className="rounded-xl bg-pink-50 border border-pink-200/80 p-2">
                  <div className="text-[10px] font-semibold text-pink-700">PIN Keluar APK</div>
                  <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                    {pins.exitApkPin}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  copiedToken
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedToken ? 'Token Tersalin!' : 'Salin Token'}</span>
              </button>

              {onRegenerateToken && (
                <button
                  type="button"
                  disabled={regenerating}
                  onClick={handleRegenerate}
                  className="px-3.5 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                  <span>Acak Token</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh PNG</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ==================== Main ABSM Exam Protector Panel ==================== */

interface ExamProtectorPanelProps {
  db: CbtDatabase;
  session?: AuthSession | null;
  onUpdateExam: (id: string, patch: Partial<Exam>) => Promise<void>;
  onUpdateSettings?: (patch: Partial<SchoolSettings>) => Promise<void>;
  compact?: boolean;
  onNavigateToExams?: () => void;
}

export const ExamProtectorPanel: React.FC<ExamProtectorPanelProps> = ({
  db,
  session,
  onUpdateExam,
  onUpdateSettings,
  compact = false,
  onNavigateToExams,
}) => {
  const isSuperAdmin = !session || hasSuperAdminPrivileges(session, db.teachers);
  const canEditExamSecurity = (ex: Exam) =>
    !session ? true : canManageExam(ex, session, db.teachers);
  const [qrExamId, setQrExamId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingSecurityExam, setEditingSecurityExam] = useState<Exam | null>(null);

  // Per-exam quick edit form state
  const [editToken, setEditToken] = useState('');
  const [editUseToken, setEditUseToken] = useState(true);
  const [editDuration, setEditDuration] = useState(60);
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  // Universal Exit APK PIN quick-edit state in header
  const universalExitApkPin = resolveUniversalExitApkPin(db.settings);
  const [editEntryPin, setEditEntryPin] = useState(DEFAULT_ENTRY_PIN);
  const [editProctorPin, setEditProctorPin] = useState(DEFAULT_PROCTOR_PIN);
  const [editExitApkPin, setEditExitApkPin] = useState(universalExitApkPin);
  const [savingExam, setSavingExam] = useState(false);

  const [editingUniversalExitPin, setEditingUniversalExitPin] = useState(false);
  const [universalExitPinDraft, setUniversalExitPinDraft] = useState(universalExitApkPin);
  const [savingUniversalExitPin, setSavingUniversalExitPin] = useState(false);

  // Global Default 3 PINs state
  const [showGlobalPins, setShowGlobalPins] = useState(false);
  const [defaultEntryPin, setDefaultEntryPin] = useState(
    db.settings.defaultEntryPin || DEFAULT_ENTRY_PIN
  );
  const [defaultProctorPin, setDefaultProctorPin] = useState(
    db.settings.defaultProctorPin || DEFAULT_PROCTOR_PIN
  );
  const [defaultExitApkPin, setDefaultExitApkPin] = useState(universalExitApkPin);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [notice, setNotice] = useState('');
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setDefaultEntryPin(db.settings.defaultEntryPin || DEFAULT_ENTRY_PIN);
    setDefaultProctorPin(db.settings.defaultProctorPin || DEFAULT_PROCTOR_PIN);
    setDefaultExitApkPin(universalExitApkPin);
    if (!editingUniversalExitPin) {
      setUniversalExitPinDraft(universalExitApkPin);
    }
  }, [
    db.settings.defaultEntryPin,
    db.settings.defaultProctorPin,
    universalExitApkPin,
    editingUniversalExitPin,
  ]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? '' : prev));
    }, 3200);
  };

  const handleSaveUniversalExitPin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!onUpdateSettings) return;
    setSavingUniversalExitPin(true);
    try {
      const cleanExit = universalExitPinDraft.trim() || DEFAULT_EXIT_APK_PIN;
      await onUpdateSettings({ defaultExitApkPin: cleanExit });
      syncExitPinToAndroidBridge(cleanExit);
      setEditingUniversalExitPin(false);
      showNotice(
        `PIN Keluar APK Universal (${cleanExit}) tersimpan ke Server Cloud & disinkronkan ke seluruh ujian serta APK Exambro.`
      );
    } finally {
      setSavingUniversalExitPin(false);
    }
  };

  const openSecurityEditor = (ex: Exam) => {
    if (!canEditExamSecurity(ex)) return;
    const resolved = resolveExamSecurityPins(ex, db.settings);
    setEditingSecurityExam(ex);
    setEditToken(normalizeExamToken(ex.token));
    setEditUseToken(ex.useToken);
    setEditDuration(ex.durationMinutes || 60);
    setEditStartDate(toDateTimeLocalInput(ex.startDate));
    setEditEndDate(toDateTimeLocalInput(ex.endDate));
    setEditEntryPin(resolved.entryPin);
    setEditProctorPin(resolved.proctorPin);
    setEditExitApkPin(universalExitApkPin);
  };

  const handleSaveExamSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSecurityExam || !canEditExamSecurity(editingSecurityExam)) return;
    setSavingExam(true);
    try {
      const cleanToken = normalizeExamToken(editToken);
      const cleanEntryPin = editEntryPin.trim() || DEFAULT_ENTRY_PIN;
      const cleanProctorPin = editProctorPin.trim() || DEFAULT_PROCTOR_PIN;
      const cleanExitApkPin = editExitApkPin.trim() || DEFAULT_EXIT_APK_PIN;

      await onUpdateExam(editingSecurityExam.id, {
        token: cleanToken,
        useToken: editUseToken,
        durationMinutes: Math.max(5, Number(editDuration) || 60),
        startDate: fromDateTimeLocalInput(editStartDate),
        endDate: fromDateTimeLocalInput(editEndDate),
        entryPin: cleanEntryPin,
        proctorPin: cleanProctorPin,
        exitApkPin: cleanExitApkPin,
      });

      // Otomatis samakan PIN Keluar APK Universal ke app_settings, seluruh baris ujian Supabase, state lokal & APK Exambro
      if (onUpdateSettings) {
        await onUpdateSettings({ defaultExitApkPin: cleanExitApkPin });
      }

      syncExitPinToAndroidBridge(cleanExitApkPin, {
        examId: editingSecurityExam.id,
        token: cleanToken,
      });

      setEditingSecurityExam(null);
      showNotice(
        `Token, Jadwal & PIN ujian "${editingSecurityExam.title}" tersimpan & PIN Keluar APK Universal (${cleanExitApkPin}) disamakan ke semua ujian & tablet Exambro.`
      );
    } finally {
      setSavingExam(false);
    }
  };

  const handleCopyToken = async (ex: Exam) => {
    const clean = normalizeExamToken(ex.token);
    await copyTextToClipboard(clean);
    setCopiedId(ex.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === ex.id ? null : prev));
    }, 2000);
  };

  const handleRegenerateToken = async (ex: Exam, nextToken?: string) => {
    if (!canEditExamSecurity(ex)) return;
    const generated = normalizeExamToken(nextToken || generateSixCharToken());
    await onUpdateExam(ex.id, { token: generated });
    showNotice(`Token ujian "${ex.title}" diperbarui menjadi ${generated}.`);
  };

  const handleSaveGlobalPins = async (applyToAllExams: boolean) => {
    setSavingDefaults(true);
    try {
      const cleanEntry = defaultEntryPin.trim() || DEFAULT_ENTRY_PIN;
      const cleanProctor = defaultProctorPin.trim() || DEFAULT_PROCTOR_PIN;
      const cleanExit = defaultExitApkPin.trim() || DEFAULT_EXIT_APK_PIN;

      if (onUpdateSettings) {
        await onUpdateSettings({
          defaultEntryPin: cleanEntry,
          defaultProctorPin: cleanProctor,
          defaultExitApkPin: cleanExit,
        });
      }

      if (applyToAllExams) {
        const editableExams = isSuperAdmin
          ? db.exams
          : db.exams.filter((ex) => canEditExamSecurity(ex));
        await Promise.all(
          editableExams.map((ex) =>
            onUpdateExam(ex.id, {
              entryPin: cleanEntry,
              proctorPin: cleanProctor,
              exitApkPin: cleanExit,
            })
          )
        );
      }

      syncExitPinToAndroidBridge(cleanExit);
      showNotice(
        applyToAllExams
          ? `3 PIN keamanan diterapkan ke semua (${db.exams.length}) ujian & disinkronkan ke APK.`
          : `Default 3 PIN keamanan tersimpan ke Server Cloud & PIN Keluar APK (${cleanExit}) disinkronkan.`
      );
    } finally {
      setSavingDefaults(false);
    }
  };

  const activeExamsCount = useMemo(
    () => db.exams.filter((ex) => ex.status === 'active').length,
    [db.exams]
  );

  const filteredExams = useMemo(() => {
    const base = compact ? db.exams.slice(0, 5) : db.exams;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((ex) => {
      const tokenStr = normalizeExamToken(ex.token).toLowerCase();
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.subject.toLowerCase().includes(q) ||
        tokenStr.includes(q)
      );
    });
  }, [compact, db.exams, searchQuery]);

  const displayExams = filteredExams;
  const activeQrExam = qrExamId ? db.exams.find((e) => e.id === qrExamId) ?? null : null;

  return (
    <section className="cbt-surface rounded-2xl overflow-hidden">
      {/* Header Banner */}
      <div
        className={`px-5 py-4 bg-gradient-to-r from-[#FDF2F8] via-white to-[#F0F9FF] ${
          isPanelOpen ? 'border-b border-pink-100/80' : ''
        } space-y-3`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0EA5E9] text-white flex items-center justify-center shadow-md shadow-pink-500/20 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 font-display">
                  ABSM Exam Protector
                </h3>
                <span className="px-2 py-0.5 rounded-lg bg-pink-50 border border-pink-200/80 text-[10px] font-bold text-pink-700">
                  Token, QR Code &amp; 3 Kode Keamanan
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] font-extrabold text-emerald-700 tabular-nums">
                  {activeExamsCount} Ujian Aktif
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Kelola Token 6 karakter, QR Code scan siswa, jadwal buka–tutup, serta PIN Masuk, PIN Pengawas, dan PIN Keluar APK Exambro.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Kotak Khusus PIN Keluar APK Universal */}
            <div className="rounded-xl bg-pink-50/90 border border-pink-200 px-3 py-1.5 flex items-center gap-2.5 shadow-2xs">
              <div className="flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                <div className="leading-tight">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-pink-700">
                    PIN Keluar APK Universal
                  </div>
                  {!editingUniversalExitPin && (
                    <div className="font-mono text-sm font-extrabold tracking-widest text-slate-900">
                      {universalExitApkPin}
                    </div>
                  )}
                </div>
              </div>

              {editingUniversalExitPin && onUpdateSettings ? (
                <form
                  onSubmit={handleSaveUniversalExitPin}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={universalExitPinDraft}
                    onChange={(e) => setUniversalExitPinDraft(e.target.value)}
                    placeholder="1111"
                    aria-label="PIN Keluar APK Universal"
                    className="w-24 px-2 py-1 rounded-lg bg-white border border-pink-300 font-mono text-xs font-extrabold tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
                  />
                  <button
                    type="submit"
                    disabled={savingUniversalExitPin}
                    className="px-2.5 py-1 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {savingUniversalExitPin ? '...' : 'Simpan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUniversalExitPin(false);
                      setUniversalExitPinDraft(universalExitApkPin);
                    }}
                    className="p-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-500 cursor-pointer"
                    title="Batal"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                onUpdateSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setUniversalExitPinDraft(universalExitApkPin);
                      setEditingUniversalExitPin(true);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-pink-100/70 border border-pink-200 text-pink-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Ubah</span>
                  </button>
                )
              )}
            </div>

            {onUpdateSettings && (
              <button
                type="button"
                onClick={() => {
                  setShowGlobalPins((v) => {
                    const next = !v;
                    if (next && !isPanelOpen) setIsPanelOpen(true);
                    return next;
                  });
                }}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  showGlobalPins && isPanelOpen
                    ? 'bg-sky-600 border-sky-600 text-white'
                    : 'bg-white hover:bg-sky-50 border-sky-200 text-sky-700'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Atur Default 3 PIN</span>
              </button>
            )}

            {compact && onNavigateToExams && (
              <button
                type="button"
                onClick={onNavigateToExams}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold cursor-pointer"
              >
                Kelola Semua Ujian
              </button>
            )}

            {/* Tombol Sakelar Sembunyikan / Tampilkan Panel */}
            <button
              type="button"
              aria-expanded={isPanelOpen}
              onClick={() => setIsPanelOpen((prev) => !prev)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
            >
              {isPanelOpen ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Sembunyikan Panel</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Tampilkan Panel</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Pencarian Singkat Nama Ujian / Mapel / Token saat Panel Terbuka */}
        {isPanelOpen && db.exams.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-pink-100/70">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari cepat nama ujian, mata pelajaran, atau token..."
                aria-label="Cari ujian di ABSM Exam Protector"
                className="w-full pl-8 pr-8 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-400/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="text-[11px] font-semibold text-slate-500 tabular-nums">
              Menampilkan <strong className="text-slate-800">{displayExams.length}</strong> dari{' '}
              <strong className="text-slate-800">{db.exams.length}</strong> ujian
              {displayExams.length > 5 && ' · Gulir tabel untuk melihat lainnya'}
            </div>
          </div>
        )}
      </div>

      {/* Status Notice */}
      {notice && (
        <div className="mx-5 mt-4 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Collapsible Body: Global Default 3 PINs + Scrollable Table (Max ~5 rows) */}
      {isPanelOpen && (
        <>
          {/* Global Default 3 PINs Bar */}
          {showGlobalPins && onUpdateSettings && (
            <div className="mx-5 mt-4 rounded-2xl cbt-inset p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                  <LockKeyhole className="w-3.5 h-3.5 text-pink-600" />
                  <span>Default 3 Kode Keamanan PIN (Tersimpan ke Server Cloud &amp; Bridge APK)</span>
                </div>
                <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                  <Smartphone className="w-3.5 h-3.5 text-sky-600" />
                  <span>AndroidExamLock.setExitPin() aktif</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-sky-800 mb-1">
                    PIN Masuk Ujian (Default)
                  </label>
                  <input
                    type="text"
                    value={defaultEntryPin}
                    onChange={(e) => setDefaultEntryPin(e.target.value)}
                    placeholder="Contoh: 1234"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200 text-sm font-mono font-bold tracking-wider text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-800 mb-1">
                    PIN Pengawas (Buka Kunci Layar)
                  </label>
                  <input
                    type="text"
                    value={defaultProctorPin}
                    onChange={(e) => setDefaultProctorPin(e.target.value)}
                    placeholder="Contoh: 1212"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-sm font-mono font-bold tracking-wider text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-pink-800 mb-1">
                    PIN Keluar APK Universal (Semua Ujian &amp; Exambro)
                  </label>
                  <input
                    type="text"
                    value={defaultExitApkPin}
                    onChange={(e) => setDefaultExitApkPin(e.target.value)}
                    placeholder="Contoh: 1111"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-pink-200 text-sm font-mono font-bold tracking-wider text-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingDefaults}
                  onClick={() => void handleSaveGlobalPins(false)}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Default</span>
                </button>
                <button
                  type="button"
                  disabled={savingDefaults}
                  onClick={() => void handleSaveGlobalPins(true)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Terapkan ke Semua Ujian ({db.exams.length})</span>
                </button>
              </div>
            </div>
          )}

          {/* Table / Cards List (Max 5 visible rows with internal scroll & sticky header) */}
          <div className="p-5">
            {db.exams.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-500">
                Belum ada ujian terdaftar. Buat ujian baru untuk menghasilkan Token 6 karakter, QR Code, dan 3 Kode Keamanan PIN.
              </div>
            ) : displayExams.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-500 space-y-2">
                <div>
                  Tidak ada ujian yang cocok dengan pencarian{' '}
                  <strong className="text-slate-700">&ldquo;{searchQuery}&rdquo;</strong>.
                </div>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Tampilkan Semua Ujian
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto overflow-y-auto max-h-[420px] rounded-xl border border-slate-200/80 bg-white">
                <table className="w-full text-left border-collapse min-w-[780px]">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs shadow-[0_1px_0_0_rgba(226,232,240,0.95)]">
                    <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 pl-3.5 pr-3">Ujian &amp; Mapel</th>
                      <th className="py-2.5 px-3">Token 6 Karakter &amp; QR</th>
                      <th className="py-2.5 px-3">Jadwal Buka–Tutup &amp; Durasi</th>
                      <th className="py-2.5 px-3">3 Kode Keamanan PIN</th>
                      <th className="py-2.5 pl-3 pr-3.5 text-right">Kontrol</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                {displayExams.map((ex) => {
                  const tokenStr = normalizeExamToken(ex.token);
                  const pins = resolveExamSecurityPins(ex, db.settings);
                  const sched = getExamScheduleStatus(ex);
                  const canEditThisExam = canEditExamSecurity(ex);

                  return (
                    <tr key={ex.id} className="hover:bg-pink-50/30 transition-colors">
                      {/* Exam Info */}
                      <td className="py-3.5 pl-3.5 pr-3 align-top max-w-[220px]">
                        <div className="font-bold text-slate-900 leading-snug">{ex.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>{ex.subject}</span>
                          <span>·</span>
                          <span
                            className={`font-bold ${
                              ex.status === 'active'
                                ? 'text-emerald-700'
                                : ex.status === 'draft'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {ex.status === 'active'
                              ? 'Aktif'
                              : ex.status === 'draft'
                                ? 'Draft'
                                : 'Ditutup'}
                          </span>
                        </div>
                      </td>

                      {/* Token 6 Char + Copy + QR Code */}
                      <td className="py-3.5 px-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-xs font-extrabold tracking-[0.16em]">
                            <KeyRound className="w-3 h-3 text-pink-300" />
                            {tokenStr}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyToken(ex)}
                            title="Salin Token 6 Karakter"
                            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              copiedId === ex.id
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            {copiedId === ex.id ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Disalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Salin</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrExamId(ex.id)}
                            title="Tampilkan Modal QR Code Besar"
                            className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-[11px] font-semibold inline-flex items-center gap-1 shadow-xs cursor-pointer"
                          >
                            <QrCode className="w-3 h-3" />
                            <span>QR Code Token</span>
                          </button>
                          {canEditThisExam && (
                            <button
                              type="button"
                              onClick={() => void handleRegenerateToken(ex)}
                              title="Acak ulang Token 6 karakter"
                              className="p-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200/80 text-sky-700 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="mt-1.5">
                          {ex.useToken ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                              <ShieldCheck className="w-3 h-3" />
                              <span>Token Wajib Aktif</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold">
                              <span>Opsional</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Schedule & Duration */}
                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <div className="space-y-1">
                          <div className="inline-flex items-center gap-1.5 font-bold text-slate-800 tabular-nums">
                            <Clock className="w-3.5 h-3.5 text-sky-600" />
                            <span>{ex.durationMinutes} Menit</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                sched.state === 'open'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : sched.state === 'upcoming'
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {sched.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            <div>
                              Buka:{' '}
                              <span className="font-medium text-slate-700">
                                {ex.startDate ? formatIndonesianDateTime(ex.startDate) : 'Bebas'}
                              </span>
                            </div>
                            <div>
                              Tutup:{' '}
                              <span className="font-medium text-slate-700">
                                {ex.endDate ? formatIndonesianDateTime(ex.endDate) : 'Bebas'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 3 Security PINs */}
                      <td className="py-3.5 px-3 align-top">
                        <div className="grid grid-cols-3 gap-1.5 min-w-[235px]">
                          <div className="rounded-lg bg-sky-50 border border-sky-200/80 px-2 py-1">
                            <div className="text-[9px] font-bold uppercase text-sky-700">
                              PIN Masuk
                            </div>
                            <div className="font-mono font-extrabold text-xs text-slate-900 tracking-wider">
                              {pins.entryPin}
                            </div>
                          </div>
                          <div className="rounded-lg bg-amber-50 border border-amber-200/80 px-2 py-1">
                            <div className="text-[9px] font-bold uppercase text-amber-700">
                              PIN Pengawas
                            </div>
                            <div className="font-mono font-extrabold text-xs text-slate-900 tracking-wider">
                              {pins.proctorPin}
                            </div>
                          </div>
                          <div className="rounded-lg bg-pink-50 border border-pink-200/80 px-2 py-1">
                            <div className="text-[9px] font-bold uppercase text-pink-700">
                              PIN Keluar (Universal)
                            </div>
                            <div className="font-mono font-extrabold text-xs text-slate-900 tracking-wider">
                              {universalExitApkPin}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Edit Button */}
                      <td className="py-3.5 pl-3 pr-3.5 align-top text-right">
                        {canEditThisExam ? (
                          <button
                            type="button"
                            onClick={() => openSecurityEditor(ex)}
                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-pink-50 border border-pink-200 text-pink-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <LockKeyhole className="w-3.5 h-3.5" />
                            <span>Ubah PIN &amp; Jadwal</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-semibold whitespace-nowrap">
                            <LockKeyhole className="w-3 h-3" />
                            <span>Hanya Uji Coba</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
            )}
          </div>
        </>
      )}

      {/* Quick Security Edit Modal */}
      {editingSecurityExam && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingSecurityExam(null)}
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveExamSecurity}
            className="cbt-surface rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl bg-white max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-pink-100">
                  ABSM Exam Protector
                </div>
                <h3 className="text-base font-bold font-display truncate">
                  Atur Token, Jadwal &amp; PIN — {editingSecurityExam.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingSecurityExam(null)}
                className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 bg-[#FAFBFD]">
              {/* Token 6 Karakter */}
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-pink-600" />
                    <span>Token Ujian (6 Karakter Kapital &amp; Angka)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editUseToken}
                      onChange={(e) => setEditUseToken(e.target.checked)}
                      className="w-4 h-4 accent-pink-600"
                    />
                    <span>Wajibkan Token</span>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={editToken}
                    onChange={(e) =>
                      setEditToken(
                        e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9]/g, '')
                          .slice(0, 6)
                      )
                    }
                    className="px-3.5 py-2.5 rounded-xl cbt-inset text-base font-mono font-extrabold tracking-[0.2em] uppercase w-40 text-center text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setEditToken(generateSixCharToken())}
                    className="px-3 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Acak 6 Karakter</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyTextToClipboard(normalizeExamToken(editToken))}
                    className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin</span>
                  </button>
                </div>
              </div>

              {/* Jadwal Buka & Tutup + Durasi */}
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                <div className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-sky-600" />
                  <span>Jadwal Buka &amp; Tutup Ujian serta Durasi</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Jadwal Buka
                    </label>
                    <input
                      type="datetime-local"
                      value={editStartDate}
                      onChange={(e) => setEditStartDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Jadwal Tutup
                    </label>
                    <input
                      type="datetime-local"
                      value={editEndDate}
                      onChange={(e) => setEditEndDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Durasi (Menit)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={360}
                      value={editDuration}
                      onChange={(e) => setEditDuration(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold tabular-nums text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* 3 Kode Keamanan PIN */}
              <div className="rounded-2xl bg-white border border-pink-200/80 p-4 space-y-3">
                <div className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                  <LockKeyhole className="w-3.5 h-3.5 text-pink-600" />
                  <span>3 Kode Keamanan PIN</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-3 space-y-1.5">
                    <label className="block text-[11px] font-bold text-sky-800">
                      1. PIN Masuk Ujian
                    </label>
                    <input
                      type="text"
                      required
                      value={editEntryPin}
                      onChange={(e) => setEditEntryPin(e.target.value)}
                      placeholder="1234"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-sky-200 font-mono text-sm font-extrabold tracking-widest text-slate-900"
                    />
                    <p className="text-[10px] text-slate-500 leading-snug">
                      Diminta saat siswa membuka ujian bertoken.
                    </p>
                  </div>

                  <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3 space-y-1.5">
                    <label className="block text-[11px] font-bold text-amber-800">
                      2. PIN Pengawas
                    </label>
                    <input
                      type="text"
                      required
                      value={editProctorPin}
                      onChange={(e) => setEditProctorPin(e.target.value)}
                      placeholder="1212"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-amber-200 font-mono text-sm font-extrabold tracking-widest text-slate-900"
                    />
                    <p className="text-[10px] text-slate-500 leading-snug">
                      Membuka kunci layar saat pelanggaran fokus/kamera.
                    </p>
                  </div>

                  <div className="rounded-xl bg-pink-50/70 border border-pink-200/80 p-3 space-y-1.5">
                    <label className="block text-[11px] font-bold text-pink-800">
                      3. PIN Keluar APK (Universal)
                    </label>
                    <input
                      type="text"
                      required
                      value={editExitApkPin}
                      onChange={(e) => setEditExitApkPin(e.target.value)}
                      placeholder="1111"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-pink-200 font-mono text-sm font-extrabold tracking-widest text-slate-900"
                    />
                    <p className="text-[10px] text-pink-800/80 leading-snug">
                      Mengubah PIN ini akan otomatis menyamakan PIN Keluar APK untuk semua ujian &amp; tablet Exambro.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-white border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingSecurityExam(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingExam}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingExam ? 'Menyimpan...' : 'Simpan & Sinkronkan APK'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Large QR Code Token Modal */}
      {activeQrExam && (
        <QrCodeTokenModal
          exam={activeQrExam}
          settings={db.settings}
          onClose={() => setQrExamId(null)}
          onRegenerateToken={
            canEditExamSecurity(activeQrExam)
              ? async (ex, next) => {
                  await handleRegenerateToken(ex, next);
                }
              : undefined
          }
        />
      )}
    </section>
  );
};
