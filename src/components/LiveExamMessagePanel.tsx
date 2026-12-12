import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Megaphone,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  User,
  Users,
} from 'lucide-react';
import { supabaseDb } from '../lib/supabaseDb';
import type { ActiveProctoringSession, AuthSession, Student } from '../types';
import type { LiveExamBannerMessage } from '../utils/examProtector';

interface LiveExamMessagePanelProps {
  session?: AuthSession;
  students?: Student[];
  /** Jika sudah tersedia dari AiCameraProctoringView, gunakan langsung tanpa polling ganda */
  activeSessions?: ActiveProctoringSession[];
  /** Opsional: klik cepat "Pesan" pada baris/kartu siswa di Proctoring AI */
  preselectedStudentId?: string | null;
  onConsumePreselected?: () => void;
  variant?: 'proctoring' | 'dashboard';
}

const QUICK_MESSAGE_TEMPLATES = [
  'Waktu tersisa 10 menit lagi!',
  'Arahkan wajah ke kamera pengawas!',
  'Tetap fokus & kerjakan dengan jujur!',
] as const;

function formatTimeWib(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const LiveExamMessagePanel: React.FC<LiveExamMessagePanelProps> = ({
  session,
  students = [],
  activeSessions,
  preselectedStudentId,
  onConsumePreselected,
  variant = 'proctoring',
}) => {
  const [targetMode, setTargetMode] = useState<'ALL' | 'SINGLE'>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [messageText, setMessageText] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [resettingTarget, setResettingTarget] = useState<string | null>(null);
  const [activeMessages, setActiveMessages] = useState<LiveExamBannerMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [polledSessions, setPolledSessions] = useState<ActiveProctoringSession[]>([]);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const showFeedback = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 5500);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Jika dipanggil dari AdminDashboard (tanpa prop activeSessions), ambil sesi ujian aktif dari Supabase
  useEffect(() => {
    if (activeSessions !== undefined) return;
    let mounted = true;
    const pullSessions = async () => {
      try {
        const list = await supabaseDb.fetchActiveProctoringSessions(60_000);
        if (mounted) {
          setPolledSessions(list);
        }
      } catch {
        // Ignore transient network errors
      }
    };
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void pullSessions();
      }
    };
    void pullSessions();
    document.addEventListener('visibilitychange', handleVisibility);
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void pullSessions();
    }, 20_000);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, [activeSessions]);

  const effectiveSessions = activeSessions ?? polledSessions;
  const inExamSessions = useMemo(
    () => effectiveSessions.filter((s) => s.activityStatus === 'in_exam'),
    [effectiveSessions]
  );

  const refreshActiveMessages = useCallback(async (showLoader = false) => {
    if (showLoader) setLoadingMessages(true);
    try {
      const list = await supabaseDb.fetchActiveLiveExamMessages();
      setActiveMessages(list);
    } catch {
      // Ignore transient errors
    } finally {
      if (showLoader) setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    void refreshActiveMessages(true);
    const unsubscribe = supabaseDb.subscribeLiveExamMessages('*', (msg) => {
      setActiveMessages((prev) => {
        if (msg.is_cleared || !msg.message.trim()) {
          return prev.filter(
            (item) => item.id !== msg.id && item.target_student_id !== msg.target_student_id
          );
        }
        return [
          msg,
          ...prev.filter(
            (item) => item.id !== msg.id && item.target_student_id !== msg.target_student_id
          ),
        ].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      });
    });

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void refreshActiveMessages(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const safetyTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshActiveMessages(false);
    }, 60_000);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(safetyTimer);
    };
  }, [refreshActiveMessages]);

  // Tangkap target siswa jika diklik dari kartu/tabel pengawasan Proctoring AI
  useEffect(() => {
    if (!preselectedStudentId) return;
    setTargetMode('SINGLE');
    setSelectedStudentId(preselectedStudentId);
    onConsumePreselected?.();
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 80);
  }, [preselectedStudentId, onConsumePreselected]);

  // Otomatis pilih siswa aktif pertama jika mode SINGLE dipilih dan belum ada pilihan valid
  useEffect(() => {
    if (targetMode !== 'SINGLE') return;
    if (selectedStudentId) {
      const stillExists =
        inExamSessions.some((s) => s.studentId === selectedStudentId) ||
        students.some((s) => s.id === selectedStudentId);
      if (stillExists) return;
    }
    if (inExamSessions.length > 0) {
      setSelectedStudentId(inExamSessions[0].studentId);
    }
  }, [targetMode, selectedStudentId, inExamSessions, students]);

  const studentNameLookup = useMemo(() => {
    const map = new Map<string, { name: string; className?: string; examTitle?: string }>();
    for (const s of students) {
      map.set(s.id, { name: s.name, className: s.className });
    }
    for (const sess of effectiveSessions) {
      map.set(sess.studentId, {
        name: sess.studentName,
        className: sess.className,
        examTitle: sess.examTitle,
      });
    }
    return map;
  }, [students, effectiveSessions]);

  const senderName = session?.name?.trim() || 'Pengawas Ujian';
  const senderRole = session?.subtitle?.trim() || 'Pengawas';

  const resolveTargetInfo = (): { id: string; name: string; examId?: string } | null => {
    if (targetMode === 'ALL') {
      return { id: 'ALL', name: 'Semua Siswa Sedang Ujian' };
    }
    const cleanId = selectedStudentId.trim();
    if (!cleanId) return null;
    const matchSession = inExamSessions.find((s) => s.studentId === cleanId);
    const matchInfo = studentNameLookup.get(cleanId);
    return {
      id: cleanId,
      name: matchSession?.studentName || matchInfo?.name || 'Siswa Terpilih',
      examId: matchSession?.examId,
    };
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanMsg = messageText.trim();
    if (!cleanMsg) {
      showFeedback('error', 'Tuliskan isi pesan singkat atau pilih salah satu template cepat.');
      inputRef.current?.focus();
      return;
    }

    const target = resolveTargetInfo();
    if (!target) {
      showFeedback('error', 'Pilih siswa yang sedang mengerjakan ujian terlebih dahulu.');
      return;
    }

    setSending(true);
    try {
      await supabaseDb.sendLiveExamMessage({
        targetStudentId: target.id,
        targetStudentName: target.name,
        message: cleanMsg,
        senderName,
        senderRole,
        examId: target.examId,
      });
      await refreshActiveMessages(false);
      showFeedback(
        'success',
        target.id === 'ALL'
          ? `Pesan siaran terkirim ke Top Bar semua siswa yang sedang ujian: "${cleanMsg}"`
          : `Pesan pribadi terkirim ke ${target.name}: "${cleanMsg}"`
      );
      setMessageText('');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error
          ? err.message
          : 'Gagal mengirim pesan real-time ke Server Cloud. Periksa koneksi internet.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleResetDefault = async (overrideTargetId?: string, overrideTargetName?: string) => {
    let targetId = overrideTargetId;
    let targetName = overrideTargetName;

    if (!targetId) {
      const resolved = resolveTargetInfo();
      if (!resolved) {
        showFeedback('error', 'Pilih target siswa atau mode Broadcast sebelum mengembalikan default.');
        return;
      }
      targetId = resolved.id;
      targetName = resolved.name;
    }

    setResettingTarget(targetId);
    try {
      await supabaseDb.clearLiveExamMessage({
        targetStudentId: targetId,
        targetStudentName: targetName,
        senderName,
        senderRole,
      });
      await refreshActiveMessages(false);
      showFeedback(
        'success',
        targetId === 'ALL'
          ? 'Top Bar ujian semua siswa dikembalikan ke teks default.'
          : `Top Bar ujian ${targetName || 'siswa'} dikembalikan ke teks default.`
      );
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error
          ? err.message
          : 'Gagal mengembalikan teks default Top Bar ujian.'
      );
    } finally {
      setResettingTarget(null);
    }
  };

  return (
    <section
      className={`cbt-surface rounded-2xl p-4 sm:p-5 space-y-4 ${
        variant === 'dashboard' ? 'border border-sky-200/80' : 'border border-pink-200/80'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#EC4899] to-[#0284C7] text-white flex items-center justify-center shadow-sm shrink-0">
            <Megaphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 font-display">
                Kirim Pesan ke Top Bar Ujian (Real-Time)
              </h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                <Radio className="w-3 h-3 animate-pulse" />
                <span>APK Exambro &amp; Browser</span>
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
              Kirim instruksi singkat pengawas langsung ke bilah atas (Top Bar) APK Exambro Android
              maupun layar ujian browser siswa tanpa mengganggu pengerjaan soal.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void refreshActiveMessages(true)}
          disabled={loadingMessages}
          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
          <span>Segarkan Status</span>
        </button>
      </div>

      {/* Target Mode & Student Selector */}
      <form onSubmit={handleSendMessage} className="space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* Segmented Target Toggle */}
          <div className="lg:col-span-5 space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-600">
              Target Penerima Pesan
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200/80">
              <button
                type="button"
                onClick={() => setTargetMode('ALL')}
                className={`px-3 py-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  targetMode === 'ALL'
                    ? 'bg-white text-pink-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Semua Siswa (Broadcast)</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('SINGLE')}
                className={`px-3 py-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  targetMode === 'SINGLE'
                    ? 'bg-white text-sky-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Siswa Tertentu ({inExamSessions.length})
                </span>
              </button>
            </div>
          </div>

          {/* Conditional Student Dropdown OR Broadcast Summary */}
          <div className="lg:col-span-7 space-y-1.5">
            {targetMode === 'SINGLE' ? (
              <>
                <label
                  htmlFor={`live-msg-student-${variant}`}
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  Pilih Siswa Sedang Mengerjakan Ujian (Pesan Pribadi)
                </label>
                <select
                  id={`live-msg-student-${variant}`}
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-sky-400"
                >
                  {inExamSessions.length > 0 ? (
                    <optgroup label={`Sedang Ujian Aktif (${inExamSessions.length} siswa)`}>
                      {inExamSessions.map((s) => (
                        <option key={s.studentId} value={s.studentId}>
                          {s.studentName} ({s.className || 'Tanpa Kelas'}) —{' '}
                          {s.examTitle || 'Ujian Aktif'}
                        </option>
                      ))}
                    </optgroup>
                  ) : (
                    <option value="">
                      Belum ada siswa terdeteksi di ruang ujian saat ini
                    </option>
                  )}
                  {students.length > 0 && (
                    <optgroup label="Semua Siswa Terdaftar (Cadangan)">
                      {students
                        .filter((st) => !inExamSessions.some((s) => s.studentId === st.id))
                        .map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name} ({st.className || 'Tanpa Kelas'})
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </>
            ) : (
              <>
                <div className="text-[11px] font-semibold text-slate-600">
                  Jangkauan Siaran Aktif
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-pink-50/70 border border-pink-200/80 text-xs text-pink-900 flex items-center justify-between gap-2">
                  <span className="font-medium truncate">
                    Semua Siswa Sedang Ujian (Broadcast)
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-white border border-pink-200 text-[11px] font-bold text-pink-700 tabular-nums shrink-0">
                    {inExamSessions.length} sedang ujian
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Message Text Input & Submit Button */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              ref={inputRef}
              type="text"
              maxLength={160}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="Ketik pesan pengawas singkat (maks. 160 karakter) untuk Top Bar ujian..."
              className="w-full pl-3.5 pr-14 py-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-pink-400"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 tabular-nums pointer-events-none">
              {messageText.length}/160
            </span>
          </div>

          <button
            type="submit"
            disabled={sending || !messageText.trim()}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#DB2777] to-[#0284C7] hover:opacity-95 text-white text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-sm cursor-pointer disabled:opacity-50 transition-opacity shrink-0"
          >
            {sending ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>{sending ? 'Mengirim...' : 'Kirim Pesan'}</span>
          </button>
        </div>

        {/* 4 Quick Templates (3 Message Presets + 1 Reset to Default) */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <span className="text-[11px] font-semibold text-slate-500 mr-0.5">
            Tombol Cepat:
          </span>
          {QUICK_MESSAGE_TEMPLATES.map((tpl) => (
            <button
              key={tpl}
              type="button"
              onClick={() => {
                setMessageText(tpl);
                inputRef.current?.focus();
              }}
              className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200/90 text-sky-800 text-[11px] font-semibold transition-colors cursor-pointer text-left"
            >
              {tpl}
            </button>
          ))}
          <button
            type="button"
            disabled={resettingTarget !== null}
            onClick={() => void handleResetDefault()}
            className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
          >
            {resettingTarget !== null ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <RotateCcw className="w-3 h-3" />
            )}
            <span>Kembalikan ke Teks Default</span>
          </button>
        </div>
      </form>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="truncate sm:whitespace-normal">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] underline shrink-0 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Currently Active Live Messages Strip */}
      {activeMessages.length > 0 && (
        <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-700 inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Pesan Aktif di Top Bar Siswa ({activeMessages.length})</span>
            </span>
          </div>

          <div className="space-y-1.5">
            {activeMessages.map((msg) => {
              const isAll = msg.target_student_id === 'ALL';
              const targetLabel = isAll
                ? 'Semua Siswa (Broadcast)'
                : msg.target_student_name ||
                  studentNameLookup.get(msg.target_student_id)?.name ||
                  'Siswa Tertentu';

              return (
                <div
                  key={msg.id}
                  className="rounded-lg bg-white border border-slate-200/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          isAll
                            ? 'bg-pink-100 text-pink-800'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {targetLabel}
                      </span>
                      <span className="text-[10px] text-slate-500 inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" />
                        <span>{formatTimeWib(msg.updated_at)}</span>
                      </span>
                      <span className="text-[10px] text-slate-400">
                        oleh {msg.sender_name}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-800 break-words">
                      &ldquo;{msg.message}&rdquo;
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={resettingTarget === msg.target_student_id}
                    onClick={() =>
                      void handleResetDefault(msg.target_student_id, targetLabel)
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-50 hover:text-amber-800 border border-slate-200 hover:border-amber-200 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Default</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
