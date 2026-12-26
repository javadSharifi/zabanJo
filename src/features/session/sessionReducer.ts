import {
  FsrsRating,
  QuietMode,
  SessionItemRecord,
  SessionRecord,
} from '../../types';
import { MIN_COMPLETED_ANSWERS } from '../../domain/sessionOrchestrator';
import {
  pruneRemainingItemsForWord,
  resolveExerciseForMode,
  resolveSkillForMode,
  shouldContinueAddingNewWord,
  skipUnintroducedNewWords,
} from '../../domain/sessionPlanner';

export interface DailyUndoSnapshot {
  wordId: number;
  previousItems: SessionItemRecord[];
  previousIndex: number;
  previousCorrectCount: number;
  previousAnsweredCount: number;
  previousProducedCount: number;
  previousNewWordsLearned: number;
  previousElapsedActiveMs: number;
  previousCommittedIds: number[];
  previousFailedIds: number[];
  createdReviewEventId?: string;
  mutatedAtIso: string;
}

export function buildUndoTimestampIso(mutatedAtIso: string, nowMs = Date.now()): string {
  const mutatedMs = Date.parse(mutatedAtIso);
  const safeMutated = Number.isFinite(mutatedMs) ? mutatedMs : 0;
  return new Date(Math.max(nowMs, safeMutated + 1)).toISOString();
}

export function captureUndoSnapshot(
  session: SessionRecord,
  wordId: number,
  mutatedAtIso: string,
  createdReviewEventId?: string
): DailyUndoSnapshot {
  return {
    wordId,
    previousItems: session.items.map((it) => ({ ...it })),
    previousIndex: session.current_index,
    previousCorrectCount: session.correct_count,
    previousAnsweredCount: session.answered_count,
    previousProducedCount: session.produced_count,
    previousNewWordsLearned: session.new_words_learned,
    previousElapsedActiveMs: session.elapsed_active_ms,
    previousCommittedIds: [...(session.fsrs_committed_word_ids ?? [])],
    previousFailedIds: [...(session.fsrs_failed_word_ids ?? [])],
    createdReviewEventId,
    mutatedAtIso,
  };
}

export type DailySessionAction =
  | {
      type: 'CYCLE_QUIET_MODE';
      nextQuiet: QuietMode;
      nowIso: string;
    }
  | {
      type: 'COMMIT_AND_ADVANCE';
      rating: FsrsRating | null;
      isCorrect: boolean;
      produced?: boolean;
      learnedNew?: boolean;
      fsrsCommittedWordId?: number;
      fsrsFailedWordId?: number;
      remainingSec: number;
      elapsedActiveMs: number;
      leitnerDueCount: number;
      nowIso: string;
      toFaDigits: (n: number) => string;
    }
  | {
      type: 'REMOVE_WORD_AND_ADVANCE';
      kind: 'skipped_mastered' | 'deferred' | 'parked';
      deferredDays?: number;
      remainingSec: number;
      elapsedActiveMs: number;
      leitnerDueCount: number;
      nowIso: string;
      toFaDigits: (n: number) => string;
    }
  | {
      type: 'RESTORE_SNAPSHOT';
      snapshot: DailyUndoSnapshot;
      nowIso: string;
    }
  | {
      type: 'PAUSE';
      elapsedActiveMs: number;
      nowIso: string;
    }
  | {
      type: 'FINISH_EARLY';
      elapsedActiveMs: number;
      nowIso: string;
    };

function buildCapabilitySummary(
  session: SessionRecord,
  correctCount: number,
  producedCount: number,
  leitnerDueCount: number,
  toFaDigits: (n: number) => string
): string {
  if (session.is_return_session) {
    return 'برگشتن همیشه از ادامه دادن سخت‌تره؛ دمت گرم که اومدی.';
  }
  if (producedCount > 0) {
    return `امروز ${toFaDigits(producedCount)} بار خودت واژه یا جمله تولید کردی و ${toFaDigits(leitnerDueCount)} کارت در لایتنر منتظر مرورند.`;
  }
  return `امروز ${toFaDigits(correctCount)} کلمه و نکته را با موفقیت مرور و تثبیت کردی.`;
}

