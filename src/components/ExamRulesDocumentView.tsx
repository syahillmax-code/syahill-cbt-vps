import React, { useEffect, useState } from 'react';
import { Printer, ScrollText, ShieldCheck } from 'lucide-react';
import { DEFAULT_SCHOOL_LOGO_URL } from './SchoolLogo';
import { parseIndonesianDateParts } from '../utils/examAdminPrint';
import {
  DEFAULT_RULES_ASSESSMENT_NAME,
  parseRuleInlineSegments,
  PENGAWAS_RULES_SECTIONS,
  PESERTA_RULES_SECTIONS,
  RULES_OFFICIAL_KOP_LINES,
  type RulesDocType,
} from '../utils/examRulesPrint';

interface ExamRulesDocumentViewProps {
  docType: RulesDocType;
  assessmentName: string;
  academicYear: string;
  signerTitle: string;
  signerName: string;
  signerNip: string;
  signerSignatureUrl?: string;
  printCity: string;
  printDateIso: string;
  schoolLogoUrl: string;
  readOnlyStudentView?: boolean;
  isPrinting?: boolean;
  onPrintA4: () => void;
}

const RulesOfficialKop: React.FC<{ logoUrl: string; compact?: boolean }> = ({
  logoUrl,
  compact = false,
}) => {
  const [logoBroken, setLogoBroken] = useState(false);
  const resolvedLogo = logoUrl.trim() || DEFAULT_SCHOOL_LOGO_URL;

  useEffect(() => {
    setLogoBroken(false);
  }, [resolvedLogo]);

  return (
    <header className={`w-full text-black font-serif ${compact ? 'mb-3.5' : 'mb-5'}`}>
      <div className="flex items-center justify-between gap-3 sm:gap-4">
        <div
          className={`${
            compact ? 'w-16 h-16 sm:w-[70px] sm:h-[70px]' : 'w-16 h-16 sm:w-20 sm:h-20'
          } shrink-0 flex items-center justify-center`}
        >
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

        <div className="flex-1 text-center leading-snug text-black">
          <div className="text-[11px] sm:text-[13px] font-bold tracking-wide uppercase">
            {RULES_OFFICIAL_KOP_LINES.line1}
          </div>
          <div className="text-[10.5px] sm:text-[12.5px] font-bold tracking-wide uppercase">
            {RULES_OFFICIAL_KOP_LINES.line2}
          </div>
          <div className="text-[14px] sm:text-[18px] font-extrabold tracking-wide uppercase mt-0.5">
            {RULES_OFFICIAL_KOP_LINES.line3}
          </div>
          <div className="text-[10px] sm:text-[11px] text-black mt-0.5">
            {RULES_OFFICIAL_KOP_LINES.line4}
          </div>
        </div>

        <div className="hidden sm:block w-14 shrink-0" aria-hidden="true" />
      </div>

      {/* Double thick-thin formal border */}
      <div className="mt-2.5">
        <div className="border-t-[3px] border-black" />
        <div className="border-t border-black mt-[2.5px]" />
      </div>
    </header>
  );
};

const RuleInlineText: React.FC<{ text: string }> = ({ text }) => {
  const segments = parseRuleInlineSegments(text);
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.type === 'bold') {
          return (
            <strong key={idx} className="font-bold">
              {seg.text}
            </strong>
          );
        }
        if (seg.type === 'italic') {
          return (
            <em key={idx} className="italic">
              {seg.text}
            </em>
          );
        }
        return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
      })}
    </>
  );
};

