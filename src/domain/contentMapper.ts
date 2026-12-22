import {
  CourseRecord,
  MediaAssetRecord,
  RawWordsFileV3,
  UserWordProgress,
  WordExampleRecord,
  WordPronunciationRecord,
  WordRecord,
} from '../types';

export interface MappedContentBundle {
  course: CourseRecord;
  words: WordRecord[];
  examples: WordExampleRecord[];
  pronunciations: WordPronunciationRecord[];
  mediaAssets: MediaAssetRecord[];
  validationSummary: {
    schemaVersion: number;
    declaredCount: number;
    actualCount: number;
    estimatedLevelCount: number;
    missingAudioCount: number;
  };
}

export function parseRankOrder(rankRange: string, fallbackId: number): number {
  const match = rankRange.match(/(\d+)/);
  if (!match) return fallbackId;
  const start = parseInt(match[1], 10);
  return Number.isFinite(start) ? start + (fallbackId % 100) * 0.01 : fallbackId;
}

export function validateAndMapWordsFileV3(raw: unknown): MappedContentBundle {
  if (!raw || typeof raw !== 'object') {
    throw new Error('فایل JSON معتبر نیست.');
  }
  const data = raw as RawWordsFileV3;
  if (data.schema_version !== 3) {
    throw new Error(`نسخهٔ اسکیما باید ۳ باشد (دریافت‌شده: ${String(data.schema_version)}).`);
  }
  if (!Array.isArray(data.words) || data.words.length === 0) {
    throw new Error('فهرست کلمه‌ها خالی است.');
  }

  const seenIds = new Set<number>();
  const words: WordRecord[] = [];
  const examples: WordExampleRecord[] = [];
  const pronunciations: WordPronunciationRecord[] = [];
  const mediaAssets: MediaAssetRecord[] = [];

  let estimatedLevelCount = 0;
  let missingAudioCount = 0;

  const sourceLang = data.source_language || data.language_pair?.source || 'en';
  const targetLang = data.target_language || data.language_pair?.target || 'fa';
  const courseId = `${sourceLang}-${targetLang}`;

  for (const item of data.words) {
    if (typeof item.id !== 'number' || !Number.isInteger(item.id) || item.id <= 0) {
      throw new Error(`شناسهٔ کلمه نامعتبر است: ${String(item.id)}`);
    }
    if (seenIds.has(item.id)) {
      throw new Error(`شناسهٔ تکراری در فایل ورودی: ${item.id}`);
    }
    seenIds.add(item.id);

    if (!item.word || !item.translation_fa) {
      throw new Error(`کلمه یا ترجمهٔ فارسی در شناسهٔ ${item.id} ناقص است.`);
    }

    if (item.level?.confidence === 'estimated_rank') {
      estimatedLevelCount += 1;
    }

    words.push({
      id: item.id,
      course_id: courseId,
      word: item.word,
      rank_range: item.rank_range || '1-100',
      rank_order: parseRankOrder(item.rank_range || '1-100', item.id),
      part_of_speech: Array.isArray(item.part_of_speech) ? item.part_of_speech : [],
      translation_fa: item.translation_fa,
      explanation_fa: item.explanation_fa || '',
      is_vulgar: Boolean(item.is_vulgar),
      content_rating: item.content_rating || 'general',
      cefr: item.level?.cefr || 'A1',
      cefr_source: item.level?.source || '',
      cefr_confidence: item.level?.confidence || 'estimated_rank',
      frequency_band: item.level?.frequency_band || item.rank_range || '1-100',
      collocations: Array.isArray(item.collocations) ? item.collocations : [],
      forms: Array.isArray(item.forms) ? item.forms : [],
      tags: Array.isArray(item.tags) ? item.tags : [],
      mnemonic_fa: item.mnemonic_fa ?? null,
      confusables: Array.isArray(item.confusables) ? item.confusables : null,
      is_active: true,
    });

    const exList = Array.isArray(item.examples) ? item.examples : [];
    exList.forEach((ex, idx) => {
      examples.push({
        id: `${item.id}:${idx + 1}`,
        word_id: item.id,
        order: idx + 1,
        en: ex.en,
        fa: ex.fa,
      });
    });

    const p = item.pronunciation;
    const rawLocale = p?.audio_locale === 'uk' ? 'uk' : 'us';
    const hasAudio = Boolean(p?.audio_url);
    if (!hasAudio) missingAudioCount += 1;

    // Primary locale entry from JSON
    pronunciations.push({
      id: `${item.id}:${rawLocale}`,
      word_id: item.id,
      locale: rawLocale,
      ipa: p?.ipa ?? null,
      audio_url: p?.audio_url ?? null,
      local_path: null,
      source: p?.source ?? null,
      source_url: p?.source_url ?? null,
      status: p?.status || (hasAudio ? `api_${rawLocale}` : 'tts_only'),
      fallback_tts: Boolean(p?.fallback_tts ?? !hasAudio),
      fallback_reason: p?.fallback_reason ?? (hasAudio ? null : 'no_api_audio'),
      checked_at: p?.checked_at ?? null,
    });

    // Secondary locale explicitly marked missing so UI never pretends UK exists when only US exists
    const otherLocale = rawLocale === 'us' ? 'uk' : 'us';
    pronunciations.push({
      id: `${item.id}:${otherLocale}`,
      word_id: item.id,
      locale: otherLocale,
      ipa: p?.ipa ?? null,
      audio_url: null,
      local_path: null,
      source: null,
      source_url: null,
      status: 'missing',
      fallback_tts: true,
      fallback_reason: `missing_${otherLocale}_in_v3`,
      checked_at: p?.checked_at ?? null,
    });

    mediaAssets.push({
      word_id: item.id,
      url: item.image?.url ?? null,
      page_url: item.image?.page_url ?? null,
      alt: item.image?.alt ?? item.word,
      license: item.image?.license ?? null,
      credit: item.image?.credit ?? null,
      local_path: item.image?.local_path ?? null,
      cache_status: 'none',
      updated_at: data.enriched_at || new Date().toISOString().slice(0, 10),
    });
  }

  return {
    course: {
      id: courseId,
      source_language: sourceLang,
      target_language: targetLang,
      title_fa: 'انگلیسی روزمره برای فارسی‌زبانان',
      content_version: data.enriched_at || 'v3',
    },
    words,
    examples,
    pronunciations,
    mediaAssets,
    validationSummary: {
      schemaVersion: data.schema_version,
      declaredCount: data.word_count ?? words.length,
      actualCount: words.length,
      estimatedLevelCount,
      missingAudioCount,
    },
  };
}

export function computeStoryCoverage(
  storyWordIds: number[],
  progressMap: Map<number, UserWordProgress>
): number {
  if (storyWordIds.length === 0) return 100;
  let known = 0;
  for (const id of storyWordIds) {
    const p = progressMap.get(id);
    if (p && (p.status === 'review' || p.status === 'mastered_skip' || p.reps >= 1)) {
      known += 1;
    }
  }
  return Math.round((known / storyWordIds.length) * 100);
}
