import test from 'node:test';
import assert from 'node:assert/strict';
import {
  balanceOffRestDay,
  diffLearningDays,
  getLearningDay,
  isRestDay,
} from '../src/domain/dayBoundary';
import {
  createInitialProgress,
  deferWordManual,
  markMasteredSkip,
  resolveMasteredCheck,
  scheduleFsrs,
} from '../src/domain/fsrs';
import { evaluateLoadGovernor, softRescheduleQueue } from '../src/domain/loadGovernor';
import {
  autoArchiveStalePhrases,
  canAddActivePhrase,
  createSavedPhrase,
  MAX_ACTIVE_PHRASES,
} from '../src/domain/phraseQueue';
import {
  buildLeitnerCards,
  canAddLeitnerCard,
  canAddNewPhraseToday,
  findDuplicatePhrase,
  getPhraseLeitnerBox,
  getProgressLeitnerBox,
  GRADUATION_STABILITY_DAYS,
  isCardLeech,
  isPhraseGraduated,
  isProgressGraduated,
  mirrorProgressToPhrase,
  normalizePhraseKey,
  resolveLastFreeReviewDay,
  reviewPhraseLeitner,
  summarizeLeitnerBoxes,
} from '../src/domain/leitner';
import {
  createInitialLeitnerSessionState,
  getActiveSessionCard,
  leitnerSessionReducer,
} from '../src/domain/leitnerSessionReducer';
import {
  buildSessionPlan,
  isSessionResumable,
  shouldContinueAddingNewWord,
  transformExerciseForQuietMode,
} from '../src/domain/sessionPlanner';
import { validateAndMapWordsFileV3 } from '../src/domain/contentMapper';
import {
  COMPACT_SCHEMA_VERSION,
  decodeCompactBundle,
  encodeEnrichedV3ToCompact,
  WORD_FLAG,
} from '../src/domain/compactFormat';
import {
  buildLexiconSearchIndex,
  lookupWordIdByTerm,
  normalizeSearchText,
  searchLexicon,
} from '../src/domain/lexiconIndex';
import { normalizeTextForTts } from '../src/services/audio';
import { normalizeItalianForTts, numberToItalianWords } from '../src/domain/italianTextNormalizer';
import { encodePcmFloat32ToWavBuffer, KITTEN_SAMPLE_RATE } from '../src/domain/wavEncoder';
import { parseNpyFloat32 } from '../src/domain/npzReader';
import {
  ENGLISH_KITTEN_VOICES,
  ITALIAN_VOICES,
  getLangOnlyKittenBytes,
  getSharedKittenBytes,
  getTotalKittenBytes,
  getVoiceEngineOptionsForLang,
} from '../src/domain/voiceEngines';
import {
  COURSE_REGISTRY,
  filterRecordsByCourse,
  getCourseDataPaths,
  getCourseIdOffset,
  getCourseProfile,
  resolveCourseLangTag,
} from '../src/domain/courses';
import { WordRecord } from '../src/types';
import { evaluateSpokenAttempt } from '../src/domain/speechMatch';

test('day boundary at 4 AM treats 00:30 AM as previous learning day', () => {
  const lateNight = new Date(2026, 11, 16, 0, 30, 0); // Dec 16 00:30 local
  const morning = new Date(2026, 11, 16, 8, 30, 0); // Dec 16 08:30 local
  assert.equal(getLearningDay(lateNight, 4), '2026-12-15');
  assert.equal(getLearningDay(morning, 4), '2026-12-16');
  assert.equal(diffLearningDays('2026-12-15', '2026-12-16'), 1);
});

test('rest day balancing moves due date off Friday (5) onto a study day', () => {
  // 2026-12-18 is a Friday (getDay() === 5)
  const friday = new Date(2026, 11, 18, 12, 0, 0);
  assert.equal(isRestDay(friday, [5], 4), true);
  const balanced = balanceOffRestDay(friday, [5], 4, 'alternate', 1);
  assert.equal(isRestDay(balanced, [5], 4), false);
});

test('FSRS schedules higher interval for Easy vs Good and parks word after 4 consecutive failures', () => {
  const now = new Date('2026-12-16T10:00:00.000Z');
  const p0 = createInitialProgress(1);

  const pGood = scheduleFsrs(p0, 3, 'recognition', now, [], 4);
  const pEasy = scheduleFsrs(p0, 4, 'recognition', now, [], 4);
  assert.ok(pEasy.stability > pGood.stability);
  assert.equal(pGood.status, 'review');

  // 4 consecutive failures park the stubborn word
  let stubborn = createInitialProgress(2);
  for (let i = 0; i < 4; i++) {
    stubborn = scheduleFsrs(stubborn, 1, 'production', now, [], 4);
  }
  assert.equal(stubborn.consecutive_failures, 4);
  assert.equal(stubborn.status, 'parked');
  assert.equal(stubborn.due_at, null);
});

test('manual defer 7/14/30 days preserves FSRS stability and provides undo snapshot', () => {
  const now = new Date('2026-12-16T10:00:00.000Z');
  const initial = scheduleFsrs(createInitialProgress(10), 3, 'recognition', now, [], 4);
  const { updated, previousSnapshot } = deferWordManual(initial, 14, now, [5], 4);

  assert.equal(updated.schedule_source, 'manual');
  assert.ok(updated.stability >= initial.stability);
  assert.equal(previousSnapshot.schedule_source, 'fsrs');
  assert.ok(updated.due_at !== null);
  assert.equal(isRestDay(new Date(updated.due_at!), [5], 4), false);
});

test('mastered_skip sets 30-day check and re-enters learning cleanly on failure without penalty', () => {
  const now = new Date('2026-12-16T10:00:00.000Z');
  const p = markMasteredSkip(createInitialProgress(5), now, [], 4);
  assert.equal(p.status, 'mastered_skip');
  assert.ok(p.next_mastered_check_at);

  const failedCheck = resolveMasteredCheck(p, false, now, [], 4);
  assert.equal(failedCheck.status, 'learning');
  assert.equal(failedCheck.consecutive_failures, 0);
});

test('load governor enforces energy limits, absence return, and soft reschedule', () => {
  const tiredPlan = evaluateLoadGovernor({
    energy: 'tired',
    dueCount: 15,
    absenceDays: 0,
    recentSessionAccuracies: [0.85, 0.88],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });
  assert.equal(tiredPlan.maxNewWords, 0);
  assert.equal(tiredPlan.maxReviews, 12);
  assert.equal(tiredPlan.timeBudgetSec, 300);

  const returnPlan = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 95,
    absenceDays: 10,
    recentSessionAccuracies: [0.85],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });
  assert.equal(returnPlan.isReturnSession, true);
  assert.equal(returnPlan.shouldSoftReschedule, true);
  assert.equal(returnPlan.maxNewWords, 0);

  // 2nd session after soft reschedule brings back >= 2 new words even if > 40 due
  const postReschedulePlan = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 60,
    absenceDays: 0,
    recentSessionAccuracies: [0.85],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 1,
  });
  assert.ok(postReschedulePlan.maxNewWords >= 2);
});

