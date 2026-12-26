import {
  EnergyMode,
  GrammarPointRecord,
  QuietMode,
  SessionExerciseKind,
  SessionItemRecord,
  SessionRecord,
  SkillType,
  UserWordProgress,
  WordRecord,
} from '../types';
import { LoadBudgetPlan } from './loadGovernor';

export const SESSION_RESUME_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours
export const STUBBORN_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

export function isSessionResumable(
  session: SessionRecord | null | undefined,
  now: Date,
  _boundaryHour = 4
): boolean {
  if (!session) return false;
  if (session.status !== 'paused_resumable' && session.status !== 'active') return false;
  // Pure rolling 2-hour window so pausing at 03:50 AM and returning at 04:05 AM still resumes
  const referenceIso = session.last_activity_at ?? session.paused_at ?? session.started_at;
  const reference = new Date(referenceIso).getTime();
  if (!Number.isFinite(reference)) return false;
  return now.getTime() - reference <= SESSION_RESUME_WINDOW_MS;
}

export function shouldContinueAddingNewWord(remainingSec: number): boolean {
  // Needs at least 90s remaining for intro + immediate short recall
  return remainingSec >= 90;
}

/**
 * Pure non-destructive mapping from a card's immutable base_kind to the active audio mode.
 * Returning to 'normal' always restores the original exercise kind.
 */
export function resolveExerciseForMode(
  baseKind: SessionExerciseKind,
  quietMode: QuietMode
): SessionExerciseKind {
  if (quietMode === 'normal') return baseKind;
  if (baseKind === 'speaking') return 'sentence_order';
  if (baseKind === 'shadowing') {
    return quietMode === 'silent' ? 'quiet_syllable_ipa' : 'sentence_order';
  }
  if (baseKind === 'listening_discriminate' && quietMode === 'silent') {
    return 'cloze';
  }
  return baseKind;
}

export function resolveSkillForMode(
  baseSkill: SkillType,
  effectiveKind: SessionExerciseKind,
  quietMode: QuietMode
): SkillType {
  if (
    (quietMode === 'silent' || effectiveKind === 'cloze') &&
    baseSkill === 'listening'
  ) {
    return 'recognition';
  }
  return baseSkill;
}

export function transformExerciseForQuietMode(
  kind: SessionExerciseKind,
  quietMode: QuietMode
): SessionExerciseKind {
  return resolveExerciseForMode(kind, quietMode);
}

/**
 * Removes all remaining queued cards strictly after `fromIndex` belonging to `wordId`.
 * Shared across mastered_skip, manual defer, and park actions.
 */
export function pruneRemainingItemsForWord(
  items: SessionItemRecord[],
  fromIndex: number,
  wordId: number | null | undefined
): SessionItemRecord[] {
  if (!wordId) return items;
  return items.filter((it, idx) => idx <= fromIndex || it.word_id !== wordId);
}

/**
 * Removes all remaining unintroduced `new_word_intro` cards starting at `fromIndex`
 * AND any dependent `spelling`/`speaking` cards for those exact unintroduced word IDs,
 * while preserving consolidation exercises for words already introduced earlier.
 */
export function skipUnintroducedNewWords(
  items: SessionItemRecord[],
  fromIndex: number
): SessionItemRecord[] {
  const skippedWordIds = new Set<number>();
  for (let i = fromIndex; i < items.length; i++) {
    const it = items[i];
    if (it.kind === 'new_word_intro' && it.word_id !== null) {
      skippedWordIds.add(it.word_id);
    }
  }
  if (skippedWordIds.size === 0) return items;
  return [
    ...items.slice(0, fromIndex),
    ...items.slice(fromIndex).filter((it) => it.word_id === null || !skippedWordIds.has(it.word_id)),
  ];
}

