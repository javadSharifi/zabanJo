import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Layers, Plus, X } from 'lucide-react';
import { db } from '../../data/db';
import {
  saveProgressAndEvent,
  updateSettings,
  upsertSavedPhrase,
} from '../../data/repository';
import { getCourseProfile, resolveCourseLangTag } from '../../domain/courses';
import { getLearningDay } from '../../domain/dayBoundary';
import { scheduleFsrs } from '../../domain/fsrs';
import {
  DAILY_NEW_PHRASES_LIMIT,
  GRADUATION_STABILITY_DAYS,
  LeitnerBox,
  LeitnerCardItem,
  buildLeitnerCards,
  canAddNewPhraseToday,
  canStartFreeReviewToday,
  findDuplicatePhrase,
  getFreeReviewStorageKey,
  isPhraseGraduated,
  isProgressGraduated,
  mirrorProgressToPhrase,
  resolveLastFreeReviewDay,
  reviewPhraseLeitner,
  summarizeLeitnerBoxes,
} from '../../domain/leitner';
import {
  createInitialLeitnerSessionState,
  getActiveSessionCard,
  leitnerSessionReducer,
} from '../../domain/leitnerSessionReducer';
import { createSavedPhrase } from '../../domain/phraseQueue';
import { playPronunciation, playRewardChime } from '../../services/audio';
import {
  FsrsRating,
  QuietMode,
  SavedPhrase,
  UserSettings,
  UserWordProgress,
  WordRecord,
} from '../../types';
import { toFaDigits } from '../../utils/persian';
import { AddPhraseForm } from './AddPhraseForm';
import { LeitnerCardList } from './LeitnerCardList';
import { LeitnerReviewSession } from './LeitnerReviewSession';
import { LeitnerStatsAndBoxes } from './LeitnerStatsAndBoxes';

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
  onReviewActiveChange?: (active: boolean) => void;
}