test('softRescheduleQueue keeps 12 items today and spreads remainder over 1..14 days', () => {
  const now = new Date('2026-12-16T10:00:00.000Z');
  const dueList = Array.from({ length: 30 }, (_, i) => {
    const p = createInitialProgress(i + 1);
    p.status = 'review';
    p.stability = 3;
    p.last_review_at = '2026-12-01T10:00:00.000Z';
    p.due_at = '2026-12-10T10:00:00.000Z';
    return p;
  });
  const wordsById = new Map<number, WordRecord>();
  const res = softRescheduleQueue(dueList, wordsById, now, [5], 4, 12, 14);
  assert.equal(res.todayIds.length, 12);
  assert.equal(res.updatedProgress.length, 18);
  assert.ok(res.updatedProgress.every((u) => u.schedule_source === 'soft_reschedule'));
});

test('phrase queue enforces max 30 active and auto-archives stale 30d phrases', () => {
  const now = new Date('2026-12-16T10:00:00.000Z');
  const oldDate = new Date('2026-10-01T10:00:00.000Z');
  const phrases = Array.from({ length: MAX_ACTIVE_PHRASES }, (_, i) =>
    createSavedPhrase(`phrase ${i}`, `عبارت ${i}`, null, [], i === 0 ? oldDate : now)
  );
  assert.equal(canAddActivePhrase(phrases).allowed, false);

  const archived = autoArchiveStalePhrases(phrases, now);
  assert.equal(archived[0].status, 'archived');
  assert.equal(canAddActivePhrase(archived).allowed, true);
});

test('session planner transforms speaking/listening in quiet and silent mode and checks 2h resume window', () => {
  assert.equal(transformExerciseForQuietMode('shadowing', 'quiet'), 'sentence_order');
  assert.equal(transformExerciseForQuietMode('shadowing', 'silent'), 'quiet_syllable_ipa');
  assert.equal(shouldContinueAddingNewWord(80), false);
  assert.equal(shouldContinueAddingNewWord(120), true);

  const now = new Date(2026, 11, 16, 12, 0, 0);
  const sampleWords: WordRecord[] = [
    {
      id: 1,
      course_id: 'en-fa',
      word: 'hello',
      rank_range: '1-100',
      rank_order: 1,
      part_of_speech: ['interjection'],
      translation_fa: 'سلام',
      explanation_fa: 'برای سلام کردن',
      is_vulgar: false,
      content_rating: 'general',
      cefr: 'A1',
      cefr_source: 'CEFR-J',
      cefr_confidence: 'exact_word',
      frequency_band: '1-100',
      collocations: [],
      forms: [],
      tags: [],
      mnemonic_fa: null,
      confusables: null,
      is_active: true,
    },
  ];
  const session = buildSessionPlan({
    sessionId: 's1',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-16',
    energy: 'normal',
    quietMode: 'silent',
    plan: evaluateLoadGovernor({
      energy: 'normal',
      dueCount: 0,
      absenceDays: 0,
      recentSessionAccuracies: [],
      isConsolidationWeek: false,
      baseNewCapNormal: 5,
      sessionsSinceSoftReschedule: 0,
    }),
    words: sampleWords,
    progressMap: new Map(),
    grammarPoints: [],
    now,
    showVulgar: false,
  });

  assert.equal(session.items[0].kind, 'warmup_win');
  assert.equal(session.items.some((it) => it.kind === 'shadowing'), false);
  const normalSession = buildSessionPlan({
    sessionId: 's2',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-16',
    energy: 'normal',
    quietMode: 'normal',
    plan: evaluateLoadGovernor({
      energy: 'normal',
      dueCount: 0,
      absenceDays: 0,
      recentSessionAccuracies: [],
      isConsolidationWeek: false,
      baseNewCapNormal: 5,
      sessionsSinceSoftReschedule: 0,
    }),
    words: sampleWords,
    progressMap: new Map(),
    grammarPoints: [],
    now,
    showVulgar: false,
  });
  assert.equal(normalSession.items.some((it) => it.kind === 'shadowing'), false);
  assert.equal(isSessionResumable({ ...session, status: 'paused_resumable', paused_at: now.toISOString() }, new Date(now.getTime() + 60 * 60 * 1000), 4), true);
  assert.equal(isSessionResumable({ ...session, status: 'paused_resumable', paused_at: now.toISOString() }, new Date(now.getTime() + 3 * 60 * 60 * 1000), 4), false);
});

test('contentMapper validates v3 schema and preserves missing UK audio honestly', () => {
  const mapped = validateAndMapWordsFileV3({
    schema_version: 3,
    language_pair: { source: 'en', target: 'fa' },
    source_language: 'en',
    target_language: 'fa',
    word_count: 1,
    enriched_at: '2026-12-16',
    pronunciation_source: 'Free Dictionary API',
    level_source: 'CEFR-J',
    words: [
      {
        id: 2,
        word: 'about',
        rank_range: '1-100',
        part_of_speech: ['preposition'],
        translation_fa: 'درباره',
        explanation_fa: 'دربارهٔ موضوعی',
        examples: [
          { en: 'We talked about the movie.', fa: 'دربارهٔ فیلم صحبت کردیم.' },
          { en: 'It is about five.', fa: 'حدود ساعت پنج است.' },
          { en: 'Tell me about it.', fa: 'درباره‌اش بگو.' },
        ],
        is_vulgar: false,
        content_rating: 'general',
        image: { url: null, page_url: null, alt: null, license: null, credit: null, local_path: null },
        pronunciation: {
          ipa: '/əˈbaʊt/',
          audio_url: 'https://api.dictionaryapi.dev/media/pronunciations/en/about-us.mp3',
          audio_locale: 'us',
          source: 'Free Dictionary API',
          license: null,
          source_url: null,
          status: 'api_us',
          fallback_tts: false,
          fallback_reason: null,
          checked_at: '2026-12-16',
        },
        collocations: ['talk about'],
        forms: [],
        level: {
          cefr: 'A1',
          source: 'CEFR-J',
          confidence: 'estimated_rank',
          frequency_band: '1-100',
        },
        tags: ['daily'],
      },
    ],
  });

  assert.equal(mapped.validationSummary.actualCount, 1);
  assert.equal(mapped.validationSummary.estimatedLevelCount, 1);
  assert.equal(mapped.examples.length, 3);
  const us = mapped.pronunciations.find((p) => p.locale === 'us');
  const uk = mapped.pronunciations.find((p) => p.locale === 'uk');
  assert.equal(us?.status, 'api_us');
  assert.equal(uk?.status, 'missing');
  assert.equal(uk?.fallback_tts, true);
});

