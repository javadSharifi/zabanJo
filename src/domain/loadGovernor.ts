import { EnergyMode, UserWordProgress, WordRecord } from '../types';
import { balanceOffRestDay, diffLearningDays } from './dayBoundary';
import { computeRetrievability } from './fsrs';

export const SOFT_RESCHEDULE_DAILY_CAP = 35;
export const SOFT_RESCHEDULE_NEW_WORD_WINDOW = 3;
export const SOFT_RESCHEDULE_LEGACY_EXPIRY_DAYS = 7;

export function resolveSessionsSinceSoftReschedule(
  settings: {
    sessions_since_soft_reschedule?: number | null;
    last_soft_reschedule_day?: string | null;
  },
  todayStr: string
): number {
  if (
    typeof settings.sessions_since_soft_reschedule === 'number' &&
    Number.isFinite(settings.sessions_since_soft_reschedule)
  ) {
    return Math.max(0, Math.floor(settings.sessions_since_soft_reschedule));
  }
  if (!settings.last_soft_reschedule_day) {
    return 0;
  }
  const daysAgo = diffLearningDays(settings.last_soft_reschedule_day, todayStr);
  // Legacy accounts without the explicit counter re-engage the backlog brake after 7 days
  return daysAgo > SOFT_RESCHEDULE_LEGACY_EXPIRY_DAYS ? 0 : 1;
}

export interface LoadBudgetInput {
  energy: EnergyMode;
  dueCount: number;
  absenceDays: number;
  recentSessionAccuracies: number[]; // latest two sessions 0..1
  isConsolidationWeek: boolean;
  baseNewCapNormal: number;
  sessionsSinceSoftReschedule: number;
}

export interface LoadBudgetPlan {
  energy: EnergyMode;
  timeBudgetSec: number;
  maxNewWords: number;
  maxReviews: number;
  isReturnSession: boolean;
  returnNoticeType: 'none' | 'gentle_3d' | 'soft_reschedule';
  shouldSoftReschedule: boolean;
  softRescheduleKeepCount: number;
  gentleDifficultyMode: boolean;
  easyReviewsOnly: boolean;
}

export function evaluateLoadGovernor(input: LoadBudgetInput): LoadBudgetPlan {
  const {
    energy,
    dueCount,
    absenceDays,
    recentSessionAccuracies,
    isConsolidationWeek,
    baseNewCapNormal,
    sessionsSinceSoftReschedule,
  } = input;

  // Base caps by energy level (Section 4)
  let timeBudgetSec = 15 * 60;
  let maxNewWords = Math.max(0, Math.min(8, baseNewCapNormal));
  let maxReviews = 25;
  let easyReviewsOnly = false;

  if (energy === 'tired') {
    timeBudgetSec = 5 * 60;
    maxNewWords = 0;
    maxReviews = 12;
    easyReviewsOnly = true;
  } else if (energy === 'energetic') {
    timeBudgetSec = 25 * 60;
    maxNewWords = Math.min(14, Math.max(baseNewCapNormal + 4, Math.round(baseNewCapNormal * 1.8)));
    maxReviews = 35;
  }

  // Two recent sessions under 70% accuracy -> soften difficulty & load
  const gentleDifficultyMode =
    recentSessionAccuracies.length >= 2 &&
    recentSessionAccuracies[0] < 0.7 &&
    recentSessionAccuracies[1] < 0.7;

  if (gentleDifficultyMode) {
    maxNewWords = Math.max(0, Math.floor(maxNewWords * 0.6));
    maxReviews = Math.max(8, Math.floor(maxReviews * 0.7));
  }

  // Week 4 consolidation: half or zero new words
  if (isConsolidationWeek) {
    maxNewWords = energy === 'tired' ? 0 : Math.floor(maxNewWords / 2);
  }

  // Return after absence & soft reschedule rules (Section 4)
  const shouldSoftReschedule = absenceDays > 7 || dueCount > 80;
  const isReturnSession = absenceDays >= 3;

  let returnNoticeType: LoadBudgetPlan['returnNoticeType'] = 'none';
  if (shouldSoftReschedule) {
    returnNoticeType = 'soft_reschedule';
  } else if (isReturnSession) {
    returnNoticeType = 'gentle_3d';
  }

  if (isReturnSession) {
    // Keep UI card durations (5/8/13 min) in sync with actual session budget on return days
    timeBudgetSec = Math.max(5, Math.round(timeBudgetSec / 60 / 2)) * 60;
    maxNewWords = 0;
    const returnReviewCap =
      absenceDays >= 4
        ? energy === 'tired'
          ? 8
          : energy === 'energetic'
          ? 18
          : 12
        : Math.max(6, Math.floor(maxReviews * 0.5));
    maxReviews = Math.min(maxReviews, returnReviewCap);
  } else if (dueCount > 40) {
    // Normal accumulation cap: only allow limited new words inside sessions 1..3 after a soft reschedule
    if (
      sessionsSinceSoftReschedule >= 1 &&
      sessionsSinceSoftReschedule <= SOFT_RESCHEDULE_NEW_WORD_WINDOW &&
      energy !== 'tired' &&
      !isConsolidationWeek
    ) {
      const backlogCap = energy === 'energetic' ? 5 : 3;
      maxNewWords = Math.max(2, Math.min(maxNewWords, backlogCap));
    } else {
      maxNewWords = 0;
    }
  }

  return {
    energy,
    timeBudgetSec,
    maxNewWords,
    maxReviews,
    isReturnSession,
    returnNoticeType,
    shouldSoftReschedule,
    softRescheduleKeepCount: 12,
    gentleDifficultyMode,
    easyReviewsOnly,
  };
}

