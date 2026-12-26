import React from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Clock,
  Play,
  Sparkles,
} from 'lucide-react';
import {
  LEITNER_BOX_LIMITS,
  LEITNER_INTERVAL_LABELS_FA,
  LeitnerBox,
  LeitnerSummary,
  MAX_LEITNER_CARDS,
} from '../../domain/leitner';
import { toFaDigits } from '../../utils/persian';
import { BOX_TONES } from './boxTones';

interface LeitnerStatsAndBoxesProps {
  summary: LeitnerSummary;
  boxFilter: LeitnerBox | 'all';
  onChangeBoxFilter: (next: LeitnerBox | 'all') => void;
  dueCount: number;
  filteredCount: number;
  canDoFreeReviewToday: boolean;
  reverseMode: boolean;
  onToggleReverseMode: () => void;
  onStartReview: (isFreeReview: boolean) => void;
}

export const LeitnerStatsAndBoxes: React.FC<LeitnerStatsAndBoxesProps> = ({
  summary,
  boxFilter,
  onChangeBoxFilter,
  dueCount,
  filteredCount,
  canDoFreeReviewToday,
  reverseMode,
  onToggleReverseMode,
  onStartReview,
}) => {
  const box1Count = summary.boxes[0]?.total ?? 0;
  const box1SoftMax = LEITNER_BOX_LIMITS[1] ?? MAX_LEITNER_CARDS;
  const box1Overloaded = box1Count > box1SoftMax;
  const hasDue = dueCount > 0;
  const freeBlocked = !hasDue && filteredCount > 0 && !canDoFreeReviewToday;
  const disabled = filteredCount === 0 || freeBlocked;

  return (
    <>
      {/* Quick Summary Stats */}
      <section className="joy-enter joy-delay-1 grid grid-cols-3 gap-2">
        <div className="joy-card rounded-[22px] p-3 text-center">
          <p className="text-xl font-black text-rose-600 dark:text-rose-300 tabular-nums">
            {toFaDigits(summary.totalDue)}
          </p>
          <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
            آمادهٔ مرور
          </p>
        </div>
        <div className="joy-card rounded-[22px] p-3 text-center">
          <p
            className={`text-xl font-black tabular-nums ${
              box1Overloaded
                ? 'text-amber-600 dark:text-amber-300'
                : 'text-violet-600 dark:text-fuchsia-300'
            }`}
          >
            {toFaDigits(box1Count)}/{toFaDigits(box1SoftMax)}
          </p>
          <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
            {box1Overloaded ? 'جعبهٔ ۱ (پیشنهاد مرور)' : 'ظرفیت نرم جعبهٔ ۱'}
          </p>
        </div>
        <div className="joy-card rounded-[22px] p-3 text-center">
          <p className="text-xl font-black text-emerald-600 dark:text-emerald-300 tabular-nums">
            {toFaDigits(summary.masteredBoxCount)}
          </p>
          <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
            نگهداری بلندمدت
          </p>
        </div>
      </section>

      {/* Soft Cap / Leech Guidance Banner */}
      {(box1Overloaded || summary.leechCount > 0) && (
        <div className="joy-enter rounded-2xl px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-[11px] font-bold flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            {box1Overloaded && (
              <p>
                جعبهٔ ۱ از سقف پیشنهادی ({toFaDigits(box1SoftMax)} کارت) عبور کرده؛ ولی افزودن کارت جدید قفل نیست.
              </p>
            )}
            {summary.leechCount > 0 && (
              <p>
                {toFaDigits(summary.leechCount)} کارت بارها فراموش شده‌اند؛ هنگام مرور روی آن‌ها پیشنهاد سرنخ/مثال نمایش داده می‌شود.
              </p>
            )}
          </div>
        </div>
      )}

      {/* 5 Interactive Leitner Boxes (Projected from FSRS Stability) */}
      <section className="joy-enter joy-delay-2 space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-extrabold text-zinc-600 dark:text-zinc-300">
            ۵ جعبهٔ حافظه (مبتنی بر FSRS)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleReverseMode}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold transition active:scale-95 ${
                reverseMode
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'joy-glass text-zinc-600 dark:text-zinc-300'
              }`}
              title="نمایش معنی فارسی و یادآوری عبارت"
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>{reverseMode ? 'تولید فعال (معکوس)' : 'بازشناسی'}</span>
            </button>
            {boxFilter !== 'all' && (
              <button
                type="button"
                onClick={() => onChangeBoxFilter('all')}
                className="text-[11px] font-bold text-violet-600 dark:text-fuchsia-300"
              >
                نمایش همه
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {summary.boxes.map((b) => {
            const active = boxFilter === b.box;
            const tone = BOX_TONES[b.box];
            return (
              <button
                key={b.box}
                type="button"
                onClick={() => onChangeBoxFilter(boxFilter === b.box ? 'all' : b.box)}
                className={`rounded-2xl p-2.5 border text-center transition-all active:scale-95 flex flex-col items-center gap-1 ${
                  active ? tone.active : `${tone.bg} dark:bg-white/[0.04]`
                }`}
              >
                <span className="text-[10px] font-extrabold opacity-85">
                  جعبه {toFaDigits(b.box)}
                </span>
                <span className="text-base font-black tabular-nums leading-none">
                  {toFaDigits(b.total)}
                  {LEITNER_BOX_LIMITS[b.box] !== null && (
                    <span className="text-[9px] font-bold opacity-60">
                      /{toFaDigits(LEITNER_BOX_LIMITS[b.box]!)}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[9px] font-bold leading-tight ${
                    active ? 'opacity-90' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {b.due > 0
                    ? `${toFaDigits(b.due)} امروز`
                    : b.box === 5
                    ? '۹۰ روز+'
                    : b.box === 1
                    ? '۱ روز'
                    : LEITNER_INTERVAL_LABELS_FA[b.box].replace('هر ', '')}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Primary Review CTA */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => onStartReview(!hasDue)}
        className={`joy-enter joy-delay-3 w-full rounded-[24px] p-4 flex items-center justify-between gap-3 transition ${
          freeBlocked
            ? 'bg-zinc-200/80 text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300 border border-zinc-300/70 dark:border-white/10 cursor-not-allowed'
            : 'joy-shimmer-btn bg-gradient-to-l from-violet-600 via-fuchsia-500 to-indigo-600 text-white shadow-lg shadow-violet-500/30 active:scale-[0.98] disabled:opacity-45'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
              freeBlocked ? 'bg-zinc-300/70 dark:bg-white/10' : 'bg-white/20'
            }`}
          >
            {freeBlocked ? (
              <Clock className="w-5 h-5" />
            ) : (
              <Play className="w-5 h-5 fill-white mr-0.5" />
            )}
          </div>
          <div className="text-right min-w-0">
            <p className="text-sm font-black truncate">
              {hasDue
                ? `شروع مرور لایتنر (${toFaDigits(dueCount)} کارت امروز)`
                : freeBlocked
                ? 'مرور آزاد امروز انجام شد'
                : filteredCount > 0
                ? `مرور آزاد بدون تغییر زمان‌بندی (${toFaDigits(filteredCount)} کارت)`
                : 'کارتی برای مرور نیست'}
            </p>
            <p
              className={`text-[11px] truncate ${
                freeBlocked ? 'opacity-80' : 'text-white/90'
              }`}
            >
              {hasDue
                ? 'ترتیب عادلانه بر اساس نسبت تأخیر حافظه (بدون گرسنگی صف)'
                : freeBlocked
                ? 'هر روز فقط یک بار مرور آزاد مجاز است؛ نوبت بعدی فردا'
                : 'عبارت جدید اضافه کن یا از بخش واژگان ذخیره کن'}
            </p>
          </div>
        </div>
        {freeBlocked ? (
          <Check className="w-5 h-5 shrink-0 opacity-75" />
        ) : (
          <Sparkles className="w-5 h-5 shrink-0 opacity-90" />
        )}
      </button>
    </>
  );
};