test('compact v4 encodes and decodes enriched v3 round-trip with minimal tuples and bitmask flags', () => {
  const sampleV3 = {
    schema_version: 3,
    language_pair: { source: 'en', target: 'fa' },
    source_language: 'en',
    target_language: 'fa',
    word_count: 2,
    enriched_at: '2026-12-22',
    pronunciation_source: 'Free Dictionary API',
    level_source: 'CEFR-J',
    words: [
      {
        id: 1,
        word: 'morning',
        rank_range: '1-100',
        part_of_speech: ['noun'],
        translation_fa: 'صبح',
        explanation_fa: 'بخش آغازین روز',
        examples: [{ en: 'Good morning!', fa: 'صبح بخیر!' }],
        is_vulgar: false,
        content_rating: 'general',
        image: { url: null, page_url: null, alt: 'Window light', license: null, credit: null, local_path: null },
        pronunciation: {
          ipa: '/ˈmɔːrnɪŋ/',
          audio_url: 'https://example.com/morning-us.mp3',
          audio_locale: 'us',
          source: 'Free Dictionary API',
          license: null,
          source_url: null,
          status: 'api_us',
          fallback_tts: false,
          fallback_reason: null,
          checked_at: '2026-12-22',
        },
        collocations: ['good morning'],
        forms: ['mornings'],
        level: { cefr: 'A1' as const, source: 'CEFR-J', confidence: 'exact_word', frequency_band: '1-100' },
        tags: ['daily'],
      },
      {
        id: 2,
        word: 'quiet',
        rank_range: '201-300',
        part_of_speech: ['adjective'],
        translation_fa: 'آرام',
        explanation_fa: '',
        examples: [],
        is_vulgar: true,
        content_rating: 'mature',
        image: { url: null, page_url: null, alt: null, license: null, credit: null, local_path: null },
        pronunciation: {
          ipa: '/ˈkwaɪət/',
          audio_url: null,
          audio_locale: 'us',
          source: null,
          license: null,
          source_url: null,
          status: 'tts_only',
          fallback_tts: true,
          fallback_reason: 'no_api_audio',
          checked_at: '2026-12-22',
        },
        collocations: [],
        forms: [],
        level: { cefr: 'A2' as const, source: 'CEFR-J', confidence: 'estimated_rank', frequency_band: '201-300' },
        tags: [],
      },
    ],
  };

  const encoded = encodeEnrichedV3ToCompact(sampleV3);
  assert.equal(encoded.index.v, COMPACT_SCHEMA_VERSION);
  assert.equal(encoded.index.count, 2);
  // Tuple 1 has optional forms array; tuple 2 omits trailing forms array
  assert.equal(encoded.index.items[0].length, 9);
  assert.equal(encoded.index.items[1].length, 8);
  assert.equal(Boolean(encoded.index.items[0][6] & WORD_FLAG.EXACT_CEFR), true);
  assert.equal(Boolean(encoded.index.items[0][6] & WORD_FLAG.HAS_US_AUDIO), true);
  assert.equal(Boolean(encoded.index.items[1][6] & WORD_FLAG.VULGAR), true);
  assert.equal(Boolean(encoded.index.items[1][6] & WORD_FLAG.EXACT_CEFR), false);

  const a1Pack = encoded.packs['packs/a1.json'];
  assert.equal(a1Pack.d['1'].a, 'https://example.com/morning-us.mp3');
  assert.equal(a1Pack.d['1'].ak, undefined);
  assert.equal('al' in a1Pack.d['1'], false);

  const decoded = decodeCompactBundle(encoded.index, Object.values(encoded.packs));
  assert.equal(decoded.words.length, 2);
  assert.equal(decoded.words[0].word, 'morning');
  assert.deepEqual(decoded.words[0].forms, ['mornings']);
  assert.deepEqual(decoded.words[0].tags, ['daily']);
  assert.equal(decoded.examples.length, 1);
  assert.equal(decoded.words[1].is_vulgar, true);
  assert.equal(decoded.words[1].cefr_confidence, 'estimated_rank');
  assert.equal(decoded.validationSummary.estimatedLevelCount, 1);
  assert.equal(decoded.validationSummary.missingAudioCount, 1);
  const ukMissing = decoded.pronunciations.find((p) => p.word_id === 1 && p.locale === 'uk');
  assert.equal(ukMissing?.status, 'missing');
  assert.equal(ukMissing?.audio_url, null);

  // Explicit test: unspecified locale stores `a` WITHOUT setting HAS_US_AUDIO flag,
  // and explicit UK audio stores `ak` WITH HAS_UK_AUDIO flag (no `al` field).
  const mixed = encodeEnrichedV3ToCompact({
    ...sampleV3,
    word_count: 2,
    words: [
      {
        ...sampleV3.words[0],
        id: 10,
        pronunciation: {
          ...sampleV3.words[0].pronunciation,
          audio_url: 'https://example.com/unknown-locale.mp3',
          audio_locale: null,
        },
      },
      {
        ...sampleV3.words[0],
        id: 11,
        pronunciation: {
          ...sampleV3.words[0].pronunciation,
          audio_url: 'https://example.com/word-uk.mp3',
          audio_locale: 'uk',
        },
      },
    ],
  });
  assert.equal(Boolean(mixed.index.items[0][6] & WORD_FLAG.HAS_US_AUDIO), false);
  assert.equal(Boolean(mixed.index.items[1][6] & WORD_FLAG.HAS_UK_AUDIO), true);
  assert.equal(mixed.packs['packs/a1.json'].d['10'].a, 'https://example.com/unknown-locale.mp3');
  assert.equal(mixed.packs['packs/a1.json'].d['11'].ak, 'https://example.com/word-uk.mp3');
  assert.equal(mixed.packs['packs/a1.json'].d['11'].a, undefined);
  assert.equal('al' in mixed.packs['packs/a1.json'].d['11'], false);

  const decodedMixed = decodeCompactBundle(mixed.index, Object.values(mixed.packs));
  assert.equal(
    decodedMixed.pronunciations.find((p) => p.word_id === 10 && p.locale === 'us')?.status,
    'api_unspecified'
  );
  assert.equal(
    decodedMixed.pronunciations.find((p) => p.word_id === 10 && p.locale === 'uk')?.audio_url,
    null
  );
  assert.equal(
    decodedMixed.pronunciations.find((p) => p.word_id === 11 && p.locale === 'uk')?.status,
    'api_uk'
  );
});