function finalizeOrAdvance(params: {
  session: SessionRecord;
  items: SessionItemRecord[];
  nextIndexCandidate: number;
  remainingSec: number;
  elapsedActiveMs: number;
  correctCount: number;
  answeredCount: number;
  producedCount: number;
  newWordsLearned: number;
  fsrsCommittedIds: number[];
  fsrsFailedIds: number[];
  leitnerDueCount: number;
  nowIso: string;
  toFaDigits: (n: number) => string;
}): SessionRecord {
  const {
    session,
    nextIndexCandidate,
    remainingSec,
    elapsedActiveMs,
    correctCount,
    answeredCount,
    producedCount,
    newWordsLearned,
    fsrsCommittedIds,
    fsrsFailedIds,
    leitnerDueCount,
    nowIso,
    toFaDigits,
  } = params;
  let updatedItems = params.items;
  const timeUp = remainingSec <= 0;

  // 90-second rule: drop unintroduced new_word_intro AND their dependent spelling/speaking,
  // while keeping consolidation exercises for words already introduced earlier.
  if (!timeUp && !shouldContinueAddingNewWord(remainingSec)) {
    const nextItem = updatedItems[nextIndexCandidate];
    if (nextItem?.kind === 'new_word_intro') {
      updatedItems = skipUnintroducedNewWords(updatedItems, nextIndexCandidate);
    }
  }

  const shouldFinishNow = nextIndexCandidate >= updatedItems.length || timeUp;
  if (shouldFinishNow) {
    return {
      ...session,
      items: updatedItems,
      current_index: Math.max(0, Math.min(nextIndexCandidate, updatedItems.length - 1)),
      status: 'completed',
      ended_at: nowIso,
      last_activity_at: nowIso,
      elapsed_active_ms: elapsedActiveMs,
      correct_count: correctCount,
      answered_count: answeredCount,
      produced_count: producedCount,
      new_words_learned: newWordsLearned,
      fsrs_committed_word_ids: fsrsCommittedIds,
      fsrs_failed_word_ids: fsrsFailedIds,
      capability_summary_fa: buildCapabilitySummary(
        session,
        correctCount,
        producedCount,
        leitnerDueCount,
        toFaDigits
      ),
    };
  }

  return {
    ...session,
    items: updatedItems,
    current_index: nextIndexCandidate,
    last_activity_at: nowIso,
    elapsed_active_ms: elapsedActiveMs,
    correct_count: correctCount,
    answered_count: answeredCount,
    produced_count: producedCount,
    new_words_learned: newWordsLearned,
    fsrs_committed_word_ids: fsrsCommittedIds,
    fsrs_failed_word_ids: fsrsFailedIds,
  };
}

/**
 * Pure state machine for the daily session flow.
 */
