import {
  CompactWordPackFile,
  CompactWordsIndexFile,
  decodeCompactBundle,
  isCompactIndexFile,
  isCompactPackFile,
} from '../domain/compactFormat';
import { validateAndMapWordsFileV3 } from '../domain/contentMapper';
import {
  COURSE_REGISTRY,
  DEFAULT_COURSE_ID,
  getCourseDataPaths,
  getCourseIdOffset,
  getCourseProfile,
} from '../domain/courses';
import { diffLearningDays, getLearningDay } from '../domain/dayBoundary';
import { createInitialProgress } from '../domain/fsrs';
import { autoArchiveStalePhrases } from '../domain/phraseQueue';
import { isSessionResumable } from '../domain/sessionPlanner';
import {
  HydratedWord,
  MissionAttemptRecord,
  RawWordsFileV3,
  ReviewEvent,
  SavedPhrase,
  SessionRecord,
  UserSettings,
  UserWordNote,
  UserWordProgress,
} from '../types';
import { db } from './db';
import {
  GRAMMAR_POINTS_SEED,
  SEASON_MISSIONS_SEED,
  SEASONS_SEED,
  STORIES_SEED,
} from './seasonsAndCurriculum';

export function createDefaultSettings(now = new Date()): UserSettings {
  const today = getLearningDay(now, 4);
  return {
    id: 'default',
    theme: 'system',
    accent: 'us',
    day_boundary_hour: 4,
    rest_days: [5], // Friday default rest day, editable in settings
    reminder_hour: 9,
    reminder_enabled: false,
    new_words_cap_normal: 5,
    show_vulgar: false,
    quiet_default_by_period: {
      morning: 'normal',
      afternoon: 'normal',
      evening: 'normal',
      night: 'quiet',
    },
    reduced_motion: false,
    goal_fa: 'صحبت روان در موقعیت‌های روزمره',
    interest_topic: 'daily_routine',
    preferred_time_fa: 'بعد از صبحانه',
    onboarding_done: false,
    current_course_id: DEFAULT_COURSE_ID,
    voice_engine: 'device',
    english_voice: 'eleanor',
    italian_voice: 'francesca',
    current_season_id: 1,
    season_start_day: today,
    content_version: '4.0-compact',
    last_sync_at: null,
    last_active_learning_day: today,
    last_soft_reschedule_day: null,
    sessions_since_soft_reschedule: 0,
    return_days_count: 0,
    active_days: [],
  };
}

export async function ensureSettings(now = new Date()): Promise<UserSettings> {
  const existing = await db.user_settings.get('default');
  if (existing) return existing;
  const defaults = createDefaultSettings(now);
  await db.user_settings.put(defaults);
  return defaults;
}

export async function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const current = await ensureSettings();
  const next: UserSettings = {
    ...current,
    ...patch,
    id: 'default',
    updated_at: new Date().toISOString(),
  };
  await db.user_settings.put(next);
  return next;
}

/**
 * Merges a compact v4 detail pack (e.g. packs/a1.json) into IndexedDB without
 * altering other CEFR levels or any user progress records.
 */
