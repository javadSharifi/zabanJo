import { FsrsRating, SavedPhrase, UserSettings, UserWordProgress, WordRecord } from '../types';
import { getLearningDay } from './dayBoundary';
import { createInitialProgress, scheduleFsrs } from './fsrs';

export type LeitnerBox = 1 | 2 | 3 | 4 | 5;

export const LEITNER_BOXES: LeitnerBox[] = [1, 2, 3, 4, 5];

/**
 * Recommended soft capacity per box.
 * Box 1 uses a soft warning (never locks out bookmarking due to lapsed/FSRS words).
 * New phrase creation is paced by DAILY_NEW_PHRASES_LIMIT instead.
 */
export const LEITNER_BOX_LIMITS: Record<LeitnerBox, number | null> = {
  1: 30,
  2: 60,
  3: 100,
  4: 150,
  5: null,
};

export const MAX_LEITNER_CARDS = 30;
export const DAILY_NEW_PHRASES_LIMIT = 15;
export const GRADUATION_STABILITY_DAYS = 90;
export const LEECH_LAPSE_THRESHOLD = 5;
export const LEITNER_SESSION_LIMIT = 40;

export const LEITNER_INTERVAL_DAYS: Record<LeitnerBox, number> = {
  1: 1,
  2: 3,
  3: 7,
  4: 14,
  5: 30,
};

export const LEITNER_INTERVAL_LABELS_FA: Record<LeitnerBox, string> = {
  1: 'هر روز',
  2: 'هر ۳ روز',
  3: 'هر ۷ روز',
  4: 'هر ۱۴ روز',
  5: 'نگهداری بلندمدت',
};

/**
 * Legacy box -> approximate FSRS stability (days) for seamless migration.
 */
const LEGACY_BOX_STABILITY_DAYS: Record<LeitnerBox, number> = {
  1: 0,
  2: 3,
  3: 7,
  4: 14,
  5: 30,
};

export type LeitnerSourceFilter = 'all' | 'phrases' | 'words';

export interface LeitnerCardItem {
  key: string;
  kind: 'phrase' | 'word';
  term: string;
  translationFa: string;
  contextNote?: string | null;
  box: LeitnerBox;
  isDue: boolean;
  dueAt: string | null;
  stability: number;
  lapses: number;
  isLeech: boolean;
  isMasteredCheck: boolean;
  phrase?: SavedPhrase;
  word?: WordRecord;
  progress?: UserWordProgress;
}

export interface LeitnerBoxSummary {
  box: LeitnerBox;
  total: number;
  due: number;
}

export interface LeitnerSummary {
  boxes: LeitnerBoxSummary[];
  totalCards: number;
  totalDue: number;
  activePhrasesCount: number;
  archivedPhrasesCount: number;
  learningWordsCount: number;
  masteredBoxCount: number;
  masteredCheckCount: number;
  leechCount: number;
}

/**
 * Unicode-safe normalization for duplicate phrase checking across English,
 * Italian, and Persian/Arabic inputs.
 */
