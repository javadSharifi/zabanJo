export function normalizeSpokenText(input: string): string {
  return input
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function wordSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

export interface SpokenEvalResult {
  matched: boolean;
  wordFound: boolean;
  similarity: number;
}

/**
 * Evaluates a speech-recognition transcript against a target word + example sentence.
 * Requires the target word (or an accepted form) to be recognized so minimal pairs
 * and skipping the target word in an otherwise matching sentence do NOT pass.
 */
export function evaluateSpokenAttempt(
  transcript: string,
  targetWord: string,
  targetSentence: string,
  acceptedForms: string[] = []
): SpokenEvalResult {
  const spokenNorm = normalizeSpokenText(transcript);
  if (!spokenNorm) {
    return { matched: false, wordFound: false, similarity: 0 };
  }
  const spokenTokens = spokenNorm.split(' ').filter(Boolean);
  const targetCandidates = [targetWord, ...acceptedForms]
    .map(normalizeSpokenText)
    .filter(Boolean);

  let bestWordSim = 0;
  let wordFound = false;
  for (const cand of targetCandidates) {
    if (spokenNorm === cand || spokenTokens.includes(cand)) {
      wordFound = true;
      bestWordSim = 1;
      break;
    }
    for (const tok of spokenTokens) {
      const sim = wordSimilarity(tok, cand);
      if (sim > bestWordSim) bestWordSim = sim;
      // Only allow fuzzy edit matching for long words (>= 7 chars, >= 0.85 similarity)
      // to prevent minimal pairs like sheep/sleep or price/prize from passing.
      if (cand.length >= 7 && sim >= 0.85) {
        wordFound = true;
      }
    }
  }

  const sentenceTokens = normalizeSpokenText(targetSentence).split(' ').filter(Boolean);
  let overlapRatio = 0;
  if (sentenceTokens.length > 0) {
    const spokenSet = new Set(spokenTokens);
    const hits = sentenceTokens.filter((t) => spokenSet.has(t)).length;
    overlapRatio = hits / sentenceTokens.length;
  }

  const similarity = Number(Math.max(bestWordSim, overlapRatio).toFixed(2));
  const matched = wordFound;
  return { matched, wordFound, similarity };
}