test('lexicon search index normalizes Persian/Arabic text, ranks matches, and handles 7,000 words fast', () => {
  assert.equal(normalizeSearchText('كتابِ يَادگيري\u200cآسان'), 'کتاب یادگیری اسان');

  const synthetic: WordRecord[] = Array.from({ length: 7000 }, (_, i) => ({
    id: i + 1,
    course_id: 'en-fa',
    word: i === 5000 ? 'morning' : i === 5001 ? 'morningstar' : `word${i + 1}`,
    rank_range: '1-100',
    rank_order: i + 1,
    part_of_speech: ['noun'],
    translation_fa: i === 5000 ? 'صبحِ‌زود' : i === 5002 ? 'کتابخانه' : `معنی ${i + 1}`,
    explanation_fa: '',
    is_vulgar: i === 5003,
    content_rating: i === 5003 ? 'mature' : 'general',
    cefr: 'A1',
    cefr_source: 'compact_v4',
    cefr_confidence: 'exact_word',
    frequency_band: '1-100',
    collocations: [],
    forms: i === 5000 ? ['mornings'] : [],
    tags: [],
    mnemonic_fa: null,
    confusables: null,
    is_active: true,
  }));

  const t0 = performance.now();
  const idx = buildLexiconSearchIndex(synthetic);
  const buildMs = performance.now() - t0;

  assert.equal(lookupWordIdByTerm(idx, 'morning'), 5001);
  assert.equal(lookupWordIdByTerm(idx, 'mornings'), 5001);
  assert.equal(lookupWordIdByTerm(idx, 'word500s'), 500);

  const t1 = performance.now();
  const enHits = searchLexicon(idx, 'morn', { showVulgar: false, limit: 20 });
  const faHits = searchLexicon(idx, 'كتاب', { showVulgar: false, limit: 20 });
  const searchMs = performance.now() - t1;

  assert.equal(enHits[0].word, 'morning');
  assert.equal(enHits[1].word, 'morningstar');
  assert.equal(faHits[0].translation_fa, 'کتابخانه');
  assert.ok(buildMs < 500, `Expected build < 500ms, got ${buildMs.toFixed(1)}ms`);
  assert.ok(searchMs < 100, `Expected search < 100ms, got ${searchMs.toFixed(1)}ms`);
});

test('normalizeTextForTts expands abbreviations and clock times without touching display strings', () => {
  assert.equal(
    normalizeTextForTts('Dr. Smith meets Mr. Ali at 10:30, e.g. at 9:00.'),
    "Doctor Smith meets Mister Ali at 10 30, for example at 9 o'clock."
  );
});

test('multi-language course registry namespaces word IDs safely and isolates courses', () => {
  assert.equal(getCourseIdOffset('en-fa'), 0);
  const offsets = new Set(COURSE_REGISTRY.map((c) => c.idOffset));
  assert.equal(offsets.size, COURSE_REGISTRY.length);
  assert.ok(getCourseIdOffset('ko-fa') >= 900_000);

  assert.equal(resolveCourseLangTag('de-fa', 'us'), 'de-DE');
  assert.equal(resolveCourseLangTag('de-fa', 'uk'), 'de-AT');
  assert.equal(getCourseProfile('de-fa').supportsLocalExampleTts, false);
  assert.equal(getCourseProfile('ar-fa').textDirection, 'rtl');
  assert.equal(getCourseDataPaths('en-fa').indexUrl, '/data/words-index.json');
  assert.equal(getCourseDataPaths('es-fa').indexUrl, '/data/courses/es-fa/words-index.json');

  // Decoding a de-fa compact v4 index starting at id: 1 must not collide with en-fa id: 1
  const deDecoded = decodeCompactBundle(
    {
      v: 4,
      kind: 'index',
      lang: 'de-fa',
      ver: '2026-12-22',
      count: 1,
      cefr: ['A1'],
      pos: ['noun'],
      ranks: ['1-100'],
      packs: { A1: 'packs/a1.json' },
      items: [[1, 'Morgen', 'صبح', '/ˈmɔʁɡn̩/', 0, [0], 2, 0]],
    },
    [
      {
        v: 4,
        kind: 'pack',
        lang: 'de-fa',
        ver: '2026-12-22',
        cefr: 'A1',
        tags: [],
        d: { '1': { e: 'بخش آغازین روز', cf: [2] } },
      },
    ]
  );

  assert.equal(deDecoded.course.id, 'de-fa');
  assert.equal(deDecoded.course.title_fa, 'آلمانی روزمره برای فارسی‌زبانان');
  assert.equal(deDecoded.words[0].id, 100_001);
  assert.deepEqual(deDecoded.words[0].confusables, [100_002]);
  assert.equal(deDecoded.examples.length, 0);

  const mixed = [
    { course_id: 'en-fa', id: 1 },
    { course_id: 'de-fa', id: 100_001 },
  ];
  assert.equal(filterRecordsByCourse(mixed, 'en-fa').length, 1);
  assert.equal(filterRecordsByCourse(mixed, 'de-fa').length, 1);
});

test('normalizeItalianForTts expands abbreviations and clock times while preserving accents', () => {
  assert.equal(numberToItalianWords(10), 'dieci');
  assert.equal(numberToItalianWords(30), 'trenta');
  assert.equal(numberToItalianWords(21), 'ventuno');
  assert.equal(
    normalizeItalianForTts('Sig.ra Rossi e Dott. Bianchi alle 10:30, n. 5, ecc.'),
    'Signora Rossi e Dottore Bianchi alle dieci e trenta, numero cinque, eccetera'
  );
  assert.equal(
    normalizeItalianForTts('Il Sig. Marco arriva alle 08:00.'),
    'Il Signor Marco arriva alle otto.'
  );
  assert.equal(normalizeItalianForTts('Il cane è piccolo.'), 'Il cane è piccolo.');
  assert.equal(normalizeItalianForTts('La mia àncora è pesante.'), 'La mia àncora è pesante.');
  assert.equal(normalizeItalianForTts('Sono ancora qui.'), 'Sono ancora qui.');
});

test('encodePcmFloat32ToWavBuffer writes valid 24kHz 16-bit mono RIFF/WAVE header', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 2.0, -2.0]);
  const ab = encodePcmFloat32ToWavBuffer(samples, KITTEN_SAMPLE_RATE);
  assert.equal(ab.byteLength, 44 + samples.length * 2);
  const view = new DataView(ab);
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...new Uint8Array(ab, start, len));
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 24000); // sample rate
  assert.equal(view.getUint16(34, true), 16); // bits per sample
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint32(40, true), 10);
  // Clamping check: +2.0 -> 32767, -2.0 -> -32768
  assert.equal(view.getInt16(44 + 6, true), 32767);
  assert.equal(view.getInt16(44 + 8, true), -32768);
});