export async function upsertCompactPack(pack: CompactWordPackFile): Promise<number> {
  const entries = Object.entries(pack.d);
  if (entries.length === 0) return 0;

  const idOffset = getCourseIdOffset(pack.lang);

  await db.transaction(
    'rw',
    [db.words, db.word_examples, db.word_pronunciations, db.media_assets],
    async () => {
      for (const [idStr, d] of entries) {
        const rawId = Number(idStr);
        if (!Number.isInteger(rawId) || rawId <= 0) continue;
        const wordId = rawId >= idOffset && idOffset > 0 ? rawId : rawId + idOffset;

        const existing = await db.words.get(wordId);
        if (existing) {
          const tags =
            d.t && pack.tags
              ? d.t.map((ti) => pack.tags[ti]).filter((t): t is string => Boolean(t))
              : existing.tags;
          await db.words.put({
            ...existing,
            explanation_fa: d.e ?? existing.explanation_fa,
            collocations: d.c ?? existing.collocations,
            tags,
            mnemonic_fa: d.m ?? existing.mnemonic_fa,
            confusables: d.cf
              ? d.cf.map((cid) => (cid >= idOffset && idOffset > 0 ? cid : cid + idOffset))
              : existing.confusables,
          });
        }

        if (d.x && d.x.length > 0) {
          await db.word_examples.bulkPut(
            d.x.map(([en, fa], idx) => ({
              id: `${wordId}:${idx + 1}`,
              word_id: wordId,
              order: idx + 1,
              en,
              fa,
            }))
          );
        }

        if (d.a) {
          const existingPron = await db.word_pronunciations.get(`${wordId}:us`);
          await db.word_pronunciations.put({
            id: `${wordId}:us`,
            word_id: wordId,
            locale: 'us',
            ipa: existingPron?.ipa ?? null,
            audio_url: d.a,
            local_path: existingPron?.local_path ?? null,
            source: 'dictionary_api',
            source_url: null,
            status: existingPron?.status === 'api_us' ? 'api_us' : 'api_unspecified',
            fallback_tts: false,
            fallback_reason: null,
            checked_at: pack.ver,
          });
        }

        if (d.ak) {
          const existingUk = await db.word_pronunciations.get(`${wordId}:uk`);
          await db.word_pronunciations.put({
            id: `${wordId}:uk`,
            word_id: wordId,
            locale: 'uk',
            ipa: existingUk?.ipa ?? null,
            audio_url: d.ak,
            local_path: existingUk?.local_path ?? null,
            source: 'dictionary_api',
            source_url: null,
            status: 'api_uk',
            fallback_tts: false,
            fallback_reason: null,
            checked_at: pack.ver,
          });
        }

        if (d.i || d.ia) {
          const existingMedia = await db.media_assets.get(wordId);
          await db.media_assets.put({
            word_id: wordId,
            url: d.i ?? existingMedia?.url ?? null,
            page_url: existingMedia?.page_url ?? null,
            alt: d.ia ?? existingMedia?.alt ?? existing?.word ?? '',
            license: existingMedia?.license ?? null,
            credit: existingMedia?.credit ?? null,
            local_path: existingMedia?.local_path ?? null,
            cache_status: existingMedia?.cache_status ?? 'none',
            updated_at: pack.ver,
          });
        }
      }
    }
  );

  return entries.length;
}

/**
 * Safe transactional Upsert accepting:
 * - Compact v4 index JSON (+ optional detail packs)
 * - Compact v4 single detail pack JSON
 * - Legacy enriched v3 JSON
 * Preserves user_word_progress, user_word_notes, review_events, sessions, and user_settings untouched.
 */
export async function upsertContentJson(
  rawJson: unknown,
  packs: CompactWordPackFile[] = []
): Promise<{
  courseId: string;
  importedCount: number;
  estimatedLevelCount: number;
  missingAudioCount: number;
}> {
  if (isCompactPackFile(rawJson)) {
    const updatedCount = await upsertCompactPack(rawJson);
    return {
      courseId: (rawJson.lang || DEFAULT_COURSE_ID).toLowerCase(),
      importedCount: updatedCount,
      estimatedLevelCount: 0,
      missingAudioCount: 0,
    };
  }

  const bundle = isCompactIndexFile(rawJson)
    ? decodeCompactBundle(rawJson, packs)
    : validateAndMapWordsFileV3(rawJson);

  const incomingIds = new Set(bundle.words.map((w) => w.id));

  await db.transaction(
    'rw',
    [db.courses, db.words, db.word_examples, db.word_pronunciations, db.media_assets],
    async () => {
      await db.courses.put(bundle.course);

      // Soft-deactivate words no longer in the incoming JSON without deleting them
      const existingWords = await db.words.where('course_id').equals(bundle.course.id).toArray();
      const deactivated = existingWords
        .filter((w) => !incomingIds.has(w.id) && w.is_active)
        .map((w) => ({ ...w, is_active: false }));
      if (deactivated.length > 0) {
        await db.words.bulkPut(deactivated);
      }

      await db.words.bulkPut(bundle.words);
      if (bundle.examples.length > 0) {
        await db.word_examples.bulkPut(bundle.examples);
      }
      await db.word_pronunciations.bulkPut(bundle.pronunciations);
      await db.media_assets.bulkPut(bundle.mediaAssets);
    }
  );

  await updateSettings({ content_version: bundle.course.content_version });

  return {
    courseId: bundle.course.id,
    importedCount: bundle.validationSummary.actualCount,
    estimatedLevelCount: bundle.validationSummary.estimatedLevelCount,
    missingAudioCount: bundle.validationSummary.missingAudioCount,
  };
}