/**
 * Soft-reschedules an overgrown due queue across 1..14 study days
 * without deleting history or recording failure.
 */
export function softRescheduleQueue(
  dueProgress: UserWordProgress[],
  wordsById: Map<number, WordRecord>,
  now: Date,
  restDays: number[],
  boundaryHour = 4,
  keepTodayCount = 12,
  spreadMaxDays?: number
): { todayIds: number[]; updatedProgress: UserWordProgress[] } {
  if (dueProgress.length <= keepTodayCount) {
    return {
      todayIds: dueProgress.map((p) => p.word_id),
      updatedProgress: [],
    };
  }

  const scored = dueProgress.map((p) => {
    const elapsed = p.last_review_at
      ? Math.max(0, (now.getTime() - new Date(p.last_review_at).getTime()) / 86400000)
      : 1;
    const r = computeRetrievability(Math.max(0.4, p.stability), elapsed);
    const rankOrder = wordsById.get(p.word_id)?.rank_order ?? 1500;
    // Lower rankOrder = higher frequency importance; moderate retrievability prioritized
    const priorityScore = (1 - Math.abs(r - 0.72)) * 100 + (2000 - rankOrder) * 0.05;
    return { p, priorityScore };
  });

  scored.sort((a, b) => b.priorityScore - a.priorityScore);

  const todaySlice = scored.slice(0, keepTodayCount).map((s) => s.p);
  const restSlice = scored.slice(keepTodayCount).map((s) => s.p);
  // Dynamic spread horizon prevents daily soft-reschedule loops on huge backlogs (e.g. 1200 cards)
  const effectiveSpreadDays =
    spreadMaxDays ??
    Math.min(45, Math.max(14, Math.ceil(restSlice.length / SOFT_RESCHEDULE_DAILY_CAP)));

  const updatedProgress: UserWordProgress[] = restSlice.map((item, idx) => {
    const stepDays = 1 + (idx % Math.max(1, effectiveSpreadDays));
    const target = new Date(now.getTime() + stepDays * 86400000);
    const balanced = balanceOffRestDay(target, restDays, boundaryHour, 'alternate', item.word_id);
    return {
      ...item,
      due_at: balanced.toISOString(),
      schedule_source: 'soft_reschedule',
      updated_at: now.toISOString(),
    };
  });

  return {
    todayIds: todaySlice.map((p) => p.word_id),
    updatedProgress,
  };
}
