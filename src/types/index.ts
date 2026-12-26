export type LanguageCode = 'en' | 'fa';
export type EnergyMode = 'tired' | 'normal' | 'energetic';
export type QuietMode = 'normal' | 'quiet' | 'silent';
export type AccentLocale = 'us' | 'uk';
export type VoiceEngineId = 'device' | 'kitten-nano';
export type EnglishKittenVoiceId =
  | 'eleanor'
  | 'martha'
  | 'serena'
  | 'iris'
  | 'grace'
  | 'edith'
  | 'otis'
  | 'vincent'
  | 'max'
  | 'danny';
export type ItalianVoiceId = 'francesca' | 'alessandro' | 'giorgio' | 'davide';
export type ThemeMode = 'light' | 'dark' | 'system';
export type FsrsRating = 1 | 2 | 3 | 4;
export type SkillType = 'recognition' | 'production' | 'listening';
export type WordStatus = 'new' | 'learning' | 'review' | 'mastered_skip' | 'parked';
export type ScheduleSource = 'fsrs' | 'manual' | 'soft_reschedule' | 'mastered_check';
export type StubbornTreatmentType =
  | 'personal_sentence'
  | 'keyword_fa'
  | 'confusable_compare'
  | 'fresh_image'
  | 'context_audio';

// ==========================================
// Raw Input JSON v3 Contract (Section 9 & 15)
// ==========================================
export interface RawExampleV3 {
  en: string;
  fa: string;
}

export interface RawImageV3 {
  url: string | null;
  page_url: string | null;
  alt: string | null;
  license: string | null;
  credit: string | null;
  local_path: string | null;
}

export interface RawPronunciationLicenseV3 {
  name: string;
  url: string;
}

export interface RawPronunciationV3 {
  ipa: string | null;
  audio_url: string | null;
  audio_locale: string | null;
  source: string | null;
  license: RawPronunciationLicenseV3 | string | null;
  source_url: string | null;
  status: string;
  fallback_tts: boolean;
  fallback_reason: string | null;
  checked_at: string | null;
}

export interface RawLevelV3 {
  cefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  source: string;
  confidence: 'exact_word' | 'estimated_rank' | string;
  frequency_band: string;
  matched_part_of_speech?: string | null;
}

export interface RawWordV3 {
  id: number;
  word: string;
  rank_range: string;
  part_of_speech: string[];
  translation_fa: string;
  explanation_fa: string;
  examples: RawExampleV3[];
  is_vulgar: boolean;
  content_rating: string;
  image: RawImageV3;
  pronunciation: RawPronunciationV3;
  collocations: string[];
  forms: string[];
  level: RawLevelV3;
  tags: string[];
  mnemonic_fa?: string | null;
  confusables?: number[] | null;
}

export interface RawWordsFileV3 {
  schema_version: number;
  language_pair: { source: string; target: string };
  source_language: string;
  target_language: string;
  word_count: number;
  enriched_at: string;
  pronunciation_source: string;
  level_source: string;
  words: RawWordV3[];
}

// ==========================================
// Internal Database Schema (Section 8 & 14)
// ==========================================
export interface CourseRecord {
  id: string; // e.g. 'en-fa'
  source_language: string;
  target_language: string;
  title_fa: string;
  content_version: string;
}

export interface WordRecord {
  id: number;
  course_id: string;
  word: string;
  rank_range: string;
  rank_order: number;
  part_of_speech: string[];
  translation_fa: string;
  explanation_fa: string;
  is_vulgar: boolean;
  content_rating: string;
  cefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  cefr_source: string;
  cefr_confidence: string;
  frequency_band: string;
  collocations: string[];
  forms: string[];
  tags: string[];
  mnemonic_fa: string | null;
  confusables: number[] | null;
  is_active: boolean;
}

export interface WordExampleRecord {
  id: string; // `${word_id}:${order}`
  word_id: number;
  order: number;
  en: string;
  fa: string;
}

