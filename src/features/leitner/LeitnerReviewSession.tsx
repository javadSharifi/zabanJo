import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  Check,
  Eye,
  Gauge,
  RotateCcw,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import { StripedLiquidBar } from '../../components/JoyVisuals';
import { LEITNER_INTERVAL_LABELS_FA } from '../../domain/leitner';
import {
  LeitnerSessionItem,
  LeitnerSessionState,
  getActiveSessionCard,
} from '../../domain/leitnerSessionReducer';
import { FsrsRating, QuietMode } from '../../types';
import { toFaDigits } from '../../utils/persian';
import { BOX_TONES } from './boxTones';

interface LeitnerReviewSessionProps {
  session: LeitnerSessionState;
  textDirection: 'ltr' | 'rtl';
  quietMode: QuietMode;
  busyAnswer: boolean;
  onExit: () => void;
  onReveal: () => void;
  onToggleReverseMode: () => void;
  onAnswer: (rating: FsrsRating) => void;
  onPauseCard: (card: LeitnerSessionItem) => void;
  onUndoLastRemoved: () => void;
  onPlayTerm: (text: string) => void;
  onOpenWord: (wordId: number) => void;
}

export const LeitnerReviewSession: React.FC<LeitnerReviewSessionProps> = ({
  session,
  textDirection,
  quietMode,
  busyAnswer,
  onExit,
  onReveal,
  onToggleReverseMode,
  onAnswer,
  onPauseCard,
  onUndoLastRemoved,
  onPlayTerm,
  onOpenWord,
}) => {
  const activeCard = getActiveSessionCard(session);
  const lastAutoPlayedRef = useRef<string | null>(null);

  const progressPct = session.roundDone
    ? 100
    : Math.round(((session.index + 1) / Math.max(1, session.queue.length)) * 100);

  // Smart audio timing to prevent auditory crutch / illusion of competence:
  // - Boxes 1–2 (non-reverse): auto-play on card reveal (dual coding).
  // - Boxes 3–5 or reverse production mode: auto-play ONLY after meaning/answer is revealed.
  useEffect(() => {
    if (!activeCard || quietMode === 'silent') return;
    const shouldPlayNow =
      !session.reverseMode && activeCard.box <= 2
        ? true
        : session.revealed;
    if (!shouldPlayNow) return;

    const phaseKey = `${activeCard.key}-${session.index}-${session.revealed ? 'rev' : 'front'}`;
    if (lastAutoPlayedRef.current === phaseKey) return;
    // Prevent double-playing on Boxes 1-2 when revealing if we already played the front
    if (!session.reverseMode && activeCard.box <= 2 && session.revealed) return;
    lastAutoPlayedRef.current = phaseKey;
    onPlayTerm(activeCard.term);
  }, [activeCard?.key, session.index, session.revealed, session.reverseMode, quietMode]);

  return (
    <div className="space-y-4">
      <header className="joy-enter flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onExit}
            className="joy-glass inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-extrabold active:scale-95 transition"
          >
            <X className="w-4 h-4" />
            <span>بازگشت</span>
          </button>

          {session.undoStack.length > 0 && (
            <button
              type="button"
              disabled={busyAnswer}
              onClick={onUndoLastRemoved}
              className="joy-glass inline-flex items-center gap-1 px-3 py-2 rounded-full text-[11px] font-extrabold text-amber-700 dark:text-amber-300 active:scale-95 transition disabled:opacity-45"
              title="برگرداندن آخرین کارت متوقف‌شده به صف"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>بازگردانی ({toFaDigits(session.undoStack.length)})</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleReverseMode}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-extrabold transition active:scale-95 ${
              session.reverseMode
                ? 'bg-indigo-600 text-white'
                : 'joy-glass text-zinc-600 dark:text-zinc-300'
            }`}
            title="جابه‌جایی حالت بازشناسی و تولید فعال"
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>{session.reverseMode ? 'معکوس' : 'عادی'}</span>
          </button>
          <span className="text-xs font-black tabular-nums text-zinc-600 dark:text-zinc-300">
            {session.roundDone
              ? 'پایان دور'
              : `${toFaDigits(session.index + 1)} / ${toFaDigits(session.queue.length)}`}
          </span>
        </div>
      </header>

      <StripedLiquidBar percent={progressPct} height="h-2.5" />

      {session.roundDone ? (
        <section className="joy-enter joy-card rounded-[32px] p-6 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white flex items-center justify-center shadow-lg">
            <Check className="w-8 h-8 stroke-[3]" />
          </div>
          <div className="space-y-1">
            <h2 className="text-xl font-black">
              {session.isFreeReview
                ? 'مرور آزاد تمام شد'
                : 'آفرین! مرور لایتنر تمام شد'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {session.isFreeReview
                ? 'این دور فقط برای تمرین بود و زمان‌بندی و جعبه‌های کارت‌ها تغییر نکردند.'
                : 'زمان‌بندی همهٔ کارت‌ها به‌صورت یکپارچه با FSRS به‌روز شد و تکرارهای درون‌جلسه‌ای ارتقای کاذب ایجاد نکردند.'}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 max-w-sm mx-auto">
            <div className="rounded-2xl p-3 bg-emerald-500/10 border border-emerald-500/20">
              <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                {toFaDigits(session.correctCount)}
              </p>
              <p className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
                بلد بودم
              </p>
            </div>
            <div className="rounded-2xl p-3 bg-amber-500/10 border border-amber-500/20">
              <p className="text-xl font-black text-amber-700 dark:text-amber-300 tabular-nums">
                {toFaDigits(session.hardCount)}
              </p>
              <p className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
                به سختی
              </p>
            </div>
            <div className="rounded-2xl p-3 bg-rose-500/10 border border-rose-500/20">
              <p className="text-xl font-black text-rose-700 dark:text-rose-300 tabular-nums">
                {toFaDigits(session.wrongCount)}
              </p>
              <p className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
                نیاز به تمرین
              </p>
            </div>
          </div>
          {session.retryClearedCount > 0 && (
            <p className="text-[11px] font-bold text-violet-600 dark:text-violet-300">
              {toFaDigits(session.retryClearedCount)} کارتِ فراموش‌شده در همین دور دوباره تثبیت شد.
            </p>
          )}
          <button
            type="button"
            onClick={onExit}
            className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 text-sm font-extrabold active:scale-[0.98] transition"
          >
            دیدن وضعیت جعبه‌ها
          </button>
        </section>
      ) : activeCard ? (
        <div key={`${activeCard.key}-${session.index}`} className="joy-enter space-y-3.5">
          {/* Status ribbons: Free Review / In-Session Retry / Leech */}
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            {session.isFreeReview && (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-sky-500/15 text-sky-700 dark:bg-sky-500/25 dark:text-sky-200">
                مرور آزاد · بدون تغییر زمان‌بندی
              </span>
            )}
            {activeCard.isRetryInSession && (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-violet-500/15 text-violet-700 dark:bg-violet-500/25 dark:text-violet-200">
                تکرار تثبیتی همین دور · بدون ارتقای جعبه
              </span>
            )}
            {activeCard.isMasteredCheck && (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-200">
                بررسی دوره‌ای تسلط
              </span>
            )}
          </div>

          {activeCard.isLeech && (
            <div className="rounded-2xl px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-[11px] font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                این کارت {toFaDigits(activeCard.lapses)} بار فراموش شده است؛ یک جملهٔ مثال یا تصویر ذهنی برایش بساز یا موقتاً متوقفش کن تا روی حافظه فشار نیاورد.
              </span>
            </div>
          )}

          <article className="joy-card rounded-[32px] p-5 sm:p-6 min-h-[340px] flex flex-col justify-between gap-6">
            {/* Clean Card Header */}
            <div className="flex items-center justify-between gap-2">
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${BOX_TONES[activeCard.box].badge}`}
              >
                جعبهٔ {toFaDigits(activeCard.box)} · {LEITNER_INTERVAL_LABELS_FA[activeCard.box]}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={quietMode === 'silent'}
                  onClick={() => onPlayTerm(activeCard.term)}
                  aria-label="پخش تلفظ"
                  title="پخش تلفظ"
                  className="w-9 h-9 rounded-full bg-violet-500/10 text-violet-700 hover:bg-violet-500/18 dark:bg-violet-500/20 dark:text-violet-200 flex items-center justify-center active:scale-90 transition disabled:opacity-40"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={busyAnswer}
                  onClick={() => onPauseCard(activeCard)}
                  aria-label="توقف موقت / مخفی کردن"
                  title="توقف موقت / مخفی کردن"
                  className="w-9 h-9 rounded-full bg-zinc-500/10 text-zinc-600 hover:bg-zinc-500/20 dark:bg-white/10 dark:text-zinc-300 flex items-center justify-center active:scale-90 transition disabled:opacity-40"
                >
                  <Archive className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Prompt / Revealed Side */}
            <div className="text-center space-y-4 my-auto py-4">
              {session.reverseMode ? (
                <>
                  <p className="text-2xl sm:text-3xl font-black text-zinc-900 dark:text-white leading-relaxed">
                    {activeCard.translationFa}
                  </p>
                  {session.revealed ? (
                    <div className="joy-pop mx-auto max-w-sm rounded-2xl px-4 py-3.5 bg-zinc-50 border border-zinc-200/70 dark:bg-white/[0.06] dark:border-white/10 space-y-2">
                      <p
                        dir={textDirection}
                        className="font-en text-2xl sm:text-3xl font-black text-zinc-900 dark:text-white break-words"
                      >
                        {activeCard.term}
                      </p>
                      {activeCard.contextNote && (
                        <p className="text-xs text-zinc-600 dark:text-zinc-300">
                          سرنخ: {activeCard.contextNote}
                        </p>
                      )}
                      {activeCard.word && (
                        <button
                          type="button"
                          onClick={() => onOpenWord(activeCard.word!.id)}
                          className="text-[11px] font-bold text-violet-600 dark:text-violet-300 hover:underline"
                        >
                          مشاهدهٔ جزئیات و مثال‌ها
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400 dark:text-zinc-500">
                      عبارت را در ذهنت بساز، سپس پاسخ را ببین
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p
                    dir={textDirection}
                    className="font-en text-4xl sm:text-5xl font-black tracking-tight break-words text-zinc-900 dark:text-white"
                  >
                    {activeCard.term}
                  </p>
                  {session.revealed ? (
                    <div className="joy-pop mx-auto max-w-sm rounded-2xl px-4 py-3.5 bg-zinc-50 border border-zinc-200/70 dark:bg-white/[0.06] dark:border-white/10 space-y-2">
                      <p className="text-lg font-extrabold text-zinc-900 dark:text-white leading-relaxed">
                        {activeCard.translationFa}
                      </p>
                      {activeCard.contextNote && (
                        <p className="text-xs text-zinc-600 dark:text-zinc-300">
                          سرنخ: {activeCard.contextNote}
                        </p>
                      )}
                      {activeCard.word && (
                        <button
                          type="button"
                          onClick={() => onOpenWord(activeCard.word!.id)}
                          className="text-[11px] font-bold text-violet-600 dark:text-violet-300 hover:underline"
                        >
                          مشاهدهٔ جزئیات و مثال‌ها
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400 dark:text-zinc-500">
                      {activeCard.box >= 3
                        ? 'ابتدا بدون کمک صوت یادآوری کن؛ تلفظ پس از نمایش معنی پخش می‌شود'
                        : 'قبل از دیدن معنی، در ذهنت یادآوری کن'}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Footer Actions */}
            {!session.revealed ? (
              <button
                type="button"
                onClick={onReveal}
                className="w-full py-4 rounded-2xl bg-gradient-to-l from-violet-600 to-indigo-600 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 active:scale-[0.98] transition"
              >
                <Eye className="w-4 h-4" />
                <span>{session.reverseMode ? 'نمایش عبارت' : 'نمایش معنی'}</span>
              </button>
            ) : activeCard.isRetryInSession ? (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busyAnswer}
                  onClick={() => onAnswer(1)}
                  className="py-3.5 px-3 rounded-2xl bg-rose-500/10 hover:bg-rose-500/15 text-rose-700 border border-rose-500/25 dark:bg-rose-500/18 dark:text-rose-200 text-xs sm:text-sm font-extrabold active:scale-95 transition disabled:opacity-50"
                >
                  هنوز یادم نماند
                </button>
                <button
                  type="button"
                  disabled={busyAnswer}
                  onClick={() => onAnswer(3)}
                  className="py-3.5 px-3 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs sm:text-sm font-extrabold shadow-md shadow-violet-600/25 active:scale-95 transition disabled:opacity-50"
                >
                  الان یادم آمد (پایان تکرار)
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busyAnswer}
                  onClick={() => onAnswer(1)}
                  className="py-3.5 px-2 rounded-2xl bg-rose-500/10 hover:bg-rose-500/15 text-rose-700 border border-rose-500/25 dark:bg-rose-500/18 dark:text-rose-200 text-xs font-extrabold active:scale-95 transition disabled:opacity-50 flex flex-col items-center gap-1"
                >
                  <span className="inline-flex items-center gap-1">
                    <RotateCcw className="w-3.5 h-3.5" />
                    بلد نبودم
                  </span>
                  <span className="text-[10px] font-semibold opacity-80">
                    {session.isFreeReview ? 'مرور فردا' : 'سقوط نرم'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busyAnswer}
                  onClick={() => onAnswer(2)}
                  className="py-3.5 px-2 rounded-2xl bg-amber-500/12 hover:bg-amber-500/18 text-amber-800 border border-amber-500/25 dark:bg-amber-500/20 dark:text-amber-200 text-xs font-extrabold active:scale-95 transition disabled:opacity-50 flex flex-col items-center gap-1"
                >
                  <span className="inline-flex items-center gap-1">
                    <Gauge className="w-3.5 h-3.5" />
                    به سختی
                  </span>
                  <span className="text-[10px] font-semibold opacity-80">
                    {session.isFreeReview ? 'بدون تغییر' : 'فاصلهٔ کوتاه‌تر'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busyAnswer}
                  onClick={() => onAnswer(3)}
                  className="py-3.5 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md shadow-emerald-600/25 active:scale-95 transition disabled:opacity-50 flex flex-col items-center gap-1"
                >
                  <span className="inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    بلد بودم
                  </span>
                  <span className="text-[10px] font-semibold opacity-90">
                    {session.isFreeReview ? 'بدون تغییر' : 'زمان‌بندی FSRS'}
                  </span>
                </button>
              </div>
            )}
          </article>
        </div>
      ) : null}
    </div>
  );
};
