import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialProgress,
  markWordIntroduced,
  scheduleFsrs,
  updateSkillOnly,
} from '../src/domain/fsrs';
import {
  evaluateLoadGovernor,
  resolveSessionsSinceSoftReschedule,
  softRescheduleQueue,
} from '../src/domain/loadGovernor';
import {
  buildSessionPlan,
  isSessionResumable,
  pruneRemainingItemsForWord,
  resolveExerciseForMode,
  skipUnintroducedNewWords,
  STUBBORN_COOLDOWN_MS,
} from '../src/domain/sessionPlanner';
import {
  prepareFreshSession,
  shouldCountSessionForAccuracy,
  MIN_COMPLETED_ANSWERS,
} from '../src/domain/sessionOrchestrator';
import { evaluateSpokenAttempt } from '../src/domain/speechMatch';
import {
  buildUndoTimestampIso,
  captureUndoSnapshot,
  dailySessionReducer,
} from '../src/features/session/sessionReducer';
import {
  beginUndoSyncLock,
  clearUndoSyncLock,
  isUndoSyncLocked,
} from '../src/services/cloudflareSync';
import { SessionItemRecord, SessionRecord, UserSettings, UserWordProgress, WordRecord } from '../src/types';

function makeWord(id: number, word: string, translation_fa: string): WordRecord {
  return {
    id,
    course_id: 'en-fa',
    word,
    rank_range: '1-100',
    rank_order: id,
    part_of_speech: ['noun'],
    translation_fa,
    explanation_fa: '',
    is_vulgar: false,
    content_rating: 'general',
    cefr: 'A1',
    cefr_source: 'compact_v4',
    cefr_confidence: 'exact_word',
    frequency_band: '1-100',
    collocations: [],
    forms: [],
    tags: [],
    mnemonic_fa: null,
    confusables: null,
    is_active: true,
  };
}

function makeItem(
  idx: number,
  kind: SessionItemRecord['kind'],
  wordId: number | null,
  skill: SessionItemRecord['skill'] = 'recognition'
): SessionItemRecord {
  return {
    id: `s_item_${idx}`,
    session_id: 's1',
    order: idx,
    kind,
    base_kind: kind,
    word_id: wordId,
    grammar_id: null,
    skill,
    prompt_fa: '',
    completed: false,
    is_correct: null,
    rating: null,
    skipped_mastered: false,
    deferred_days: null,
    parked_stubborn: false,
    answered_at: null,
  };
}

function makeSession(items: SessionItemRecord[], overrides?: Partial<SessionRecord>): SessionRecord {
  return {
    id: 's1',
    course_id: 'en-fa',
    season_id: 1,
    learning_day: '2026-12-26',
    status: 'active',
    energy: 'normal',
    quiet_mode: 'normal',
    started_at: '2026-12-26T09:00:00.000Z',
    paused_at: null,
    ended_at: null,
    last_activity_at: '2026-12-26T09:00:00.000Z',
    elapsed_active_ms: 0,
    time_budget_sec: 900,
    current_index: 0,
    is_return_session: false,
    is_consolidation_week: false,
    correct_count: 0,
    answered_count: 0,
    produced_count: 0,
    new_words_learned: 0,
    fsrs_committed_word_ids: [],
    fsrs_failed_word_ids: [],
    capability_summary_fa: null,
    items,
    ...overrides,
  };
}

test('markWordIntroduced transitions new -> learning without inflating FSRS stability', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');
  const p0 = createInitialProgress(1);
  const introduced = markWordIntroduced(p0, now, [5], 4);
  assert.equal(introduced.status, 'learning');
  assert.equal(introduced.reps, 0);
  assert.equal(introduced.stability, 0);
  assert.ok(introduced.due_at !== null);

  // Already reviewed word is untouched in status/stability
  const reviewed = scheduleFsrs(p0, 3, 'recognition', now, [], 4);
  const afterIntro = markWordIntroduced(reviewed, now, [], 4);
  assert.equal(afterIntro.status, 'review');
  assert.equal(afterIntro.stability, reviewed.stability);
  assert.equal(afterIntro.reps, reviewed.reps);
});

test('updateSkillOnly adjusts skill score without changing stability or reps', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');
  const reviewed = scheduleFsrs(createInitialProgress(1), 3, 'recognition', now, [], 4);
  const updated = updateSkillOnly(reviewed, 'production', true, now);
  assert.equal(updated.stability, reviewed.stability);
  assert.equal(updated.reps, reviewed.reps);
  assert.ok(updated.production_score > reviewed.production_score);
});