export interface WordPronunciationRecord {
  id: string; // `${word_id}:${locale}`
  word_id: number;
  locale: AccentLocale;
  ipa: string | null;
  audio_url: string | null;
  local_path: string | null;
  source: string | null;
  source_url: string | null;
  status: 'api_us' | 'api_uk' | 'missing' | 'tts_only' | string;
  fallback_tts: boolean;
  fallback_reason: string | null;
  checked_at: string | null;
}

export interface MediaAssetRecord {
  word_id: number;
  url: string | null;
  page_url: string | null;
  alt: string | null;
  license: string | null;
  credit: string | null;
  local_path: string | null;
  cache_status: 'none' | 'cached' | 'failed';
  updated_at: string;
}

export interface UserWordProgress {
  word_id: number;
  course_id: string;
  status: WordStatus;
  stability: number;
  difficulty: number;
  retrievability: number;
  reps: number;
  lapses: number;
  consecutive_failures: number;
  last_review_at: string | null;
  due_at: string | null;
  schedule_source: ScheduleSource;
  recognition_score: number; // 0..100
  production_score: number; // 0..100
  listening_score: number; // 0..100
  weakest_skill: SkillType;
  treatment_type: StubbornTreatmentType | null;
  mastered_skip_at: string | null;
  next_mastered_check_at: string | null;
  parked_at?: string | null;
  last_stubborn_shown_at?: string | null;
  updated_at: string;
}

export interface UserWordNote {
  word_id: number;
  personal_sentence: string;
  keyword_fa: string;
  updated_at: string;
}

export interface ReviewEvent {
  id: string;
  word_id: number;
  course_id: string;
  rating: FsrsRating;
  skill: SkillType;
  is_correct: boolean;
  response_ms: number;
  event_type: 'review' | 'soft_reschedule' | 'manual_defer' | 'mastered_skip' | 'parked_treatment' | 'mastered_check';
  skipped_fsrs?: boolean;
  effective_kind?: SessionExerciseKind;
  learning_day: string;
  created_at: string;
  synced: boolean;
}

export interface SavedPhrase {
  id: string;
  course_id: string;
  phrase_en: string;
  translation_fa: string;
  context_note?: string | null;
  source_story_id: string | null;
  word_ids: number[];
  status: 'active' | 'archived';
  created_at: string;
  last_practiced_at: string | null;
  leitner_box?: 1 | 2 | 3 | 4 | 5;
  due_at?: string | null;
  reps?: number;
  lapses?: number;
  last_result?: 'correct' | 'wrong' | null;
  graduated_at?: string | null;
  stability?: number;
  difficulty?: number;
  consecutive_failures?: number;
  schedule_source?: 'fsrs' | 'leitner';
  updated_at?: string;
}

export interface SeasonRecord {
  id: number;
  course_id: string;
  title_fa: string;
  capability_fa: string;
  week4_title_fa: string;
  theme_gradient: string;
  topics: { key: string; title_fa: string }[];
}

export interface SeasonMissionRecord {
  id: string;
  season_id: number;
  title_fa: string;
  prompt_fa: string;
  prompt_en: string;
  sample_answer_en: string;
  key_phrases: string[];
}

export interface GrammarPointRecord {
  id: string;
  course_id: string;
  season_id: number;
  cefr: string;
  title_fa: string;
  explanation_fa: string;
  examples: { en: string; fa: string }[];
  drill_prompt_fa: string;
  drill_sentence_before: string;
  drill_sentence_after: string;
  drill_answer: string;
  drill_options: string[];
}

export interface StoryParagraph {
  id: string;
  en: string;
  fa: string;
  phrases: { en: string; fa: string; word_id?: number }[];
}

export interface StoryRecord {
  id: string;
  course_id: string;
  season_id: number;
  topic_key: string;
  topic_title_fa: string;
  title_en: string;
  title_fa: string;
  cefr: string;
  duration_min: number;
  word_ids: number[];
  paragraphs: StoryParagraph[];
}

