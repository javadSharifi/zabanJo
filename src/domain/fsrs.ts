import { FsrsRating, SkillType, UserWordProgress } from '../types';
import { balanceOffRestDay } from './dayBoundary';

const DECAY = -0.5;
const FACTOR = 19 / 81;

export function createInitialProgress(wordId: number, courseId = 'en-fa'): UserWordProgress {
  const nowIso = new Date().toISOString();
  return {
    word_id: wordId,
    course_id: courseId,
    status: 'new',
    stability: 0,
    difficulty: 5.0,
    retrievability: 1.0,
    reps: 0,
    lapses: 0,
    consecutive_failures: 0,
    last_review_at: null,
    due_at: null,
    schedule_source: 'fsrs',
    recognition_score: 0,
    production_score: 0,
    listening_score: 0,
    weakest_skill: 'recognition',
    treatment_type: null,
    mastered_skip_at: null,
    next_mastered_check_at: null,
    parked_at: null,
    last_stubborn_shown_at: null,
    updated_at: nowIso,
  };
}

export function computeRetrievability(stability: number, elapsedDays: number): number {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1;
  return Math.pow(1 + FACTOR * (elapsedDays / stability), DECAY);
}

export function nextIntervalFromStability(stability: number, targetRetention = 0.9): number {
  if (stability <= 0) return 1;
  const interval = (stability / FACTOR) * (Math.pow(targetRetention, 1 / DECAY) - 1);
  return Math.max(1, Math.min(365, Math.round(interval)));
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function pickWeakestSkill(rec: number, prod: number, list: number): SkillType {
  if (prod <= rec && prod <= list) return 'production';
  if (list <= rec && list <= prod) return 'listening';
  return 'recognition';
}

export function scheduleFsrs(
  progress: UserWordProgress,
  rating: FsrsRating,
  skill: SkillType,
  now: Date,
  restDays: number[],
  boundaryHour = 4,
  targetRetention = 0.9
): UserWordProgress {
  const isFirstReview = progress.reps === 0 || progress.stability <= 0;
  const elapsedDays = progress.last_review_at
    ? Math.max(0, (now.getTime() - new Date(progress.last_review_at).getTime()) / 86400000)
    : 0;

  let newStability = progress.stability;
  let newDifficulty = progress.difficulty;
  let lapses = progress.lapses;
  let consecutiveFailures = progress.consecutive_failures;

  if (isFirstReview) {
    const initialStabilities: Record<FsrsRating, number> = {
      1: 0.4,
      2: 1.2,
      3: 3.1,
      4: 6.5,
    };
    newStability = initialStabilities[rating];
    newDifficulty = clamp(5.0 - 0.8 * (rating - 3), 1.5, 9.5);
  } else {
    const r = computeRetrievability(progress.stability, elapsedDays);
    newDifficulty = clamp(progress.difficulty - 0.65 * (rating - 3) + 0.05 * (5.0 - progress.difficulty), 1.5, 9.5);

    if (rating === 1) {
      lapses += 1;
      newStability = clamp(progress.stability * 0.35, 0.4, 30);
    } else {
      const hardPenalty = rating === 2 ? 0.72 : 1.0;
      const easyBonus = rating === 4 ? 1.38 : 1.0;
      const gain =
        1 +
        Math.exp(0.95) *
          (11 - newDifficulty) *
          Math.pow(progress.stability, -0.18) *
          (Math.exp((1 - r) * 1.45) - 1) *
          hardPenalty *
          easyBonus;
      newStability = clamp(progress.stability * Math.max(1.05, gain), 0.5, 365);
    }
  }

  let status = progress.status;
  if (rating === 1) {
    consecutiveFailures += 1;
    status = consecutiveFailures >= 4 ? 'parked' : 'learning';
  } else {
    consecutiveFailures = 0;
    status = newStability >= 2.5 ? 'review' : 'learning';
  }

  // Update skill breakdown honestly
  const delta = rating === 1 ? -14 : rating === 2 ? 8 : rating === 3 ? 16 : 24;
  const recognition_score =
    skill === 'recognition' ? clamp(progress.recognition_score + delta, 0, 100) : progress.recognition_score;
  const production_score =
    skill === 'production' ? clamp(progress.production_score + delta, 0, 100) : progress.production_score;
  const listening_score =
    skill === 'listening' ? clamp(progress.listening_score + delta, 0, 100) : progress.listening_score;

  const intervalDays = rating === 1 ? 1 : nextIntervalFromStability(newStability, targetRetention);
  const rawDue = new Date(now.getTime() + intervalDays * 86400000);
  const balancedDue = balanceOffRestDay(rawDue, restDays, boundaryHour, 'alternate', progress.word_id);

  return {
    ...progress,
    status,
    stability: Number(newStability.toFixed(3)),
    difficulty: Number(newDifficulty.toFixed(3)),
    retrievability: Number(computeRetrievability(newStability, 0).toFixed(3)),
    reps: progress.reps + 1,
    lapses,
    consecutive_failures: consecutiveFailures,
    last_review_at: now.toISOString(),
    due_at: status === 'parked' ? null : balancedDue.toISOString(),
    parked_at: status === 'parked' ? progress.parked_at ?? now.toISOString() : null,
    schedule_source: 'fsrs',
    recognition_score,
    production_score,
    listening_score,
    weakest_skill: pickWeakestSkill(recognition_score, production_score, listening_score),
    updated_at: now.toISOString(),
  };
}

/**
 * Marks a newly seen word as introduced without running FSRS or inflating stability.
 * Schedules a gentle tomorrow due date balanced off rest days.
 */
export function markWordIntroduced(
  progress: UserWordProgress,
  now: Date,
  restDays: number[],
  boundaryHour = 4
): UserWordProgress {
  if (progress.status !== 'new') {
    return { ...progress, updated_at: now.toISOString() };
  }
  const tomorrow = balanceOffRestDay(
    new Date(now.getTime() + 86400000),
    restDays,
    boundaryHour,
    1,
    progress.word_id
  );
  return {
    ...progress,
    status: 'learning',
    due_at: tomorrow.toISOString(),
    schedule_source: 'fsrs',
    updated_at: now.toISOString(),
  };
}

/**
 * Updates only the skill breakdown score (used when a word already received an
 * FSRS commit earlier in the same session so stability is never double-inflated).
 */
export function updateSkillOnly(
  progress: UserWordProgress,
  skill: SkillType,
  isCorrect: boolean,
  now: Date
): UserWordProgress {
  const delta = isCorrect ? 10 : -10;
  const recognition_score =
    skill === 'recognition'
      ? clamp(progress.recognition_score + delta, 0, 100)
      : progress.recognition_score;
  const production_score =
    skill === 'production'
      ? clamp(progress.production_score + delta, 0, 100)
      : progress.production_score;
  const listening_score =
    skill === 'listening'
      ? clamp(progress.listening_score + delta, 0, 100)
      : progress.listening_score;
  return {
    ...progress,
    recognition_score,
    production_score,
    listening_score,
    weakest_skill: pickWeakestSkill(recognition_score, production_score, listening_score),
    updated_at: now.toISOString(),
  };
}

export function deferWordManual(
  progress: UserWordProgress,
  days: 7 | 14 | 30,
  now: Date,
  restDays: number[],
  boundaryHour = 4
): { updated: UserWordProgress; previousSnapshot: UserWordProgress } {
  const previousSnapshot = { ...progress };
  const target = new Date(now.getTime() + days * 86400000);
  const balanced = balanceOffRestDay(target, restDays, boundaryHour, 'alternate', progress.word_id);

  const updated: UserWordProgress = {
    ...progress,
    status: progress.status === 'new' ? 'review' : progress.status,
    stability: Math.max(progress.stability, days * 0.65),
    due_at: balanced.toISOString(),
    last_review_at: progress.last_review_at ?? now.toISOString(),
    schedule_source: 'manual',
    updated_at: now.toISOString(),
  };

  return { updated, previousSnapshot };
}

export function markMasteredSkip(
  progress: UserWordProgress,
  now: Date,
  restDays: number[],
  boundaryHour = 4
): UserWordProgress {
  const checkTarget = new Date(now.getTime() + 30 * 86400000);
  const balancedCheck = balanceOffRestDay(checkTarget, restDays, boundaryHour, 'alternate', progress.word_id);

  return {
    ...progress,
    status: 'mastered_skip',
    stability: Math.max(progress.stability, 25),
    recognition_score: Math.max(progress.recognition_score, 85),
    last_review_at: now.toISOString(),
    mastered_skip_at: now.toISOString(),
    next_mastered_check_at: balancedCheck.toISOString(),
    due_at: balancedCheck.toISOString(),
    schedule_source: 'mastered_check',
    consecutive_failures: 0,
    updated_at: now.toISOString(),
  };
}

export function resolveMasteredCheck(
  progress: UserWordProgress,
  passed: boolean,
  now: Date,
  restDays: number[],
  boundaryHour = 4
): UserWordProgress {
  if (passed) {
    const nextCheck = balanceOffRestDay(
      new Date(now.getTime() + 60 * 86400000),
      restDays,
      boundaryHour,
      'alternate',
      progress.word_id
    );
    return {
      ...progress,
      status: 'mastered_skip',
      production_score: Math.max(progress.production_score, 85),
      last_review_at: now.toISOString(),
      next_mastered_check_at: nextCheck.toISOString(),
      due_at: nextCheck.toISOString(),
      schedule_source: 'mastered_check',
      updated_at: now.toISOString(),
    };
  }

  // Enters normal learning without penalty
  const tomorrow = balanceOffRestDay(new Date(now.getTime() + 86400000), restDays, boundaryHour, 1, progress.word_id);
  return {
    ...progress,
    status: 'learning',
    stability: 1.5,
    consecutive_failures: 0,
    last_review_at: now.toISOString(),
    due_at: tomorrow.toISOString(),
    next_mastered_check_at: null,
    schedule_source: 'fsrs',
    updated_at: now.toISOString(),
  };
}