test('pruneRemainingItemsForWord and skipUnintroducedNewWords keep introduced consolidation intact', () => {
  const items = [
    makeItem(0, 'new_word_intro', 1),
    makeItem(1, 'new_word_intro', 2),
    makeItem(2, 'new_word_intro', 3),
    makeItem(3, 'spelling', 1, 'production'),
    makeItem(4, 'spelling', 2, 'production'),
    makeItem(5, 'speaking', 3, 'production'),
  ];

  // Deferring word 1 removes its future spelling item
  const afterDefer = pruneRemainingItemsForWord(items, 0, 1);
  assert.equal(afterDefer.some((it, i) => i > 0 && it.word_id === 1), false);

  // 90-second rule after word 1 was introduced: drops intro+spelling+speaking for words 2 & 3, keeps spelling for word 1
  const after90s = skipUnintroducedNewWords(items, 1);
  assert.deepEqual(
    after90s.map((it) => `${it.kind}:${it.word_id}`),
    ['new_word_intro:1', 'spelling:1']
  );
});

test('dailySessionReducer handles defer pruning, 90s rule, Undo restore, quiet round-trip, and early exit', () => {
  const items = [
    makeItem(0, 'new_word_intro', 1),
    makeItem(1, 'new_word_intro', 2),
    makeItem(2, 'spelling', 1, 'production'),
    makeItem(3, 'speaking', 2, 'production'),
    makeItem(4, 'listening_discriminate', 5, 'listening'),
  ];
  const session = makeSession(items);

  // 1) Deferring word 1 removes spelling:1
  const snap = captureUndoSnapshot(session, 1, '2026-12-26T09:01:00.000Z', 'ev_def_1');
  const deferred = dailySessionReducer(session, {
    type: 'REMOVE_WORD_AND_ADVANCE',
    kind: 'deferred',
    deferredDays: 14,
    remainingSec: 500,
    elapsedActiveMs: 10000,
    leitnerDueCount: 0,
    nowIso: '2026-12-26T09:01:00.000Z',
    toFaDigits: String,
  });
  assert.equal(deferred.items.some((it, i) => i > 0 && it.word_id === 1), false);

  // 2) Undo restores the pruned item and original index
  const restored = dailySessionReducer(deferred, {
    type: 'RESTORE_SNAPSHOT',
    snapshot: snap,
    nowIso: buildUndoTimestampIso(snap.mutatedAtIso),
  });
  assert.equal(restored.items.length, items.length);
  assert.equal(restored.current_index, 0);
  assert.ok(Date.parse(buildUndoTimestampIso('2026-12-26T09:01:00.000Z')) > Date.parse('2026-12-26T09:01:00.000Z'));

  // 3) 90s rule after word 1 keeps spelling:1 and listening:5, drops intro:2 and speaking:2
  const afterIntro = dailySessionReducer(session, {
    type: 'COMMIT_AND_ADVANCE',
    rating: null,
    isCorrect: true,
    learnedNew: true,
    remainingSec: 80,
    elapsedActiveMs: 820000,
    leitnerDueCount: 0,
    nowIso: '2026-12-26T09:10:00.000Z',
    toFaDigits: String,
  });
  assert.equal(afterIntro.status, 'active');
  assert.deepEqual(
    afterIntro.items.map((it) => `${it.kind}:${it.word_id}`),
    ['new_word_intro:1', 'spelling:1', 'listening_discriminate:5']
  );

  // 4) Non-destructive quiet mode round-trip covers speaking & restores base_kind
  const quiet = dailySessionReducer(session, {
    type: 'CYCLE_QUIET_MODE',
    nextQuiet: 'quiet',
    nowIso: '2026-12-26T09:02:00.000Z',
  });
  assert.equal(quiet.items[3].kind, 'sentence_order');
  assert.equal(quiet.items[3].base_kind, 'speaking');

  const silent = dailySessionReducer(quiet, {
    type: 'CYCLE_QUIET_MODE',
    nextQuiet: 'silent',
    nowIso: '2026-12-26T09:03:00.000Z',
  });
  assert.equal(silent.items[3].kind, 'sentence_order');
  assert.equal(silent.items[4].kind, 'cloze');
  assert.equal(silent.items[4].skill, 'recognition');

  const backNormal = dailySessionReducer(silent, {
    type: 'CYCLE_QUIET_MODE',
    nextQuiet: 'normal',
    nowIso: '2026-12-26T09:04:00.000Z',
  });
  assert.equal(backNormal.items[3].kind, 'speaking');
  assert.equal(backNormal.items[4].kind, 'listening_discriminate');

  // 5) Early finish threshold (< 3 answered => partial_completed, >= 3 => completed)
  const earlyPartial = dailySessionReducer(makeSession(items, { answered_count: 1 }), {
    type: 'FINISH_EARLY',
    elapsedActiveMs: 1000,
    nowIso: '2026-12-26T09:05:00.000Z',
  });
  assert.equal(earlyPartial.status, 'partial_completed');
  assert.equal(shouldCountSessionForAccuracy(earlyPartial), false);

  const earlyCompleted = dailySessionReducer(
    makeSession(items, { answered_count: MIN_COMPLETED_ANSWERS }),
    {
      type: 'FINISH_EARLY',
      elapsedActiveMs: 5000,
      nowIso: '2026-12-26T09:05:00.000Z',
    }
  );
  assert.equal(earlyCompleted.status, 'completed');
  assert.equal(shouldCountSessionForAccuracy(earlyCompleted), true);
});

