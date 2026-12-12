import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  EyeOff,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import type { AnswerValue, Exam, ExamResult, Question } from '../types';
import {
  getExamMotivationFeedback,
  getStudentInitials,
  summarizeExamViolationCard,
} from '../utils/examMotivation';
import { isQuestionAnswerCorrect } from '../utils/grading';
import {
  formatIndonesianDateTime,
  formatTimeClock,
  isPurelyArabic,
  optimizeCloudinaryMediaUrl,
} from '../utils/mathAndText';
import { MathText } from './MathText';

interface StudentResultReviewModalProps {
  exam: Exam;
  result: ExamResult;
  questions: Question[];
  loadingQuestions?: boolean;
  attemptCount?: number;
  maxAttempts?: number;
  studentName?: string;
  studentClassName?: string;
  studentPhotoUrl?: string;
  onClose: () => void;
}

const OPTION_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const StudentResultReviewModal: React.FC<StudentResultReviewModalProps> = ({
  exam,
  result,
  questions,
  loadingQuestions = false,
  attemptCount,
  maxAttempts,
  studentName,
  studentClassName,
  studentPhotoUrl,
  onClose,
}) => {
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const canShowScore = exam.showResultToStudent !== false;
  const canShowReview =
    exam.showReviewAfterSubmit !== false && exam.showExplanation !== false;
  const effectiveKkm =
    Number.isFinite(Number(exam.kkm)) && Number(exam.kkm) > 0 ? Number(exam.kkm) : 75;
  const isPassedKkm = result.passed || result.score >= effectiveKkm;
  const displayStudentName = (studentName || result.studentName || 'Siswa').trim();
  const displayStudentClass = (studentClassName || result.className || '').trim();
  const displayInitials = getStudentInitials(displayStudentName);
  const showAvatarImage = Boolean(studentPhotoUrl?.trim()) && !avatarLoadError;
  const motivation = getExamMotivationFeedback(
    result.score,
    effectiveKkm,
    Boolean(result.needsManualGrading)
  );
  const violationSummary = useMemo(
    () =>
      summarizeExamViolationCard({
        violations: result.violations,
        tabSwitches: result.tabSwitches,
        violationLogs: result.violationLogs,
      }),
    [result.violations, result.tabSwitches, result.violationLogs]
  );

  const orderedQuestions = useMemo<Question[]>(() => {
    if (exam.questionIds.length > 0 && questions.length > 0) {
      const byId = new Map(questions.map((q) => [q.id, q]));
      const matched = exam.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q));
      if (matched.length > 0) return matched;
    }
    return questions;
  }, [exam.questionIds, questions]);

  const reviewItems = useMemo(() => {
    return orderedQuestions.map((q, idx) => {
      const given: AnswerValue | undefined = result.answers?.[q.id];
      const isCorrect = isQuestionAnswerCorrect(q, given, result.essayScores);
      return { idx, q, given, isCorrect };
    });
  }, [orderedQuestions, result.answers, result.essayScores]);

  const gradableReviewItems = useMemo(
    () => reviewItems.filter((item) => item.q.type !== 'description'),
    [reviewItems]
  );

  const displayTotalQuestions =
    gradableReviewItems.length > 0 ? gradableReviewItems.length : result.totalQuestions;
  const displayCorrectCount =
    gradableReviewItems.length > 0
      ? gradableReviewItems.filter((item) => item.isCorrect).length
      : result.correctCount;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-xs">
      <div className="bg-[#F8FAFE] border border-slate-200 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-[#DB2777] via-[#EC4899] to-[#0284C7] text-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-pink-100">
              Hasil &amp; Pembahasan Ujian · {exam.subject}
            </div>
            <h2 className="text-base sm:text-lg font-extrabold font-display truncate">
              {exam.title}
            </h2>
            <div className="text-[11px] text-white/90 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>Dikumpulkan: {formatIndonesianDateTime(result.submittedAt)}</span>
              {typeof attemptCount === 'number' && typeof maxAttempts === 'number' && (
                <span>
                  Percobaan: {attemptCount}/{maxAttempts}x
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Pembahasan"
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Student Avatar + Dynamic Motivation Card */}
          {canShowScore && (
            <div
              className={`rounded-2xl border p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left ${motivation.containerClassName}`}
            >
              <div
                className={`w-20 h-20 rounded-full overflow-hidden shrink-0 flex items-center justify-center border-2 border-white shadow-md ${
                  result.needsManualGrading
                    ? 'ring-4 ring-sky-400/90'
                    : isPassedKkm
                      ? 'ring-4 ring-emerald-400/90'
                      : 'ring-4 ring-amber-400/90'
                } ${
                  showAvatarImage
                    ? 'bg-slate-100'
                    : result.needsManualGrading
                      ? 'bg-gradient-to-br from-sky-500 to-indigo-500'
                      : isPassedKkm
                        ? 'bg-gradient-to-br from-emerald-500 to-teal-600'
                        : 'bg-gradient-to-br from-amber-500 to-orange-500'
                }`}
              >
                {showAvatarImage ? (
                  <img
                    src={studentPhotoUrl}
                    alt={displayStudentName}
                    onError={() => setAvatarLoadError(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <span className="text-xl font-extrabold text-white font-display select-none">
                    {displayInitials}
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <span className="text-sm font-extrabold text-slate-900 font-display">
                    {displayStudentName}
                  </span>
                  {displayStudentClass && (
                    <span className="text-[11px] font-semibold text-slate-500">
                      · {displayStudentClass}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${motivation.badgeClassName}`}
                  >
                    {motivation.badgeText}
                  </span>
                </div>
                <div className={`text-xs font-extrabold ${motivation.headlineClassName}`}>
                  {motivation.headline}
                </div>
                <p className={`text-xs leading-relaxed ${motivation.textClassName}`}>
                  {motivation.message}
                </p>
              </div>
            </div>
          )}

          {/* Summary KPI Cards */}
          {canShowScore ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 text-center shadow-2xs">
                <div className="text-[11px] font-semibold text-slate-500">Nilai Akhir</div>
                <div className="text-3xl font-extrabold text-blue-700 mt-1 font-display">
                  {result.score}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4 text-center shadow-2xs">
                <div className="text-[11px] font-semibold text-slate-500">Jawaban Benar</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1.5">
                  {displayCorrectCount}/{displayTotalQuestions}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4 text-center shadow-2xs">
                <div className="text-[11px] font-semibold text-slate-500">
                  Status KKM ({exam.kkm})
                </div>
                <div
                  className={`text-base sm:text-lg font-extrabold mt-2 inline-flex items-center gap-1 ${
                    result.needsManualGrading
                      ? 'text-amber-600'
                      : result.passed
                        ? 'text-emerald-600'
                        : 'text-rose-600'
                  }`}
                >
                  <Award className="w-4 h-4" />
                  <span>
                    {result.needsManualGrading
                      ? 'Menunggu Esai'
                      : result.passed
                        ? 'LULUS'
                        : 'REMEDIAL'}
                  </span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4 text-center shadow-2xs">
                <div className="text-[11px] font-semibold text-slate-500">Durasi</div>
                <div className="text-xl font-bold text-slate-800 mt-2 inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-sky-600" />
                  <span>{formatTimeClock(result.durationSpentSeconds || 0)}</span>
                </div>
              </div>
              <div
                className={`rounded-2xl p-4 text-center shadow-2xs border col-span-2 sm:col-span-1 ${
                  violationSummary.isClean
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-rose-50/70 border-rose-200'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-500">Catatan Pelanggaran</div>
                {violationSummary.isClean ? (
                  <>
                    <div className="text-sm sm:text-base font-extrabold text-emerald-600 mt-1.5 leading-snug">
                      {violationSummary.headlineText}
                    </div>
                    <div className="text-[10px] font-medium text-emerald-700/85 mt-1 leading-tight">
                      {violationSummary.subText}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-base sm:text-lg font-extrabold text-rose-600 mt-1 leading-snug">
                      {violationSummary.headlineText}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-1 mt-1.5">
                      {violationSummary.badges.map((b) => (
                        <span
                          key={b.key}
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-tight ${
                            b.tone === 'rose'
                              ? 'bg-rose-100/90 border-rose-300 text-rose-800'
                              : 'bg-amber-100/90 border-amber-300 text-amber-800'
                          }`}
                        >
                          {b.label} ({b.count}x)
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 text-center space-y-1.5">
              <div className="text-sm font-bold text-slate-900">
                Ujian Sudah Dikumpulkan
              </div>
              <p className="text-xs text-slate-600">
                Jawaban Anda telah tersimpan di server. Pengumuman nilai akan disampaikan oleh guru pengampu.
              </p>
            </div>
          )}

          {/* Detailed Question-by-Question Review */}
          {!canShowReview ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
                <EyeOff className="w-5 h-5" />
              </div>
              <div className="text-sm font-bold text-slate-800">
                Pembahasan &amp; Kunci Jawaban Disembunyikan
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Guru menonaktifkan tampilan pembahasan dan kunci jawaban untuk ujian ini. Silakan hubungi guru pengampu jika membutuhkan evaluasi detail.
              </p>
            </div>
          ) : loadingQuestions ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-pink-600" />
              <div className="text-xs font-semibold">Memuat daftar soal dan pembahasan...</div>
            </div>
          ) : reviewItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
              Data butir soal tidak tersedia untuk ditampilkan saat ini.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 font-display">
                  <BookOpen className="w-4 h-4 text-blue-600" />
                  <span>Pembahasan &amp; Koreksi Jawaban ({reviewItems.length} Soal)</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    Kunci / Benar
                  </span>
                  <span className="inline-flex items-center gap-1 text-rose-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                    Jawaban Salah
                  </span>
                </div>
              </div>

              {reviewItems.map(({ idx, q, given, isCorrect }) => {
                const isRtlQuestion = q.isRtl || isPurelyArabic(q.prompt);
                const isUnanswered =
                  given === undefined ||
                  given === null ||
                  given === '' ||
                  (Array.isArray(given) && given.length === 0);

                return (
                  <div
                    key={q.id}
                    className={`rounded-2xl bg-white border p-4 sm:p-5 space-y-3 shadow-2xs ${
                      q.type === 'description' || q.type === 'essay'
                        ? 'border-slate-200'
                        : isCorrect
                          ? 'border-emerald-200'
                          : 'border-rose-200'
                    }`}
                  >
                    {/* Question Header */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-blue-700">
                        Soal {idx + 1}
                      </span>
                      {q.type === 'description' ? (
                        <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold">
                          Informasi / Wacana
                        </span>
                      ) : q.type === 'essay' ? (
                        <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                          Esai
                          {result.essayScores?.[q.id] !== undefined
                            ? ` · Skor ${result.essayScores[q.id]}/${q.weight}`
                            : ' · Koreksi Guru'}
                        </span>
                      ) : isCorrect ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Benar</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{isUnanswered ? 'Tidak Dijawab' : 'Belum Tepat'}</span>
                        </span>
                      )}
                    </div>

                    {/* Stimulus */}
                    {q.stimulus && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-700 leading-relaxed">
                        <MathText text={q.stimulus} className="block text-left" />
                      </div>
                    )}

                    {/* Image if present */}
                    {q.imageUrl && (
                      <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 max-w-md">
                        <img
                          src={optimizeCloudinaryMediaUrl(q.imageUrl)}
                          alt={`Lampiran soal ${idx + 1}`}
                          className="max-h-60 w-auto object-contain mx-auto"
                        />
                      </div>
                    )}

                    {/* Prompt */}
                    <div
                      className={`text-sm text-slate-900 font-semibold leading-relaxed ${
                        isRtlQuestion ? 'text-right' : 'text-left'
                      }`}
                    >
                      <MathText
                        text={q.prompt}
                        forceRtl={q.isRtl}
                        className={`block ${isRtlQuestion ? 'text-right' : 'text-left'}`}
                      />
                    </div>

                    {/* Question Type Specific Answer Comparison */}
                    {q.type === 'multiple_choice' && q.options.length > 0 ? (
                      <div className="space-y-1.5 pt-1">
                        {q.options.map((opt, optIdx) => {
                          const keyIdx = Number(q.correctAnswer);
                          const studentIdx =
                            given !== undefined && given !== null && given !== ''
                              ? Number(given)
                              : -1;
                          const isKey = optIdx === keyIdx;
                          const isStudentPick = optIdx === studentIdx;
                          const isWrongPick = isStudentPick && !isKey;

                          return (
                            <div
                              key={optIdx}
                              className={`rounded-xl border px-3 py-2 text-xs flex items-start justify-between gap-3 ${
                                isKey
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                                  : isWrongPick
                                    ? 'bg-rose-50 border-rose-300 text-rose-950 font-semibold'
                                    : 'bg-slate-50/70 border-slate-200/80 text-slate-600'
                              }`}
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 ${
                                    isKey
                                      ? 'bg-emerald-600 text-white'
                                      : isWrongPick
                                        ? 'bg-rose-600 text-white'
                                        : 'bg-white border border-slate-300 text-slate-600'
                                  }`}
                                >
                                  {OPTION_LETTERS[optIdx] ?? optIdx + 1}
                                </span>
                                <div className="min-w-0 leading-relaxed">
                                  <MathText text={opt} />
                                </div>
                              </div>
                              <div className="shrink-0 flex items-center gap-1.5">
                                {isStudentPick && isKey && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                                    Jawaban Anda · Benar
                                  </span>
                                )}
                                {!isStudentPick && isKey && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                                    Kunci Jawaban
                                  </span>
                                )}
                                {isWrongPick && (
                                  <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold">
                                    Jawaban Anda · Salah
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : q.type === 'multiple_select' && q.options.length > 0 ? (
                      <div className="space-y-1.5 pt-1">
                        {q.options.map((opt, optIdx) => {
                          const keySet = new Set(
                            (Array.isArray(q.correctAnswer) ? q.correctAnswer : []).map(Number)
                          );
                          const studentSet = new Set(
                            (Array.isArray(given) ? given : []).map(Number)
                          );
                          const isKey = keySet.has(optIdx);
                          const isStudentPick = studentSet.has(optIdx);
                          const isWrongPick = isStudentPick && !isKey;

                          return (
                            <div
                              key={optIdx}
                              className={`rounded-xl border px-3 py-2 text-xs flex items-start justify-between gap-3 ${
                                isKey
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                                  : isWrongPick
                                    ? 'bg-rose-50 border-rose-300 text-rose-950 font-semibold'
                                    : 'bg-slate-50/70 border-slate-200/80 text-slate-600'
                              }`}
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 ${
                                    isKey
                                      ? 'bg-emerald-600 text-white'
                                      : isWrongPick
                                        ? 'bg-rose-600 text-white'
                                        : 'bg-white border border-slate-300 text-slate-600'
                                  }`}
                                >
                                  {OPTION_LETTERS[optIdx] ?? optIdx + 1}
                                </span>
                                <div className="min-w-0 leading-relaxed">
                                  <MathText text={opt} />
                                </div>
                              </div>
                              <div className="shrink-0">
                                {isStudentPick && isKey && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                                    Dipilih · Benar
                                  </span>
                                )}
                                {!isStudentPick && isKey && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                                    Kunci Jawaban
                                  </span>
                                )}
                                {isWrongPick && (
                                  <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold">
                                    Jawaban Anda · Salah
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : q.type === 'true_false' && q.options.length > 0 ? (
                      <div className="overflow-x-auto pt-1">
                        <table className="w-full text-left border-collapse border border-slate-200 text-xs bg-white rounded-xl overflow-hidden">
                          <thead>
                            <tr className="bg-slate-100 text-slate-700">
                              <th className="py-2 px-3 border border-slate-200 font-semibold">
                                Pernyataan
                              </th>
                              <th className="py-2 px-3 border border-slate-200 font-semibold text-center w-28">
                                Jawaban Anda
                              </th>
                              <th className="py-2 px-3 border border-slate-200 font-semibold text-center w-24">
                                Kunci
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {q.options.map((stmt, sIdx) => {
                              const exp = Array.isArray(q.correctAnswer)
                                ? q.correctAnswer.map(Number)
                                : [Number(q.correctAnswer) || 0];
                              const ansMap =
                                given && typeof given === 'object' && !Array.isArray(given)
                                  ? (given as Record<string, number>)
                                  : {};
                              const userChoice = ansMap[String(sIdx)];
                              const keyChoice = exp[sIdx] ?? 0;
                              const rowCorrect = userChoice === keyChoice;

                              return (
                                <tr key={sIdx}>
                                  <td className="py-2 px-3 border border-slate-200 text-slate-800">
                                    <MathText text={stmt} />
                                  </td>
                                  <td
                                    className={`py-2 px-3 border border-slate-200 text-center font-bold ${
                                      rowCorrect
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-rose-50 text-rose-700'
                                    }`}
                                  >
                                    {userChoice === 0
                                      ? 'Benar'
                                      : userChoice === 1
                                        ? 'Salah'
                                        : '-'}
                                  </td>
                                  <td className="py-2 px-3 border border-slate-200 text-center font-bold bg-emerald-50/70 text-emerald-700">
                                    {keyChoice === 0 ? 'Benar' : 'Salah'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : q.type === 'matching' && (q.matchingPairs?.length ?? 0) > 0 ? (
                      <div className="space-y-1.5 text-xs">
                        {(q.matchingPairs ?? []).map((pair, pIdx) => {
                          const ansMap =
                            given && typeof given === 'object' && !Array.isArray(given)
                              ? (given as Record<string, string>)
                              : {};
                          const studentVal = ansMap[String(pIdx)] || '';
                          const pairCorrect =
                            studentVal.trim().toLowerCase() === pair.right.trim().toLowerCase();
                          return (
                            <div
                              key={pIdx}
                              className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center gap-2"
                            >
                              <span className="font-bold text-slate-800">{pair.left}</span>
                              <span className="text-slate-400">→</span>
                              <span
                                className={`px-2 py-0.5 rounded-md font-semibold ${
                                  pairCorrect
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                Jawaban Anda: {studentVal || '-'}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                                Kunci: {pair.right}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : q.type === 'ordering' && q.options.length > 0 ? (
                      <div className="space-y-1.5 text-xs">
                        <div
                          className={`rounded-xl px-3 py-2 border ${
                            isCorrect
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-rose-50 border-rose-200 text-rose-900'
                          }`}
                        >
                          <span className="font-bold">Urutan Anda: </span>
                          <span>
                            {Array.isArray(given) && given.length > 0
                              ? given.map((i) => q.options[Number(i)] ?? '-').join(' → ')
                              : '-'}
                          </span>
                        </div>
                        <div className="rounded-xl px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900">
                          <span className="font-bold">Urutan Benar: </span>
                          <span>{q.options.join(' → ')}</span>
                        </div>
                      </div>
                    ) : q.type === 'cloze_select' && (q.clozeBlanks?.length ?? 0) > 0 ? (
                      <div className="space-y-1.5 text-xs">
                        {(q.clozeBlanks ?? []).map((b) => {
                          const ansMap =
                            given && typeof given === 'object' && !Array.isArray(given)
                              ? (given as Record<string, number>)
                              : {};
                          const pickedIdx = ansMap[String(b.index)];
                          const blankCorrect = pickedIdx === b.correctIndex;
                          return (
                            <div
                              key={b.index}
                              className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center gap-2"
                            >
                              <span className="font-bold text-slate-700">Rumpang [[{b.index}]]:</span>
                              <span
                                className={`px-2 py-0.5 rounded-md font-semibold ${
                                  blankCorrect
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                Jawaban Anda:{' '}
                                {pickedIdx !== undefined ? (b.choices[pickedIdx] ?? '-') : '-'}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                                Kunci: {b.choices[b.correctIndex] ?? ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : q.type === 'drag_drop_text' &&
                      (q.dragDropItems?.answers.length ?? 0) > 0 ? (
                      <div className="space-y-1.5 text-xs">
                        {(q.dragDropItems?.answers ?? []).map((a) => {
                          const ansMap =
                            given && typeof given === 'object' && !Array.isArray(given)
                              ? (given as Record<string, string>)
                              : {};
                          const val = ansMap[String(a.index)] || '';
                          const blankCorrect =
                            val.trim().toLowerCase() === a.text.trim().toLowerCase();
                          return (
                            <div
                              key={a.index}
                              className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center gap-2"
                            >
                              <span className="font-bold text-slate-700">Rumpang [[{a.index}]]:</span>
                              <span
                                className={`px-2 py-0.5 rounded-md font-semibold ${
                                  blankCorrect
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                Jawaban Anda: {val || '-'}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                                Kunci: {a.text}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : q.type === 'numerical' ? (
                      <div className="space-y-1.5 text-xs">
                        <div
                          className={`rounded-xl px-3 py-2 border ${
                            isCorrect
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-rose-50 border-rose-200 text-rose-900'
                          }`}
                        >
                          <span className="font-bold">Jawaban Anda: </span>
                          <span>{String(given ?? '-')}</span>
                        </div>
                        <div className="rounded-xl px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900">
                          <span className="font-bold">Kunci Jawaban: </span>
                          <span>
                            {q.numericalConfig?.answer ?? q.correctAnswer}{' '}
                            {q.numericalConfig?.unit ?? ''} (Toleransi ±
                            {q.numericalConfig?.tolerance ?? 0})
                          </span>
                        </div>
                      </div>
                    ) : q.type === 'short_answer' ? (
                      <div className="space-y-1.5 text-xs">
                        <div
                          className={`rounded-xl px-3 py-2 border ${
                            isCorrect
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-rose-50 border-rose-200 text-rose-900'
                          }`}
                        >
                          <span className="font-bold">Jawaban Anda: </span>
                          <span>{String(given ?? '-')}</span>
                        </div>
                        <div className="rounded-xl px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900">
                          <span className="font-bold">Kunci Jawaban: </span>
                          <span>{String(q.correctAnswer ?? '')}</span>
                        </div>
                      </div>
                    ) : q.type === 'essay' ? (
                      <div className="space-y-1.5 text-xs">
                        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 text-slate-800 whitespace-pre-wrap">
                          <div className="font-bold text-slate-600 mb-1">Jawaban Esai Anda:</div>
                          {String(given || '(Tidak dijawab)')}
                        </div>
                        {q.correctAnswer && String(q.correctAnswer).trim() !== '' && (
                          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-900">
                            <span className="font-bold">Rubrik / Kunci Referensi: </span>
                            <MathText text={String(q.correctAnswer)} />
                          </div>
                        )}
                      </div>
                    ) : null}

                    {/* Explanation Callout */}
                    {q.explanation && (
                      <div className="rounded-xl bg-blue-50 border border-blue-200/80 px-3.5 py-2.5 text-xs text-slate-800 leading-relaxed">
                        <span className="font-bold text-blue-800">Pembahasan: </span>
                        <MathText text={q.explanation} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 bg-white border-t border-slate-200 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#0EA5E9] hover:from-[#DB2777] hover:to-[#0284C7] text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            Tutup Pembahasan
          </button>
        </div>
      </div>
    </div>
  );
};
