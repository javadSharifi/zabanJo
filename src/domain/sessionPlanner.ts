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
import { getLearningDay } from './dayBoundary';
import { LoadBudgetPlan } from './loadGovernor';

export const SESSION_RESUME_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours

export function isSessionResumable(session: SessionRecord | null | undefined, now: Date, boundaryHour = 4): boolean {
  if (!session) return false;
  if (session.status !== 'paused_resumable' && session.status !== 'active') return false;
  const currentDay = getLearningDay(now, boundaryHour);
  if (session.learning_day !== currentDay) return false;
  const reference = session.paused_at ? new Date(session.paused_at).getTime() : new Date(session.started_at).getTime();
  return now.getTime() - reference <= SESSION_RESUME_WINDOW_MS;
}

export function shouldContinueAddingNewWord(remainingSec: number): boolean {
  // Needs at least 90s remaining for intro + immediate short recall
  return remainingSec >= 90;
}

export function transformExerciseForQuietMode(
  kind: SessionExerciseKind,
  quietMode: QuietMode
): SessionExerciseKind {
  if (quietMode === 'normal') return kind;
  if (kind === 'shadowing') {
    return quietMode === 'silent' ? 'quiet_syllable_ipa' : 'sentence_order';
  }
  if (kind === 'listening_discriminate' && quietMode === 'silent') {
    return 'quiet_syllable_ipa';
  }
  return kind;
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
      kind,
      word_id: wordId,
      grammar_id: grammarId,
      skill,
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

  // 1. 3-second guaranteed easy win warmup (rotate across familiar words so it isn't always word #1)
  const knownFamiliarPool = eligibleWords
    .filter((w) => {
      const p = progressMap.get(w.id);
      return p && (p.status === 'review' || p.status === 'mastered_skip') && p.stability >= 3;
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
      return !p || p.status !== 'parked';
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

  // 3. Stubborn parked word treatment (max 1 per session)
  const parkedWord = eligibleWords.find((w) => {
    if (usedWordIds.has(w.id)) return false;
    return progressMap.get(w.id)?.status === 'parked';
  });
  if (parkedWord && energy !== 'tired') {
    usedWordIds.add(parkedWord.id);
    pushItem('stubborn_treatment', parkedWord.id, null, 'production', 'درمان کلمهٔ لجوج با ساخت جملهٔ شخصی');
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

  // 6. Grammar micro-point for current season (rotate across points in the season)
  if (energy !== 'tired') {
    const seasonGrammars = grammarPoints.filter((g) => g.season_id === seasonId);
    const grammarPool = seasonGrammars.length > 0 ? seasonGrammars : grammarPoints;
    const selectedGrammar =
      grammarPool.length > 0 ? grammarPool[seed % grammarPool.length] : undefined;
    if (selectedGrammar) {
      pushItem('grammar_drill', null, selectedGrammar.id, 'production', selectedGrammar.title_fa);
    }
  }

  // 7. Listening comprehension or quiet sentence/IPA check (avoid repeating warmup word when alternatives exist)
  const otherFamiliar = knownFamiliarPool.filter((w) => w.id !== warmupWord?.id);
  const listeningCandidate =
    dueWords[0] ??
    (otherFamiliar.length > 0 ? otherFamiliar[(seed + 1) % otherFamiliar.length] : undefined) ??
    addedNewWords[0] ??
    warmupWord;
  if (listeningCandidate && energy !== 'tired') {
    const listeningKind: SessionExerciseKind =
      quietMode === 'silent'
        ? 'quiet_syllable_ipa'
        : quietMode === 'quiet'
        ? 'sentence_order'
        : 'listening_discriminate';
    pushItem(
      listeningKind,
      listeningCandidate.id,
      null,
      quietMode === 'normal' ? 'listening' : 'production',
      quietMode === 'normal'
        ? 'گوش دادن و تشخیص معنی'
        : quietMode === 'quiet'
        ? 'چیدمان و ساختار جمله'
        : 'تشخیص آوانگاری (کاملاً ساکت)'
    );
  }

  // 8. Mission wrap-up
  pushItem('mission_wrap', null, null, 'production', 'جمع‌بندی و تولید کوتاه پایانی');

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
    elapsed_active_ms: 0,
    time_budget_sec: plan.timeBudgetSec,
    current_index: 0,
    is_return_session: plan.isReturnSession,
    is_consolidation_week: plan.isReturnSession ? false : false,
    correct_count: 0,
    answered_count: 0,
    produced_count: 0,
    new_words_learned: 0,
    capability_summary_fa: null,
    items,
  };
}
