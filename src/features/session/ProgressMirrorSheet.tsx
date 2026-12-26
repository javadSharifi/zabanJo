import React from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { GlossyCrownSVG, StripedLiquidBar } from '../../components/JoyVisuals';
import { toFaDigits } from '../../utils/persian';

export interface ProgressMirrorSummary {
  wordsProduced: number;
  leitnerDueCount: number;
  abilityText: string;
  isReturn: boolean;
  seasonTitle: string;
  seasonProgress: number;
}

export interface ProgressMirrorSheetProps {
  summary: ProgressMirrorSummary;
  onClose: () => void;
  onGoToLeitner: () => void;
  onGoToday?: () => void;
  ctaLabel?: string;
}

export const ProgressMirrorSheet: React.FC<ProgressMirrorSheetProps> = ({
  summary,
  onClose,
  onGoToLeitner,
  onGoToday,
  ctaLabel = 'عالی، برگرد به امروز',
}) => {
  const isReturn = summary.isReturn;
  return (
    <div
      onClick={onClose}
      className="joy-backdrop-in fixed inset-0 z-50 bg-black/55 backdrop-blur-[6px] flex items-end justify-center p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isReturn ? 'جشن برگشتن' : 'آینهٔ پیشرفت واقعی'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="joy-sheet-in w-full max-w-[460px] rounded-[38px] p-6 space-y-5 relative overflow-hidden bg-white text-zinc-900 shadow-2xl dark:bg-[#171923] dark:text-zinc-100 dark:border dark:border-white/15 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="w-10 h-1.5 rounded-full bg-zinc-400/40 mx-auto -mt-2" />

        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-zinc-500 dark:text-zinc-400">
            {isReturn ? 'جشن برگشتن' : 'آینهٔ پیشرفت واقعی'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center transition active:scale-90 bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-100"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center text-center space-y-2.5 py-1">
          <div className="joy-float">
            <GlossyCrownSVG size={78} warm={isReturn} />
          </div>
          <h2 className="text-2xl font-black tracking-tight">
            {isReturn ? 'دمت گرم که برگشتی!' : 'جلسه با آرامش تمام شد'}
          </h2>
          <p className="text-xs leading-relaxed max-w-[300px] text-zinc-500 dark:text-zinc-300">
            {summary.abilityText}
          </p>
        </div>

        <div className="space-y-2 px-1">
          <StripedLiquidBar percent={summary.seasonProgress} height="h-4" warm={isReturn} />
          <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
            <span>هفتهٔ ۱</span>
            <span className="text-fuchsia-600 dark:text-fuchsia-300 tabular-nums">
              {summary.seasonTitle} · {toFaDigits(Math.round(summary.seasonProgress))}٪
            </span>
            <span>مأموریت هفتهٔ ۴</span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[
            {
              value: toFaDigits(summary.wordsProduced),
              unit: 'واژه',
              label: 'تولید فعال',
              color: 'text-fuchsia-600 dark:text-fuchsia-300',
            },
            {
              value: toFaDigits(summary.leitnerDueCount),
              unit: 'کارت',
              label: 'آماده در لایتنر',
              color: 'text-violet-600 dark:text-violet-300',
            },
            {
              value: '۰',
              unit: 'بدهی',
              label: 'صف متعادل',
              color: 'text-emerald-600 dark:text-emerald-300',
            },
          ].map((stat, i) => (
            <div
              key={i}
              className="rounded-2xl p-3 text-center space-y-1 bg-zinc-50 border border-zinc-100 dark:bg-white/[0.06] dark:border-white/10"
            >
              <div className="text-lg font-black tabular-nums">
                {stat.value}
                {stat.unit && (
                  <span className="text-[10px] font-bold mr-0.5 text-zinc-500 dark:text-zinc-400">
                    {stat.unit}
                  </span>
                )}
              </div>
              <div className={`text-[10px] font-extrabold ${stat.color}`}>{stat.label}</div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onGoToLeitner}
          className="w-full cursor-pointer rounded-2xl p-3 flex items-center justify-between text-xs transition active:scale-[0.98] bg-violet-50 text-violet-800 dark:bg-violet-500/20 dark:text-violet-100 dark:border dark:border-violet-400/25"
        >
          <span className="font-bold text-right truncate">
            مرور عبارات ذخیره‌شده در جعبهٔ لایتنر ({toFaDigits(summary.leitnerDueCount)} آماده)
          </span>
          <ChevronLeft className="w-4 h-4 shrink-0" />
        </button>

        <button
          type="button"
          onClick={onGoToday || onClose}
          className="w-full py-4 rounded-[22px] text-sm font-extrabold shadow-lg active:scale-[0.98] transition bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
        >
          {ctaLabel}
        </button>
      </div>
    </div>
  );
};