test('parseNpyFloat32 parses minimal Kitten voice pack array header and float values', () => {
  const headerStr = "{'descr': '<f4', 'fortran_order': False, 'shape': (1, 3), }\n";
  const headerBytes = new TextEncoder().encode(headerStr);
  const vals = new Float32Array([0.25, -0.5, 1.0]);
  const full = new Uint8Array(10 + headerBytes.length + vals.byteLength);
  full.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0], 0);
  new DataView(full.buffer).setUint16(8, headerBytes.length, true);
  full.set(headerBytes, 10);
  full.set(new Uint8Array(vals.buffer), 10 + headerBytes.length);

  const parsed = parseNpyFloat32(full, 'francesca');
  assert.equal(parsed.name, 'francesca');
  assert.deepEqual(parsed.shape, [1, 3]);
  assert.equal(parsed.data.length, 3);
  assert.equal(parsed.data[0], 0.25);
  assert.equal(parsed.data[1], -0.5);
  assert.equal(parsed.data[2], 1.0);
});

test('it-fa course profile is registered with unique offset and Italian TTS locale', () => {
  const it = getCourseProfile('it-fa');
  assert.equal(it.id, 'it-fa');
  assert.equal(it.idOffset, 600_000);
  assert.equal(it.ttsLocalePrimary, 'it-IT');
  assert.equal(it.ttsLocaleSecondary, 'it-IT');
  assert.equal(it.supportsLocalExampleTts, true);
  assert.equal(resolveCourseLangTag('it-fa', 'us'), 'it-IT');
  assert.equal(resolveCourseLangTag('it-fa', 'uk'), 'it-IT');
});

test('voice engine catalog computes exact fresh and incremental download sizes for EN and IT', () => {
  assert.equal(ENGLISH_KITTEN_VOICES.length, 10);
  assert.equal(ITALIAN_VOICES.length, 4);
  assert.equal(getSharedKittenBytes(), 33_381_021);
  assert.equal(getTotalKittenBytes('en'), 47_437_890);
  assert.equal(getTotalKittenBytes('it'), 44_303_660);
  assert.equal(getLangOnlyKittenBytes('en'), 14_056_869);
  assert.equal(getLangOnlyKittenBytes('it'), 10_922_639);

  const freshEn = getVoiceEngineOptionsForLang('en', false, false);
  assert.equal(freshEn[0].id, 'device');
  assert.equal(freshEn[0].deltaBytes, 0);
  assert.equal(freshEn[1].deltaBytes, 47_437_890);

  const incrementalEn = getVoiceEngineOptionsForLang('en', true, false);
  assert.equal(incrementalEn[1].deltaBytes, 14_056_869);

  const cachedIt = getVoiceEngineOptionsForLang('it', true, true);
  assert.equal(cachedIt[1].deltaBytes, 0);
  assert.equal(cachedIt[1].requiresDownload, false);
});

test('leitner unified FSRS engine advances phrases, uses soft drop on lapse, and summarizes saved + learning cards', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const legacyPhrase = createSavedPhrase('take your time', 'عجله نکن', null, [], now, 'en-fa');
  assert.equal(getPhraseLeitnerBox(legacyPhrase), 1);

  const afterGood = reviewPhraseLeitner(legacyPhrase, true, now);
  assert.equal(afterGood.leitner_box, 2);
  assert.equal(afterGood.reps, 1);
  assert.equal(afterGood.last_result, 'correct');
  assert.equal(afterGood.schedule_source, 'fsrs');
  assert.ok((afterGood.stability ?? 0) >= 2);

  // Soft drop on lapse (Ebbinghaus savings effect): Box 5 phrase drops to ~Box 3, NOT Box 1
  const box5Phrase = {
    ...legacyPhrase,
    leitner_box: 5 as const,
    stability: 30,
    reps: 5,
    last_practiced_at: '2026-11-22T10:00:00.000Z',
  };
  const afterMiss = reviewPhraseLeitner(box5Phrase, false, now);
  assert.ok(
    (afterMiss.leitner_box ?? 1) >= 2 && (afterMiss.leitner_box ?? 5) <= 4,
    `Expected soft drop to middle box, got box ${afterMiss.leitner_box}`
  );
  assert.equal(afterMiss.lapses, 1);
  assert.equal(afterMiss.last_result, 'wrong');
  assert.equal(afterMiss.status, 'active');

  const progLearning = {
    ...createInitialProgress(1),
    status: 'review' as const,
    stability: 14,
    due_at: '2026-12-21T10:00:00.000Z',
  };
  assert.equal(getProgressLeitnerBox(progLearning), 4);

  const progMastered = {
    ...createInitialProgress(2),
    status: 'mastered_skip' as const,
    stability: 30,
    next_mastered_check_at: '2027-01-20T10:00:00.000Z',
  };
  assert.equal(getProgressLeitnerBox(progMastered), 5);
  // Graduation requires >= 90d stability (no premature 30d graduation)
  assert.equal(isProgressGraduated(progMastered), false);
  assert.equal(
    isProgressGraduated({
      ...progMastered,
      stability: GRADUATION_STABILITY_DAYS,
      last_review_at: now.toISOString(),
    }),
    true
  );

  const summary = summarizeLeitnerBoxes([legacyPhrase], [progLearning, progMastered], now);
  assert.equal(summary.totalCards, 3);
  assert.equal(summary.activePhrasesCount, 1);
  assert.equal(summary.learningWordsCount, 2);
  assert.equal(summary.masteredBoxCount, 1);
  assert.equal(summary.masteredCheckCount, 1);
  assert.equal(summary.totalDue, 2);

  const cards = buildLeitnerCards({
    phrases: [legacyPhrase],
    progressList: [progLearning, progMastered],
    words: [
      {
        id: 1,
        course_id: 'en-fa',
        word: 'hello',
        rank_range: '1-100',
        rank_order: 1,
        part_of_speech: ['interjection'],
        translation_fa: 'سلام',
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
      },
      {
        id: 2,
        course_id: 'en-fa',
        word: 'world',
        rank_range: '1-100',
        rank_order: 2,
        part_of_speech: ['noun'],
        translation_fa: 'جهان',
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
      },
    ],
    now,
  });
  assert.equal(cards.length, 3);
  assert.equal(cards[0].isDue, true);
  assert.equal(cards[1].isDue, true);
  assert.equal(cards[2].isDue, false);

  // Per-box limits: mastered cards in Box 4/5 must NOT fill Box 1 or block new words
  const box4And5Progress = Array.from({ length: 40 }, (_, i) => ({
    ...createInitialProgress(i + 1),
    status: i < 20 ? ('review' as const) : ('mastered_skip' as const),
    stability: i < 20 ? 15 : 30,
    due_at: '2026-12-30T10:00:00.000Z',
    next_mastered_check_at: '2027-01-20T10:00:00.000Z',
  }));
  const perBoxSummary = summarizeLeitnerBoxes([], box4And5Progress, now);
  assert.equal(perBoxSummary.totalCards, 40);
  assert.equal(perBoxSummary.boxes[0].total, 0);
  assert.equal(perBoxSummary.boxes[3].total, 20);
  assert.equal(perBoxSummary.boxes[4].total, 20);
  assert.equal(canAddLeitnerCard(perBoxSummary.boxes[0].total).allowed, true);
  assert.equal(canAddLeitnerCard(30).allowed, false);
});

