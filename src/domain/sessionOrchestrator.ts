import {
  EnergyMode,
  GrammarPointRecord,
  QuietMode,
  ReviewEvent,
  SessionRecord,
  UserSettings,
  UserWordProgress,
  WordRecord,
} from '../types';
import { diffLearningDays, getLearningDay } from './dayBoundary';
import {
  evaluateLoadGovernor,
  LoadBudgetPlan,
  resolveSessionsSinceSoftReschedule,
  softRescheduleQueue,
} from './loadGovernor';
import { buildSessionPlan } from './sessionPlanner';

export const MIN_COMPLETED_ANSWERS = 3;

/**
 * Only fully completed sessions meeting the minimum answered threshold
 * count toward active days and recent-accuracy difficulty adjustments.
 */
export function shouldCountSessionForAccuracy(session: SessionRecord): boolean {
  return session.status === 'completed' && session.answered_count >= MIN_COMPLETED_ANSWERS;
}

export function computeTodayLoadContext(params: {
  settings: UserSettings | null;
  progressList: UserWordProgress[];
  recentSessions: SessionRecord[];
  energy: EnergyMode;
  now: Date;
}): {
  seasonWeek: number;
  seasonProgressPercent: number;
  loadPlan: LoadBudgetPlan;
  isConsolidationWeek: boolean;
} {
  const { settings, progressList, recentSessions, energy, now } = params;
  const boundary = settings?.day_boundary_hour ?? 4;
  const todayStr = getLearningDay(now, boundary);
  const seasonDays = settings
    ? Math.max(0, diffLearningDays(settings.season_start_day || todayStr, todayStr))
    : 0;
  const seasonWeek = Math.min(4, Math.floor(seasonDays / 7) + 1);
  const isConsolidationWeek = seasonWeek >= 4;
  const activeCount = settings?.active_days.length ?? 0;
  const seasonProgressPercent = Math.min(
    100,
    Math.max(12, Math.round(((seasonDays + activeCount * 1.5) / 28) * 100))
  );

  const absenceDays = settings?.last_active_learning_day
    ? Math.max(0, diffLearningDays(settings.last_active_learning_day, todayStr))
    : 0;

  const nowMs = now.getTime();
  const dueCount = progressList.filter(
    (p) =>
      (p.status === 'learning' || p.status === 'review') &&
      p.due_at &&
      new Date(p.due_at).getTime() <= nowMs
  ).length;

  const recentAccuracies = recentSessions
    .filter(shouldCountSessionForAccuracy)
    .slice(0, 2)
    .map((s) => (s.answered_count > 0 ? s.correct_count / s.answered_count : 0.85));

  const sessionsSinceSoftReschedule = settings
    ? resolveSessionsSinceSoftReschedule(settings, todayStr)
    : 0;

  const loadPlan = evaluateLoadGovernor({
    energy,
    dueCount,
    absenceDays,
    recentSessionAccuracies: recentAccuracies,
    isConsolidationWeek,
    baseNewCapNormal: settings?.new_words_cap_normal ?? 5,
    sessionsSinceSoftReschedule,
  });

  return { seasonWeek, seasonProgressPercent, loadPlan, isConsolidationWeek };
}

export interface PreparedSessionResult {
  session: SessionRecord;
  softRescheduledUpdates: UserWordProgress[];
  softRescheduleEvents: ReviewEvent[];
  didSoftReschedule: boolean;
  learningDay: string;
}

/**
 * Pure domain orchestrator that prepares a fresh daily session, including any
 * needed dynamic soft-reschedule updates and immutable consolidation week flag.
 */
export function prepareFreshSession(params: {
  sessionId: string;
  courseId: string;
  settings: UserSettings;
  energy: EnergyMode;
  quietMode: QuietMode;
  loadPlan: LoadBudgetPlan;
  isConsolidationWeek: boolean;
  words: WordRecord[];
  progressList: UserWordProgress[];
  grammarPoints: GrammarPointRecord[];
  now: Date;
}): PreparedSessionResult {
  const {
    sessionId,
    courseId,
    settings,
    energy,
    quietMode,
    loadPlan,
    isConsolidationWeek,
    words,
    progressList,
    grammarPoints,
    now,
  } = params;

  const learningDay = getLearningDay(now, settings.day_boundary_hour);
  const localProgressMap = new Map<number, UserWordProgress>(
    progressList.map((p) => [p.word_id, p])
  );

  const nowMs = now.getTime();
  const dueProgress = progressList.filter(
    (p) =>
      (p.status === 'learning' || p.status === 'review') &&
      p.due_at &&
      new Date(p.due_at).getTime() <= nowMs
  );

  let softRescheduledUpdates: UserWordProgress[] = [];
  let softRescheduleEvents: ReviewEvent[] = [];
  let didSoftReschedule = false;

  if (loadPlan.shouldSoftReschedule && dueProgress.length > loadPlan.softRescheduleKeepCount) {
    const wordsMap = new Map<number, WordRecord>();
    words.forEach((w) => wordsMap.set(w.id, w));
    // Omit spreadMaxDays so the dynamic horizon (35/day, 14..45 days) applies
    const { updatedProgress } = softRescheduleQueue(
      dueProgress,
      wordsMap,
      now,
      settings.rest_days,
      settings.day_boundary_hour,
      loadPlan.softRescheduleKeepCount
    );
    softRescheduledUpdates = updatedProgress;
    softRescheduleEvents = updatedProgress.map((up) => ({
      id: `ev_soft_${nowMs}_${up.word_id}`,
      word_id: up.word_id,
      course_id: courseId,
      rating: 3,
      skill: up.weakest_skill,
      is_correct: true,
      response_ms: 0,
      event_type: 'soft_reschedule',
      learning_day: learningDay,
      created_at: now.toISOString(),
      synced: false,
    }));
    didSoftReschedule = updatedProgress.length > 0;
    for (const up of updatedProgress) {
      localProgressMap.set(up.word_id, up);
    }
  }

  const session = buildSessionPlan({
    sessionId,
    courseId,
    seasonId: settings.current_season_id,
    learningDay,
    energy,
    quietMode,
    plan: loadPlan,
    words,
    progressMap: localProgressMap,
    grammarPoints,
    now,
    showVulgar: settings.show_vulgar,
    isConsolidationWeek,
  });

  return {
    session,
    softRescheduledUpdates,
    softRescheduleEvents,
    didSoftReschedule,
    learningDay,
  };
}
