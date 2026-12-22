import React from 'react';
import { RefreshCw } from 'lucide-react';

interface AppSplashScreenProps {
  progress: number;
  stageLabel: string;
  exiting?: boolean;
}

export const AppSplashScreen: React.FC<AppSplashScreenProps> = ({
  progress,
  stageLabel,
  exiting = false,
}) => {
  const clamped = Math.max(8, Math.min(100, progress));

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="در حال بارگذاری joy"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between overflow-hidden select-none bg-[#F5F6FB] dark:bg-[#0B0D14] transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        paddingTop: 'max(24px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(36px, env(safe-area-inset-bottom, 0px))',
      }}
    >
      {/* Atmospheric Liquid Aura Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="joy-splash-aura-a absolute -top-28 -right-24 w-[24rem] h-[24rem] sm:w-[30rem] sm:h-[30rem] rounded-full blur-[80px] bg-violet-400/32 dark:bg-violet-600/24" />
        <div className="joy-splash-aura-b absolute -bottom-28 -left-24 w-[22rem] h-[22rem] sm:w-[28rem] sm:h-[28rem] rounded-full blur-[80px] bg-sky-400/28 dark:bg-sky-500/20" />
        <div className="joy-splash-aura-a absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[18rem] h-[18rem] rounded-full blur-[70px] bg-fuchsia-300/22 dark:bg-fuchsia-600/16" />
        {/* Subtle fine radial dot grid for depth */}
        <div
          className="absolute inset-0 opacity-[0.28] dark:opacity-[0.14]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(124, 58, 237, 0.22) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
            maskImage:
              'radial-gradient(ellipse 65% 55% at 50% 48%, #000 0%, transparent 100%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 65% 55% at 50% 48%, #000 0%, transparent 100%)',
          }}
        />
      </div>

      {/* Top spacer for vertical optical centering */}
      <div className="h-6" aria-hidden="true" />

      {/* Center Brand Mark */}
      <div className="relative z-10 flex flex-col items-center">
        <div className="relative mb-6 joy-splash-mark-in">
          {/* Outer soft glow ring */}
          <div
            aria-hidden="true"
            className="joy-splash-pulse absolute -inset-3 rounded-[34px] bg-gradient-to-br from-violet-500/35 via-fuchsia-400/25 to-sky-400/35 blur-xl"
          />

          {/* Floating Liquid Glass Squircle Icon */}
          <div className="joy-float relative w-[92px] h-[92px] rounded-[28px] p-[1.5px] bg-gradient-to-br from-white/90 via-violet-200/60 to-sky-300/70 dark:from-white/35 dark:via-violet-400/30 dark:to-sky-400/30 shadow-[0_20px_50px_-12px_rgba(91,33,182,0.38)] dark:shadow-[0_22px_54px_-12px_rgba(124,58,237,0.5)]">
            <div className="relative w-full h-full rounded-[26.5px] overflow-hidden bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-500 flex items-center justify-center">
              {/* Top specular sheen */}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/35 to-transparent"
              />
              {/* Soft inner shine sweep */}
              <div
                aria-hidden="true"
                className="joy-splash-sheen absolute inset-0"
              />
              {/* Crisp friendly speech-bubble mark echoing public/icon.svg */}
              <svg
                viewBox="0 0 64 64"
                className="relative z-10 w-12 h-12 drop-shadow-[0_4px_12px_rgba(15,23,42,0.22)]"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M14 31.5C14 21.835 22.059 14 32 14s18 7.835 18 17.5c0 6.86-4.055 12.802-9.96 15.656L42.5 54l-8.9-4.5c-.53.05-1.063.076-1.6.076-9.941 0-18-8.11-18-18.076Z"
                  fill="rgba(255,255,255,0.96)"
                />
                <circle cx="26.2" cy="30.5" r="2.6" fill="#4f46e5" />
                <circle cx="37.8" cy="30.5" r="2.6" fill="#4f46e5" />
                <path
                  d="M27.2 37.2c2.6 2.8 7 2.8 9.6 0"
                  stroke="#4f46e5"
                  strokeWidth="2.7"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Wordmark */}
        <h1 className="font-en joy-splash-text-in text-[40px] leading-none font-bold tracking-[-0.04em] bg-gradient-to-b from-zinc-900 to-zinc-600 dark:from-white dark:to-zinc-300 bg-clip-text text-transparent">
          joy
        </h1>
        <p className="joy-splash-text-in-delay mt-2.5 text-[13px] font-semibold text-zinc-500 dark:text-zinc-400 tracking-[-0.01em]">
          مربی هوشمند یادگیری زبان
        </p>
      </div>

      {/* Bottom Sleek Progress Indicator */}
      <div className="relative z-10 flex flex-col items-center gap-3 w-full max-w-[230px] px-4 joy-splash-text-in-delay">
        <div className="relative w-full h-[5px] rounded-full overflow-hidden bg-zinc-900/[0.07] dark:bg-white/[0.1] backdrop-blur-sm">
          <div
            className="joy-splash-bar h-full rounded-full transition-[width] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: `${clamped}%` }}
          />
        </div>
        <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-500/90 dark:text-zinc-400/90">
          <span className="w-1.5 h-1.5 rounded-full bg-violet-500 dark:bg-violet-400 animate-pulse" />
          <span className="transition-opacity duration-200">{stageLabel}</span>
        </div>
      </div>
    </div>
  );
};

interface AppErrorScreenProps {
  message: string;
  onRetry: () => void;
}

export const AppErrorScreen: React.FC<AppErrorScreenProps> = ({ message, onRetry }) => {
  return (
    <div className="relative min-h-[100dvh] flex items-center justify-center p-6 overflow-hidden bg-[#F5F6FB] dark:bg-[#0B0D14]">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-24 -right-20 w-80 h-80 rounded-full blur-[80px] bg-rose-400/22 dark:bg-rose-600/18" />
        <div className="absolute -bottom-24 -left-20 w-80 h-80 rounded-full blur-[80px] bg-violet-400/20 dark:bg-violet-600/16" />
      </div>

      <div className="relative z-10 joy-glass rounded-[32px] p-7 w-full max-w-sm text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/12 dark:bg-rose-500/20 flex items-center justify-center text-rose-600 dark:text-rose-400">
          <RefreshCw className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-extrabold text-zinc-900 dark:text-white">
            مشکلی در راه‌اندازی پیش آمد
          </h2>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {message}
          </p>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="w-full min-h-[46px] px-5 rounded-2xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 text-xs font-extrabold active:scale-[0.98] transition shadow-lg shadow-zinc-900/15 dark:shadow-black/30"
        >
          تلاش دوباره
        </button>
      </div>
    </div>
  );
};
