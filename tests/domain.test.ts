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
import {
  COURSE_REGISTRY,
  filterRecordsByCourse,
  getCourseDataPaths,
  getCourseIdOffset,
  getCourseProfile,
  resolveCourseLangTag,
} from '../src/domain/courses';
import { WordRecord } from '../src/types';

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
