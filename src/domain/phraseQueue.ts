import { SavedPhrase } from '../types';

export const MAX_ACTIVE_PHRASES = 30;
export const PHRASE_AUTO_ARCHIVE_DAYS = 30;

export function getActivePhrases(phrases: SavedPhrase[]): SavedPhrase[] {
  return phrases.filter((p) => p.status === 'active');
}

export function canAddActivePhrase(phrases: SavedPhrase[]): {
  allowed: boolean;
  activeCount: number;
  max: number;
} {
  const activeCount = getActivePhrases(phrases).length;
  return {
    allowed: activeCount < MAX_ACTIVE_PHRASES,
    activeCount,
    max: MAX_ACTIVE_PHRASES,
  };
}

export function autoArchiveStalePhrases(phrases: SavedPhrase[], now: Date): SavedPhrase[] {
  const thresholdMs = PHRASE_AUTO_ARCHIVE_DAYS * 86400000;
  return phrases.map((p) => {
    if (p.status !== 'active') return p;
    const referenceIso = p.last_practiced_at ?? p.created_at;
    const ageMs = now.getTime() - new Date(referenceIso).getTime();
    if (ageMs > thresholdMs) {
      return { ...p, status: 'archived' };
    }
    return p;
  });
}

export function createSavedPhrase(
  phraseEn: string,
  translationFa: string,
  sourceStoryId: string | null,
  wordIds: number[],
  now: Date,
  courseId = 'en-fa'
): SavedPhrase {
  return {
    id: `phr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    course_id: courseId,
    phrase_en: phraseEn.trim(),
    translation_fa: translationFa.trim(),
    source_story_id: sourceStoryId,
    word_ids: wordIds,
    status: 'active',
    created_at: now.toISOString(),
    last_practiced_at: null,
  };
}

export function selectControlledPhrasesForSession(
  phrases: SavedPhrase[],
  maxCount: number
): SavedPhrase[] {
  if (maxCount <= 0) return [];
  return getActivePhrases(phrases)
    .slice()
    .sort((a, b) => {
      const aTime = a.last_practiced_at ? new Date(a.last_practiced_at).getTime() : 0;
      const bTime = b.last_practiced_at ? new Date(b.last_practiced_at).getTime() : 0;
      return aTime - bTime;
    })
    .slice(0, maxCount);
}