test('leitner fixes: duplicate normalization, soft box-1 cap, single source of truth, leech, and overdue fairness', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  assert.equal(normalizePhraseKey('  Get   Up  '), 'get up');
  assert.equal(normalizePhraseKey('يادگيري'), normalizePhraseKey('یادگیری'));

  const p1 = createSavedPhrase('Get   Up', 'بیدار شو', null, [10], now, 'en-fa', 'I get up at 7.');
  assert.ok(findDuplicatePhrase([p1], 'get up', { status: 'active' }));
  assert.equal(p1.context_note, 'I get up at 7.');

  // Soft Box 1 cap warns when >= 30 but does NOT lock out adding genuinely new phrases
  const quota = canAddNewPhraseToday([p1], '2026-12-22', 42, 4);
  assert.equal(quota.allowed, true);
  assert.equal(quota.box1Warning, true);
  assert.equal(quota.addedToday, 1);

  // Leech detection
  assert.equal(isCardLeech(4), false);
  assert.equal(isCardLeech(5), true);

  // Premature graduation blocked for legacy phrase with graduated_at but < 90d stability
  assert.equal(
    isPhraseGraduated({ ...p1, leitner_box: 5, stability: 30, graduated_at: now.toISOString() }),
    false
  );
  assert.equal(
    isPhraseGraduated({
      ...p1,
      reps: 6,
      stability: GRADUATION_STABILITY_DAYS,
      last_practiced_at: now.toISOString(),
    }),
    true
  );

  // Synced free review day takes priority over legacy localStorage
  assert.equal(
    resolveLastFreeReviewDay(
      { leitner_free_review_days: { 'en-fa': '2026-12-22' } },
      'en-fa',
      '2026-12-20'
    ),
    '2026-12-22'
  );

  // Single source of truth: linked phrase attaches canonical FSRS progress and mirrors updates
  const linkedProg = {
    ...createInitialProgress(10),
    status: 'review' as const,
    stability: 14,
    reps: 3,
    lapses: 5,
    due_at: '2026-12-10T10:00:00.000Z',
  };
  const wordObj: WordRecord = {
    id: 10,
    course_id: 'en-fa',
    word: 'wake',
    rank_range: '1-500',
    rank_order: 10,
    part_of_speech: ['verb'],
    translation_fa: 'بیدار شدن',
    explanation_fa: '',
    is_vulgar: false,
    content_rating: 'general',
    cefr: 'A1',
    cefr_source: 'compact_v4',
    cefr_confidence: 'exact_word',
    frequency_band: '1-500',
    collocations: [],
    forms: [],
    tags: [],
    mnemonic_fa: null,
    confusables: null,
    is_active: true,
  };
  const linkedCards = buildLeitnerCards({
    phrases: [p1],
    progressList: [linkedProg],
    words: [wordObj],
    now,
  });
  assert.equal(linkedCards.length, 1);
  assert.equal(linkedCards[0].box, 4);
  assert.equal(linkedCards[0].isLeech, true);
  assert.ok(linkedCards[0].progress);

  const mirrored = mirrorProgressToPhrase(p1, linkedProg, 3, now);
  assert.equal(mirrored.stability, 14);
  assert.equal(mirrored.leitner_box, 4);
  assert.equal(mirrored.lapses, 5);
});

test('leitnerSessionReducer prevents retry double-counting and supports multi-level Undo', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const cards = [
    {
      key: 'phrase:a',
      kind: 'phrase' as const,
      term: 'alpha',
      translationFa: 'آلفا',
      box: 1 as const,
      isDue: true,
      dueAt: now.toISOString(),
      stability: 1,
      lapses: 0,
      isLeech: false,
      isMasteredCheck: false,
    },
    {
      key: 'word:2',
      kind: 'word' as const,
      term: 'beta',
      translationFa: 'بتا',
      box: 2 as const,
      isDue: true,
      dueAt: now.toISOString(),
      stability: 3,
      lapses: 0,
      isLeech: false,
      isMasteredCheck: false,
    },
  ];

  let s = leitnerSessionReducer(createInitialLeitnerSessionState(), {
    type: 'START_SESSION',
    cards,
    isFreeReview: false,
    nowMs: 1000,
  });
  assert.equal(s.queue.length, 2);

  // Miss card A -> re-queued at end with isRetryInSession = true
  s = leitnerSessionReducer(s, { type: 'REVEAL' });
  s = leitnerSessionReducer(s, { type: 'ADVANCE_AFTER_ANSWER', rating: 1, nowMs: 2000 });
  assert.equal(s.wrongCount, 1);
  assert.equal(s.correctCount, 0);
  assert.equal(s.queue.length, 3);
  assert.equal(s.queue[2].isRetryInSession, true);

  // Pass card B -> normal first-attempt correct
  s = leitnerSessionReducer(s, { type: 'ADVANCE_AFTER_ANSWER', rating: 2, nowMs: 3000 });
  assert.equal(s.correctCount, 1);
  assert.equal(s.hardCount, 1);

  // Now on retry of card A -> passing does NOT increment correctCount or mutate box
  const retryCard = getActiveSessionCard(s);
  assert.equal(retryCard?.key, 'phrase:a');
  assert.equal(retryCard?.isRetryInSession, true);
  s = leitnerSessionReducer(s, { type: 'ADVANCE_AFTER_ANSWER', rating: 3, nowMs: 4000 });
  assert.equal(s.correctCount, 1);
  assert.equal(s.wrongCount, 1);
  assert.equal(s.retryClearedCount, 1);
  assert.equal(s.roundDone, true);

  // Multi-level Undo restores removed cards directly into queue
  let s2 = leitnerSessionReducer(createInitialLeitnerSessionState(), {
    type: 'START_SESSION',
    cards,
    isFreeReview: false,
    nowMs: 1000,
  });
  s2 = leitnerSessionReducer(s2, { type: 'REMOVE_CURRENT_CARD', nowMs: 1100 });
  s2 = leitnerSessionReducer(s2, { type: 'REMOVE_CURRENT_CARD', nowMs: 1200 });
  assert.equal(s2.queue.length, 0);
  assert.equal(s2.roundDone, true);
  assert.equal(s2.undoStack.length, 2);

  s2 = leitnerSessionReducer(s2, { type: 'RESTORE_LAST_REMOVED', nowMs: 1300 });
  assert.equal(s2.roundDone, false);
  assert.equal(s2.queue.length, 1);
  assert.equal(getActiveSessionCard(s2)?.key, 'word:2');

  s2 = leitnerSessionReducer(s2, { type: 'RESTORE_LAST_REMOVED', nowMs: 1400 });
  assert.equal(s2.queue.length, 2);
  assert.equal(getActiveSessionCard(s2)?.key, 'phrase:a');
});

