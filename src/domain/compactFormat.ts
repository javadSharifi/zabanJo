import {
  CourseRecord,
  MediaAssetRecord,
  RawWordsFileV3,
  WordExampleRecord,
  WordPronunciationRecord,
  WordRecord,
} from '../types';
import { getCourseProfile } from './courses';

export const COMPACT_SCHEMA_VERSION = 4;

export const WORD_FLAG = {
  VULGAR: 1,
  EXACT_CEFR: 2,
  HAS_UK_AUDIO: 4,
  HAS_US_AUDIO: 8,
  HAS_IMAGE: 16,
} as const;

export type CefrCode = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

/**
 * Tuple layout for each entry inside words-index.json `items`:
 * [id, word, translation_fa, ipa, cefrIdx, posIdxs, flags, rankIdx, forms?]
 */
export type CompactWordIndexTuple = [
  id: number,
  word: string,
  translationFa: string,
  ipa: string,
  cefrIdx: number,
  posIdxs: number[],
  flags: number,
  rankIdx: number,
  forms?: string[],
];

export interface CompactWordsIndexFile {
  v: 4;
  kind: 'index';
  lang: string;
  ver: string;
  count: number;
  cefr: CefrCode[];
  pos: string[];
  ranks: string[];
  packs: Record<string, string>;
  items: CompactWordIndexTuple[];
}

export interface CompactWordDetail {
  e?: string; // explanation_fa
  x?: [en: string, fa: string][]; // examples
  c?: string[]; // collocations
  t?: number[]; // tag indices into pack.tags
  m?: string; // mnemonic_fa
  cf?: number[]; // confusable word ids
  a?: string; // default audio URL (US when HAS_US_AUDIO flag is set, otherwise unspecified)
  ak?: string; // UK-only audio URL (never falls back to `a`)
  i?: string; // image.url (only if non-null)
  ia?: string; // image.alt (only if non-null)
}

export interface CompactWordPackFile {
  v: 4;
  kind: 'pack';
  lang: string;
  ver: string;
  cefr: CefrCode;
  tags: string[];
  d: Record<string, CompactWordDetail>;
}

export interface CompactBundleOutput {
  index: CompactWordsIndexFile;
  packs: Record<string, CompactWordPackFile>;
}

export interface DecodedCompactBundle {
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

function parseRankOrder(rankRange: string, fallbackId: number): number {
  const match = rankRange.match(/(\d+)/);
  if (!match) return fallbackId;
  const start = parseInt(match[1], 10);
  return Number.isFinite(start) ? start + (fallbackId % 100) * 0.01 : fallbackId;
}

export function isCompactIndexFile(raw: unknown): raw is CompactWordsIndexFile {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return obj.v === COMPACT_SCHEMA_VERSION && obj.kind === 'index' && Array.isArray(obj.items);
}

export function isCompactPackFile(raw: unknown): raw is CompactWordPackFile {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    obj.v === COMPACT_SCHEMA_VERSION &&
    obj.kind === 'pack' &&
    typeof obj.d === 'object' &&
    obj.d !== null
  );
}

/**
 * Encodes an enriched v3 JSON file into the minimal two-layer v4 format:
 * 1) words-index.json (tiny tuple-based search/lookup index)
 * 2) packs/<cefr>.json (stripped detail packs grouped by CEFR level)
 */