/**
 * Loads a single CEFR level pack lazily from the given course directory and merges it into IndexedDB.
 */
export async function loadLevelPackIfNeeded(
  cefr: string,
  courseId = DEFAULT_COURSE_ID
): Promise<number> {
  const paths = getCourseDataPaths(courseId);
  const res = await fetch(paths.packUrl(`packs/${cefr.toLowerCase()}.json`));
  if (!res.ok) return 0;
  const pack = (await res.json()) as CompactWordPackFile;
  if (!isCompactPackFile(pack)) return 0;
  return upsertCompactPack(pack);
}

/**
 * Downloads and imports a complete course bundle (index + all level packs) from its configured dataDir.
 */
export async function loadCourseBundle(courseId: string): Promise<{
  importedCount: number;
  missingRels: string[];
}> {
  const paths = getCourseDataPaths(courseId);
  const idxRes = await fetch(paths.indexUrl);
  if (!idxRes.ok) {
    throw new Error(`فایل دورهٔ ${getCourseProfile(courseId).titleFa} هنوز قرار داده نشده است.`);
  }
  const indexJson = (await idxRes.json()) as CompactWordsIndexFile;
  const packUrls = Object.values(indexJson.packs || {});
  const packEntries = await Promise.all(
    packUrls.map(async (rel) => ({ rel, pack: await fetchPackWithRetry(paths.packUrl(rel), 1) }))
  );
  const validPacks = packEntries
    .map((e) => e.pack)
    .filter((p): p is CompactWordPackFile => p !== null);
  const missingRels = packEntries
    .filter((e) => e.pack === null)
    .map((e) => paths.packUrl(e.rel));

  const result = await upsertContentJson(indexJson, validPacks);
  return { importedCount: result.importedCount, missingRels };
}

const PENDING_PACKS_KEY = 'joy_pending_packs';

async function fetchPackWithRetry(urlOrRel: string, retries = 1): Promise<CompactWordPackFile | null> {
  const url = urlOrRel.startsWith('/') ? urlOrRel : `/data/${urlOrRel}`;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const pr = await fetch(url);
      if (pr.ok) {
        const json = (await pr.json()) as unknown;
        if (isCompactPackFile(json)) return json;
      }
    } catch {
      // retry below
    }
  }
  return null;
}

