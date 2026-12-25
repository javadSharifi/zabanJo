import React, { useMemo, useState } from 'react';
import {
  Archive,
  Bookmark,
  Check,
  Eye,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { AudioModePill, StripedLiquidBar } from '../../components/JoyVisuals';
import { db } from '../../data/db';
import { saveProgressAndEvent, upsertSavedPhrase } from '../../data/repository';
import { getCourseProfile, resolveCourseLangTag } from '../../domain/courses';
import { getLearningDay } from '../../domain/dayBoundary';
import { scheduleFsrs } from '../../domain/fsrs';
import {
  LEITNER_BOXES,
  LEITNER_INTERVAL_LABELS_FA,
  LeitnerBox,
  LeitnerCardItem,
  LeitnerSourceFilter,
  buildLeitnerCards,
  reviewPhraseLeitner,
  summarizeLeitnerBoxes,
} from '../../domain/leitner';
import { canAddActivePhrase, createSavedPhrase, MAX_ACTIVE_PHRASES } from '../../domain/phraseQueue';
import { playPronunciation, playRewardChime } from '../../services/audio';
import {
  QuietMode,
  SavedPhrase,
  UserSettings,
  UserWordProgress,
  WordRecord,
} from '../../types';
import { toFaDigits } from '../../utils/persian';

interface LeitnerViewProps {
  words: WordRecord[];
  progressList: UserWordProgress[];
  savedPhrases: SavedPhrase[];
  settings: UserSettings;
  quietMode: QuietMode;
  soundEffects: boolean;
  onCycleQuietMode: () => void;
  onOpenWord: (wordId: number) => void;
  onDataChanged: () => void;
  onTriggerToast: (message: string, undoAction?: (() => void) | null) => void;
}

const BOX_TONES: Record<LeitnerBox, { bg: string; active: string; badge: string }> = {
  1: {
    bg: 'bg-rose-500/8 border-rose-500/25',
    active: 'bg-rose-600 text-white border-rose-600 shadow-md',
    badge: 'bg-rose-500/15 text-rose-700 dark:bg-rose-500/25 dark:text-rose-200',
  },
  2: {
    bg: 'bg-amber-500/8 border-amber-500/25',
    active: 'bg-amber-500 text-white border-amber-500 shadow-md',
    badge: 'bg-amber-500/15 text-amber-700 dark:bg-amber-500/25 dark:text-amber-200',
  },
  3: {
    bg: 'bg-sky-500/8 border-sky-500/25',
    active: 'bg-sky-600 text-white border-sky-600 shadow-md',
    badge: 'bg-sky-500/15 text-sky-700 dark:bg-sky-500/25 dark:text-sky-200',
  },
  4: {
    bg: 'bg-violet-500/8 border-violet-500/25',
    active: 'bg-violet-600 text-white border-violet-600 shadow-md',
    badge: 'bg-violet-500/15 text-violet-700 dark:bg-violet-500/25 dark:text-violet-200',
  },
  5: {
    bg: 'bg-emerald-500/8 border-emerald-500/25',
    active: 'bg-emerald-600 text-white border-emerald-600 shadow-md',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-200',
  },
};

export const LeitnerView: React.FC<LeitnerViewProps> = ({
  words,
  progressList,
  savedPhrases,
  settings,
  quietMode,
  soundEffects,
  onCycleQuietMode,
  onOpenWord,
  onDataChanged,
  onTriggerToast,
}) => {
  const [sourceFilter, setSourceFilter] = useState<LeitnerSourceFilter>('all');
  const [boxFilter, setBoxFilter] = useState<LeitnerBox | 'all'>('all');
  const [showArchived, setShowArchived] = useState(false);

  // Quick-add custom saved phrase form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newMeaning, setNewMeaning] = useState('');

  // Flashcard review session state
  const [reviewQueue, setReviewQueue] = useState<LeitnerCardItem[] | null>(null);
  const [reviewIdx, setReviewIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [roundDone, setRoundDone] = useState(false);
  const [busyAnswer, setBusyAnswer] = useState(false);

  const activeCourse = getCourseProfile(settings.current_course_id);
  const now = useMemo(() => new Date(), [savedPhrases, progressList, reviewQueue]);

  const summary = useMemo(
    () => summarizeLeitnerBoxes(savedPhrases, progressList, now),
    [savedPhrases, progressList, now]
  );

  const filteredCards = useMemo(
    () =>
      buildLeitnerCards({
        phrases: savedPhrases,
        progressList,
        words,
        now,
        source: sourceFilter,
        boxFilter,
      }),
    [savedPhrases, progressList, words, now, sourceFilter, boxFilter]
  );

  const dueCards = useMemo(() => filteredCards.filter((c) => c.isDue), [filteredCards]);
  const archivedPhrases = useMemo(
    () => savedPhrases.filter((p) => p.status === 'archived'),
    [savedPhrases]
  );

  const handlePlayTerm = (text: string) => {
    if (quietMode === 'silent') return;
    void playPronunciation({
      text,
      preferredLocale: settings.accent,
      langTag: resolveCourseLangTag(activeCourse.id, settings.accent),
      supportsLocalExampleTts: activeCourse.supportsLocalExampleTts,
      italianVoice: settings.italian_voice,
      quietMode,
    });
  };

  const handleAddPhrase = async (e: React.FormEvent) => {
    e.preventDefault();
    const term = newTerm.trim();
    const meaning = newMeaning.trim();
    if (!term || !meaning) return;

    const duplicate = savedPhrases.some(
      (p) => p.status === 'active' && p.phrase_en.toLowerCase() === term.toLowerCase()
    );
    if (duplicate) {
      onTriggerToast('این کلمه یا عبارت از قبل در جعبهٔ لایتنر هست.');
      return;
    }

    const check = canAddActivePhrase(savedPhrases);
    if (!check.allowed) {
      onTriggerToast(
        `صف عبارات فعال پر است (${toFaDigits(MAX_ACTIVE_PHRASES)} مورد)؛ یکی را آرشیو کن تا جا باز شود.`
      );
      return;
    }

    const created = createSavedPhrase(
      term,
      meaning,
      null,
      [],
      new Date(),
      activeCourse.id
    );
    created.leitner_box = 1;
    created.due_at = new Date().toISOString();
    created.reps = 0;
    created.lapses = 0;
    created.last_result = null;

    await upsertSavedPhrase(created);
    setNewTerm('');
    setNewMeaning('');
    setShowAddForm(false);
    onDataChanged();
    onTriggerToast(`«${term}» به جعبهٔ ۱ لایتنر اضافه شد.`);
  };

  const handleArchivePhrase = async (phrase: SavedPhrase) => {
    await upsertSavedPhrase({ ...phrase, status: 'archived' });
    onDataChanged();
    onTriggerToast('عبارت به آرشیو منتقل شد', () => {
      void upsertSavedPhrase({ ...phrase, status: 'active' }).then(onDataChanged);
    });
  };

  const handleRestorePhrase = async (phrase: SavedPhrase) => {
    const check = canAddActivePhrase(savedPhrases);
    if (!check.allowed) {
      onTriggerToast(`صف عبارات فعال پر است (${toFaDigits(MAX_ACTIVE_PHRASES)} مورد).`);
      return;
    }
    await upsertSavedPhrase({
      ...phrase,
      status: 'active',
      leitner_box: 1,
      due_at: new Date().toISOString(),
      last_practiced_at: new Date().toISOString(),
    });
    onDataChanged();
    onTriggerToast(`«${phrase.phrase_en}» به جعبهٔ ۱ برگشت.`);
  };

  const handleDeletePhrase = async (phrase: SavedPhrase) => {
    await db.saved_phrases.delete(phrase.id);
    onDataChanged();
    onTriggerToast('عبارت حذف شد', () => {
      void upsertSavedPhrase(phrase).then(onDataChanged);
    });
  };

  const startReview = (cardsToStudy: LeitnerCardItem[]) => {
    if (cardsToStudy.length === 0) return;
    setReviewQueue(cardsToStudy.slice(0, 40));
    setReviewIdx(0);
    setRevealed(false);
    setCorrectCount(0);
    setWrongCount(0);
    setRoundDone(false);
  };

  const exitReview = () => {
    setReviewQueue(null);
    setReviewIdx(0);
    setRevealed(false);
    setRoundDone(false);
    onDataChanged();
  };

  const handleAnswer = async (knew: boolean) => {
    if (!reviewQueue || busyAnswer) return;
    const current = reviewQueue[reviewIdx];
    if (!current) return;

    setBusyAnswer(true);
    try {
      const stamp = new Date();
      if (current.kind === 'phrase' && current.phrase) {
        const updated = reviewPhraseLeitner(current.phrase, knew, stamp);
        await upsertSavedPhrase(updated);
      } else if (current.kind === 'word' && current.progress) {
        const rating = knew ? 3 : 1;
        const updated = scheduleFsrs(
          current.progress,
          rating,
          current.progress.weakest_skill,
          stamp,
          settings.rest_days,
          settings.day_boundary_hour
        );
        await saveProgressAndEvent(updated, {
          id: `ev_lt_${Date.now()}_${current.progress.word_id}`,
          word_id: current.progress.word_id,
          course_id: current.progress.course_id,
          rating,
          skill: current.progress.weakest_skill,
          is_correct: knew,
          response_ms: 0,
          event_type: 'review',
          learning_day: getLearningDay(stamp, settings.day_boundary_hour),
          created_at: stamp.toISOString(),
          synced: false,
        });
      }

      if (soundEffects) {
        playRewardChime(knew ? 'step' : 'miss', knew ? correctCount : 0, quietMode);
      }

      let nextQueue = reviewQueue;
      if (knew) {
        setCorrectCount((c) => c + 1);
      } else {
        setWrongCount((c) => c + 1);
        // Gently re-queue missed card once at the end of this round so user reinforces it
        const alreadyRequeued = reviewQueue.filter((c) => c.key === current.key).length >= 2;
        if (!alreadyRequeued) {
          nextQueue = [
            ...reviewQueue,
            {
              ...current,
              box: 1,
            },
          ];
          setReviewQueue(nextQueue);
        }
      }

      const nextIdx = reviewIdx + 1;
      if (nextIdx >= nextQueue.length) {
        setRoundDone(true);
        onDataChanged();
        if (soundEffects) {
          playRewardChime('complete', 0, quietMode);
        }
      } else {
        setReviewIdx(nextIdx);
        setRevealed(false);
      }
    } finally {
      setBusyAnswer(false);
    }
  };

  // ==================== ACTIVE FLASHCARD REVIEW MODE ====================
  if (reviewQueue) {
    const activeCard = reviewQueue[reviewIdx];
    const progressPct = roundDone
      ? 100
      : Math.round(((reviewIdx + 1) / Math.max(1, reviewQueue.length)) * 100);

    return (
      <div className="space-y-4">
        <header className="joy-enter flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={exitReview}
            className="joy-glass inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-extrabold active:scale-95 transition"
          >
            <X className="w-4 h-4" />
            <span>بازگشت به جعبه‌ها</span>
          </button>
          <div className="flex items-center gap-2">
            <span className="text-xs font-black tabular-nums text-zinc-600 dark:text-zinc-300">
              {roundDone
                ? 'پایان دور'
                : `${toFaDigits(reviewIdx + 1)} / ${toFaDigits(reviewQueue.length)}`}
            </span>
            <AudioModePill quietMode={quietMode} onCycle={onCycleQuietMode} compact />
          </div>
        </header>

        <StripedLiquidBar percent={progressPct} height="h-2.5" />

        {roundDone ? (
          <section className="joy-enter joy-card rounded-[32px] p-6 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white flex items-center justify-center shadow-lg">
              <Check className="w-8 h-8 stroke-[3]" />
            </div>
            <div className="space-y-1">
              <h2 className="text-xl font-black">آفرین! مرور لایتنر تمام شد</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                کارت‌هایی که بلد بودی به جعبهٔ بعدی رفتند و بقیه برای تثبیت به جعبهٔ ۱ برگشتند.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 max-w-xs mx-auto">
              <div className="rounded-2xl p-3 bg-emerald-500/10 border border-emerald-500/20">
                <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {toFaDigits(correctCount)}
                </p>
                <p className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">بلد بودم</p>
              </div>
              <div className="rounded-2xl p-3 bg-rose-500/10 border border-rose-500/20">
                <p className="text-xl font-black text-rose-700 dark:text-rose-300 tabular-nums">
                  {toFaDigits(wrongCount)}
                </p>
                <p className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">نیاز به تمرین</p>
              </div>
            </div>
            <button
              type="button"
              onClick={exitReview}
              className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 text-sm font-extrabold active:scale-[0.98] transition"
            >
              دیدن وضعیت جعبه‌ها
            </button>
          </section>
        ) : activeCard ? (
          <div key={`${activeCard.key}-${reviewIdx}`} className="joy-enter space-y-3.5">
            <article className="joy-card rounded-[32px] p-6 min-h-[290px] flex flex-col justify-between gap-5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${BOX_TONES[activeCard.box].badge}`}>
                  جعبهٔ {toFaDigits(activeCard.box)} · {LEITNER_INTERVAL_LABELS_FA[activeCard.box]}
                </span>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                  {activeCard.kind === 'phrase' ? 'عبارت ذخیره‌شده' : 'واژهٔ یادگیری'}
                </span>
              </div>

              <div className="text-center space-y-3 py-2">
                <p
                  dir={activeCourse.textDirection}
                  className="font-en text-3xl sm:text-4xl font-black tracking-tight break-words"
                >
                  {activeCard.term}
                </p>

                <button
                  type="button"
                  disabled={quietMode === 'silent'}
                  onClick={() => handlePlayTerm(activeCard.term)}
                  className="mx-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-violet-500/12 text-violet-700 dark:bg-violet-500/22 dark:text-fuchsia-200 text-xs font-bold active:scale-95 transition disabled:opacity-40"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>پخش تلفظ</span>
                </button>

                {revealed && (
                  <div className="joy-pop pt-4 mt-2 border-t border-zinc-200/70 dark:border-white/10 space-y-2">
                    <p className="text-lg font-extrabold text-zinc-900 dark:text-white leading-relaxed">
                      {activeCard.translationFa}
                    </p>
                    {activeCard.word && (
                      <button
                        type="button"
                        onClick={() => onOpenWord(activeCard.word!.id)}
                        className="text-[11px] font-bold text-violet-600 dark:text-fuchsia-300 hover:underline"
                      >
                        مشاهدهٔ جزئیات و مثال‌ها
                      </button>
                    )}
                  </div>
                )}
              </div>

              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-500 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-violet-500/25 active:scale-[0.98] transition"
                >
                  <Eye className="w-4 h-4" />
                  <span>نمایش معنی</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busyAnswer}
                    onClick={() => void handleAnswer(false)}
                    className="py-3.5 rounded-2xl bg-rose-500/12 text-rose-700 border border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200 text-xs sm:text-sm font-extrabold active:scale-95 transition disabled:opacity-50 flex flex-col items-center gap-0.5"
                  >
                    <span className="inline-flex items-center gap-1">
                      <RotateCcw className="w-3.5 h-3.5" />
                      بلد نبودم
                    </span>
                    <span className="text-[10px] opacity-80">برگشت به جعبهٔ ۱</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAnswer}
                    onClick={() => void handleAnswer(true)}
                    className="py-3.5 rounded-2xl bg-emerald-600 text-white text-xs sm:text-sm font-extrabold shadow-md shadow-emerald-500/25 active:scale-95 transition disabled:opacity-50 flex flex-col items-center gap-0.5"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Check className="w-4 h-4" />
                      بلد بودم
                    </span>
                    <span className="text-[10px] opacity-90">
                      {activeCard.box >= 5
                        ? 'تثبیت در جعبهٔ ۵'
                        : `انتقال به جعبهٔ ${toFaDigits(activeCard.box + 1)}`}
                    </span>
                  </button>
                </div>
              )}
            </article>
          </div>
        ) : null}
      </div>
    );
  }

  // ==================== LEITNER BOXES OVERVIEW & SAVED LIST ====================
  return (
    <div className="space-y-4">
      <header className="joy-enter flex items-center justify-between gap-2 pt-1">
        <div>
          <h1 className="text-xl font-black tracking-tight flex items-center gap-2">
            <Layers className="w-5 h-5 text-violet-600 dark:text-fuchsia-300" />
            <span>جعبهٔ لایتنر</span>
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            مرور کلمات یادگیری و عبارات ذخیره‌شده ({activeCourse.nativeName})
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="joy-glass inline-flex items-center gap-1 px-3.5 py-2 rounded-full text-xs font-extrabold text-violet-700 dark:text-fuchsia-200 active:scale-95 transition shrink-0"
        >
          {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{showAddForm ? 'بستن' : 'افزودن'}</span>
        </button>
      </header>

      {/* Inline Quick Add Form */}
      {showAddForm && (
        <form
          onSubmit={(e) => void handleAddPhrase(e)}
          className="joy-pop joy-card rounded-[26px] p-4 space-y-2.5"
        >
          <p className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
            افزودن کلمه یا عبارت جدید به جعبهٔ ۱
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              required
              dir={activeCourse.textDirection}
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              placeholder={activeCourse.sourceLanguage === 'it' ? 'مثلاً: Che bella giornata!' : 'مثلاً: take your time'}
              className="font-en rounded-xl px-3 py-2.5 text-xs font-bold outline-none border bg-white/85 border-zinc-200 focus:border-violet-500 text-zinc-900 dark:bg-white/[0.08] dark:border-white/15 dark:text-white"
            />
            <input
              type="text"
              required
              value={newMeaning}
              onChange={(e) => setNewMeaning(e.target.value)}
              placeholder="معنی فارسی..."
              className="rounded-xl px-3 py-2.5 text-xs font-bold outline-none border bg-white/85 border-zinc-200 focus:border-violet-500 text-zinc-900 dark:bg-white/[0.08] dark:border-white/15 dark:text-white"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-violet-600 text-white text-xs font-extrabold active:scale-95 transition"
          >
            ذخیره در جعبهٔ ۱
          </button>
        </form>
      )}

      {/* Quick Summary Stats */}
      <section className="joy-enter joy-delay-1 grid grid-cols-3 gap-2">
        <div className="joy-card rounded-[22px] p-3 text-center">
          <p className="text-xl font-black text-rose-600 dark:text-rose-300 tabular-nums">
            {toFaDigits(summary.totalDue)}
          </p>
          <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">آمادهٔ مرور</p>
        </div>
        <div className="joy-card rounded-[22px] p-3 text-center">
          <p className="text-xl font-black text-violet-600 dark:text-fuchsia-300 tabular-nums">
            {toFaDigits(summary.activePhrasesCount)}/{toFaDigits(MAX_ACTIVE_PHRASES)}
          </p>
          <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">عبارات ذخیره‌شده</p>
        </div>
        <div className="joy-card rounded-[22px] p-3 text-center">
          <p className="text-xl font-black text-emerald-600 dark:text-emerald-300 tabular-nums">
            {toFaDigits(summary.masteredBoxCount)}
          </p>
          <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">جعبهٔ ۵ (تسلط)</p>
        </div>
      </section>

      {/* 5 Interactive Leitner Boxes */}
      <section className="joy-enter joy-delay-2 space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-extrabold text-zinc-600 dark:text-zinc-300">
            ۵ جعبهٔ لایتنر (برای فیلتر لمس کن)
          </span>
          {boxFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setBoxFilter('all')}
              className="text-[11px] font-bold text-violet-600 dark:text-fuchsia-300"
            >
              نمایش همه
            </button>
          )}
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {summary.boxes.map((b) => {
            const active = boxFilter === b.box;
            const tone = BOX_TONES[b.box];
            return (
              <button
                key={b.box}
                type="button"
                onClick={() => setBoxFilter((cur) => (cur === b.box ? 'all' : b.box))}
                className={`rounded-2xl p-2.5 border text-center transition-all active:scale-95 flex flex-col items-center gap-1 ${
                  active ? tone.active : `${tone.bg} dark:bg-white/[0.04]`
                }`}
              >
                <span className="text-[10px] font-extrabold opacity-85">جعبه {toFaDigits(b.box)}</span>
                <span className="text-base font-black tabular-nums leading-none">
                  {toFaDigits(b.total)}
                </span>
                <span
                  className={`text-[9px] font-bold leading-tight ${
                    active ? 'opacity-90' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {b.due > 0
                    ? `${toFaDigits(b.due)} امروز`
                    : b.box === 1
                    ? 'هر روز'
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
        disabled={filteredCards.length === 0}
        onClick={() => startReview(dueCards.length > 0 ? dueCards : filteredCards)}
        className="joy-enter joy-delay-3 joy-shimmer-btn w-full rounded-[24px] p-4 bg-gradient-to-l from-violet-600 via-fuchsia-500 to-indigo-600 text-white shadow-lg shadow-violet-500/30 flex items-center justify-between gap-3 active:scale-[0.98] transition disabled:opacity-45"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <Play className="w-5 h-5 fill-white mr-0.5" />
          </div>
          <div className="text-right min-w-0">
            <p className="text-sm font-black truncate">
              {dueCards.length > 0
                ? `شروع مرور لایتنر (${toFaDigits(dueCards.length)} کارت امروز)`
                : filteredCards.length > 0
                ? `مرور آزاد (${toFaDigits(filteredCards.length)} کارت)`
                : 'کارتی برای مرور نیست'}
            </p>
            <p className="text-[11px] text-white/90 truncate">
              {dueCards.length > 0
                ? 'کارت‌های آمادهٔ امروز اول نمایش داده می‌شوند'
                : 'عبارت جدید اضافه کن یا از بخش واژگان ذخیره کن'}
            </p>
          </div>
        </div>
        <Sparkles className="w-5 h-5 shrink-0 opacity-90" />
      </button>

      {/* Source Filter Switcher */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: 'all', label: `همه (${toFaDigits(summary.totalCards)})` },
            { id: 'phrases', label: `ذخیره‌شده (${toFaDigits(summary.activePhrasesCount)})` },
            { id: 'words', label: `واژگان درس (${toFaDigits(summary.learningWordsCount)})` },
          ] as { id: LeitnerSourceFilter; label: string }[]
        ).map((tab) => {
          const active = !showArchived && sourceFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setShowArchived(false);
                setSourceFilter(tab.id);
              }}
              className={`px-3.5 py-2 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition active:scale-95 ${
                active
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
                  : 'joy-glass text-zinc-600 dark:text-zinc-300'
              }`}
            >
              {tab.label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowArchived((v) => !v)}
          className={`px-3.5 py-2 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition active:scale-95 inline-flex items-center gap-1 ${
            showArchived
              ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
              : 'joy-glass text-zinc-600 dark:text-zinc-300'
          }`}
        >
          <Archive className="w-3.5 h-3.5" />
          <span>آرشیو ({toFaDigits(summary.archivedPhrasesCount)})</span>
        </button>
      </div>

      {/* Cards / Archived Phrases List */}
      {showArchived ? (
        <div className="space-y-2">
          {archivedPhrases.length === 0 ? (
            <div className="joy-card rounded-[24px] p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              هنوز عبارتی آرشیو نشده است.
            </div>
          ) : (
            archivedPhrases.map((p) => (
              <div
                key={p.id}
                className="joy-card rounded-[22px] p-3.5 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p dir={activeCourse.textDirection} className="font-en text-sm font-black truncate">
                    {p.phrase_en}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {p.translation_fa}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRestorePhrase(p)}
                    className="px-3 py-1.5 rounded-xl bg-violet-500/12 text-violet-700 dark:bg-violet-500/22 dark:text-violet-200 text-[11px] font-bold active:scale-95 transition"
                  >
                    بازگردانی
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeletePhrase(p)}
                    aria-label={`حذف ${p.phrase_en}`}
                    className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300 flex items-center justify-center active:scale-95 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="joy-card rounded-[26px] p-8 text-center space-y-2">
          <Bookmark className="w-7 h-7 mx-auto text-violet-400 opacity-80" />
          <p className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
            این فیلتر فعلاً خالی است
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            با دکمهٔ «افزودن» بالا یا آیکون نشان‌گذاری روی هر واژه، کارتت را به جعبهٔ ۱ اضافه کن.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredCards.slice(0, 60).map((card) => (
            <div
              key={card.key}
              onClick={() => {
                if (card.word) onOpenWord(card.word.id);
              }}
              className={`joy-card rounded-[22px] p-3.5 flex items-center justify-between gap-2.5 transition ${
                card.word ? 'cursor-pointer active:scale-[0.98]' : ''
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span dir={activeCourse.textDirection} className="font-en text-sm font-black truncate">
                    {card.term}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${BOX_TONES[card.box].badge}`}>
                    جعبه {toFaDigits(card.box)}
                  </span>
                  {card.isDue && (
                    <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-rose-500 text-white">
                      مرور امروز
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {card.translationFa}
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayTerm(card.term);
                  }}
                  aria-label={`پخش ${card.term}`}
                  className="w-9 h-9 rounded-full bg-violet-500/12 text-violet-600 dark:bg-violet-500/22 dark:text-fuchsia-300 flex items-center justify-center active:scale-90 transition"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
                {card.kind === 'phrase' && card.phrase && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleArchivePhrase(card.phrase!);
                    }}
                    aria-label={`آرشیو ${card.term}`}
                    className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-500 dark:bg-white/10 dark:text-zinc-300 flex items-center justify-center active:scale-90 transition"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
