import React, { useMemo, useState } from 'react';
import { Check, ChevronLeft, Volume2, X } from 'lucide-react';
import { createInitialProgress, markMasteredSkip } from '../domain/fsrs';
import { getActivePhrases, MAX_ACTIVE_PHRASES, PHRASE_AUTO_ARCHIVE_DAYS } from '../domain/phraseQueue';
import { saveProgressAndEvent } from '../data/repository';
import { playPronunciation } from '../services/audio';
import { AccentLocale, QuietMode, SavedPhrase, UserWordProgress, WordRecord } from '../types';
import { toFaDigits } from '../utils/persian';
import { GlossyCrownSVG, StripedLiquidBar } from './JoyVisuals';

// ---------------------------------------------------------------------------
// 1. Progress Mirror Bottom Sheet (Session End / Today's Mirror)
// ---------------------------------------------------------------------------
export interface ProgressMirrorSummary {
  wordsProduced: number;
  leitnerDueCount: number;
  abilityText: string;
  isReturn: boolean;
  seasonTitle: string;
  seasonProgress: number;
}

interface ProgressMirrorSheetProps {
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

// ---------------------------------------------------------------------------
// 2. Controlled Saved Phrases Queue Sheet (Max 30 Active)
// ---------------------------------------------------------------------------
interface PhraseQueueSheetProps {
  phrases: SavedPhrase[];
  accent: AccentLocale;
  quietMode: QuietMode;
  onClose: () => void;
  onArchive: (phrase: SavedPhrase) => void;
  onKeep: (phrase: SavedPhrase) => void;
  onPracticeNow: () => void;
}

export const PhraseQueueSheet: React.FC<PhraseQueueSheetProps> = ({
  phrases,
  accent,
  quietMode,
  onClose,
  onArchive,
  onKeep,
  onPracticeNow,
}) => {
  const activePhrases = useMemo(() => getActivePhrases(phrases), [phrases]);

  const computeDaysLeft = (phrase: SavedPhrase): number => {
    const refIso = phrase.last_practiced_at ?? phrase.created_at;
    const elapsedDays = Math.floor((Date.now() - new Date(refIso).getTime()) / 86400000);
    return Math.max(0, PHRASE_AUTO_ARCHIVE_DAYS - Math.max(0, elapsedDays));
  };

  return (
    <div
      onClick={onClose}
      className="joy-backdrop-in fixed inset-0 z-50 bg-black/55 backdrop-blur-[6px] flex items-end justify-center p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="صف عبارت‌های ذخیره‌شده"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="joy-sheet-in w-full max-w-[460px] max-h-[84dvh] flex flex-col rounded-[34px] p-5 space-y-4 bg-white text-zinc-900 shadow-2xl dark:bg-[#171923] dark:text-zinc-100 dark:border dark:border-white/15 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="w-10 h-1.5 rounded-full bg-zinc-400/40 mx-auto -mt-1 shrink-0" />

        <div className="flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-black">صف عبارت‌های ذخیره‌شده</h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {toFaDigits(activePhrases.length)} از {toFaDigits(MAX_ACTIVE_PHRASES)} جای فعال · بعد از ۳۰ روز بدون استفاده آرشیو می‌شود
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-100 active:scale-90 transition"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar space-y-2.5">
          {activePhrases.length === 0 ? (
            <p className="text-center text-xs py-10 text-zinc-500 dark:text-zinc-400 leading-relaxed">
              صف عبارت‌هایت خالی است؛ از بخش لایتنر یا جلسه روی عبارت‌های جذاب ضربه بزن.
            </p>
          ) : (
            activePhrases.map((p) => {
              const daysLeft = computeDaysLeft(p);
              return (
                <div
                  key={p.id}
                  className="rounded-2xl p-3.5 space-y-2 border bg-zinc-50 border-zinc-200/60 dark:bg-white/[0.06] dark:border-white/10"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p dir="ltr" className="font-en text-sm font-extrabold text-right break-words">
                        {p.phrase_en}
                      </p>
                      <p className="text-xs mt-0.5 text-zinc-600 dark:text-zinc-300">{p.translation_fa}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void playPronunciation({
                          text: p.phrase_en,
                          preferredLocale: accent,
                          quietMode,
                        })
                      }
                      className="p-2 rounded-full active:scale-90 transition bg-violet-500/12 text-violet-600 dark:bg-violet-500/22 dark:text-fuchsia-300 shrink-0"
                      aria-label={`پخش تلفظ ${p.phrase_en}`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                    <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                      {toFaDigits(daysLeft)} روز تا آرشیو خودکار
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onPracticeNow}
                        className="px-2.5 py-1.5 rounded-xl bg-violet-600 text-white text-[10px] font-bold active:scale-95 transition"
                      >
                        الان تمرین کن
                      </button>
                      <button
                        type="button"
                        onClick={() => onKeep(p)}
                        className="px-2.5 py-1.5 rounded-xl text-[10px] font-bold active:scale-95 transition bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200"
                      >
                        نگه دار
                      </button>
                      <button
                        type="button"
                        onClick={() => onArchive(p)}
                        className="px-2.5 py-1.5 rounded-xl text-[10px] font-bold active:scale-95 transition bg-zinc-200/80 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
                      >
                        آرشیو
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Optional Quick Adaptive Level Check Sheet (Saves Real master_skip in DB)
// ---------------------------------------------------------------------------
interface QuickLevelCheckSheetProps {
  words: WordRecord[];
  progressList: UserWordProgress[];
  restDays: number[];
  boundaryHour: number;
  onClose: () => void;
  onComplete: (knownCount: number) => void;
}

export const QuickLevelCheckSheet: React.FC<QuickLevelCheckSheetProps> = ({
  words,
  progressList,
  restDays,
  boundaryHour,
  onClose,
  onComplete,
}) => {
  const progressMap = useMemo(() => new Map(progressList.map((p) => [p.word_id, p])), [progressList]);

  const [sampleSeed] = useState(() => Math.floor(Math.random() * 10000));

  const sampleWords = useMemo(() => {
    const active = words.filter((w) => w.is_active && !w.is_vulgar);
    const pickByCefr = (cefr: string, fallbackIdx: number) => {
      const band = active.filter((w) => w.cefr === cefr);
      if (band.length > 0) {
        const windowSize = Math.max(1, Math.min(band.length, 40));
        return band[sampleSeed % windowSize];
      }
      return active[Math.min(fallbackIdx, Math.max(0, active.length - 1))];
    };

    const bands = [
      { label: '۱–۳۰۰ (A1)', target: pickByCefr('A1', 0) },
      { label: '۳۰۰–۸۰۰ (A2)', target: pickByCefr('A2', 12) },
      { label: '۸۰۰–۱۴۰۰ (B1)', target: pickByCefr('B1', 28) },
      { label: '۱۴۰۰–۲۰۰۰ (B2)', target: pickByCefr('B2', 42) },
    ];

    const seen = new Set<number>();
    return bands
      .filter((b): b is { label: string; target: WordRecord } => {
        if (!b.target || seen.has(b.target.id)) return false;
        seen.add(b.target.id);
        return true;
      })
      .map((b) => ({
        word: b.target,
        bandLabel: b.label,
      }));
  }, [words, sampleSeed]);

  const [checkedIds, setCheckedIds] = useState<number[]>(() =>
    sampleWords
      .filter((item, idx) => progressMap.get(item.word.id)?.status === 'mastered_skip' || idx === 0)
      .map((item) => item.word.id)
  );
  const [saving, setSaving] = useState(false);

  const toggle = (wordId: number) => {
    setCheckedIds((prev) => (prev.includes(wordId) ? prev.filter((id) => id !== wordId) : [...prev, wordId]));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const now = new Date();
      for (const wordId of checkedIds) {
        const wordCourseId = words.find((w) => w.id === wordId)?.course_id;
        const existing = progressMap.get(wordId) ?? createInitialProgress(wordId, wordCourseId);
        const updated = markMasteredSkip(existing, now, restDays, boundaryHour);
        await saveProgressAndEvent(updated);
      }
      onComplete(checkedIds.length);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="joy-backdrop-in fixed inset-0 z-50 bg-black/55 backdrop-blur-[6px] flex items-end justify-center p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="سریع سطحم را پیدا کن"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="joy-sheet-in w-full max-w-[460px] rounded-[34px] p-5 space-y-4 bg-white text-zinc-900 shadow-2xl dark:bg-[#171923] dark:text-zinc-100 dark:border dark:border-white/15 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="w-10 h-1.5 rounded-full bg-zinc-400/40 mx-auto -mt-1" />
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-black">سریع سطحم را پیدا کن</h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              کلمه‌هایی را که کاملاً بلدی تیک بزن تا به لبهٔ دانش واقعی برسی
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-100 active:scale-90 transition"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          {sampleWords.map(({ word, bandLabel }) => {
            const isChecked = checkedIds.includes(word.id);
            return (
              <button
                key={word.id}
                type="button"
                onClick={() => toggle(word.id)}
                className={`w-full p-3.5 rounded-2xl flex items-center justify-between border transition active:scale-[0.98] ${
                  isChecked
                    ? 'bg-emerald-500/12 border-emerald-400/50 text-zinc-900 dark:bg-emerald-500/20 dark:border-emerald-400/50 dark:text-white'
                    : 'bg-zinc-50 border-zinc-200/80 text-zinc-800 dark:bg-white/[0.06] dark:border-white/10 dark:text-zinc-200'
                }`}
              >
                <div className="text-right">
                  <p dir="ltr" className="font-en text-sm font-black text-right">
                    {word.word}
                  </p>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    {word.translation_fa} · بازهٔ بسامد {bandLabel}
                  </p>
                </div>
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition shrink-0 ${
                    isChecked
                      ? 'bg-emerald-500 text-white scale-110'
                      : 'border border-zinc-300 dark:border-zinc-500'
                  }`}
                >
                  {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="w-full py-4 rounded-[22px] text-xs font-extrabold active:scale-[0.98] transition bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 disabled:opacity-60"
        >
          {saving ? 'در حال ذخیره...' : 'تنظیم هوشمند لبهٔ دانش'}
        </button>
      </div>
    </div>
  );
};
