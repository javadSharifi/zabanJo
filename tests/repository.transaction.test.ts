import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../src/data/db';
import { commitCardStepAtomic } from '../src/data/repository';
import { createInitialProgress, markMasteredSkip } from '../src/domain/fsrs';
import {
  buildUndoTimestampIso,
  captureUndoSnapshot,
  dailySessionReducer,
} from '../src/features/session/sessionReducer';
import { ReviewEvent, SessionItemRecord, SessionRecord, UserWordProgress } from '../src/types';

function makeItem(idx: number, kind: SessionItemRecord['kind'], wordId: number): SessionItemRecord {
  return {
    id: `tx_item_${idx}`,
    session_id: 'tx_sess_1',
    order: idx,
    kind,
    base_kind: kind,
    word_id: wordId,
    grammar_id: null,
    skill: 'recognition',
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

function makeSession(items: SessionItemRecord[], index = 0): SessionRecord {
  return {
    id: 'tx_sess_1',
    course_id: 'en-fa',
    season_id: 1,
    learning_day: '2026-12-26',
    status: 'active',
    energy: 'normal',
    quiet_mode: 'normal',
    started_at: '2026-12-26T10:00:00.000Z',
    paused_at: null,
    ended_at: null,
    last_activity_at: '2026-12-26T10:00:00.000Z',
    elapsed_active_ms: 0,
    time_budget_sec: 900,
    current_index: index,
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
  };
}

async function resetTables() {
  await Promise.all([
    db.sessions.clear(),
    db.user_word_progress.clear(),
    db.review_events.clear(),
    db.sync_queue.clear(),
  ]);
}

test('commitCardStepAtomic updates all 4 IndexedDB stores atomically on success', async () => {
  await resetTables();

  const session = makeSession([makeItem(0, 'recognition', 10), makeItem(1, 'spelling', 10)], 1);
  const progress: UserWordProgress = {
    ...createInitialProgress(10),
    status: 'review',
    stability: 3.1,
    reps: 1,
    updated_at: '2026-12-26T10:01:00.000Z',
  };
  const reviewEvent: ReviewEvent = {
    id: 'ev_tx_ok_1',
    word_id: 10,
    course_id: 'en-fa',
    rating: 3,
    skill: 'recognition',
    is_correct: true,
    response_ms: 1200,
    event_type: 'review',
    learning_day: '2026-12-26',
    created_at: '2026-12-26T10:01:00.000Z',
    synced: false,
  };

  await commitCardStepAtomic({ session, progress, reviewEvent });

  const [savedSession, savedProgress, savedEvent, savedQueue] = await Promise.all([
    db.sessions.get('tx_sess_1'),
    db.user_word_progress.get(10),
    db.review_events.get('ev_tx_ok_1'),
    db.sync_queue.get('sq_ev_tx_ok_1'),
  ]);

  assert.equal(savedSession?.current_index, 1);
  assert.equal(savedProgress?.stability, 3.1);
  assert.equal(savedEvent?.id, 'ev_tx_ok_1');
  assert.equal(savedQueue?.record_id, 'ev_tx_ok_1');
});

test('commitCardStepAtomic rolls back session and progress if writing review_events fails', async () => {
  await resetTables();

  const initialSession = makeSession([makeItem(0, 'recognition', 20), makeItem(1, 'spelling', 20)], 0);
  const initialProgress: UserWordProgress = {
    ...createInitialProgress(20),
    status: 'learning',
    stability: 1.0,
    reps: 1,
    updated_at: '2026-12-26T10:00:00.000Z',
  };
  await db.sessions.put(initialSession);
  await db.user_word_progress.put(initialProgress);

  const nextSession: SessionRecord = { ...initialSession, current_index: 1, answered_count: 1 };
  const nextProgress: UserWordProgress = {
    ...initialProgress,
    status: 'review',
    stability: 5.0,
    updated_at: '2026-12-26T10:02:00.000Z',
  };
  const badEvent: ReviewEvent = {
    id: 'ev_tx_fail_1',
    word_id: 20,
    course_id: 'en-fa',
    rating: 3,
    skill: 'recognition',
    is_correct: true,
    response_ms: 800,
    event_type: 'review',
    learning_day: '2026-12-26',
    created_at: '2026-12-26T10:02:00.000Z',
    synced: false,
  };

  // Inject a failure inside the review_events put to verify full transaction rollback
  const origPut = db.review_events.put.bind(db.review_events);
  db.review_events.put = (async () => {
    throw new Error('Injected IndexedDB failure on review_events');
  }) as unknown as typeof db.review_events.put;

  try {
    await assert.rejects(
      () => commitCardStepAtomic({ session: nextSession, progress: nextProgress, reviewEvent: badEvent }),
      /Injected IndexedDB failure/
    );
  } finally {
    db.review_events.put = origPut;
  }

  const [afterSession, afterProgress, afterEvent, afterQueue] = await Promise.all([
    db.sessions.get('tx_sess_1'),
    db.user_word_progress.get(20),
    db.review_events.get('ev_tx_fail_1'),
    db.sync_queue.get('sq_ev_tx_fail_1'),
  ]);

  assert.equal(afterSession?.current_index, 0);
  assert.equal(afterProgress?.stability, 1.0);
  assert.equal(afterEvent, undefined);
  assert.equal(afterQueue, undefined);
});

test('mastered_skip -> Undo writes strictly newer updated_at, removes review_event, and restores pruned items', async () => {
  await resetTables();

  const startItems = [
    makeItem(0, 'new_word_intro', 30),
    makeItem(1, 'spelling', 30),
    makeItem(2, 'recognition', 31),
  ];
  const initialSession = makeSession(startItems, 0);
  const initialProgress: UserWordProgress = {
    ...createInitialProgress(30),
    updated_at: '2026-12-26T10:00:00.000Z',
  };
  await db.sessions.put(initialSession);
  await db.user_word_progress.put(initialProgress);

  // Simulate another device having a clock slightly ahead (+60s)
  const mutatedAt = new Date(Date.now() + 60_000);
  const skipped = markMasteredSkip(initialProgress, mutatedAt, [], 4);
  const evId = 'ev_skip_undo_30';
  const snap = captureUndoSnapshot(initialSession, 30, skipped.updated_at, evId);

  const afterSkipSession = dailySessionReducer(initialSession, {
    type: 'REMOVE_WORD_AND_ADVANCE',
    kind: 'skipped_mastered',
    remainingSec: 600,
    elapsedActiveMs: 10000,
    leitnerDueCount: 0,
    nowIso: mutatedAt.toISOString(),
    toFaDigits: String,
  });

  await commitCardStepAtomic({
    session: afterSkipSession,
    progress: skipped,
    reviewEvent: {
      id: evId,
      word_id: 30,
      course_id: 'en-fa',
      rating: 4,
      skill: 'recognition',
      is_correct: true,
      response_ms: 900,
      event_type: 'mastered_skip',
      learning_day: '2026-12-26',
      created_at: mutatedAt.toISOString(),
      synced: false,
    },
  });

  // Confirm pruning happened and event was persisted
  const midSession = await db.sessions.get('tx_sess_1');
  assert.equal(midSession?.items.some((it, i) => i > 0 && it.word_id === 30), false);
  assert.ok(await db.review_events.get(evId));
  assert.ok(await db.sync_queue.get(`sq_${evId}`));

  // Execute Undo
  const undoIso = buildUndoTimestampIso(snap.mutatedAtIso);
  const restoredSession = dailySessionReducer(afterSkipSession, {
    type: 'RESTORE_SNAPSHOT',
    snapshot: snap,
    nowIso: undoIso,
  });
  await commitCardStepAtomic({
    session: restoredSession,
    progress: { ...initialProgress, updated_at: undoIso },
    deleteReviewEventId: snap.createdReviewEventId ?? null,
  });

  const [finalSession, finalProgress, finalEvent, finalQueue] = await Promise.all([
    db.sessions.get('tx_sess_1'),
    db.user_word_progress.get(30),
    db.review_events.get(evId),
    db.sync_queue.get(`sq_${evId}`),
  ]);

  assert.ok(
    Date.parse(finalProgress!.updated_at) > Date.parse(skipped.updated_at),
    `Expected undo updated_at (${finalProgress!.updated_at}) > mutatedAt (${skipped.updated_at})`
  );
  assert.equal(finalProgress?.status, 'new');
  assert.equal(finalEvent, undefined);
  assert.equal(finalQueue, undefined);
  assert.equal(finalSession?.current_index, 0);
  assert.equal(finalSession?.items.length, 3);
  assert.equal(finalSession?.items[1].word_id, 30);
});