export const LeitnerView: React.FC<LeitnerViewProps> = ({
  words,
  progressList,
  savedPhrases,
  settings,
  quietMode,
  soundEffects,
  onOpenWord,
  onDataChanged,
  onTriggerToast,
  onReviewActiveChange,
}) => {
  const [boxFilter, setBoxFilter] = useState<LeitnerBox | 'all'>('all');
  const [listView, setListView] = useState<'cards' | 'learned' | 'archived'>('cards');
  const [showAddForm, setShowAddForm] = useState(false);
  const [busyAnswer, setBusyAnswer] = useState(false);
  const busyRef = useRef(false);
  const [session, dispatch] = useReducer(
    leitnerSessionReducer,
    undefined,
    createInitialLeitnerSessionState
  );

  useEffect(() => {
    onReviewActiveChange?.(session.active);
    return () => {
      onReviewActiveChange?.(false);
    };
  }, [session.active, onReviewActiveChange]);

  const activeCourse = getCourseProfile(settings.current_course_id);
  const now = useMemo(() => new Date(), [savedPhrases, progressList, session.active]);
  const todayLearningDay = getLearningDay(now, settings.day_boundary_hour);
  const freeReviewStorageKey = getFreeReviewStorageKey(activeCourse.id);

  const legacyFreeReviewDay = useMemo(() => {
    try {
      return localStorage.getItem(freeReviewStorageKey);
    } catch {
      return null;
    }
  }, [freeReviewStorageKey, settings.leitner_free_review_days]);

  const lastFreeReviewDay = resolveLastFreeReviewDay(
    settings,
    activeCourse.id,
    legacyFreeReviewDay
  );
  const canDoFreeReviewToday = canStartFreeReviewToday(
    lastFreeReviewDay,
    todayLearningDay
  );

  const markFreeReviewUsedToday = async () => {
    const nextMap = {
      ...(settings.leitner_free_review_days ?? {}),
      [activeCourse.id]: todayLearningDay,
    };
    try {
      localStorage.setItem(freeReviewStorageKey, todayLearningDay);
    } catch {
      // ignore storage quota errors
    }
    await updateSettings({ leitner_free_review_days: nextMap });
  };

  const summary = useMemo(
    () => summarizeLeitnerBoxes(savedPhrases, progressList, now),
    [savedPhrases, progressList, now]
  );

  const allCards = useMemo(
    () =>
      buildLeitnerCards({
        phrases: savedPhrases,
        progressList,
        words,
        now,
        source: 'all',
        boxFilter: 'all',
      }),
    [savedPhrases, progressList, words, now]
  );

  const learnedCards = useMemo(
    () =>
      allCards.filter((c) => {
        // When linked to canonical FSRS progress, evaluate graduation from progress first
        if (c.progress) return isProgressGraduated(c.progress);
        if (c.phrase) return isPhraseGraduated(c.phrase);
        return false;
      }),
    [allCards]
  );

  const learnedKeySet = useMemo(
    () => new Set(learnedCards.map((c) => c.key)),
    [learnedCards]
  );

  const filteredCards = useMemo(
    () =>
      buildLeitnerCards({
        phrases: savedPhrases,
        progressList,
        words,
        now,
        source: 'all',
        boxFilter,
      }).filter((c) => !learnedKeySet.has(c.key)),
    [savedPhrases, progressList, words, now, boxFilter, learnedKeySet]
  );

  const dueCards = useMemo(
    () => filteredCards.filter((c) => c.isDue),
    [filteredCards]
  );
  const archivedPhrases = useMemo(
    () => savedPhrases.filter((p) => p.status === 'archived'),
    [savedPhrases]
  );

  const box1Count = summary.boxes[0]?.total ?? 0;
  const addQuota = useMemo(
    () =>
      canAddNewPhraseToday(
        savedPhrases,
        todayLearningDay,
        box1Count,
        settings.day_boundary_hour
      ),
    [savedPhrases, todayLearningDay, box1Count, settings.day_boundary_hour]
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

  const handleAddPhrase = async (
    rawTerm: string,
    rawMeaning: string,
    rawContext: string
  ): Promise<boolean> => {
    const term = rawTerm.trim().replace(/\s+/g, ' ');
    const meaning = rawMeaning.trim();
    if (!term || !meaning) return false;

    const duplicate = findDuplicatePhrase(savedPhrases, term, { status: 'active' });
    if (duplicate) {
      onTriggerToast('این کلمه یا عبارت از قبل در جعبهٔ لایتنر هست.');
      return false;
    }

    if (!addQuota.allowed) {
      onTriggerToast(
        `سهمیهٔ افزودن امروز (${toFaDigits(DAILY_NEW_PHRASES_LIMIT)} کارت جدید) پر شده؛ فردا دوباره اضافه کن.`
      );
      return false;
    }

    const created = createSavedPhrase(
      term,
      meaning,
      null,
      [],
      new Date(),
      activeCourse.id,
      rawContext
    );
    await upsertSavedPhrase(created);
    setShowAddForm(false);
    onDataChanged();
    onTriggerToast(
      addQuota.box1Warning
        ? `«${term}» اضافه شد (جعبهٔ ۱ شلوغ است؛ پیشنهاد می‌شود کمی مرور کنی).`
        : `«${term}» به جعبهٔ ۱ لایتنر اضافه شد.`
    );
    return true;
  };

  const handleArchivePhrase = async (phrase: SavedPhrase) => {
    const snapshot = { ...phrase };
    await upsertSavedPhrase({ ...phrase, status: 'archived', updated_at: new Date().toISOString() });
    onDataChanged();
    onTriggerToast('عبارت به آرشیو منتقل شد', () => {
      void upsertSavedPhrase(snapshot).then(onDataChanged);
    });
  };

  const handleRestorePhrase = async (phrase: SavedPhrase) => {
    const duplicate = findDuplicatePhrase(savedPhrases, phrase.phrase_en, {
      excludeId: phrase.id,
      status: 'active',
    });
    if (duplicate) {
      onTriggerToast('نسخهٔ فعال این عبارت از قبل در لایتنر وجود دارد.');
      return;
    }

    const stamp = new Date().toISOString();
    await upsertSavedPhrase({
      ...phrase,
      status: 'active',
      due_at: stamp,
      last_practiced_at: stamp,
      updated_at: stamp,
    });
    onDataChanged();
    onTriggerToast(`«${phrase.phrase_en}» به لیست فعال برگشت.`);
  };

  const handleDeletePhrase = async (phrase: SavedPhrase) => {
    const snapshot = { ...phrase };
    await db.saved_phrases.delete(phrase.id);
    onDataChanged();
    onTriggerToast('عبارت حذف شد', () => {
      void upsertSavedPhrase(snapshot).then(onDataChanged);
    });
  };

  const handleReturnLearnedToBox1 = async (card: LeitnerCardItem) => {
    const stamp = new Date().toISOString();
    if (card.progress) {
      await saveProgressAndEvent({
        ...card.progress,
        status: 'learning',
        stability: 1,
        due_at: stamp,
        next_mastered_check_at: null,
        updated_at: stamp,
      });
    }
    if (card.phrase) {
      await upsertSavedPhrase({
        ...card.phrase,
        status: 'active',
        leitner_box: 1,
        stability: 1,
        due_at: stamp,
        graduated_at: null,
        updated_at: stamp,
      });
    }
    onDataChanged();
    onTriggerToast(`«${card.term}» به جعبهٔ ۱ لایتنر برگشت.`);
  };

  const startReview = (isFreeReview: boolean) => {
    const pool = isFreeReview ? filteredCards : dueCards;
    if (pool.length === 0) return;
    if (isFreeReview && !canStartFreeReviewToday(lastFreeReviewDay, todayLearningDay)) {
      onTriggerToast('مرور آزاد امروز قبلاً انجام شده؛ برای تثبیت بهتر، فردا دوباره سر بزن.');
      return;
    }
    dispatch({
      type: 'START_SESSION',
      cards: pool,
      isFreeReview,
      nowMs: Date.now(),
    });
  };

  const exitReview = () => {
    dispatch({ type: 'EXIT_SESSION' });
    onDataChanged();
  };

  const handlePauseCardInSession = async () => {
    const card = getActiveSessionCard(session);
    if (!card || busyRef.current) return;
    busyRef.current = true;
    setBusyAnswer(true);
    try {
      const stamp = new Date();
      const originalPhrase = card.phrase ? { ...card.phrase } : undefined;
      const originalProgress = card.progress ? { ...card.progress } : undefined;

      if (card.phrase) {
        await upsertSavedPhrase({
          ...card.phrase,
          status: 'archived',
          updated_at: stamp.toISOString(),
        });
      }
      if (!card.phrase && card.progress) {
        await saveProgressAndEvent({
          ...card.progress,
          status: 'parked',
          due_at: null,
          updated_at: stamp.toISOString(),
        });
      }

      dispatch({
        type: 'REMOVE_CURRENT_CARD',
        originalPhrase,
        originalProgress,
        nowMs: stamp.getTime(),
      });
      onDataChanged();
      onTriggerToast(`«${card.term}» موقتاً متوقف شد (از دکمهٔ بازگردانی بالا می‌توانی برش گردانی).`);
    } finally {
      busyRef.current = false;
      setBusyAnswer(false);
    }
  };

  const handleUndoLastRemovedInSession = async () => {
    if (session.undoStack.length === 0 || busyRef.current) return;
    const last = session.undoStack[session.undoStack.length - 1];
    busyRef.current = true;
    setBusyAnswer(true);
    try {
      if (last.originalPhrase) {
        await upsertSavedPhrase(last.originalPhrase);
      }
      if (!last.originalPhrase && last.originalProgress) {
        await saveProgressAndEvent(last.originalProgress);
      }
      dispatch({ type: 'RESTORE_LAST_REMOVED', nowMs: Date.now() });
      onDataChanged();
      onTriggerToast(`«${last.card.term}» به صف مرور برگشت.`);
    } finally {
      busyRef.current = false;
      setBusyAnswer(false);
    }
  };

  const handleAnswer = async (rating: FsrsRating) => {
    const current = getActiveSessionCard(session);
    if (!current || busyRef.current) return;

    busyRef.current = true;
    setBusyAnswer(true);
    try {
      const stamp = new Date();
      const responseMs = Math.max(0, stamp.getTime() - session.cardShownAtMs);
      const isPositive = rating !== 1;

      if (session.isFreeReview && !current.isRetryInSession) {
        // Free review is strictly read-only for positive answers (prevents interval inflation).
        // A miss only brings the card gently to tomorrow without touching stability/lapses.
        if (rating === 1) {
          const tomorrowIso = new Date(stamp.getTime() + 86_400_000).toISOString();
          if (current.progress) {
            const currentDueMs = current.progress.due_at
              ? Date.parse(current.progress.due_at)
              : Infinity;
            if (!Number.isFinite(currentDueMs) || currentDueMs > stamp.getTime() + 86_400_000) {
              await saveProgressAndEvent({
                ...current.progress,
                due_at: tomorrowIso,
                updated_at: stamp.toISOString(),
              });
            }
          } else if (current.phrase) {
            const currentDueMs = current.phrase.due_at
              ? Date.parse(current.phrase.due_at)
              : Infinity;
            if (!Number.isFinite(currentDueMs) || currentDueMs > stamp.getTime() + 86_400_000) {
              await upsertSavedPhrase({
                ...current.phrase,
                due_at: tomorrowIso,
                updated_at: stamp.toISOString(),
              });
            }
          }
        }
        await markFreeReviewUsedToday();
      } else if (!current.isRetryInSession) {
        // Normal scheduled review — Single Source of Truth via FSRS.
        if (current.progress) {
          const updatedProgress = scheduleFsrs(
            current.progress,
            rating,
            current.progress.weakest_skill,
            stamp,
            settings.rest_days,
            settings.day_boundary_hour
          );
          await saveProgressAndEvent(updatedProgress, {
            id: `ev_lt_${Date.now()}_${current.progress.word_id}`,
            word_id: current.progress.word_id,
            course_id: current.progress.course_id,
            rating,
            skill: current.progress.weakest_skill,
            is_correct: isPositive,
            response_ms: responseMs,
            event_type: 'review',
            learning_day: todayLearningDay,
            created_at: stamp.toISOString(),
            synced: false,
          });
          // Mirror canonical state back onto linked phrase to eliminate split-brain
          if (current.phrase) {
            await upsertSavedPhrase(
              mirrorProgressToPhrase(current.phrase, updatedProgress, rating, stamp)
            );
          }
          if (
            isPositive &&
            updatedProgress.stability >= GRADUATION_STABILITY_DAYS &&
            current.progress.stability < GRADUATION_STABILITY_DAYS
          ) {
            onTriggerToast(`آفرین! «${current.term}» به تثبیت بلندمدت رسید.`);
          }
        } else if (current.phrase) {
          const updatedPhrase = reviewPhraseLeitner(
            current.phrase,
            rating,
            stamp,
            settings.rest_days,
            settings.day_boundary_hour
          );
          await upsertSavedPhrase(updatedPhrase);
          if (
            isPositive &&
            (updatedPhrase.stability ?? 0) >= GRADUATION_STABILITY_DAYS &&
            (current.phrase.stability ?? 0) < GRADUATION_STABILITY_DAYS
          ) {
            onTriggerToast(`آفرین! «${current.term}» به تثبیت بلندمدت رسید.`);
          }
        }
      }

      if (soundEffects) {
        playRewardChime(
          isPositive ? 'step' : 'miss',
          isPositive ? session.correctCount : 0,
          quietMode
        );
      }

      const willFinish =
        session.index + 1 >= session.queue.length &&
        (current.isRetryInSession || rating !== 1);

      dispatch({
        type: 'ADVANCE_AFTER_ANSWER',
        rating,
        nowMs: stamp.getTime(),
      });

      if (willFinish) {
        onDataChanged();
        if (soundEffects) {
          playRewardChime('complete', 0, quietMode);
        }
      }
    } finally {
      busyRef.current = false;
      setBusyAnswer(false);
    }
  };

  if (session.active) {
    return (
      <LeitnerReviewSession
        session={session}
        textDirection={activeCourse.textDirection}
        quietMode={quietMode}
        busyAnswer={busyAnswer}
        onExit={exitReview}
        onReveal={() => dispatch({ type: 'REVEAL' })}
        onToggleReverseMode={() => dispatch({ type: 'TOGGLE_REVERSE_MODE' })}
        onAnswer={(rating) => void handleAnswer(rating)}
        onPauseCard={() => void handlePauseCardInSession()}
        onUndoLastRemoved={() => void handleUndoLastRemovedInSession()}
        onPlayTerm={handlePlayTerm}
        onOpenWord={onOpenWord}
      />
    );
  }

  return (
    <div className="space-y-4">
      <header className="joy-enter flex items-center justify-between gap-2 pt-1">
        <div>
          <h1 className="text-xl font-black tracking-tight flex items-center gap-2">
            <Layers className="w-5 h-5 text-violet-600 dark:text-fuchsia-300" />
            <span>جعبهٔ لایتنر</span>
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            مرور یکپارچهٔ FSRS در قالب ۵ جعبه ({activeCourse.nativeName})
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

      {showAddForm && (
        <AddPhraseForm
          textDirection={activeCourse.textDirection}
          sourceLanguage={activeCourse.sourceLanguage}
          addedToday={addQuota.addedToday}
          dailyLimit={addQuota.dailyLimit}
          box1Warning={addQuota.box1Warning}
          box1Count={addQuota.box1Count}
          box1SoftMax={addQuota.box1SoftMax}
          onSubmit={handleAddPhrase}
        />
      )}

      <LeitnerStatsAndBoxes
        summary={summary}
        boxFilter={boxFilter}
        onChangeBoxFilter={setBoxFilter}
        dueCount={dueCards.length}
        filteredCount={filteredCards.length}
        canDoFreeReviewToday={canDoFreeReviewToday}
        reverseMode={session.reverseMode}
        onToggleReverseMode={() => dispatch({ type: 'TOGGLE_REVERSE_MODE' })}
        onStartReview={startReview}
      />

      <LeitnerCardList
        listView={listView}
        onChangeListView={setListView}
        summary={summary}
        filteredCards={filteredCards}
        learnedCards={learnedCards}
        archivedPhrases={archivedPhrases}
        textDirection={activeCourse.textDirection}
        onOpenWord={onOpenWord}
        onPlayTerm={handlePlayTerm}
        onArchivePhrase={(phrase) => void handleArchivePhrase(phrase)}
        onRestorePhrase={(phrase) => void handleRestorePhrase(phrase)}
        onDeletePhrase={(phrase) => void handleDeletePhrase(phrase)}
        onReturnLearnedToBox1={(card) => void handleReturnLearnedToBox1(card)}
      />
    </div>
  );
};
