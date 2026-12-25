import { SavedPhrase, UserWordProgress, WordRecord } from '../types';

export type LeitnerBox = 1 | 2 | 3 | 4 | 5;

export const LEITNER_BOXES: LeitnerBox[] = [1, 2, 3, 4, 5];

/**
 * Per-box capacity limits so daily load stays calm in Box 1 (30 cards/day)
 * while mastered words in Box 4 & Box 5 never block learning new words.
 * `null` means unlimited.
 */
export const LEITNER_BOX_LIMITS: Record<LeitnerBox, number | null> = {
  1: 30,
  2: 60,
  3: 100,
  4: 150,
  5: null,
};

export const MAX_LEITNER_CARDS = 30;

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
  5: 'هر ۳۰ روز',
};

export type LeitnerSourceFilter = 'all' | 'phrases' | 'words';

export interface LeitnerCardItem {
  key: string;
  kind: 'phrase' | 'word';
  term: string;
  translationFa: string;
  box: LeitnerBox;
  isDue: boolean;
  dueAt: string | null;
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
}

export function getPhraseLeitnerBox(phrase: SavedPhrase): LeitnerBox {
  const b = phrase.leitner_box;
  if (b === 1 || b === 2 || b === 3 || b === 4 || b === 5) return b;
  return 1;
}

export function isPhraseDue(phrase: SavedPhrase, now: Date): boolean {
  if (phrase.status !== 'active') return false;
  if (!phrase.due_at) return true;
  const dueMs = Date.parse(phrase.due_at);
  if (!Number.isFinite(dueMs)) return true;
  return dueMs <= now.getTime();
}

export function reviewPhraseLeitner(
  phrase: SavedPhrase,
  knew: boolean,
  now: Date
): SavedPhrase {
  const currentBox = getPhraseLeitnerBox(phrase);
  const nextBox: LeitnerBox = knew
    ? (Math.min(5, currentBox + 1) as LeitnerBox)
    : 1;
  const intervalDays = LEITNER_INTERVAL_DAYS[nextBox];
  const nextDue = new Date(now.getTime() + intervalDays * 86_400_000).toISOString();

  return {
    ...phrase,
    status: 'active',
    leitner_box: nextBox,
    due_at: nextDue,
    last_practiced_at: now.toISOString(),
    reps: (phrase.reps ?? 0) + (knew ? 1 : 0),
    lapses: (phrase.lapses ?? 0) + (knew ? 0 : 1),
    last_result: knew ? 'correct' : 'wrong',
  };
}

export function getProgressLeitnerBox(progress: UserWordProgress): LeitnerBox {
  if (progress.status === 'mastered_skip') return 5;
  if (progress.status === 'parked') return 1;
  const s = progress.stability;
  if (s >= 25) return 5;
  if (s >= 12) return 4;
  if (s >= 5) return 3;
  if (s >= 2) return 2;
  return 1;
}

export function isProgressDue(progress: UserWordProgress, now: Date): boolean {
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

function isTrackableWordProgress(progress: UserWordProgress): boolean {
  return (
    progress.status === 'learning' ||
    progress.status === 'review' ||
    progress.status === 'mastered_skip'
  );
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

  const cards: LeitnerCardItem[] = [];
  const wordsMap = new Map(words.map((w) => [w.id, w]));
  const includedWordIds = new Set<number>();

  if (source === 'all' || source === 'phrases') {
    for (const p of phrases) {
      if (p.status !== 'active') continue;
      const box = getPhraseLeitnerBox(p);
      const linkedWord = p.word_ids?.[0] ? wordsMap.get(p.word_ids[0]) : undefined;
      if (linkedWord) includedWordIds.add(linkedWord.id);
      cards.push({
        key: `phrase:${p.id}`,
        kind: 'phrase',
        term: p.phrase_en,
        translationFa: p.translation_fa,
        box,
        isDue: isPhraseDue(p, now),
        dueAt: p.due_at ?? null,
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
      cards.push({
        key: `word:${prog.word_id}`,
        kind: 'word',
        term: w.word,
        translationFa: w.translation_fa,
        box,
        isDue: isProgressDue(prog, now),
        dueAt: prog.status === 'mastered_skip' ? prog.next_mastered_check_at : prog.due_at,
        word: w,
        progress: prog,
      });
    }
  }

  // Sort: due first -> lower box first -> saved phrases slightly ahead within same tier -> older due date first
  cards.sort((a, b) => {
    if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
    if (a.box !== b.box) return a.box - b.box;
    if (a.kind !== b.kind) return a.kind === 'phrase' ? -1 : 1;
    const aMs = a.dueAt ? Date.parse(a.dueAt) : 0;
    const bMs = b.dueAt ? Date.parse(b.dueAt) : 0;
    return (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0);
  });

  // Never drop Box 4/5 mastered cards; each box tracks its own independent limit.
  return boxFilter === 'all'
    ? cards
    : cards.filter((c) => c.box === boxFilter);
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
  const activePhraseWordIds = new Set<number>();

  for (const p of phrases) {
    if (p.status === 'archived') {
      archivedPhrasesCount += 1;
      continue;
    }
    activePhrasesCount += 1;
    if (p.word_ids?.[0]) activePhraseWordIds.add(p.word_ids[0]);
    const box = getPhraseLeitnerBox(p);
    const bucket = boxesMap.get(box)!;
    bucket.total += 1;
    if (isPhraseDue(p, now)) bucket.due += 1;
  }

  for (const prog of progressList) {
    if (!isTrackableWordProgress(prog)) continue;
    if (activePhraseWordIds.has(prog.word_id)) continue;
    learningWordsCount += 1;
    const box = getProgressLeitnerBox(prog);
    const bucket = boxesMap.get(box)!;
    bucket.total += 1;
    if (isProgressDue(prog, now)) bucket.due += 1;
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
  };
}