export function chooseExerciseKindForReview(
  progress: UserWordProgress,
  quietMode: QuietMode,
  easyOnly: boolean,
  index: number
): { kind: SessionExerciseKind; skill: SkillType } {
  if (easyOnly) {
    return { kind: 'recognition', skill: 'recognition' };
  }

  const weak = progress.weakest_skill;
  if (weak === 'listening') {
    const rawKind: SessionExerciseKind = index % 2 === 0 ? 'listening_discriminate' : 'sentence_order';
    const transformed = transformExerciseForQuietMode(rawKind, quietMode);
    return {
      kind: transformed,
      skill: quietMode === 'silent' ? 'recognition' : 'listening',
    };
  }

  if (weak === 'production') {
    const kind: SessionExerciseKind = index % 2 === 0 ? 'cloze' : 'sentence_order';
    return { kind, skill: 'production' };
  }

  // recognition or mixed
  return { kind: index % 3 === 0 ? 'cloze' : 'recognition', skill: 'recognition' };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

export function buildSessionPlan(params: {
  sessionId: string;
  courseId: string;
  seasonId: number;
  learningDay: string;
  energy: EnergyMode;
  quietMode: QuietMode;
  plan: LoadBudgetPlan;
  words: WordRecord[];
  progressMap: Map<number, UserWordProgress>;
  grammarPoints: GrammarPointRecord[];
  now: Date;
  showVulgar: boolean;
  isConsolidationWeek?: boolean;
  rotationSeed?: number;
}): SessionRecord {
  const {
    sessionId,
    courseId,
    seasonId,
    learningDay,
    energy,
    quietMode,
    plan,
    words,
    progressMap,
    grammarPoints,
    now,
    showVulgar,
  } = params;

  const seed = params.rotationSeed ?? hashSeed(`${sessionId}:${learningDay}`);
  const eligibleWords = words.filter((w) => w.is_active && (showVulgar || !w.is_vulgar));
  const items: SessionItemRecord[] = [];
  const usedWordIds = new Set<number>();

  const pushItem = (
    kind: SessionExerciseKind,
    wordId: number | null,
    grammarId: string | null,
    skill: SkillType,
    promptFa: string
  ) => {
    items.push({
      id: `${sessionId}_item_${items.length + 1}`,
      session_id: sessionId,
      order: items.length,
      kind: resolveExerciseForMode(kind, quietMode),
      base_kind: kind,
      word_id: wordId,
      grammar_id: grammarId,
      skill: resolveSkillForMode(skill, resolveExerciseForMode(kind, quietMode), quietMode),
      prompt_fa: promptFa,
      completed: false,
      is_correct: null,
      rating: null,
      skipped_mastered: false,
      deferred_days: null,
      parked_stubborn: false,
      answered_at: null,
    });
  };

  // 1. 3-second guaranteed easy win warmup (rotate across familiar review words; never bring mastered_skip)
  const knownFamiliarPool = eligibleWords
    .filter((w) => {
      const p = progressMap.get(w.id);
      return p && p.status === 'review' && p.stability >= 3;
    })
    .sort((a, b) => {
      const pa = progressMap.get(a.id);
      const pb = progressMap.get(b.id);
      const la = pa?.last_review_at ? new Date(pa.last_review_at).getTime() : 0;
      const lb = pb?.last_review_at ? new Date(pb.last_review_at).getTime() : 0;
      if (la !== lb) return la - lb;
      return (pb?.stability ?? 0) - (pa?.stability ?? 0);
    })
    .slice(0, 12);

  const fallbackWarmupPool = eligibleWords
    .filter((w) => {
      const p = progressMap.get(w.id);
      return !p || (p.status !== 'parked' && p.status !== 'mastered_skip');
    })
    .slice(0, 20);

  const warmupWord =
    knownFamiliarPool.length > 0
      ? knownFamiliarPool[seed % knownFamiliarPool.length]
      : fallbackWarmupPool.length > 0
      ? fallbackWarmupPool[seed % fallbackWarmupPool.length]
      : undefined;

  if (warmupWord) {
    usedWordIds.add(warmupWord.id);
    pushItem('warmup_win', warmupWord.id, null, 'recognition', 'گرم‌کردن سریع با یک برد آسان');
  }

  // 2. Due reviews (priority ordered)
  const nowMs = now.getTime();
  const dueWords = eligibleWords
    .filter((w) => {
      if (usedWordIds.has(w.id)) return false;
      const p = progressMap.get(w.id);
      if (!p || p.status === 'new' || p.status === 'parked' || p.status === 'mastered_skip') return false;
      if (!p.due_at) return false;
      if (plan.easyReviewsOnly && p.lapses > 1) return false;
      return new Date(p.due_at).getTime() <= nowMs;
    })
    .sort((a, b) => {
      const pa = progressMap.get(a.id)!;
      const pb = progressMap.get(b.id)!;
      return new Date(pa.due_at!).getTime() - new Date(pb.due_at!).getTime();
    })
    .slice(0, plan.maxReviews);

  dueWords.forEach((w, idx) => {
    usedWordIds.add(w.id);
    const p = progressMap.get(w.id)!;
    const chosen = chooseExerciseKindForReview(p, quietMode, plan.easyReviewsOnly, idx);
    pushItem(chosen.kind, w.id, null, chosen.skill, 'مرور فعال کلمه');
  });

  // 3. Stubborn parked word treatment (max 1 per session, oldest first with 3-day cooldown to prevent starvation)
  const parkedCandidates = eligibleWords
    .filter((w) => {
      if (usedWordIds.has(w.id)) return false;
      const p = progressMap.get(w.id);
      if (!p || p.status !== 'parked') return false;
      if (!p.last_stubborn_shown_at) return true;
      const lastShownMs = Date.parse(p.last_stubborn_shown_at);
      return !Number.isFinite(lastShownMs) || nowMs - lastShownMs >= STUBBORN_COOLDOWN_MS;
    })
    .sort((a, b) => {
      const pa = progressMap.get(a.id);
      const pb = progressMap.get(b.id);
      const ta = Date.parse(pa?.last_stubborn_shown_at ?? pa?.parked_at ?? '') || 0;
      const tb = Date.parse(pb?.last_stubborn_shown_at ?? pb?.parked_at ?? '') || 0;
      return ta - tb;
    });
  const parkedWord = parkedCandidates[0];
  if (parkedWord && energy !== 'tired') {
    usedWordIds.add(parkedWord.id);
    pushItem('stubborn_treatment', parkedWord.id, null, 'production', 'تمرین کلمهٔ سخت با ساخت جملهٔ شخصی');
  }

  // 4. 30-day mastered_skip check (max 1 per session)
  const masteredCheckWord = eligibleWords.find((w) => {
    if (usedWordIds.has(w.id)) return false;
    const p = progressMap.get(w.id);
    return (
      p &&
      p.status === 'mastered_skip' &&
      p.next_mastered_check_at &&
      new Date(p.next_mastered_check_at).getTime() <= nowMs
    );
  });
  if (masteredCheckWord) {
    usedWordIds.add(masteredCheckWord.id);
    pushItem('mastered_check', masteredCheckWord.id, null, 'production', 'چک کوتاه ۳۰ روزه');
  }

  // 5. New words (up to plan.maxNewWords, ordered by frequency rank)
  const addedNewWords: WordRecord[] = [];
  if (plan.maxNewWords > 0) {
    const newWords = eligibleWords
      .filter((w) => {
        if (usedWordIds.has(w.id)) return false;
        const p = progressMap.get(w.id);
        return !p || p.status === 'new';
      })
      .sort((a, b) => a.rank_order - b.rank_order)
      .slice(0, plan.maxNewWords);

    newWords.forEach((w) => {
      usedWordIds.add(w.id);
      addedNewWords.push(w);
      pushItem('new_word_intro', w.id, null, 'recognition', 'معرفی کلمهٔ تازه در جمله');
    });
  }

  // 5b. Extra reinforcement review when energetic mode has no due words
  if (energy === 'energetic' && dueWords.length === 0) {
    const reinforcementPool = eligibleWords
      .filter((w) => {
        if (usedWordIds.has(w.id)) return false;
        const p = progressMap.get(w.id);
        return Boolean(p && (p.status === 'review' || p.status === 'learning'));
      })
      .sort((a, b) => {
        const pa = progressMap.get(a.id);
        const pb = progressMap.get(b.id);
        const la = pa?.last_review_at ? new Date(pa.last_review_at).getTime() : 0;
        const lb = pb?.last_review_at ? new Date(pb.last_review_at).getTime() : 0;
        return la - lb;
      })
      .slice(0, 6);

    reinforcementPool.forEach((w, idx) => {
      usedWordIds.add(w.id);
      const kind: SessionExerciseKind = idx % 2 === 0 ? 'recognition' : 'cloze';
      pushItem(kind, w.id, null, kind === 'cloze' ? 'production' : 'recognition', 'مرور تثبیتی اضافه');
    });
  }

  // 6. Active recall consolidation (cloze / sentence_order) for normal & energetic sessions
  if (energy !== 'tired') {
    const consolidationPool = addedNewWords.length > 0 ? addedNewWords : dueWords;
    const maxConsolidation = energy === 'energetic' ? 7 : 3;
    consolidationPool.slice(0, maxConsolidation).forEach((w, idx) => {
      const kind: SessionExerciseKind = idx % 2 === 0 ? 'cloze' : 'sentence_order';
      pushItem(kind, w.id, null, 'production', 'تمرین تثبیت فعال');
    });
  }

  // 7. Spelling practice for words learned/reviewed in this session (meaning -> type word)
  if (energy !== 'tired') {
    const spellingPool = addedNewWords.length > 0 ? addedNewWords : dueWords;
    const maxSpelling = energy === 'energetic' ? 6 : 3;
    spellingPool.slice(0, maxSpelling).forEach((w) => {
      pushItem('spelling', w.id, null, 'production', 'تمرین املای کلمه');
    });
  }

  // 8. Live microphone speaking practice (skipped in silent mode or tired energy)
  if (energy !== 'tired' && quietMode !== 'silent') {
    const speakingPool = addedNewWords.length > 0 ? addedNewWords : dueWords;
    const maxSpeaking = energy === 'energetic' ? 4 : 2;
    speakingPool.slice(0, maxSpeaking).forEach((w) => {
      pushItem('speaking', w.id, null, 'production', 'تلفظ و خواندن با میکروفون');
    });
  }

  // Repetitive static grammar_drill, trailing sentence_order/listening_discriminate,
  // and static mission_wrap questions removed so sessions focus on real words and due reviews.

  return {
    id: sessionId,
    course_id: courseId,
    season_id: seasonId,
    learning_day: learningDay,
    status: 'active',
    energy,
    quiet_mode: quietMode,
    started_at: now.toISOString(),
    paused_at: null,
    ended_at: null,
    last_activity_at: now.toISOString(),
    elapsed_active_ms: 0,
    time_budget_sec: plan.timeBudgetSec,
    current_index: 0,
    is_return_session: plan.isReturnSession,
    is_consolidation_week: Boolean(params.isConsolidationWeek),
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
