-- joy Personal Language App — Supabase PostgreSQL Schema & Row Level Security
-- Safe sync model: static content tables are versioned separately from personal user progress.

create extension if not exists "pgcrypto";

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'system',
  accent text not null default 'us',
  day_boundary_hour int not null default 4,
  rest_days int[] not null default array[5],
  reminder_hour int not null default 9,
  reminder_enabled boolean not null default false,
  new_words_cap_normal int not null default 5,
  show_vulgar boolean not null default false,
  current_season_id int not null default 1,
  season_start_day text not null,
  goal_fa text not null default '',
  interest_topic text not null default 'daily_routine',
  updated_at timestamptz not null default now()
);

create table if not exists public.user_word_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  word_id int not null,
  course_id text not null default 'en-fa',
  status text not null default 'new',
  stability double precision not null default 0,
  difficulty double precision not null default 5,
  retrievability double precision not null default 1,
  reps int not null default 0,
  lapses int not null default 0,
  consecutive_failures int not null default 0,
  last_review_at timestamptz,
  due_at timestamptz,
  schedule_source text not null default 'fsrs',
  recognition_score int not null default 0,
  production_score int not null default 0,
  listening_score int not null default 0,
  weakest_skill text not null default 'recognition',
  treatment_type text,
  mastered_skip_at timestamptz,
  next_mastered_check_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, word_id)
);

create table if not exists public.user_word_notes (
  user_id uuid not null references auth.users(id) on delete cascade,
  word_id int not null,
  personal_sentence text not null default '',
  keyword_fa text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, word_id)
);

create table if not exists public.review_events (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  word_id int not null,
  course_id text not null default 'en-fa',
  rating int not null check (rating between 1 and 4),
  skill text not null,
  is_correct boolean not null,
  response_ms int not null default 0,
  event_type text not null,
  learning_day text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.saved_phrases (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text not null default 'en-fa',
  phrase_en text not null,
  translation_fa text not null,
  source_story_id text,
  word_ids int[] not null default '{}',
  status text not null default 'active',
  created_at timestamptz not null default now(),
  last_practiced_at timestamptz
);

create table if not exists public.mission_attempts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  season_id int not null,
  day_marker int not null check (day_marker in (1, 30, 60, 90)),
  prompt_en text not null,
  user_response text not null,
  self_rating text not null,
  quiet_mode_used text not null,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security across all user tables
alter table public.user_settings enable row level security;
alter table public.user_word_progress enable row level security;
alter table public.user_word_notes enable row level security;
alter table public.review_events enable row level security;
alter table public.saved_phrases enable row level security;
alter table public.mission_attempts enable row level security;

-- Owner-only policies
create policy "owner_user_settings" on public.user_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "owner_user_word_progress" on public.user_word_progress
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "owner_user_word_notes" on public.user_word_notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "owner_review_events" on public.review_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "owner_saved_phrases" on public.saved_phrases
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "owner_mission_attempts" on public.mission_attempts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