test('softRescheduleQueue uses dynamic horizon for 1200 due cards and backlog brake re-engages after 3 sessions', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');
  const due1200: UserWordProgress[] = Array.from({ length: 1200 }, (_, i) => ({
    ...createInitialProgress(i + 1),
    status: 'review',
    stability: 4,
    last_review_at: '2026-12-01T10:00:00.000Z',
    due_at: '2026-12-10T10:00:00.000Z',
  }));
  const res = softRescheduleQueue(due1200, new Map(), now, [5], 4, 12);
  assert.equal(res.todayIds.length, 12);
  assert.equal(res.updatedProgress.length, 1188);

  // Tomorrow's due count must stay comfortably below the 80-card re-trigger threshold
  const tomorrowMs = now.getTime() + 86400000;
  const dueTomorrow = res.updatedProgress.filter(
    (p) => p.due_at && new Date(p.due_at).getTime() <= tomorrowMs + 3600_000
  ).length;
  assert.ok(dueTomorrow < 80, `Expected < 80 cards due tomorrow, got ${dueTomorrow}`);

  // Legacy account soft-rescheduled 30 days ago without counter re-engages brake (maxNewWords === 0)
  const legacySince = resolveSessionsSinceSoftReschedule(
    { last_soft_reschedule_day: '2026-11-20' },
    '2026-12-26'
  );
  assert.equal(legacySince, 0);

  const brakePlan = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 45,
    absenceDays: 0,
    recentSessionAccuracies: [0.9, 0.9],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: legacySince,
  });
  assert.equal(brakePlan.maxNewWords, 0);

  // After 4 sessions (outside the 1..3 window) brake also re-engages when due > 40
  const postWindowPlan = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 45,
    absenceDays: 0,
    recentSessionAccuracies: [0.9, 0.9],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 4,
  });
  assert.equal(postWindowPlan.maxNewWords, 0);
});

test('isSessionResumable allows rolling 2h resume across the 4 AM boundary', () => {
  const pausedAt = new Date(2026, 11, 26, 3, 50, 0);
  const s = makeSession([makeItem(0, 'warmup_win', 1)], {
    status: 'paused_resumable',
    learning_day: '2026-12-25',
    paused_at: pausedAt.toISOString(),
    last_activity_at: pausedAt.toISOString(),
  });
  const after15m = new Date(2026, 11, 26, 4, 5, 0);
  const after140m = new Date(2026, 11, 26, 6, 10, 0);
  assert.equal(isSessionResumable(s, after15m, 4), true);
  assert.equal(isSessionResumable(s, after140m, 4), false);
});