test('leitner audit hardening: corrupt legacy phrase fields stay finite and parked words do not resurrect', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const corruptPhrase = {
    ...createSavedPhrase('broken', 'خراب', null, [99], now, 'en-fa'),
    difficulty: 0,
    stability: Number.NaN,
    reps: -2,
    lapses: Number.NaN,
    due_at: 'not-a-date',
    last_practiced_at: 'also-invalid',
  };
  const reviewed = reviewPhraseLeitner(corruptPhrase, 3, now);
  assert.ok(Number.isFinite(reviewed.stability));
  assert.ok(Number.isFinite(reviewed.difficulty));
  assert.ok(Number.isFinite(Date.parse(reviewed.due_at!)));

  // Linked word parked more recently than the phrase must NOT reappear in Leitner
  const parkedProg = {
    ...createInitialProgress(99),
    status: 'parked' as const,
    updated_at: '2026-12-23T10:00:00.000Z',
  };
  const staleLinkedPhrase = {
    ...createSavedPhrase('linked', 'متصل', null, [99], now, 'en-fa'),
    updated_at: '2026-12-22T10:00:00.000Z',
  };
  const resCards = buildLeitnerCards({
    phrases: [staleLinkedPhrase],
    progressList: [parkedProg],
    words: [],
    now,
  });
  assert.equal(resCards.length, 0);
  const resSum = summarizeLeitnerBoxes([staleLinkedPhrase], [parkedProg], now);
  assert.equal(resSum.totalCards, 0);
});

test('buildSessionPlan rotates warmup, grammar drill, and avoids repeating warmup in listening', () => {
  const now = new Date('2026-12-23T10:00:00.000Z');
  const words: WordRecord[] = [1, 2, 3, 4].map((id) => ({
    id,
    course_id: 'en-fa',
    word: ['a', 'about', 'all', 'and'][id - 1],
    rank_range: '1-100',
    rank_order: id,
    part_of_speech: ['other'],
    translation_fa: ['یک', 'درباره', 'همه', 'و'][id - 1],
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
  }));

  const progressMap = new Map();
  for (const w of words) {
    const p = createInitialProgress(w.id);
    p.status = 'review';
    p.stability = 4.5;
    p.last_review_at = '2026-12-22T10:00:00.000Z';
    p.due_at = '2026-12-26T10:00:00.000Z';
    progressMap.set(w.id, p);
  }

  const grammarPoints = [
    {
      id: 'gr_1',
      course_id: 'en-fa',
      season_id: 1,
      cefr: 'A1',
      title_fa: 'نکته اول',
      explanation_fa: '',
      examples: [],
      drill_prompt_fa: '',
      drill_sentence_before: '',
      drill_sentence_after: '',
      drill_answer: 'a',
      drill_options: ['a', 'b', 'c'],
    },
    {
      id: 'gr_2',
      course_id: 'en-fa',
      season_id: 1,
      cefr: 'A1',
      title_fa: 'نکته دوم',
      explanation_fa: '',
      examples: [],
      drill_prompt_fa: '',
      drill_sentence_before: '',
      drill_sentence_after: '',
      drill_answer: 'b',
      drill_options: ['a', 'b', 'c'],
    },
  ];

  const plan = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 0,
    absenceDays: 0,
    recentSessionAccuracies: [],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });

  const s0 = buildSessionPlan({
    sessionId: 'sess_a',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-23',
    energy: 'normal',
    quietMode: 'normal',
    plan,
    words,
    progressMap,
    grammarPoints,
    now,
    showVulgar: false,
    rotationSeed: 0,
  });
  const s1 = buildSessionPlan({
    sessionId: 'sess_b',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-23',
    energy: 'normal',
    quietMode: 'normal',
    plan,
    words,
    progressMap,
    grammarPoints,
    now,
    showVulgar: false,
    rotationSeed: 1,
  });

  const w0 = s0.items.find((i) => i.kind === 'warmup_win')!;
  const w1 = s1.items.find((i) => i.kind === 'warmup_win')!;
  assert.notEqual(w0.word_id, w1.word_id);

  // Static grammar drill, trailing sentence_order/listening_discriminate, and mission_wrap must not be appended
  assert.equal(s0.items.some((i) => i.kind === 'grammar_drill'), false);
  assert.equal(s0.items.some((i) => i.kind === 'listening_discriminate'), false);
  assert.equal(s0.items.some((i) => i.kind === 'sentence_order'), false);
  assert.equal(s0.items.some((i) => i.kind === 'mission_wrap'), false);
});

test('buildSessionPlan excludes mastered_skip words from warmup/listening and omits static mission_wrap', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');
  const words: WordRecord[] = [1, 2, 3, 4].map((id) => ({
    id,
    course_id: 'en-fa',
    word: ['apple', 'banana', 'cherry', 'date'][id - 1],
    rank_range: '1-100',
    rank_order: id,
    part_of_speech: ['noun'],
    translation_fa: ['سیب', 'موز', 'گیلاس', 'خرما'][id - 1],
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
  }));

  const progressMap = new Map();
  // Mark words 1 and 2 as mastered_skip (should NOT appear before 30-day check)
  progressMap.set(1, markMasteredSkip(createInitialProgress(1, 'en-fa'), now, [], 4));
  progressMap.set(2, markMasteredSkip(createInitialProgress(2, 'en-fa'), now, [], 4));

  const plan = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 0,
    absenceDays: 0,
    recentSessionAccuracies: [],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });

  const session = buildSessionPlan({
    sessionId: 'sess_no_mastered',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-26',
    energy: 'normal',
    quietMode: 'normal',
    plan,
    words,
    progressMap,
    grammarPoints: [],
    now,
    showVulgar: false,
    rotationSeed: 0,
  });

  // Mastered words 1 and 2 must never show up in session items
  assert.equal(session.items.some((it) => it.word_id === 1 || it.word_id === 2), false);
  // Static repetitive mission_wrap question must be removed
  assert.equal(session.items.some((it) => it.kind === 'mission_wrap'), false);
  // Spelling exercises are added only from non-mastered session words
  const spellingItems = session.items.filter((it) => it.kind === 'spelling');
  assert.ok(spellingItems.length >= 1);
  assert.equal(spellingItems.some((it) => it.word_id === 1 || it.word_id === 2), false);
  // Speaking exercise is added in normal mode (and never from mastered_skip)
  const speakingItems = session.items.filter((it) => it.kind === 'speaking');
  assert.ok(speakingItems.length >= 1);
  assert.equal(speakingItems.some((it) => it.word_id === 1 || it.word_id === 2), false);
  // Non-mastered words still appear
  assert.equal(session.items.some((it) => it.word_id === 3 || it.word_id === 4), true);

  // Course isolation check: mastered_skip created for it-fa stays in it-fa
  const itProgress = markMasteredSkip(createInitialProgress(600001, 'it-fa'), now, [], 4);
  assert.equal(itProgress.course_id, 'it-fa');
  assert.equal(filterRecordsByCourse([itProgress], 'it-fa').length, 1);
  assert.equal(filterRecordsByCourse([itProgress], 'en-fa').length, 0);
});