function readPendingPacks(): string[] {
  try {
    const raw = localStorage.getItem(PENDING_PACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writePendingPacks(pending: string[]): void {
  try {
    if (pending.length === 0) {
      localStorage.removeItem(PENDING_PACKS_KEY);
    } else {
      localStorage.setItem(PENDING_PACKS_KEY, JSON.stringify(pending));
    }
  } catch {
    // ignore storage errors
  }
}

export async function bootstrapDatabase(
  now = new Date(),
  onProgress?: (percent: number, label: string) => void
): Promise<{
  settings: UserSettings;
  wordCount: number;
}> {
  onProgress?.(20, 'باز کردن حافظهٔ محلی');
  const settings = await ensureSettings(now);

  onProgress?.(38, 'آماده‌سازی برنامهٔ درسی');
  // Seed curriculum tables (seasons, missions, grammar, stories) idempotently
  await db.transaction(
    'rw',
    [db.seasons, db.season_missions, db.grammar_points, db.stories],
    async () => {
      await db.seasons.bulkPut(SEASONS_SEED);
      await db.season_missions.bulkPut(SEASON_MISSIONS_SEED);
      await db.grammar_points.bulkPut(GRAMMAR_POINTS_SEED);
      await db.stories.bulkPut(STORIES_SEED);
    }
  );

  // Register all bundled courses (e.g. English & Italian) so they appear immediately in the switcher
  for (const profile of COURSE_REGISTRY) {
    if (!profile.bundled) continue;
    const existingCourse = await db.courses.get(profile.id);
    if (!existingCourse) {
      await db.courses.put({
        id: profile.id,
        source_language: profile.sourceLanguage,
        target_language: profile.targetLanguage,
        title_fa: profile.titleFa,
        content_version: 'available',
      });
    }
  }

  // Ensure the active course has its latest bundled compact v4 pack loaded (upgrades old starter packs safely)
  const activeProfile = getCourseProfile(settings.current_course_id || DEFAULT_COURSE_ID);
  const existingActiveCourse = await db.courses.get(activeProfile.id);
  const activeWordCount = await db.words.where('course_id').equals(activeProfile.id).count();
  const needsActiveBundle =
    activeWordCount === 0 ||
    (Boolean(activeProfile.bundledVersion) &&
      existingActiveCourse?.content_version !== activeProfile.bundledVersion);

  let wordCount = activeWordCount;
  if (needsActiveBundle && activeProfile.bundled) {
    onProgress?.(
      58,
      `دریافت واژگان ${activeProfile.nativeName} (${activeProfile.bundledWordCount?.toLocaleString('fa-IR') ?? '۷٬۰۰۰'})`
    );
    try {
      const result = await loadCourseBundle(activeProfile.id);
      wordCount = result.importedCount;
      writePendingPacks(result.missingRels);
    } catch {
      // Fallback only if starter en-fa index cannot be fetched on an empty database
      if (activeWordCount === 0 && activeProfile.id === DEFAULT_COURSE_ID) {
        const response = await fetch('/data/language_words_2000_enriched_v3.json');
        if (!response.ok) {
          throw new Error('فایل واژگان اولیه یافت نشد.');
        }
        const json = (await response.json()) as RawWordsFileV3;
        const result = await upsertContentJson(json);
        wordCount = result.importedCount;
      }
    }

    // Seed 4 gentle starter familiar words ONLY on a brand-new install with no progress
    const progressCount = await db.user_word_progress.count();
    if (progressCount === 0 && activeProfile.id === DEFAULT_COURSE_ID) {
      const seedWarmups = [1, 2, 3, 4];
      const yesterday = new Date(now.getTime() - 86400000).toISOString();
      const tomorrow = new Date(now.getTime() + 86400000 * 3).toISOString();
      const initialProgresses: UserWordProgress[] = seedWarmups.map((id) => ({
        ...createInitialProgress(id),
        status: 'review',
        stability: 4.5,
        reps: 2,
        recognition_score: 75,
        production_score: 40,
        listening_score: 55,
        weakest_skill: 'production',
        last_review_at: yesterday,
        due_at: tomorrow,
      }));
      await db.user_word_progress.bulkPut(initialProgresses);
    }
  } else {
    // Auto-heal any level pack that failed transiently during an earlier launch
    const pendingRels = readPendingPacks();
    if (pendingRels.length > 0) {
      const healed = await Promise.all(
        pendingRels.map(async (rel) => ({ rel, pack: await fetchPackWithRetry(rel, 1) }))
      );
      const stillMissing: string[] = [];
      for (const item of healed) {
        if (item.pack) {
          await upsertCompactPack(item.pack);
        } else {
          stillMissing.push(item.rel);
        }
      }
      writePendingPacks(stillMissing);
    }
  }

  // Auto-archive stale phrases (>30 days unused)
  const phrases = await db.saved_phrases.toArray();
  const checkedPhrases = autoArchiveStalePhrases(phrases, now);
  const changed = checkedPhrases.filter((p, idx) => p.status !== phrases[idx]?.status);
  if (changed.length > 0) {
    await db.saved_phrases.bulkPut(changed);
  }

  // Expire sessions paused > 2h or from an older learning day into partial_completed
  const openSessions = await db.sessions
    .where('status')
    .anyOf(['active', 'paused_resumable'])
    .toArray();
  const expired: SessionRecord[] = [];
  for (const s of openSessions) {
    if (!isSessionResumable(s, now, settings.day_boundary_hour)) {
      expired.push({
        ...s,
        status: 'partial_completed',
        ended_at: now.toISOString(),
      });
    }
  }
  if (expired.length > 0) {
    await db.sessions.bulkPut(expired);
  }

  onProgress?.(94, 'چینش صفحهٔ امروز');
  return { settings, wordCount };
}

export async function getHydratedWord(wordId: number): Promise<HydratedWord | null> {
  const word = await db.words.get(wordId);
  if (!word) return null;
  const [examples, prons, media, progress, note] = await Promise.all([
    db.word_examples.where('word_id').equals(wordId).sortBy('order'),
    db.word_pronunciations.where('word_id').equals(wordId).toArray(),
    db.media_assets.get(wordId),
    db.user_word_progress.get(wordId),
    db.user_word_notes.get(wordId),
  ]);
  return {
    word,
    examples,
    pronunciations: {
      us: prons.find((p) => p.locale === 'us') ?? null,
      uk: prons.find((p) => p.locale === 'uk') ?? null,
    },
    media: media ?? null,
    progress: progress ?? null,
    note: note ?? null,
  };
}

export async function saveProgressAndEvent(
  progress: UserWordProgress,
  event?: ReviewEvent
): Promise<void> {
  await db.transaction('rw', [db.user_word_progress, db.review_events, db.sync_queue], async () => {
    await db.user_word_progress.put(progress);
    if (event) {
      await db.review_events.put(event);
      await db.sync_queue.put({
        id: `sq_${event.id}`,
        table: 'review_events',
        record_id: event.id,
        payload: event,
        created_at: event.created_at,
        attempts: 0,
      });
    }
  });
}

export async function saveUserWordNote(wordId: number, personalSentence: string, keywordFa: string): Promise<UserWordNote> {
  const note: UserWordNote = {
    word_id: wordId,
    personal_sentence: personalSentence.trim(),
    keyword_fa: keywordFa.trim(),
    updated_at: new Date().toISOString(),
  };
  await db.user_word_notes.put(note);
  return note;
}

export async function saveSessionAtomic(session: SessionRecord): Promise<void> {
  await db.sessions.put(session);
}

/**
 * Single IndexedDB readwrite transaction covering session state, word progress,
 * review event, and sync_queue to eliminate split-brain on mobile tab kills.
 */
export async function commitCardStepAtomic(params: {
  session: SessionRecord;
  progress?: UserWordProgress | null;
  reviewEvent?: ReviewEvent | null;
  deleteReviewEventId?: string | null;
}): Promise<void> {
  const { session, progress, reviewEvent, deleteReviewEventId } = params;
  await db.transaction(
    'rw',
    [db.sessions, db.user_word_progress, db.review_events, db.sync_queue],
    async () => {
      await db.sessions.put(session);
      if (progress) {
        await db.user_word_progress.put(progress);
      }
      if (deleteReviewEventId) {
        await db.review_events.delete(deleteReviewEventId);
        await db.sync_queue.delete(`sq_${deleteReviewEventId}`);
      }
      if (reviewEvent) {
        await db.review_events.put(reviewEvent);
        await db.sync_queue.put({
          id: `sq_${reviewEvent.id}`,
          table: 'review_events',
          record_id: reviewEvent.id,
          payload: reviewEvent,
          created_at: reviewEvent.created_at,
          attempts: 0,
        });
      }
    }
  );
}

/**
 * Commits dynamic soft-reschedule updates, session record, and resets the
 * sessions_since_soft_reschedule counter atomically.
 */
export async function commitSoftRescheduleAtomic(params: {
  session: SessionRecord;
  updatedProgress: UserWordProgress[];
  events: ReviewEvent[];
  learningDay: string;
}): Promise<UserSettings | null> {
  const { session, updatedProgress, events, learningDay } = params;
  let updatedSettings: UserSettings | null = null;
  await db.transaction(
    'rw',
    [db.sessions, db.user_word_progress, db.review_events, db.sync_queue, db.user_settings],
    async () => {
      if (updatedProgress.length > 0) {
        await db.user_word_progress.bulkPut(updatedProgress);
      }
      if (events.length > 0) {
        await db.review_events.bulkPut(events);
        await db.sync_queue.bulkPut(
          events.map((ev) => ({
            id: `sq_${ev.id}`,
            table: 'review_events',
            record_id: ev.id,
            payload: ev,
            created_at: ev.created_at,
            attempts: 0,
          }))
        );
      }
      await db.sessions.put(session);
      const current = await db.user_settings.get('default');
      if (current) {
        updatedSettings = {
          ...current,
          last_soft_reschedule_day: learningDay,
          sessions_since_soft_reschedule: 0,
          updated_at: new Date().toISOString(),
        };
        await db.user_settings.put(updatedSettings);
      }
    }
  );
  return updatedSettings;
}

export async function getResumableSession(now: Date, boundaryHour: number): Promise<SessionRecord | null> {
  const candidates = await db.sessions
    .where('status')
    .anyOf(['paused_resumable', 'active'])
    .reverse()
    .sortBy('started_at');
  for (const s of candidates.reverse()) {
    if (isSessionResumable(s, now, boundaryHour)) {
      return s;
    }
  }
  return null;
}

export async function recordSessionCompletion(session: SessionRecord, now: Date, settings: UserSettings): Promise<UserSettings> {
  // Early exits (< 3 answered cards) are saved as partial_completed and do not pollute active_days or counters
  if (session.status !== 'completed') {
    return settings;
  }

  const today = getLearningDay(now, settings.day_boundary_hour);
  const activeDaysSet = new Set(settings.active_days);
  const prevLast = settings.last_active_learning_day;
  const absenceDays = prevLast ? diffLearningDays(prevLast, today) : 0;
  let returnDaysCount = settings.return_days_count;
  if (absenceDays >= 3 && !activeDaysSet.has(today)) {
    returnDaysCount += 1;
  }
  activeDaysSet.add(today);

  const prevSinceSoft =
    typeof settings.sessions_since_soft_reschedule === 'number' &&
    Number.isFinite(settings.sessions_since_soft_reschedule)
      ? settings.sessions_since_soft_reschedule
      : 0;
  const nextSinceSoft = session.is_return_session ? 1 : prevSinceSoft + 1;

  const updatedSettings = await updateSettings({
    last_active_learning_day: today,
    active_days: Array.from(activeDaysSet).sort(),
    return_days_count: returnDaysCount,
    last_soft_reschedule_day: session.is_return_session ? today : settings.last_soft_reschedule_day,
    sessions_since_soft_reschedule: nextSinceSoft,
  });
  return updatedSettings;
}

export async function saveMissionAttempt(attempt: MissionAttemptRecord): Promise<void> {
  await db.mission_attempts.put(attempt);
}

export async function upsertSavedPhrase(phrase: SavedPhrase): Promise<void> {
  await db.saved_phrases.put(phrase);
}

export async function exportProgressBackup(): Promise<string> {
  const [settings, progress, notes, events, phrases, sessions, missions] = await Promise.all([
    db.user_settings.toArray(),
    db.user_word_progress.toArray(),
    db.user_word_notes.toArray(),
    db.review_events.toArray(),
    db.saved_phrases.toArray(),
    db.sessions.toArray(),
    db.mission_attempts.toArray(),
  ]);

  return JSON.stringify(
    {
      backup_version: 1,
      exported_at: new Date().toISOString(),
      user_settings: settings,
      user_word_progress: progress,
      user_word_notes: notes,
      review_events: events,
      saved_phrases: phrases,
      sessions,
      mission_attempts: missions,
    },
    null,
    2
  );
}

export async function importProgressBackup(jsonText: string): Promise<{ restoredProgressCount: number }> {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || parsed.backup_version !== 1) {
    throw new Error('فایل پشتیبان معتبر نیست.');
  }

  const progress = Array.isArray(parsed.user_word_progress) ? (parsed.user_word_progress as UserWordProgress[]) : [];
  const notes = Array.isArray(parsed.user_word_notes) ? (parsed.user_word_notes as UserWordNote[]) : [];
  const events = Array.isArray(parsed.review_events) ? (parsed.review_events as ReviewEvent[]) : [];
  const phrases = Array.isArray(parsed.saved_phrases) ? (parsed.saved_phrases as SavedPhrase[]) : [];
  const sessions = Array.isArray(parsed.sessions) ? (parsed.sessions as SessionRecord[]) : [];
  const missions = Array.isArray(parsed.mission_attempts) ? (parsed.mission_attempts as MissionAttemptRecord[]) : [];
  const settingsArr = Array.isArray(parsed.user_settings) ? (parsed.user_settings as UserSettings[]) : [];

  await db.transaction(
    'rw',
    [
      db.user_settings,
      db.user_word_progress,
      db.user_word_notes,
      db.review_events,
      db.saved_phrases,
      db.sessions,
      db.mission_attempts,
    ],
    async () => {
      if (settingsArr.length > 0) await db.user_settings.bulkPut(settingsArr);
      if (progress.length > 0) await db.user_word_progress.bulkPut(progress);
      if (notes.length > 0) await db.user_word_notes.bulkPut(notes);
      if (events.length > 0) await db.review_events.bulkPut(events);
      if (phrases.length > 0) await db.saved_phrases.bulkPut(phrases);
      if (sessions.length > 0) await db.sessions.bulkPut(sessions);
      if (missions.length > 0) await db.mission_attempts.bulkPut(missions);
    }
  );

  return { restoredProgressCount: progress.length };
}
