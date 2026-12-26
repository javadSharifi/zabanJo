import { FsrsRating, SavedPhrase, UserWordProgress } from '../types';
import { LEITNER_SESSION_LIMIT, LeitnerCardItem } from './leitner';

export interface LeitnerSessionItem extends LeitnerCardItem {
  /** True when the card was missed earlier in THIS session and re-queued for reinforcement. */
  isRetryInSession: boolean;
  retryCount: number;
}

export interface RemovedSessionCard {
  card: LeitnerSessionItem;
  index: number;
  originalPhrase?: SavedPhrase;
  originalProgress?: UserWordProgress;
}

export interface LeitnerSessionState {
  active: boolean;
  queue: LeitnerSessionItem[];
  index: number;
  revealed: boolean;
  cardShownAtMs: number;
  /** First-attempt positive answers only (no double counting retries). */
  correctCount: number;
  hardCount: number;
  /** First-attempt misses only. */
  wrongCount: number;
  /** Re-queued missed cards recalled successfully inside the same session. */
  retryClearedCount: number;
  roundDone: boolean;
  isFreeReview: boolean;
  reverseMode: boolean;
  /** Multi-level undo stack so removing multiple cards never drops an earlier Undo. */
  undoStack: RemovedSessionCard[];
}

export type LeitnerSessionAction =
  | {
      type: 'START_SESSION';
      cards: LeitnerCardItem[];
      isFreeReview: boolean;
      reverseMode?: boolean;
      nowMs: number;
    }
  | { type: 'REVEAL' }
  | { type: 'TOGGLE_REVERSE_MODE' }
  | {
      type: 'ADVANCE_AFTER_ANSWER';
      rating: FsrsRating;
      nowMs: number;
    }
  | {
      type: 'REMOVE_CURRENT_CARD';
      originalPhrase?: SavedPhrase;
      originalProgress?: UserWordProgress;
      nowMs: number;
    }
  | {
      type: 'RESTORE_LAST_REMOVED';
      nowMs: number;
    }
  | {
      type: 'EXIT_SESSION';
    };

export function createInitialLeitnerSessionState(): LeitnerSessionState {
  return {
    active: false,
    queue: [],
    index: 0,
    revealed: false,
    cardShownAtMs: 0,
    correctCount: 0,
    hardCount: 0,
    wrongCount: 0,
    retryClearedCount: 0,
    roundDone: false,
    isFreeReview: false,
    reverseMode: false,
    undoStack: [],
  };
}

export function getActiveSessionCard(
  state: LeitnerSessionState
): LeitnerSessionItem | null {
  if (!state.active || state.roundDone) return null;
  return state.queue[state.index] ?? null;
}

/**
 * Pure state machine for the Leitner review session.
 * Guarantees:
 * 1. In-session retries never promote boxes, mutate FSRS, or double-count stats.
 * 2. Multi-level Undo restores removed cards directly back into the active queue.
 * 3. Free review tracks state cleanly without altering scheduling metadata.
 */
export function leitnerSessionReducer(
  state: LeitnerSessionState,
  action: LeitnerSessionAction
): LeitnerSessionState {
  switch (action.type) {
    case 'START_SESSION': {
      const limited = action.cards.slice(0, LEITNER_SESSION_LIMIT).map((card) => ({
        ...card,
        isRetryInSession: false,
        retryCount: 0,
      }));
      if (limited.length === 0) return state;
      return {
        ...createInitialLeitnerSessionState(),
        active: true,
        queue: limited,
        cardShownAtMs: action.nowMs,
        isFreeReview: action.isFreeReview,
        reverseMode: action.reverseMode ?? state.reverseMode,
      };
    }

    case 'REVEAL': {
      if (!state.active || state.roundDone || state.revealed) return state;
      return { ...state, revealed: true };
    }

    case 'TOGGLE_REVERSE_MODE': {
      return { ...state, reverseMode: !state.reverseMode };
    }

    case 'ADVANCE_AFTER_ANSWER': {
      const current = getActiveSessionCard(state);
      if (!current) return state;

      let nextQueue = state.queue;
      let { correctCount, hardCount, wrongCount, retryClearedCount } = state;

      if (current.isRetryInSession) {
        // Retry cards never affect first-attempt stats or scheduling.
        if (action.rating !== 1) {
          retryClearedCount += 1;
        }
      } else {
        if (action.rating === 1) {
          wrongCount += 1;
          const alreadyRequeued = state.queue.some(
            (item, idx) => idx > state.index && item.key === current.key
          );
          if (!alreadyRequeued) {
            nextQueue = [
              ...state.queue,
              {
                ...current,
                isRetryInSession: true,
                retryCount: current.retryCount + 1,
              },
            ];
          }
        } else if (action.rating === 2) {
          correctCount += 1;
          hardCount += 1;
        } else {
          correctCount += 1;
        }
      }

      const nextIndex = state.index + 1;
      const done = nextIndex >= nextQueue.length;
      return {
        ...state,
        queue: nextQueue,
        index: done ? state.index : nextIndex,
        revealed: false,
        cardShownAtMs: action.nowMs,
        correctCount,
        hardCount,
        wrongCount,
        retryClearedCount,
        roundDone: done,
      };
    }

    case 'REMOVE_CURRENT_CARD': {
      const current = getActiveSessionCard(state);
      if (!current) return state;

      const removedEntry: RemovedSessionCard = {
        card: current,
        index: state.index,
        originalPhrase: action.originalPhrase,
        originalProgress: action.originalProgress,
      };

      const nextQueue = state.queue.filter((_, i) => i !== state.index);
      const done = state.index >= nextQueue.length;
      return {
        ...state,
        queue: nextQueue,
        index: done ? Math.max(0, nextQueue.length - 1) : state.index,
        revealed: false,
        cardShownAtMs: action.nowMs,
        roundDone: done,
        undoStack: [...state.undoStack, removedEntry],
      };
    }

    case 'RESTORE_LAST_REMOVED': {
      if (state.undoStack.length === 0) return state;
      const last = state.undoStack[state.undoStack.length - 1];
      const nextUndoStack = state.undoStack.slice(0, -1);
      const insertAt = Math.min(Math.max(0, last.index), state.queue.length);
      const nextQueue = [
        ...state.queue.slice(0, insertAt),
        last.card,
        ...state.queue.slice(insertAt),
      ];
      return {
        ...state,
        queue: nextQueue,
        index: insertAt,
        revealed: false,
        cardShownAtMs: action.nowMs,
        roundDone: false,
        undoStack: nextUndoStack,
      };
    }

    case 'EXIT_SESSION': {
      return {
        ...createInitialLeitnerSessionState(),
        reverseMode: state.reverseMode,
      };
    }

    default:
      return state;
  }
}
