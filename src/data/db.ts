import Dexie, { Table } from 'dexie';
import {
  CourseRecord,
  GrammarPointRecord,
  MediaAssetRecord,
  MissionAttemptRecord,
  MovieItemRecord,
  ReviewEvent,
  SavedPhrase,
  SeasonMissionRecord,
  SeasonRecord,
  SessionRecord,
  StoryRecord,
  SyncQueueItem,
  UserSettings,
  UserWordNote,
  UserWordProgress,
  WordExampleRecord,
  WordPronunciationRecord,
  WordRecord,
} from '../types';

export interface ContentIdMapRecord {
  old_id: number;
  new_id: number;
  migrated_at: string;
}

export class JoyDatabase extends Dexie {
  courses!: Table<CourseRecord, string>;
  words!: Table<WordRecord, number>;
  word_examples!: Table<WordExampleRecord, string>;
  word_pronunciations!: Table<WordPronunciationRecord, string>;
  media_assets!: Table<MediaAssetRecord, number>;
  user_word_progress!: Table<UserWordProgress, number>;
  user_word_notes!: Table<UserWordNote, number>;
  review_events!: Table<ReviewEvent, string>;
  saved_phrases!: Table<SavedPhrase, string>;
  seasons!: Table<SeasonRecord, number>;
  season_missions!: Table<SeasonMissionRecord, string>;
  grammar_points!: Table<GrammarPointRecord, string>;
  stories!: Table<StoryRecord, string>;
  sessions!: Table<SessionRecord, string>;
  mission_attempts!: Table<MissionAttemptRecord, string>;
  sync_queue!: Table<SyncQueueItem, string>;
  content_id_map!: Table<ContentIdMapRecord, number>;
  movie_items!: Table<MovieItemRecord, string>;
  user_settings!: Table<UserSettings, string>;

  constructor() {
    super('joy_language_db');
    this.version(1).stores({
      courses: 'id',
      words: 'id, course_id, word, cefr, rank_order, is_active, is_vulgar',
      word_examples: 'id, word_id',
      word_pronunciations: 'id, word_id, locale',
      media_assets: 'word_id, cache_status',
      user_word_progress: 'word_id, course_id, status, due_at, schedule_source, next_mastered_check_at',
      user_word_notes: 'word_id',
      review_events: 'id, word_id, learning_day, created_at, synced',
      saved_phrases: 'id, course_id, status, created_at',
      seasons: 'id, course_id',
      season_missions: 'id, season_id',
      grammar_points: 'id, course_id, season_id',
      stories: 'id, course_id, season_id, topic_key',
      sessions: 'id, course_id, learning_day, status, started_at',
      mission_attempts: 'id, season_id, day_marker, created_at',
      sync_queue: 'id, table, created_at',
      content_id_map: 'old_id',
      user_settings: 'id',
    });
    this.version(2).stores({
      courses: 'id',
      words: 'id, course_id, word, cefr, rank_order, is_active, is_vulgar',
      word_examples: 'id, word_id',
      word_pronunciations: 'id, word_id, locale',
      media_assets: 'word_id, cache_status',
      user_word_progress: 'word_id, course_id, status, due_at, schedule_source, next_mastered_check_at',
      user_word_notes: 'word_id',
      review_events: 'id, word_id, learning_day, created_at, synced',
      saved_phrases: 'id, course_id, status, created_at',
      seasons: 'id, course_id',
      season_missions: 'id, season_id',
      grammar_points: 'id, course_id, season_id',
      stories: 'id, course_id, season_id, topic_key',
      sessions: 'id, course_id, learning_day, status, started_at',
      mission_attempts: 'id, season_id, day_marker, created_at',
      sync_queue: 'id, table, created_at',
      content_id_map: 'old_id',
      movie_items: 'id, course_id, updated_at',
      user_settings: 'id',
    });
  }
}

export const db = new JoyDatabase();
