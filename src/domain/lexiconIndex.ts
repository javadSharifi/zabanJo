import { WordRecord } from '../types';

export interface IndexedWordEntry {
  word: WordRecord;
  normEn: string;
  normFa: string;
  normForms: string[];
  normCefr: string;
}

export interface LexiconSearchIndex {
  entries: IndexedWordEntry[];
  /** O(1) lookup by lowercase English word or inflected form */
  termToId: Map<string, number>;
  /** Set of all known English words + inflected forms for instant story highlighting */
  knownTerms: Set<string>;
}

/**
 * Normalizes Persian/Arabic characters, ZWNJ, and diacritics for accurate, fast search.
 */
export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/\u200c/g, ' ') // ZWNJ -> space
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s+/g, ' ');
}

/**
 * Builds an in-memory search & O(1) lookup index from words.
 * Building this for 7,000 words takes only a few milliseconds.
 */
export function buildLexiconSearchIndex(words: WordRecord[]): LexiconSearchIndex {
  const entries: IndexedWordEntry[] = [];
  const termToId = new Map<string, number>();
  const knownTerms = new Set<string>();

  for (const w of words) {
    const normEn = normalizeSearchText(w.word);
    const normFa = normalizeSearchText(w.translation_fa);
    const normForms = (w.forms || []).map((f) => normalizeSearchText(f)).filter(Boolean);
    const normCefr = w.cefr.toLowerCase();

    entries.push({ word: w, normEn, normFa, normForms, normCefr });

    if (normEn) {
      if (!termToId.has(normEn)) termToId.set(normEn, w.id);
      knownTerms.add(normEn);
    }
    for (const f of normForms) {
      if (!termToId.has(f)) termToId.set(f, w.id);
      knownTerms.add(f);
    }
  }

  return { entries, termToId, knownTerms };
}

/**
 * O(1) word lookup for story word taps and tooltips.
 */
export function lookupWordIdByTerm(index: LexiconSearchIndex, term: string): number | null {
  const norm = normalizeSearchText(
    term.replace(/’/g, "'").replace(/[^\p{L}\p{M}0-9'-]/gu, '')
  );
  if (!norm) return null;
  const direct = index.termToId.get(norm);
  if (direct !== undefined) return direct;

  // Lightweight stem fallback for simple plurals / -ed / -ing
  const suffixes = ['ies', 'es', 's', 'ed', 'ing'];
  for (const suf of suffixes) {
    if (norm.length > suf.length + 2 && norm.endsWith(suf)) {
      const base = suf === 'ies' ? `${norm.slice(0, -3)}y` : norm.slice(0, -suf.length);
      const hit = index.termToId.get(base);
      if (hit !== undefined) return hit;
    }
  }
  return null;
}

/**
 * Fast ranked search across English word, forms, Persian meaning, and CEFR tag.
 * Returns exact and prefix matches before substring matches.
 */
export function searchLexicon(
  index: LexiconSearchIndex,
  rawQuery: string,
  options: {
    showVulgar: boolean;
    predicate?: (word: WordRecord) => boolean;
    limit?: number;
  }
): WordRecord[] {
  const q = normalizeSearchText(rawQuery);
  const limit = options.limit ?? Infinity;

  if (!q) {
    const out: WordRecord[] = [];
    for (const entry of index.entries) {
      const w = entry.word;
      if (!w.is_active) continue;
      if (!options.showVulgar && w.is_vulgar) continue;
      if (options.predicate && !options.predicate(w)) continue;
      out.push(w);
      if (out.length >= limit) break;
    }
    return out;
  }

  const exact: WordRecord[] = [];
  const prefix: WordRecord[] = [];
  const contains: WordRecord[] = [];

  for (const entry of index.entries) {
    const w = entry.word;
    if (!w.is_active) continue;
    if (!options.showVulgar && w.is_vulgar) continue;
    if (options.predicate && !options.predicate(w)) continue;

    if (entry.normEn === q || entry.normFa === q || entry.normCefr === q || entry.normForms.includes(q)) {
      exact.push(w);
    } else if (
      entry.normEn.startsWith(q) ||
      entry.normFa.startsWith(q) ||
      entry.normForms.some((f) => f.startsWith(q))
    ) {
      prefix.push(w);
    } else if (
      entry.normEn.includes(q) ||
      entry.normFa.includes(q) ||
      entry.normForms.some((f) => f.includes(q))
    ) {
      contains.push(w);
    }
  }

  return [...exact, ...prefix, ...contains].slice(0, limit);
}