export function dailySessionReducer(
  session: SessionRecord,
  action: DailySessionAction
): SessionRecord {
  switch (action.type) {
    case 'CYCLE_QUIET_MODE': {
      const updatedItems = session.items.map((item, idx) => {
        if (idx < session.current_index || item.completed) return item;
        const baseKind = item.base_kind ?? item.kind;
        const effectiveKind = resolveExerciseForMode(baseKind, action.nextQuiet);
        const effectiveSkill = resolveSkillForMode(item.skill, effectiveKind, action.nextQuiet);
        return {
          ...item,
          base_kind: baseKind,
          kind: effectiveKind,
          skill: effectiveSkill,
        };
      });
      return {
        ...session,
        quiet_mode: action.nextQuiet,
        last_activity_at: action.nowIso,
        items: updatedItems,
      };
    }

    case 'COMMIT_AND_ADVANCE': {
      const idx = session.current_index;
      const updatedItems = session.items.map((it, i) =>
        i === idx
          ? {
              ...it,
              completed: true,
              is_correct: action.isCorrect,
              rating: action.rating,
              answered_at: action.nowIso,
            }
          : it
      );
      const committedSet = new Set(session.fsrs_committed_word_ids ?? []);
      if (action.fsrsCommittedWordId) committedSet.add(action.fsrsCommittedWordId);
      const failedSet = new Set(session.fsrs_failed_word_ids ?? []);
      if (action.fsrsFailedWordId) failedSet.add(action.fsrsFailedWordId);

      return finalizeOrAdvance({
        session,
        items: updatedItems,
        nextIndexCandidate: idx + 1,
        remainingSec: action.remainingSec,
        elapsedActiveMs: action.elapsedActiveMs,
        correctCount: session.correct_count + (action.isCorrect ? 1 : 0),
        answeredCount: session.answered_count + 1,
        producedCount: session.produced_count + (action.produced ? 1 : 0),
        newWordsLearned: session.new_words_learned + (action.learnedNew ? 1 : 0),
        fsrsCommittedIds: Array.from(committedSet),
        fsrsFailedIds: Array.from(failedSet),
        leitnerDueCount: action.leitnerDueCount,
        nowIso: action.nowIso,
        toFaDigits: action.toFaDigits,
      });
    }

    case 'REMOVE_WORD_AND_ADVANCE': {
      const idx = session.current_index;
      const currentItem = session.items[idx];
      if (!currentItem) return session;

      const marked = session.items.map((it, i) =>
        i === idx
          ? {
              ...it,
              completed: true,
              is_correct: true,
              rating: null,
              skipped_mastered: action.kind === 'skipped_mastered',
              deferred_days: action.kind === 'deferred' ? action.deferredDays ?? null : null,
              parked_stubborn: action.kind === 'parked',
              answered_at: action.nowIso,
            }
          : it
      );
      // Unified pruning for ALL three actions: mastered_skip, defer, and park
      const pruned = pruneRemainingItemsForWord(marked, idx, currentItem.word_id);
      const answeredInc = action.kind === 'skipped_mastered' ? 0 : 1;

      return finalizeOrAdvance({
        session,
        items: pruned,
        nextIndexCandidate: idx + 1,
        remainingSec: action.remainingSec,
        elapsedActiveMs: action.elapsedActiveMs,
        correctCount: session.correct_count + 1,
        answeredCount: session.answered_count + answeredInc,
        producedCount: session.produced_count,
        newWordsLearned: session.new_words_learned,
        fsrsCommittedIds: [...(session.fsrs_committed_word_ids ?? [])],
        fsrsFailedIds: [...(session.fsrs_failed_word_ids ?? [])],
        leitnerDueCount: action.leitnerDueCount,
        nowIso: action.nowIso,
        toFaDigits: action.toFaDigits,
      });
    }

    case 'RESTORE_SNAPSHOT': {
      const snap = action.snapshot;
      return {
        ...session,
        status: 'active',
        ended_at: null,
        last_activity_at: action.nowIso,
        items: snap.previousItems.map((it) => ({ ...it })),
        current_index: Math.min(snap.previousIndex, Math.max(0, snap.previousItems.length - 1)),
        correct_count: snap.previousCorrectCount,
        answered_count: snap.previousAnsweredCount,
        produced_count: snap.previousProducedCount,
        new_words_learned: snap.previousNewWordsLearned,
        elapsed_active_ms: snap.previousElapsedActiveMs,
        fsrs_committed_word_ids: [...snap.previousCommittedIds],
        fsrs_failed_word_ids: [...snap.previousFailedIds],
      };
    }

    case 'PAUSE': {
      return {
        ...session,
        status: 'paused_resumable',
        paused_at: action.nowIso,
        last_activity_at: action.nowIso,
        elapsed_active_ms: action.elapsedActiveMs,
      };
    }

    case 'FINISH_EARLY': {
      const isComplete = session.answered_count >= MIN_COMPLETED_ANSWERS;
      return {
        ...session,
        status: isComplete ? 'completed' : 'partial_completed',
        ended_at: action.nowIso,
        last_activity_at: action.nowIso,
        elapsed_active_ms: action.elapsedActiveMs,
        capability_summary_fa: isComplete
          ? 'تا همین‌جا عالی پیش رفتی؛ بقیهٔ تمرین‌ها آرام به بعد منتقل شدند.'
          : 'تمرین کوتاهت ذخیره شد. برای ثبت روز فعال حداقل ۳ کارت را کامل کن.',
      };
    }

    default:
      return session;
  }
}