test('evaluateSpokenAttempt matches exact word, punctuation-stripped sentence, and rejects wrong words', () => {
  assert.equal(
    evaluateSpokenAttempt('I drink coffee every morning!', 'coffee', 'I drink coffee every morning.').matched,
    true
  );
  assert.equal(
    evaluateSpokenAttempt('cherry', 'cherry', 'I like cherry pie.').wordFound,
    true
  );
  assert.equal(
    evaluateSpokenAttempt('cherries', 'cherry', 'I like cherry pie.', ['cherries']).wordFound,
    true
  );
  assert.equal(
    evaluateSpokenAttempt('banana table car', 'apple', 'She eats an apple every day.').matched,
    false
  );
});

test('energetic mode produces distinctly larger plans than normal across regular, return, and backlog cases', () => {
  // 1. Regular day with default cap (5) and high cap (7)
  for (const cap of [3, 5, 7]) {
    const normal = evaluateLoadGovernor({
      energy: 'normal',
      dueCount: 5,
      absenceDays: 0,
      recentSessionAccuracies: [0.85],
      isConsolidationWeek: false,
      baseNewCapNormal: cap,
      sessionsSinceSoftReschedule: 0,
    });
    const energetic = evaluateLoadGovernor({
      energy: 'energetic',
      dueCount: 5,
      absenceDays: 0,
      recentSessionAccuracies: [0.85],
      isConsolidationWeek: false,
      baseNewCapNormal: cap,
      sessionsSinceSoftReschedule: 0,
    });
    assert.ok(energetic.timeBudgetSec > normal.timeBudgetSec);
    assert.ok(energetic.maxNewWords >= normal.maxNewWords + 4);
    assert.ok(energetic.maxReviews > normal.maxReviews);
  }

  // 2. Return session after 4+ days absence scales both reviews and time budget
  const returnTired = evaluateLoadGovernor({
    energy: 'tired',
    dueCount: 30,
    absenceDays: 5,
    recentSessionAccuracies: [],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });
  const returnNormal = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 30,
    absenceDays: 5,
    recentSessionAccuracies: [],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });
  const returnEnergetic = evaluateLoadGovernor({
    energy: 'energetic',
    dueCount: 30,
    absenceDays: 5,
    recentSessionAccuracies: [],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });
  assert.equal(returnNormal.timeBudgetSec, 8 * 60);
  assert.equal(returnEnergetic.timeBudgetSec, 13 * 60);
  assert.ok(returnTired.maxReviews < returnNormal.maxReviews);
  assert.ok(returnNormal.maxReviews < returnEnergetic.maxReviews);

  // 3. Post-soft-reschedule backlog (>40 due) still differentiates normal vs energetic
  const backlogNormal = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 55,
    absenceDays: 0,
    recentSessionAccuracies: [0.85],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 1,
  });
  const backlogEnergetic = evaluateLoadGovernor({
    energy: 'energetic',
    dueCount: 55,
    absenceDays: 0,
    recentSessionAccuracies: [0.85],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 1,
  });
  assert.ok(backlogEnergetic.maxNewWords > backlogNormal.maxNewWords);

  // 4. buildSessionPlan creates more new, grammar, and listening items for energetic
  const now = new Date('2026-12-26T10:00:00.000Z');
  const words: WordRecord[] = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    course_id: 'en-fa',
    word: `word${i + 1}`,
    rank_range: '1-100',
    rank_order: i + 1,
    part_of_speech: ['noun'],
    translation_fa: `معنی ${i + 1}`,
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
  }));
  const grammarPoints = [
    {
      id: 'g1',
      course_id: 'en-fa',
      season_id: 1,
      cefr: 'A1',
      title_fa: 'گرامر ۱',
      explanation_fa: 'توضیح ۱',
      examples: [{ en: 'Example 1', fa: 'مثال ۱' }],
      drill_prompt_fa: 'جا را پر کن',
      drill_sentence_before: 'I ',
      drill_sentence_after: ' here.',
      drill_answer: 'am',
      drill_options: ['am', 'is'],
    },
    {
      id: 'g2',
      course_id: 'en-fa',
      season_id: 1,
      cefr: 'A1',
      title_fa: 'گرامر ۲',
      explanation_fa: 'توضیح ۲',
      examples: [{ en: 'Example 2', fa: 'مثال ۲' }],
      drill_prompt_fa: 'جا را پر کن',
      drill_sentence_before: 'She ',
      drill_sentence_after: ' here.',
      drill_answer: 'is',
      drill_options: ['am', 'is'],
    },
  ];
  const normalPlan = evaluateLoadGovernor({
    energy: 'normal',
    dueCount: 0,
    absenceDays: 0,
    recentSessionAccuracies: [],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });
  const energeticPlan = evaluateLoadGovernor({
    energy: 'energetic',
    dueCount: 0,
    absenceDays: 0,
    recentSessionAccuracies: [],
    isConsolidationWeek: false,
    baseNewCapNormal: 5,
    sessionsSinceSoftReschedule: 0,
  });
  const normalSession = buildSessionPlan({
    sessionId: 'sess_norm',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-26',
    energy: 'normal',
    quietMode: 'normal',
    plan: normalPlan,
    words,
    progressMap: new Map(),
    grammarPoints,
    now,
    showVulgar: false,
    rotationSeed: 1,
  });
  const energeticSession = buildSessionPlan({
    sessionId: 'sess_ener',
    courseId: 'en-fa',
    seasonId: 1,
    learningDay: '2026-12-26',
    energy: 'energetic',
    quietMode: 'normal',
    plan: energeticPlan,
    words,
    progressMap: new Map(),
    grammarPoints,
    now,
    showVulgar: false,
    rotationSeed: 1,
  });
  assert.ok(energeticSession.items.length > normalSession.items.length);
  assert.equal(normalSession.items.filter((i) => i.kind === 'grammar_drill').length, 0);
  assert.equal(energeticSession.items.filter((i) => i.kind === 'grammar_drill').length, 0);
  assert.equal(normalSession.items.filter((i) => i.kind === 'listening_discriminate').length, 0);
  assert.equal(energeticSession.items.filter((i) => i.kind === 'listening_discriminate').length, 0);
});

