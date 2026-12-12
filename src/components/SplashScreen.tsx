import React, { useEffect, useState } from 'react';
import { SchoolLogo } from './SchoolLogo';

interface SplashScreenProps {
  appName?: string;
  schoolName?: string;
  schoolLogoUrl?: string;
  durationMs?: number;
  onComplete: () => void;
}

const SPLASH_STATUS_STEPS = [
  'Menyiapkan sistem ujian...',
  'Memeriksa keamanan & koneksi...',
  'Siap digunakan',
] as const;

export const SPLASH_SESSION_STORAGE_KEY = 'syahill_splash_shown';

export const SplashScreen: React.FC<SplashScreenProps> = ({
  appName = 'Syahill CBT',
  schoolName = "SMP 'Aisyiyah Boarding School Malang",
  schoolLogoUrl,
  durationMs = 3000,
  onComplete,
}) => {
  const [statusIndex, setStatusIndex] = useState(0);
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const effectiveDuration = prefersReducedMotion ? 1000 : durationMs;
    const exitTransitionMs = prefersReducedMotion ? 200 : 480;

    const step1Timer = window.setTimeout(
      () => setStatusIndex(1),
      Math.round(effectiveDuration * 0.35)
    );
    const step2Timer = window.setTimeout(
      () => setStatusIndex(2),
      Math.round(effectiveDuration * 0.72)
    );
    const exitTimer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(SPLASH_SESSION_STORAGE_KEY, 'true');
      } catch {
        // Ignore sessionStorage restrictions in private/embedded contexts
      }
      setIsExiting(true);
    }, effectiveDuration);
    const finishTimer = window.setTimeout(() => {
      onComplete();
    }, effectiveDuration + exitTransitionMs);

    return () => {
      window.clearTimeout(step1Timer);
      window.clearTimeout(step2Timer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(finishTimer);
    };
  }, [durationMs, onComplete]);

  const resolvedAppName = appName.trim() || 'Syahill CBT';
  const resolvedSchoolName = schoolName.trim() || "SMP 'Aisyiyah Boarding School Malang";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Membuka ${resolvedAppName}`}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between overflow-hidden select-none px-6 py-8 sm:py-10 bg-[linear-gradient(135deg,#DB2777_0%,#EC4899_36%,#2563EB_80%,#1D4ED8_100%)] transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isExiting ? 'opacity-0 scale-[1.04] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle atmospheric depth layers (non-intrusive lighting balance) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_15%,rgba(255,255,255,0.16),transparent_42%),radial-gradient(circle_at_85%_85%,rgba(15,23,42,0.22),transparent_48%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07] bg-[radial-gradient(rgba(255,255,255,0.9)_1px,transparent_1px)] [background-size:24px_24px]"
      />

      {/* Top optical spacer */}
      <div className="h-4 shrink-0" aria-hidden="true" />

      {/* Centerpiece Brand Stack */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-md w-full">
        {/* School Logo with Golden Radial Glow & Pulsing Gold Ring */}
        <div className="relative flex items-center justify-center mb-7 sm:mb-8">
          {/* Soft golden radial glow behind logo */}
          <div
            aria-hidden="true"
            className="cbt-splash-gold-glow pointer-events-none absolute -inset-12 rounded-full bg-[radial-gradient(circle,rgba(250,204,21,0.52)_0%,rgba(253,224,71,0.22)_42%,transparent_72%)] blur-xl"
          />

          {/* Pulsing golden outer halo ring */}
          <div
            aria-hidden="true"
            className="cbt-splash-gold-ring pointer-events-none absolute -inset-2.5 rounded-[2rem] border-2 border-[#FACC15]/80 shadow-[0_0_28px_rgba(250,204,21,0.45)]"
          />

          {/* Glassmorphism logo container */}
          <div className="cbt-splash-logo-in relative rounded-3xl bg-white/18 backdrop-blur-xl border border-white/40 p-3.5 sm:p-4 shadow-[0_24px_54px_-12px_rgba(15,23,42,0.38),inset_0_1px_1px_rgba(255,255,255,0.55)]">
            <SchoolLogo
              src={schoolLogoUrl}
              alt={resolvedAppName}
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl shadow-md"
              iconClassName="w-12 h-12 text-[#DB2777]"
              paddingClassName="p-2"
            />
          </div>
        </div>

        {/* Main Title */}
        <h1
          className="cbt-splash-fade-up font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white drop-shadow-[0_4px_18px_rgba(15,23,42,0.22)] text-balance"
          style={{ animationDelay: '120ms' }}
        >
          {resolvedAppName}
        </h1>

        {/* School Subtitle */}
        <p
          className="cbt-splash-fade-up mt-2 text-sm sm:text-base font-semibold tracking-wide text-[#FEF08A] drop-shadow-[0_2px_10px_rgba(15,23,42,0.18)] text-balance"
          style={{ animationDelay: '220ms' }}
        >
          {resolvedSchoolName}
        </p>

        {/* Tagline */}
        <p
          className="cbt-splash-fade-up mt-1.5 text-xs sm:text-sm font-medium text-white/85 text-balance"
          style={{ animationDelay: '320ms' }}
        >
          Platform Ujian Digital &amp; Pengawasan Cerdas
        </p>

        {/* Sleek Golden-White Progress Bar & Status Label */}
        <div
          className="cbt-splash-fade-up mt-8 sm:mt-9 w-full max-w-[272px] sm:max-w-[300px] flex flex-col items-center gap-2.5"
          style={{ animationDelay: '380ms' }}
        >
          <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden shadow-inner">
            <div className="cbt-splash-progress-bar h-full w-full rounded-full bg-gradient-to-r from-[#FDE047] via-[#FEF08A] to-[#FFFFFF] shadow-[0_0_14px_rgba(253,224,71,0.75)]" />
          </div>

          <p
            key={statusIndex}
            className="cbt-splash-fade-up text-xs font-medium tracking-wide text-white/90 min-h-[1.25rem]"
          >
            {SPLASH_STATUS_STEPS[statusIndex]}
          </p>
        </div>
      </div>

      {/* Footer Credit */}
      <footer
        className="cbt-splash-fade-up relative z-10 text-center text-[11px] sm:text-xs font-medium tracking-wide text-white/75"
        style={{ animationDelay: '440ms' }}
      >
        Developed By Sahil Muhammad Anshori, S.Pd., Gr.
      </footer>
    </div>
  );
};