export function encodeEnrichedV3ToCompact(raw: RawWordsFileV3): CompactBundleOutput {
  if (!raw || raw.schema_version !== 3 || !Array.isArray(raw.words) || raw.words.length === 0) {
    throw new Error('فایل ورودی v3 نامعتبر یا خالی است.');
  }

  const sourceLang = raw.source_language || raw.language_pair?.source || 'en';
  const targetLang = raw.target_language || raw.language_pair?.target || 'fa';
  const lang = `${sourceLang}-${targetLang}`;
  const ver = raw.enriched_at || 'v4';

  const cefrList: CefrCode[] = [];
  const cefrMap = new Map<CefrCode, number>();
  const posList: string[] = [];
  const posMap = new Map<string, number>();
  const rankList: string[] = [];
  const rankMap = new Map<string, number>();

  const packBuckets = new Map<CefrCode, { tags: string[]; tagMap: Map<string, number>; d: Record<string, CompactWordDetail> }>();

  const getIndex = <T extends string>(val: T, list: T[], map: Map<T, number>): number => {
    const existing = map.get(val);
    if (existing !== undefined) return existing;
    const idx = list.length;
    list.push(val);
    map.set(val, idx);
    return idx;
  };

  const items: CompactWordIndexTuple[] = [];
  const seenIds = new Set<number>();

  for (const w of raw.words) {
    if (seenIds.has(w.id)) {
      throw new Error(`شناسهٔ تکراری در فایل ورودی: ${w.id}`);
    }
    seenIds.add(w.id);

    const cefr: CefrCode = w.level?.cefr || 'A1';
    const cefrIdx = getIndex(cefr, cefrList, cefrMap);

    const posIdxs = (Array.isArray(w.part_of_speech) ? w.part_of_speech : []).map((p) =>
      getIndex(p, posList, posMap)
    );

    const rankRange = w.rank_range || w.level?.frequency_band || '1-100';
    const rankIdx = getIndex(rankRange, rankList, rankMap);

    const p = w.pronunciation;
    const rawLocale = p?.audio_locale?.toLowerCase() ?? null;
    const isUk = rawLocale === 'uk' || rawLocale === 'en-gb';
    const isUs = rawLocale === 'us' || rawLocale === 'en-us';
    const hasAudio = Boolean(p?.audio_url);
    const hasImage = Boolean(w.image?.url);

    let flags = 0;
    if (w.is_vulgar) flags |= WORD_FLAG.VULGAR;
    if (w.level?.confidence === 'exact_word') flags |= WORD_FLAG.EXACT_CEFR;
    if (hasAudio && isUk) flags |= WORD_FLAG.HAS_UK_AUDIO;
    if (hasAudio && isUs) flags |= WORD_FLAG.HAS_US_AUDIO;
    if (hasImage) flags |= WORD_FLAG.HAS_IMAGE;

    const forms = Array.isArray(w.forms) ? w.forms.filter(Boolean) : [];
    const tuple: CompactWordIndexTuple =
      forms.length > 0
        ? [w.id, w.word, w.translation_fa, p?.ipa ?? '', cefrIdx, posIdxs, flags, rankIdx, forms]
        : [w.id, w.word, w.translation_fa, p?.ipa ?? '', cefrIdx, posIdxs, flags, rankIdx];
    items.push(tuple);

    // Detail pack entry (omit null/empty/default values)
    let bucket = packBuckets.get(cefr);
    if (!bucket) {
      bucket = { tags: [], tagMap: new Map<string, number>(), d: {} };
      packBuckets.set(cefr, bucket);
    }

    const detail: CompactWordDetail = {};
    if (w.explanation_fa && w.explanation_fa.trim()) {
      detail.e = w.explanation_fa.trim();
    }
    if (Array.isArray(w.examples) && w.examples.length > 0) {
      detail.x = w.examples.map((ex) => [ex.en, ex.fa]);
    }
    if (Array.isArray(w.collocations) && w.collocations.length > 0) {
      detail.c = w.collocations.filter(Boolean);
    }
    if (Array.isArray(w.tags) && w.tags.length > 0) {
      detail.t = w.tags.filter(Boolean).map((tag) => getIndex(tag, bucket!.tags, bucket!.tagMap));
    }
    if (w.mnemonic_fa && w.mnemonic_fa.trim()) {
      detail.m = w.mnemonic_fa.trim();
    }
    if (Array.isArray(w.confusables) && w.confusables.length > 0) {
      detail.cf = w.confusables;
    }
    if (p?.audio_url) {
      if (isUk) {
        detail.ak = p.audio_url;
      } else {
        detail.a = p.audio_url;
      }
    }
    if (w.image?.url) {
      detail.i = w.image.url;
    }
    if (w.image?.alt && w.image.alt.trim()) {
      detail.ia = w.image.alt.trim();
    }

    bucket.d[String(w.id)] = detail;
  }

  const packs: Record<string, CompactWordPackFile> = {};
  const packPaths: Record<string, string> = {};
  for (const cefr of cefrList) {
    const bucket = packBuckets.get(cefr)!;
    const filename = `packs/${cefr.toLowerCase()}.json`;
    packPaths[cefr] = filename;
    packs[filename] = {
      v: COMPACT_SCHEMA_VERSION,
      kind: 'pack',
      lang,
      ver,
      cefr,
      tags: bucket.tags,
      d: bucket.d,
    };
  }

  return {
    index: {
      v: COMPACT_SCHEMA_VERSION,
      kind: 'index',
      lang,
      ver,
      count: items.length,
      cefr: cefrList,
      pos: posList,
      ranks: rankList,
      packs: packPaths,
      items,
    },
    packs,
  };
}

/**
 * Decodes compact v4 index + loaded packs into normalized IndexedDB records.
 * Works even if some or all detail packs are omitted (index-only fast upsert).
 */