export function normalizePhraseKey(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Arabic/Persian diacritics & tatweel
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ') // zero-width non-joiner -> space for loose dedupe
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function findDuplicatePhrase(
  phrases: SavedPhrase[],
  term: string,
  options?: { excludeId?: string; status?: 'active' | 'archived' | 'any' }
): SavedPhrase | undefined {
  const key = normalizePhraseKey(term);
  if (!key) return undefined;
  const targetStatus = options?.status ?? 'active';
  return phrases.find((p) => {
    if (options?.excludeId && p.id === options.excludeId) return false;
    if (targetStatus !== 'any' && p.status !== targetStatus) return false;
    return normalizePhraseKey(p.phrase_en) === key;
  });
}

export function canAddToLeitnerBox(
  box: LeitnerBox,
  currentCountInBox: number
): {
  allowed: boolean;
  count: number;
  max: number | null;
} {
  const max = LEITNER_BOX_LIMITS[box];
  return {
    allowed: max === null ? true : currentCountInBox < max,
    count: currentCountInBox,
    max,
  };
}

/**
 * Soft capacity check for Box 1: returns warning status when over 30 so
 * lapsed/FSRS words never lock the user out of bookmarking phrases.
 */
export function getBox1CapacityStatus(currentBox1Count: number): {
  level: 'ok' | 'warning';
  count: number;
  max: number;
} {
  const max = LEITNER_BOX_LIMITS[1] ?? MAX_LEITNER_CARDS;
  return {
    level: currentBox1Count >= max ? 'warning' : 'ok',
    count: currentBox1Count,
    max,
  };
}

/**
 * Kept for backwards compatibility with existing callers & tests.
 */
export function canAddLeitnerCard(currentBox1Count: number): {
  allowed: boolean;
  count: number;
  max: number;
} {
  const max = LEITNER_BOX_LIMITS[1] ?? MAX_LEITNER_CARDS;
  return {
    allowed: currentBox1Count < max,
    count: currentBox1Count,
    max,
  };
}

/**
 * Paces genuinely *new* phrases per learning day rather than locking out
 * Box 1 when lapsed or FSRS words overflow it.
 */
export function countNewPhrasesToday(
  phrases: SavedPhrase[],
  todayLearningDay: string,
  boundaryHour = 4
): number {
  let count = 0;
  for (const p of phrases) {
    if (p.status !== 'active') continue;
    const ms = Date.parse(p.created_at);
    if (!Number.isFinite(ms)) continue;
    if (getLearningDay(new Date(ms), boundaryHour) === todayLearningDay) {
      count += 1;
    }
  }
  return count;
}

export function canAddNewPhraseToday(
  phrases: SavedPhrase[],
  todayLearningDay: string,
  box1Count: number,
  boundaryHour = 4
): {
  allowed: boolean;
  addedToday: number;
  dailyLimit: number;
  box1Warning: boolean;
  box1Count: number;
  box1SoftMax: number;
} {
  const addedToday = countNewPhrasesToday(phrases, todayLearningDay, boundaryHour);
  const softMax = LEITNER_BOX_LIMITS[1] ?? MAX_LEITNER_CARDS;
  return {
    allowed: addedToday < DAILY_NEW_PHRASES_LIMIT,
    addedToday,
    dailyLimit: DAILY_NEW_PHRASES_LIMIT,
    box1Warning: box1Count >= softMax,
    box1Count,
    box1SoftMax: softMax,
  };
}

/**
 * Maps FSRS stability (in days) to one of the 5 visual Leitner boxes.
 */
export function getBoxFromStability(stability: number): LeitnerBox {
  if (stability >= 25) return 5;
  if (stability >= 12) return 4;
  if (stability >= 5) return 3;
  if (stability >= 2) return 2;
  return 1;
}

export function getPhraseStability(phrase: SavedPhrase): number {
  if (typeof phrase.stability === 'number' && Number.isFinite(phrase.stability)) {
    return phrase.stability;
  }
  const box = normalizeLegacyBox(phrase.leitner_box);
  return LEGACY_BOX_STABILITY_DAYS[box];
}

function normalizeLegacyBox(b?: number): LeitnerBox {
  if (b === 1 || b === 2 || b === 3 || b === 4 || b === 5) return b;
  return 1;
}

export function getPhraseLeitnerBox(phrase: SavedPhrase): LeitnerBox {
  if (typeof phrase.stability === 'number' && phrase.stability > 0) {
    return getBoxFromStability(phrase.stability);
  }
  return normalizeLegacyBox(phrase.leitner_box);
}

export function getProgressLeitnerBox(progress: UserWordProgress): LeitnerBox {
  if (progress.status === 'mastered_skip') return 5;
  if (progress.status === 'parked') return 1;
  return getBoxFromStability(progress.stability);
}

export function isPhraseGraduated(phrase: SavedPhrase): boolean {
  if (phrase.status !== 'active') return false;
  // Require long-term stability (>= 90d) so phrases don't graduate prematurely at 30d.
  if (typeof phrase.stability === 'number' && phrase.stability >= GRADUATION_STABILITY_DAYS) {
    return (phrase.reps ?? 0) >= 1 && Boolean(phrase.last_practiced_at);
  }
  return Boolean(phrase.graduated_at) && getPhraseStability(phrase) >= GRADUATION_STABILITY_DAYS;
}

export function isProgressGraduated(progress: UserWordProgress): boolean {
  if (progress.status === 'parked' || progress.status === 'new') return false;
  if (progress.status === 'mastered_skip') {
    return (
      progress.stability >= GRADUATION_STABILITY_DAYS &&
      Boolean(progress.last_review_at)
    );
  }
  return (
    progress.reps >= 1 &&
    progress.stability >= GRADUATION_STABILITY_DAYS &&
    Boolean(progress.last_review_at)
  );
}

export function isPhraseDue(phrase: SavedPhrase, now: Date): boolean {
  if (phrase.status !== 'active') return false;
  if (isPhraseGraduated(phrase)) return false;
  if (!phrase.due_at) return true;
  const dueMs = Date.parse(phrase.due_at);
  if (!Number.isFinite(dueMs)) return true;
  return dueMs <= now.getTime();
}

export function isProgressDue(progress: UserWordProgress, now: Date): boolean {
  if (isProgressGraduated(progress)) return false;
  if (progress.status === 'mastered_skip') {
    if (!progress.next_mastered_check_at) return false;
    const ms = Date.parse(progress.next_mastered_check_at);
    return Number.isFinite(ms) && ms <= now.getTime();
  }
  if (!progress.due_at) return true;
  const dueMs = Date.parse(progress.due_at);
  if (!Number.isFinite(dueMs)) return true;
  return dueMs <= now.getTime();
}

/**
 * Converts a SavedPhrase (legacy or migrated) into an FSRS-compatible progress
 * snapshot so both words and phrases share the exact same scheduling engine.
 */
function phraseToFsrsSnapshot(phrase: SavedPhrase): UserWordProgress {
  const base = createInitialProgress(phrase.word_ids?.[0] ?? 0, phrase.course_id);
  const rawStability = getPhraseStability(phrase);
  const stability = Number.isFinite(rawStability) && rawStability >= 0 ? rawStability : 0;
  const rawDiff =
    typeof phrase.difficulty === 'number' && Number.isFinite(phrase.difficulty)
      ? phrase.difficulty
      : 5.0;
  const difficulty = Math.min(9.5, Math.max(1.5, rawDiff > 0 ? rawDiff : 5.0));
  const reps =
    typeof phrase.reps === 'number' && Number.isFinite(phrase.reps) && phrase.reps >= 0
      ? phrase.reps
      : stability > 0
      ? 1
      : 0;
  return {
    ...base,
    status: stability >= 2.5 ? 'review' : 'learning',
    stability,
    difficulty,
    reps,
    lapses:
      typeof phrase.lapses === 'number' && Number.isFinite(phrase.lapses) && phrase.lapses >= 0
        ? phrase.lapses
        : 0,
    consecutive_failures:
      typeof phrase.consecutive_failures === 'number' &&
      Number.isFinite(phrase.consecutive_failures) &&
      phrase.consecutive_failures >= 0
        ? phrase.consecutive_failures
        : 0,
    last_review_at:
      phrase.last_practiced_at && Number.isFinite(Date.parse(phrase.last_practiced_at))
        ? phrase.last_practiced_at
        : null,
    due_at:
      phrase.due_at && Number.isFinite(Date.parse(phrase.due_at))
        ? phrase.due_at
        : null,
  };
}

/**
 * Mirrors canonical FSRS progress back onto a linked SavedPhrase so there is
 * no split-brain state if the phrase is later archived or inspected directly.
 */
export function mirrorProgressToPhrase(
  phrase: SavedPhrase,
  progress: UserWordProgress,
  rating: FsrsRating,
  now: Date
): SavedPhrase {
  const graduated = isProgressGraduated(progress);
  const nextDue =
    progress.status === 'mastered_skip'
      ? progress.next_mastered_check_at ?? progress.due_at
      : progress.due_at;
  return {
    ...phrase,
    status: 'active',
    leitner_box: getProgressLeitnerBox(progress),
    due_at: nextDue,
    last_practiced_at: now.toISOString(),
    reps: progress.reps,
    lapses: progress.lapses,
    last_result: rating === 1 ? 'wrong' : 'correct',
    graduated_at: graduated ? phrase.graduated_at ?? now.toISOString() : null,
    stability: progress.stability,
    difficulty: progress.difficulty,
    consecutive_failures: progress.consecutive_failures,
    schedule_source: 'fsrs',
    updated_at: now.toISOString(),
  };
}

/**
 * Schedules a standalone SavedPhrase using the unified FSRS engine.
 * - Accepts boolean (`true` -> Good/3, `false` -> Again/1) or explicit FsrsRating (1|2|3|4).
 * - Implements soft drop on lapse via FSRS savings effect (e.g. Box 5 -> ~Box 3).
 * - Keeps status `active` and relies on Leech detection instead of silently parking.
 */
export function reviewPhraseLeitner(
  phrase: SavedPhrase,
  ratingOrKnew: boolean | FsrsRating,
  now: Date,
  restDays: number[] = [],
  boundaryHour = 4
): SavedPhrase {
  const rating: FsrsRating =
    typeof ratingOrKnew === 'boolean' ? (ratingOrKnew ? 3 : 1) : ratingOrKnew;
  const snapshot = phraseToFsrsSnapshot(phrase);
  const next = scheduleFsrs(snapshot, rating, 'recognition', now, restDays, boundaryHour);
  const nextBox = getBoxFromStability(next.stability);
  const graduated =
    rating !== 1 &&
    next.reps >= 1 &&
    next.stability >= GRADUATION_STABILITY_DAYS;

  // Ensure a missed card is scheduled promptly (tomorrow) while preserving FSRS stability.
  const dueAt =
    next.due_at ?? new Date(now.getTime() + 86_400_000).toISOString();

  return {
    ...phrase,
    status: 'active',
    leitner_box: nextBox,
    due_at: dueAt,
    last_practiced_at: now.toISOString(),
    reps: next.reps,
    lapses: next.lapses,
    last_result: rating === 1 ? 'wrong' : 'correct',
    graduated_at: graduated ? phrase.graduated_at ?? now.toISOString() : null,
    stability: next.stability,
    difficulty: next.difficulty,
    consecutive_failures: next.consecutive_failures,
    schedule_source: 'fsrs',
    updated_at: now.toISOString(),
  };
}

export function isCardLeech(lapses: number): boolean {
  return lapses >= LEECH_LAPSE_THRESHOLD;
}

function isTrackableWordProgress(progress: UserWordProgress): boolean {
  return (
    progress.status === 'learning' ||
    progress.status === 'review' ||
    progress.status === 'mastered_skip'
  );
}

/**
 * Overdue ratio prevents starvation when a user misses a few days:
 * cards that are proportionally further past their memory stability come first,
 * regardless of whether they are phrases or FSRS words or in a higher box.
 */
function computeOverdueRatio(card: LeitnerCardItem, nowMs: number): number {
  if (!card.isDue || !card.dueAt) return -1;
  const dueMs = Date.parse(card.dueAt);
  if (!Number.isFinite(dueMs)) return 0;
  const overdueMs = Math.max(0, nowMs - dueMs);
  const denomDays = Math.max(1, card.stability > 0 ? card.stability : LEITNER_INTERVAL_DAYS[card.box]);
  return overdueMs / (denomDays * 86_400_000);
}

export function buildLeitnerCards(params: {
  phrases: SavedPhrase[];
  progressList: UserWordProgress[];
  words: WordRecord[];
  now: Date;
  source?: LeitnerSourceFilter;
  boxFilter?: LeitnerBox | 'all';
}): LeitnerCardItem[] {
  const {
    phrases,
    progressList,
    words,
    now,
    source = 'all',
    boxFilter = 'all',
  } = params;

  const nowMs = now.getTime();
  const cards: LeitnerCardItem[] = [];
  const wordsMap = new Map(words.map((w) => [w.id, w]));
  const progressMap = new Map(progressList.map((p) => [p.word_id, p]));
  const includedWordIds = new Set<number>();

  if (source === 'all' || source === 'phrases') {
    for (const p of phrases) {
      if (p.status !== 'active') continue;
      const linkedWordId = p.word_ids?.[0];
      const linkedWord = linkedWordId ? wordsMap.get(linkedWordId) : undefined;
      const linkedProgress = linkedWordId ? progressMap.get(linkedWordId) : undefined;
      // Avoid resurrecting a linked word that was parked in lessons more recently than the phrase
      if (linkedProgress?.status === 'parked') {
        const parkedMs = Date.parse(linkedProgress.updated_at ?? '');
        const phraseMs = Date.parse(p.updated_at ?? p.created_at ?? '');
        if (Number.isFinite(parkedMs) && (!Number.isFinite(phraseMs) || parkedMs >= phraseMs)) {
          continue;
        }
      }
      if (linkedWordId && linkedProgress && isTrackableWordProgress(linkedProgress)) {
        // Single Source of Truth: attach canonical FSRS progress to the phrase card
        includedWordIds.add(linkedWordId);
        const box = getProgressLeitnerBox(linkedProgress);
        const dueAt =
          linkedProgress.status === 'mastered_skip'
            ? linkedProgress.next_mastered_check_at
            : linkedProgress.due_at;
        cards.push({
          key: `phrase:${p.id}`,
          kind: 'phrase',
          term: p.phrase_en,
          translationFa: p.translation_fa,
          contextNote: p.context_note ?? null,
          box,
          isDue: isProgressDue(linkedProgress, now),
          dueAt,
          stability: linkedProgress.stability,
          lapses: linkedProgress.lapses,
          isLeech: isCardLeech(linkedProgress.lapses),
          isMasteredCheck: linkedProgress.status === 'mastered_skip',
          phrase: p,
          word: linkedWord,
          progress: linkedProgress,
        });
        continue;
      }

      if (linkedWordId) includedWordIds.add(linkedWordId);
      const box = getPhraseLeitnerBox(p);
      const stability = getPhraseStability(p);
      const lapses = p.lapses ?? 0;
      cards.push({
        key: `phrase:${p.id}`,
        kind: 'phrase',
        term: p.phrase_en,
        translationFa: p.translation_fa,
        contextNote: p.context_note ?? null,
        box,
        isDue: isPhraseDue(p, now),
        dueAt: p.due_at ?? null,
        stability,
        lapses,
        isLeech: isCardLeech(lapses),
        isMasteredCheck: false,
        phrase: p,
        word: linkedWord,
      });
    }
  }

  if (source === 'all' || source === 'words') {
    for (const prog of progressList) {
      if (!isTrackableWordProgress(prog)) continue;
      if (source === 'all' && includedWordIds.has(prog.word_id)) continue;
      const w = wordsMap.get(prog.word_id);
      if (!w) continue;
      const box = getProgressLeitnerBox(prog);
      const dueAt =
        prog.status === 'mastered_skip' ? prog.next_mastered_check_at : prog.due_at;
      cards.push({
        key: `word:${prog.word_id}`,
        kind: 'word',
        term: w.word,
        translationFa: w.translation_fa,
        contextNote: null,
        box,
        isDue: isProgressDue(prog, now),
        dueAt,
        stability: prog.stability,
        lapses: prog.lapses,
        isLeech: isCardLeech(prog.lapses),
        isMasteredCheck: prog.status === 'mastered_skip',
        word: w,
        progress: prog,
      });
    }
  }

  // Fair overdue-ratio sort so no card type or box starves after a break
  cards.sort((a, b) => {
    if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
    if (a.isDue && b.isDue) {
      const ratioDiff = computeOverdueRatio(b, nowMs) - computeOverdueRatio(a, nowMs);
      if (Math.abs(ratioDiff) > 0.05) return ratioDiff;
    }
    if (a.box !== b.box) return a.box - b.box;
    const aMs = a.dueAt ? Date.parse(a.dueAt) : 0;
    const bMs = b.dueAt ? Date.parse(b.dueAt) : 0;
    return (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0);
  });

  return boxFilter === 'all' ? cards : cards.filter((c) => c.box === boxFilter);
}

export function summarizeLeitnerBoxes(
  phrases: SavedPhrase[],
  progressList: UserWordProgress[],
  now: Date
): LeitnerSummary {
  const boxesMap = new Map<LeitnerBox, { total: number; due: number }>();
  for (const b of LEITNER_BOXES) {
    boxesMap.set(b, { total: 0, due: 0 });
  }

  let archivedPhrasesCount = 0;
  let activePhrasesCount = 0;
  let learningWordsCount = 0;
  let masteredCheckCount = 0;
  let leechCount = 0;
  const activePhraseWordIds = new Set<number>();
  const progressMap = new Map(progressList.map((p) => [p.word_id, p]));

  for (const p of phrases) {
    if (p.status === 'archived') {
      archivedPhrasesCount += 1;
      continue;
    }
    activePhrasesCount += 1;
    const linkedWordId = p.word_ids?.[0];
    const linkedProgress = linkedWordId ? progressMap.get(linkedWordId) : undefined;
    if (linkedWordId) activePhraseWordIds.add(linkedWordId);

    if (linkedProgress?.status === 'parked') {
      const parkedMs = Date.parse(linkedProgress.updated_at ?? '');
      const phraseMs = Date.parse(p.updated_at ?? p.created_at ?? '');
      if (Number.isFinite(parkedMs) && (!Number.isFinite(phraseMs) || parkedMs >= phraseMs)) {
        continue;
      }
    }

    if (linkedProgress && isTrackableWordProgress(linkedProgress)) {
      const box = getProgressLeitnerBox(linkedProgress);
      const bucket = boxesMap.get(box)!;
      bucket.total += 1;
      if (isProgressDue(linkedProgress, now)) bucket.due += 1;
      if (linkedProgress.status === 'mastered_skip') masteredCheckCount += 1;
      if (isCardLeech(linkedProgress.lapses)) leechCount += 1;
      continue;
    }

    const box = getPhraseLeitnerBox(p);
    const bucket = boxesMap.get(box)!;
    bucket.total += 1;
    if (isPhraseDue(p, now)) bucket.due += 1;
    if (isCardLeech(p.lapses ?? 0)) leechCount += 1;
  }

  for (const prog of progressList) {
    if (!isTrackableWordProgress(prog)) continue;
    if (activePhraseWordIds.has(prog.word_id)) continue;
    learningWordsCount += 1;
    const box = getProgressLeitnerBox(prog);
    const bucket = boxesMap.get(box)!;
    bucket.total += 1;
    if (isProgressDue(prog, now)) bucket.due += 1;
    if (prog.status === 'mastered_skip') masteredCheckCount += 1;
    if (isCardLeech(prog.lapses)) leechCount += 1;
  }

  const boxes = LEITNER_BOXES.map((box) => {
    const slot = boxesMap.get(box)!;
    return { box, total: slot.total, due: slot.due };
  });

  const totalCards = boxes.reduce((sum, b) => sum + b.total, 0);
  const totalDue = boxes.reduce((sum, b) => sum + b.due, 0);
  const masteredBoxCount = boxesMap.get(5)!.total;

  return {
    boxes,
    totalCards,
    totalDue,
    activePhrasesCount,
    archivedPhrasesCount,
    learningWordsCount,
    masteredBoxCount,
    masteredCheckCount,
    leechCount,
  };
}

export function getFreeReviewStorageKey(courseId: string): string {
  return `joy:leitner_free_review_day:${courseId}`;
}

/**
 * Reads free-review completion day from synced UserSettings first, falling
 * back to legacy localStorage if not yet synced.
 */
export function resolveLastFreeReviewDay(
  settings: Pick<UserSettings, 'leitner_free_review_days'>,
  courseId: string,
  legacyStorageValue?: string | null
): string | null {
  return settings.leitner_free_review_days?.[courseId] ?? legacyStorageValue ?? null;
}

export function canStartFreeReviewToday(
  lastFreeReviewDay: string | null,
  todayLearningDay: string
): boolean {
  if (!lastFreeReviewDay) return true;
  return lastFreeReviewDay !== todayLearningDay;
}