export interface MovieItemRecord {
  id: string;
  course_id: string;
  title: string;
  source_type: 'file' | 'url';
  url: string | null;
  file_name: string | null;
  last_position_sec: number;
  primary_sub_name: string | null;
  primary_sub_raw: string | null;
  persian_sub_name: string | null;
  persian_sub_raw: string | null;
  primary_offset_sec: number;
  persian_offset_sec: number;
  updated_at: string;
}

export type SessionExerciseKind =
  | 'warmup_win'
  | 'recognition'
  | 'cloze'
  | 'spelling'
  | 'speaking'
  | 'sentence_order'
  | 'listening_discriminate'
  | 'shadowing'
  | 'quiet_syllable_ipa'
  | 'new_word_intro'
  | 'mastered_check'
  | 'stubborn_treatment'
  | 'grammar_drill'
  | 'mission_wrap';

export interface SessionItemRecord {
  id: string;
  session_id: string;
  order: number;
  kind: SessionExerciseKind;
  base_kind?: SessionExerciseKind;
  word_id: number | null;
  grammar_id: string | null;
  skill: SkillType;
  prompt_fa: string;
  completed: boolean;
  is_correct: boolean | null;
  rating: FsrsRating | null;
  skipped_mastered: boolean;
  deferred_days: number | null;
  parked_stubborn: boolean;
  answered_at: string | null;
}

export interface SessionRecord {
  id: string;
  course_id: string;
  season_id: number;
  learning_day: string;
  status: 'active' | 'paused_resumable' | 'completed' | 'partial_completed';
  energy: EnergyMode;
  quiet_mode: QuietMode;
  started_at: string;
  paused_at: string | null;
  ended_at: string | null;
  last_activity_at?: string | null;
  elapsed_active_ms: number;
  time_budget_sec: number;
  current_index: number;
  is_return_session: boolean;
  is_consolidation_week: boolean;
  correct_count: number;
  answered_count: number;
  produced_count: number;
  new_words_learned: number;
  fsrs_committed_word_ids?: number[];
  fsrs_failed_word_ids?: number[];
  capability_summary_fa: string | null;
  items: SessionItemRecord[];
}

export interface MissionAttemptRecord {
  id: string;
  season_id: number;
  day_marker: 1 | 30 | 60 | 90;
  prompt_en: string;
  user_response: string;
  self_rating: 'ready' | 'needs_practice';
  quiet_mode_used: QuietMode;
  created_at: string;
}

export interface SyncQueueItem {
  id: string;
  table: string;
  record_id: string;
  payload: unknown;
  created_at: string;
  attempts: number;
}

export interface UserSettings {
  id: 'default';
  theme: ThemeMode;
  accent: AccentLocale;
  day_boundary_hour: number; // default 4 (4:00 AM)
  rest_days: number[]; // 0=Sun..6=Sat
  reminder_hour: number;
  reminder_enabled: boolean;
  new_words_cap_normal: number;
  show_vulgar: boolean;
  quiet_default_by_period: {
    morning: QuietMode;
    afternoon: QuietMode;
    evening: QuietMode;
    night: QuietMode;
  };
  reduced_motion: boolean;
  goal_fa: string;
  interest_topic: string;
  preferred_time_fa: string;
  onboarding_done: boolean;
  display_name?: string;
  current_course_id?: string;
  voice_engine?: VoiceEngineId;
  english_voice?: EnglishKittenVoiceId;
  italian_voice?: ItalianVoiceId;
  current_season_id: number;
  season_start_day: string;
  content_version: string;
  last_sync_at: string | null;
  updated_at?: string;
  last_active_learning_day: string | null;
  last_soft_reschedule_day: string | null;
  sessions_since_soft_reschedule?: number;
  return_days_count: number;
  active_days: string[];
  leitner_free_review_days?: Record<string, string>;
}

export interface HydratedWord {
  word: WordRecord;
  examples: WordExampleRecord[];
  pronunciations: {
    us: WordPronunciationRecord | null;
    uk: WordPronunciationRecord | null;
  };
  media: MediaAssetRecord | null;
  progress: UserWordProgress | null;
  note: UserWordNote | null;
}