test('buildSessionPlan rotates parked words with 3-day cooldown to prevent starvation', () => {
  const now = new Date('2026-12-26T12:00:00.000Z');
  const words = [makeWord(1, 'first', 'اول'), makeWord(2, 'second', 'دوم')];
  const progressMap = new Map<number, UserWordProgress>([
    [
      1,
      {
        ...createInitialProgress(1),
        status: 'parked',
        due_at: null,
        last_stubborn_shown_at: new Date(now.getTime() - 1000 * 60 * 60).toISOString(), // 1h ago (cooldown)
      },
    ],
    [
      2,
      {
        ...createInitialProgress(2),
        status: 'parked',
        due_at: null,
        last_stubborn_shown_at: new Date(now.getTime() - STUBBORN_COOLDOWN_MS - 1000).toISOString(),
      },
    ],
  ]);

  const session = buildSessionPlan({
    sessionId: 's_parked',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-26',
    energy: 'normal',
    quietMode: 'normal',
    plan: evaluateLoadGovernor({
      energy: 'normal',
      dueCount: 0,
      absenceDays: 0,
      recentSessionAccuracies: [],
      isConsolidationWeek: false,
      baseNewCapNormal: 0,
      sessionsSinceSoftReschedule: 0,
    }),
    words,
    progressMap,
    grammarPoints: [],
    now,
    showVulgar: false,
    isConsolidationWeek: true,
  });

  assert.equal(session.is_consolidation_week, true);
  const stubborn = session.items.find((it) => it.kind === 'stubborn_treatment');
  assert.equal(stubborn?.word_id, 2);
});

test('evaluateSpokenAttempt requires target word and rejects minimal pairs', () => {
  // 80% sentence overlap WITHOUT target word must FAIL
  assert.equal(
    evaluateSpokenAttempt(
      'I went to the yesterday',
      'market',
      'I went to the market yesterday.'
    ).matched,
    false
  );
  // Minimal pairs (sheep/sleep, price/prize, heart/heard) must FAIL
  assert.equal(evaluateSpokenAttempt('sleep', 'sheep', 'I saw a sheep.').matched, false);
  assert.equal(evaluateSpokenAttempt('prize', 'price', 'What is the price?').matched, false);
  assert.equal(evaluateSpokenAttempt('heard', 'heart', 'Follow your heart.').matched, false);
  // Exact accepted form must PASS
  assert.equal(
    evaluateSpokenAttempt('she said markets are open', 'market', 'The market is open.', ['markets'])
      .matched,
    true
  );
  // Long word with minor ASR typo still passes
  assert.equal(
    evaluateSpokenAttempt('enviroment', 'environment', 'Protect the environment.').matched,
    true
  );
});

test('resolveExerciseForMode converts speaking and listening non-destructively', () => {
  assert.equal(resolveExerciseForMode('speaking', 'quiet'), 'sentence_order');
  assert.equal(resolveExerciseForMode('speaking', 'silent'), 'sentence_order');
  assert.equal(resolveExerciseForMode('listening_discriminate', 'silent'), 'cloze');
  assert.equal(resolveExerciseForMode('listening_discriminate', 'normal'), 'listening_discriminate');
});

test('prepareFreshSession passes consolidation week directly and sync lock tracks Undo window', () => {
  const settings: UserSettings = {
    id: 'default',
    theme: 'light',
    accent: 'us',
    day_boundary_hour: 4,
    rest_days: [5],
    reminder_hour: 20,
    reminder_enabled: false,
    new_words_cap_normal: 5,
    show_vulgar: false,
    quiet_default_by_period: { morning: 'normal', afternoon: 'normal', evening: 'normal', night: 'quiet' },
    reduced_motion: false,
    goal_fa: '',
    interest_topic: 'daily_routine',
    preferred_time_fa: '',
    onboarding_done: true,
    current_season_id: 1,
    season_start_day: '2026-12-01',
    content_version: '4.0-compact',
    last_sync_at: null,
    last_active_learning_day: '2026-12-26',
    last_soft_reschedule_day: null,
    sessions_since_soft_reschedule: 0,
    return_days_count: 0,
    active_days: [],
  };

  const prepared = prepareFreshSession({
    sessionId: 'orch_1',
    courseId: 'en-fa',
    settings,
    energy: 'normal',
    quietMode: 'normal',
    loadPlan: evaluateLoadGovernor({
      energy: 'normal',
      dueCount: 0,
      absenceDays: 0,
      recentSessionAccuracies: [],
      isConsolidationWeek: true,
      baseNewCapNormal: 5,
      sessionsSinceSoftReschedule: 0,
    }),
    isConsolidationWeek: true,
    words: [makeWord(1, 'hello', 'سلام')],
    progressList: [],
    grammarPoints: [],
    now: new Date('2026-12-26T10:00:00.000Z'),
  });
  assert.equal(prepared.session.is_consolidation_week, true);

  clearUndoSyncLock();
  assert.equal(isUndoSyncLocked(), false);
  beginUndoSyncLock(5000);
  assert.equal(isUndoSyncLocked(), true);
  clearUndoSyncLock();
  assert.equal(isUndoSyncLocked(), false);
});