export const ExamRulesDocumentView: React.FC<ExamRulesDocumentViewProps> = ({
  docType,
  assessmentName,
  academicYear,
  signerTitle,
  signerName,
  signerNip,
  signerSignatureUrl = '',
  printCity,
  printDateIso,
  schoolLogoUrl,
  readOnlyStudentView = false,
  isPrinting = false,
  onPrintA4,
}) => {
  const isPengawas = docType === 'pengawas';
  const sections = isPengawas ? PENGAWAS_RULES_SECTIONS : PESERTA_RULES_SECTIONS;
  const docTitle = isPengawas ? 'Tata Tertib Pengawas' : 'Tata Tertib Peserta';
  const displayAssessment = assessmentName.trim() || DEFAULT_RULES_ASSESSMENT_NAME;
  const displayAcademicYear = academicYear.trim();
  const displaySignerTitle = signerTitle.trim() || 'Kepala Sekolah';
  const displaySignerName = signerName.trim() || '............................................';
  const displayCity = printCity.trim() || 'Malang';
  const dateParts = parseIndonesianDateParts(printDateIso);
  const resolvedSignatureUrl = signerSignatureUrl.trim();
  const [signatureBroken, setSignatureBroken] = useState(false);

  useEffect(() => {
    setSignatureBroken(false);
  }, [resolvedSignatureUrl]);

  return (
    <div className="space-y-4">
      {/* Compact Print Header Bar (synced with top unified settings, hidden on print) */}
      {!readOnlyStudentView && (
        <div className="cbt-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            {isPengawas ? (
              <ShieldCheck className="w-4 h-4 text-[#0284C7] shrink-0" />
            ) : (
              <ScrollText className="w-4 h-4 text-[#DB2777] shrink-0" />
            )}
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Pratinjau Cetak · {docTitle} (A4 Portrait)
              </h3>
              <p className="text-[11px] text-slate-500">
                {isPengawas
                  ? 'Tersinkronisasi otomatis dengan Nama Ujian, Tahun Ajaran, dan Penandatangan di panel atas · Presisi 1 lembar A4.'
                  : 'Tersinkronisasi otomatis dengan Nama Ujian, Tahun Ajaran, dan Penandatangan di panel atas · Siap cetak ukuran A4.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isPrinting}
            onClick={onPrintA4}
            className="relative z-10 pointer-events-auto px-4 py-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] hover:from-[#DB2777] hover:via-[#7C3AED] hover:to-[#2563EB] text-white text-xs font-bold shadow-md shadow-pink-500/20 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>{isPrinting ? 'Menyiapkan Cetak A4...' : 'Cetak / Print A4'}</span>
          </button>
        </div>
      )}

      {/* A4 Sheet Preview Container */}
      <div className="overflow-x-auto pb-2">
        <article
          className={`cbt-a4-rules-sheet mx-auto bg-white text-black border border-slate-300 shadow-lg rounded-xl font-serif w-full max-w-[210mm] ${
            isPengawas
              ? 'min-h-[297mm] px-6 sm:px-[13mm] py-6 sm:py-[11mm] text-[13px] leading-[1.35]'
              : 'min-h-[297mm] px-6 sm:px-[14mm] py-7 sm:py-[13mm] text-[13.8px] leading-[1.42]'
          }`}
        >
          {/* Official School Letterhead */}
          <RulesOfficialKop logoUrl={schoolLogoUrl} compact={isPengawas} />

          {/* Document Centered Title */}
          <div className={`text-center text-black ${isPengawas ? 'my-3' : 'my-4'}`}>
            <h1
              className={`font-bold uppercase tracking-wide font-serif ${
                isPengawas ? 'text-[16px]' : 'text-[17px]'
              }`}
            >
              {docTitle}
            </h1>
            <div className={`font-bold font-serif ${isPengawas ? 'text-[14.5px]' : 'text-[15.5px]'}`}>
              {displayAssessment}
            </div>
            {displayAcademicYear && (
              <div className={`font-bold font-serif ${isPengawas ? 'text-[14.5px]' : 'text-[15.5px]'}`}>
                {displayAcademicYear}
              </div>
            )}
          </div>

          {/* Document Body Sections */}
          <div className={isPengawas ? 'space-y-3' : 'space-y-4'}>
            {sections.map((section) => (
              <section key={section.title} className="break-inside-avoid">
                <h2
                  className={`font-bold text-black font-serif ${
                    isPengawas ? 'text-[13.5px] mb-1' : 'text-[14.5px] mb-1.5'
                  }`}
                >
                  {section.title}
                </h2>
                {section.items ? (
                  <ol
                    className={`list-decimal pl-5 text-justify text-black ${
                      isPengawas ? 'space-y-1' : 'space-y-1.5'
                    }`}
                  >
                    {section.items.map((itemText, idx) => (
                      <li key={idx} className="pl-1">
                        <RuleInlineText text={itemText} />
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-justify text-black">{section.paragraph}</p>
                )}
              </section>
            ))}
          </div>

          {/* Official Signature Block */}
          <div className={`flex justify-end break-inside-avoid ${isPengawas ? 'mt-5' : 'mt-8'}`}>
            <div className="relative w-64 text-left text-black leading-snug">
              <div className="relative z-10">
                {displayCity}, {dateParts.longDate}
              </div>
              <div className="relative z-10">{displaySignerTitle},</div>
              <div
                className={`relative overflow-visible ${
                  resolvedSignatureUrl && !signatureBroken
                    ? isPengawas
                      ? 'h-11'
                      : 'h-[52px]'
                    : isPengawas
                      ? 'h-12'
                      : 'h-14'
                }`}
              >
                {resolvedSignatureUrl && !signatureBroken && (
                  <img
                    src={resolvedSignatureUrl}
                    alt="Tanda Tangan dan Stempel Penandatangan"
                    onError={() => setSignatureBroken(true)}
                    className={`pointer-events-none absolute left-0 top-[68%] -translate-y-1/2 z-[1] ${
                      isPengawas ? 'h-[72px]' : 'h-[88px]'
                    } max-w-[260px] w-auto object-contain object-left mix-blend-multiply`}
                  />
                )}
              </div>
              <div className="relative z-10 font-bold underline underline-offset-2">
                {displaySignerName}
              </div>
              {signerNip.trim() && (
                <div className="relative z-10 text-[12px]">NIP / NBM. {signerNip.trim()}</div>
              )}
            </div>
          </div>
        </article>
      </div>
    </div>
  );
};