export function decodeCompactBundle(
  index: CompactWordsIndexFile,
  packs: CompactWordPackFile[] = []
): DecodedCompactBundle {
  if (!isCompactIndexFile(index)) {
    throw new Error('فایل ایندکس v4 معتبر نیست.');
  }

  const [sourceLang = 'en', targetLang = 'fa'] = (index.lang || 'en-fa').split('-');
  const courseId = (index.lang || 'en-fa').toLowerCase();
  const profile = getCourseProfile(courseId);
  const idOffset = profile.idOffset;

  const detailById = new Map<number, { detail: CompactWordDetail; tags: string[] }>();
  for (const pack of packs) {
    if (!isCompactPackFile(pack)) continue;
    for (const [idStr, detail] of Object.entries(pack.d)) {
      const id = Number(idStr);
      if (!Number.isInteger(id) || id <= 0) continue;
      detailById.set(id, { detail, tags: pack.tags || [] });
    }
  }

  const words: WordRecord[] = [];
  const examples: WordExampleRecord[] = [];
  const pronunciations: WordPronunciationRecord[] = [];
  const mediaAssets: MediaAssetRecord[] = [];

  let estimatedLevelCount = 0;
  let missingAudioCount = 0;

  for (const tuple of index.items) {
    const [rawId, word, translationFa, ipa, cefrIdx, posIdxs, flags, rankIdx, forms] = tuple;
    const id = rawId >= idOffset && idOffset > 0 ? rawId : rawId + idOffset;
    const cefr: CefrCode = index.cefr[cefrIdx] ?? 'A1';
    const partOfSpeech = Array.isArray(posIdxs)
      ? posIdxs.map((pi) => index.pos[pi]).filter((p): p is string => Boolean(p))
      : [];
    const rankRange = index.ranks[rankIdx] ?? '1-100';
    const isVulgar = Boolean(flags & WORD_FLAG.VULGAR);
    const isExactCefr = Boolean(flags & WORD_FLAG.EXACT_CEFR);
    if (!isExactCefr) estimatedLevelCount += 1;

    const entry = detailById.get(rawId) ?? detailById.get(id);
    const d = entry?.detail;
    const tags =
      d?.t && entry
        ? d.t.map((ti) => entry.tags[ti]).filter((t): t is string => Boolean(t))
        : [];

    words.push({
      id,
      course_id: courseId,
      word,
      rank_range: rankRange,
      rank_order: parseRankOrder(rankRange, id),
      part_of_speech: partOfSpeech,
      translation_fa: translationFa,
      explanation_fa: d?.e ?? '',
      is_vulgar: isVulgar,
      content_rating: isVulgar ? 'mature' : 'general',
      cefr,
      cefr_source: 'compact_v4',
      cefr_confidence: isExactCefr ? 'exact_word' : 'estimated_rank',
      frequency_band: rankRange,
      collocations: d?.c ?? [],
      forms: Array.isArray(forms) ? forms : [],
      tags,
      mnemonic_fa: d?.m ?? null,
      confusables: d?.cf
        ? d.cf.map((cid) => (cid >= idOffset && idOffset > 0 ? cid : cid + idOffset))
        : null,
      is_active: true,
    });

    if (d?.x && d.x.length > 0) {
      d.x.forEach(([en, fa], idx) => {
        examples.push({
          id: `${id}:${idx + 1}`,
          word_id: id,
          order: idx + 1,
          en,
          fa,
        });
      });
    }

    const usUrl = d?.a ?? null;
    const ukUrl = d?.ak ?? null;
    const hasTrueUsFlag = Boolean(flags & WORD_FLAG.HAS_US_AUDIO);
    const hasAnyAudio = Boolean(usUrl || ukUrl || hasTrueUsFlag || (flags & WORD_FLAG.HAS_UK_AUDIO));
    if (!hasAnyAudio) missingAudioCount += 1;

    pronunciations.push({
      id: `${id}:us`,
      word_id: id,
      locale: 'us',
      ipa: ipa || null,
      audio_url: usUrl,
      local_path: null,
      source: usUrl ? 'dictionary_api' : null,
      source_url: null,
      status: usUrl ? (hasTrueUsFlag ? 'api_us' : 'api_unspecified') : 'tts_only',
      fallback_tts: !usUrl,
      fallback_reason: usUrl ? null : 'no_us_audio',
      checked_at: index.ver,
    });

    pronunciations.push({
      id: `${id}:uk`,
      word_id: id,
      locale: 'uk',
      ipa: ipa || null,
      audio_url: ukUrl,
      local_path: null,
      source: ukUrl ? 'dictionary_api' : null,
      source_url: null,
      status: ukUrl ? 'api_uk' : 'missing',
      fallback_tts: !ukUrl,
      fallback_reason: ukUrl ? null : 'missing_uk_in_v4',
      checked_at: index.ver,
    });

    mediaAssets.push({
      word_id: id,
      url: d?.i ?? null,
      page_url: null,
      alt: d?.ia ?? word,
      license: null,
      credit: null,
      local_path: null,
      cache_status: 'none',
      updated_at: index.ver,
    });
  }

  return {
    course: {
      id: courseId,
      source_language: sourceLang,
      target_language: targetLang,
      title_fa: profile.titleFa,
      content_version: index.ver || 'v4',
    },
    words,
    examples,
    pronunciations,
    mediaAssets,
    validationSummary: {
      schemaVersion: COMPACT_SCHEMA_VERSION,
      declaredCount: index.count,
      actualCount: words.length,
      estimatedLevelCount,
      missingAudioCount,
    },
  };
}
