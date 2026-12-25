import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { AppErrorScreen, AppSplashScreen } from './components/AppSplashScreen';
import {
  PhraseQueueSheet,
  ProgressMirrorSheet,
  QuickLevelCheckSheet,
} from './components/JoySheets';
import { LiquidGlassNav, NavTab } from './components/LiquidGlassNav';
import { OnboardingWizard } from './components/OnboardingWizard';
import { LookupTermRequest, WordDetailSheet } from './components/WordDetailSheet';
import { db } from './data/db';
import {
  bootstrapDatabase,
  getHydratedWord,
  getResumableSession,
  loadCourseBundle,
  saveProgressAndEvent,
  saveSessionAtomic,
  updateSettings,
  upsertSavedPhrase,
} from './data/repository';
import {
  DEFAULT_COURSE_ID,
  filterRecordsByCourse,
  getCourseProfile,
} from './domain/courses';
import { diffLearningDays, getLearningDay, getTimePeriod } from './domain/dayBoundary';
import { summarizeLeitnerBoxes } from './domain/leitner';
import { buildLexiconSearchIndex } from './domain/lexiconIndex';
import { evaluateLoadGovernor, softRescheduleQueue } from './domain/loadGovernor';
import { getActivePhrases } from './domain/phraseQueue';
import { buildSessionPlan } from './domain/sessionPlanner';
import { LeitnerView } from './features/leitner/LeitnerView';
import { MovieView } from './features/movie/MovieView';
import { ProgressView } from './features/progress/ProgressView';
import { SessionView } from './features/session/SessionView';
import { TodayView } from './features/today/TodayView';
import { WordsAndSettingsView } from './features/words/WordsAndSettingsView';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { setActiveAudioCourse } from './services/audio';
import {
  AccentLocale,
  CourseRecord,
  EnergyMode,
  GrammarPointRecord,
  MissionAttemptRecord,
  QuietMode,
  ReviewEvent,
  SavedPhrase,
  SeasonMissionRecord,
  SeasonRecord,
  SessionRecord,
  UserSettings,
  UserWordProgress,
  WordRecord,
} from './types';
import { toFaDigits } from './utils/persian';

interface ToastState {
  id: number;
  message: string;
  undoAction: (() => void) | null;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [loading, setLoading] = useState(true);
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashExiting, setSplashExiting] = useState(false);
  const [loadProgress, setLoadProgress] = useState(14);
  const [loadStageLabel, setLoadStageLabel] = useState('در حال شروع...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [courses, setCourses] = useState<CourseRecord[]>([]);
  const [seasons, setSeasons] = useState<SeasonRecord[]>([]);
  const [missions, setMissions] = useState<SeasonMissionRecord[]>([]);
  const [grammarPoints, setGrammarPoints] = useState<GrammarPointRecord[]>([]);
  const [words, setWords] = useState<WordRecord[]>([]);
  const [progressList, setProgressList] = useState<UserWordProgress[]>([]);
  const [reviewEvents, setReviewEvents] = useState<ReviewEvent[]>([]);
  const [savedPhrases, setSavedPhrases] = useState<SavedPhrase[]>([]);
  const [recentSessions, setRecentSessions] = useState<SessionRecord[]>([]);
  const [missionAttempts, setMissionAttempts] = useState<MissionAttemptRecord[]>([]);
  const [resumableSession, setResumableSession] = useState<SessionRecord | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [energy, setEnergy] = useState<EnergyMode>('normal');
  const [quietMode, setQuietMode] = useState<QuietMode>('normal');
  const [activeSession, setActiveSession] = useState<SessionRecord | null>(null);
  const [soundEffects, setSoundEffects] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('joy_sound_effects');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Modals / Bottom Sheets / Toast
  const [selectedWordId, setSelectedWordId] = useState<number | null>(null);
  const [lookupTerm, setLookupTerm] = useState<LookupTermRequest | null>(null);
  const [showPhraseQueue, setShowPhraseQueue] = useState(false);
  const [showQuickLevel, setShowQuickLevel] = useState(false);
  const [showTodayMirror, setShowTodayMirror] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showMovieView, setShowMovieView] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const triggerToast = useCallback((message: string, undoAction: (() => void) | null = null) => {
    setToast({ id: Date.now(), message, undoAction });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const loadAllState = useCallback(async (onBootProgress?: (pct: number, label: string) => void) => {
    const now = new Date();
    const { settings: loadedSettings } = await bootstrapDatabase(now, onBootProgress);
    const [
      allCourses,
      allSeasons,
      allMissions,
      allGrammar,
      allWords,
      allProgress,
      allEvents,
      allPhrases,
      allSessions,
      allMissionAttempts,
      resumable,
    ] = await Promise.all([
      db.courses.toArray(),
      db.seasons.orderBy('id').toArray(),
      db.season_missions.toArray(),
      db.grammar_points.toArray(),
      db.words.orderBy('rank_order').toArray(),
      db.user_word_progress.toArray(),
      db.review_events.toArray(),
      db.saved_phrases.toArray(),
      db.sessions.orderBy('started_at').reverse().limit(15).toArray(),
      db.mission_attempts.orderBy('created_at').reverse().toArray(),
      getResumableSession(now, loadedSettings.day_boundary_hour),
    ]);

    const activeCourseId = loadedSettings.current_course_id || DEFAULT_COURSE_ID;
    const courseWords = filterRecordsByCourse(allWords, activeCourseId);
    const courseSeasons = filterRecordsByCourse(allSeasons, activeCourseId);
    const courseGrammar = filterRecordsByCourse(allGrammar, activeCourseId);
    const courseProgress = filterRecordsByCourse(allProgress, activeCourseId);
    const courseEvents = filterRecordsByCourse(allEvents, activeCourseId);
    const coursePhrases = filterRecordsByCourse(allPhrases, activeCourseId);
    const courseSessions = filterRecordsByCourse(allSessions, activeCourseId);
    const courseSeasonIds = new Set(courseSeasons.map((s) => s.id));

    setSettings(loadedSettings);
    setCourses(allCourses);
    // Fall back to default starter curriculum only if a newly imported language lacks seasons yet
    setSeasons(courseSeasons.length > 0 ? courseSeasons : allSeasons);
    setMissions(
      courseSeasons.length > 0
        ? allMissions.filter((m) => courseSeasonIds.has(m.season_id))
        : allMissions
    );
    setGrammarPoints(courseGrammar);
    setWords(courseWords);
    setProgressList(courseProgress);
    setReviewEvents(courseEvents);
    setSavedPhrases(coursePhrases);
    setRecentSessions(courseSessions);
    setMissionAttempts(allMissionAttempts);
    setResumableSession(
      resumable && (resumable.course_id || DEFAULT_COURSE_ID) === activeCourseId ? resumable : null
    );

    const period = getTimePeriod(now);
    setQuietMode(loadedSettings.quiet_default_by_period[period] ?? 'normal');
  }, []);

  useEffect(() => {
    let active = true;
    const minSplashStart = Date.now();
    loadAllState((pct, label) => {
      if (!active) return;
      setLoadProgress(pct);
      setLoadStageLabel(label);
    })
      .then(() => {
        if (!active) return;
        setLoadProgress(100);
        setLoadStageLabel('آماده شد');
        const elapsed = Date.now() - minSplashStart;
        const holdMs = Math.max(0, 380 - elapsed);
        window.setTimeout(() => {
          if (!active) return;
          setLoading(false);
          setSplashExiting(true);
          window.setTimeout(() => {
            if (active) setSplashVisible(false);
          }, 360);
        }, holdMs);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg((err as Error).message || 'خطا در آماده‌سازی پایگاه داده');
        setLoading(false);
        setSplashVisible(false);
      });
    return () => {
      active = false;
    };
  }, [loadAllState]);

  const isDark = useMemo(() => {
    if (!settings) return false;
    const prefersDark =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    return settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
  }, [settings]);

  // Apply light/dark theme & reduced motion on <html>
  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.classList.toggle('reduced-motion', settings.reduced_motion);
  }, [settings, isDark]);

  const toggleSoundEffects = () => {
    setSoundEffects((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('joy_sound_effects', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleToggleTheme = async () => {
    if (!settings) return;
    const next = await updateSettings({ theme: isDark ? 'light' : 'dark' });
    setSettings(next);
  };

  const handleAccentChange = (accent: AccentLocale) => {
    setSettings((prev) => (prev ? { ...prev, accent } : prev));
  };

  const activeCourseId = settings?.current_course_id || DEFAULT_COURSE_ID;
  const activeCourse = useMemo(() => getCourseProfile(activeCourseId), [activeCourseId]);

  useEffect(() => {
    setActiveAudioCourse({
      langTagPrimary: activeCourse.ttsLocalePrimary,
      langTagSecondary: activeCourse.ttsLocaleSecondary,
      supportsLocalExampleTts: activeCourse.supportsLocalExampleTts,
      voiceEngine: settings?.voice_engine,
      englishVoice: settings?.english_voice,
      italianVoice: settings?.italian_voice,
    });
  }, [activeCourse, settings?.voice_engine, settings?.english_voice, settings?.italian_voice]);

  const handleSwitchCourse = async (courseId: string) => {
    if (!settings) return;
    const targetProfile = getCourseProfile(courseId);
    const existingCount = await db.words.where('course_id').equals(courseId).count();
    const existingCourse = await db.courses.get(courseId);
    const needsDownload =
      existingCount === 0 ||
      (Boolean(targetProfile.bundledVersion) &&
        existingCourse?.content_version !== targetProfile.bundledVersion);

    if (needsDownload && targetProfile.bundled) {
      triggerToast(`در حال بارگذاری بستهٔ «${targetProfile.nativeName}» (${toFaDigits(targetProfile.bundledWordCount ?? 7000)} واژه)...`);
      try {
        await loadCourseBundle(courseId);
      } catch (err) {
        triggerToast(
          err instanceof Error
            ? err.message
            : 'خطا در دانلود بستهٔ زبان. اینترنت خود را بررسی کنید.'
        );
        return;
      }
    }

    const next = await updateSettings({ current_course_id: courseId, current_season_id: 1 });
    setSettings(next);
    setActiveSession(null);
    await loadAllState();
    triggerToast(`دوره به «${targetProfile.titleFa}» تغییر کرد.`);
  };

  const handleChangeQuietMode = async (q: QuietMode) => {
    setQuietMode(q);
    if (!settings) return;
    const period = getTimePeriod(new Date());
    const nextMap = { ...settings.quiet_default_by_period, [period]: q };
    const updated = await updateSettings({ quiet_default_by_period: nextMap });
    setSettings(updated);
  };

  const handleCycleQuietMode = () => {
    const order: QuietMode[] = ['normal', 'quiet', 'silent'];
    const next = order[(order.indexOf(quietMode) + 1) % order.length];
    void handleChangeQuietMode(next);
    const msgs: Record<QuietMode, string> = {
      normal: 'صدا و تمرین گفتاری فعال شد',
      quiet: 'حالت بی‌صدا: تمرین‌های گفتاری به شنیدن و لمس تبدیل شدند',
      silent: 'حالت کاملاً ساکت: بدون نیاز به صدا یا صحبت',
    };
    triggerToast(msgs[next]);
  };

  // Derived fast in-memory lexicon search & O(1) lookup index (includes inflected forms)
  const lexiconIndex = useMemo(() => buildLexiconSearchIndex(words), [words]);
  const knownWordsSet = lexiconIndex.knownTerms;

  const progressMap = useMemo(
    () => new Map(progressList.map((p) => [p.word_id, p])),
    [progressList]
  );

  const currentSeason = useMemo(
    () => seasons.find((s) => s.id === (settings?.current_season_id ?? 1)) ?? seasons[0],
    [seasons, settings?.current_season_id]
  );

  const { seasonWeek, seasonProgressPercent, loadPlan } = useMemo(() => {
    const now = new Date();
    const boundary = settings?.day_boundary_hour ?? 4;
    const todayStr = getLearningDay(now, boundary);
    const seasonDays = settings
      ? Math.max(0, diffLearningDays(settings.season_start_day || todayStr, todayStr))
      : 0;
    const week = Math.min(4, Math.floor(seasonDays / 7) + 1);
    const activeCount = settings?.active_days.length ?? 0;
    const progressPct = Math.min(100, Math.max(12, Math.round(((seasonDays + activeCount * 1.5) / 28) * 100)));

    const absenceDays = settings?.last_active_learning_day
      ? Math.max(0, diffLearningDays(settings.last_active_learning_day, todayStr))
      : 0;

    const nowMs = now.getTime();
    const dueCount = progressList.filter(
      (p) =>
        (p.status === 'learning' || p.status === 'review') &&
        p.due_at &&
        new Date(p.due_at).getTime() <= nowMs
    ).length;

    const recentAccuracies = recentSessions
      .filter((s) => s.status === 'completed' || s.status === 'partial_completed')
      .slice(0, 2)
      .map((s) => (s.answered_count > 0 ? s.correct_count / s.answered_count : 0.85));

    const plan = evaluateLoadGovernor({
      energy,
      dueCount,
      absenceDays,
      recentSessionAccuracies: recentAccuracies,
      isConsolidationWeek: week >= 4,
      baseNewCapNormal: settings?.new_words_cap_normal ?? 5,
      sessionsSinceSoftReschedule: settings?.last_soft_reschedule_day ? 1 : 0,
    });

    return { seasonWeek: week, seasonProgressPercent: progressPct, loadPlan: plan };
  }, [settings, progressList, recentSessions, energy]);

  const activePhrasesCount = useMemo(
    () => getActivePhrases(savedPhrases).length,
    [savedPhrases]
  );

  const leitnerSummary = useMemo(
    () => summarizeLeitnerBoxes(savedPhrases, progressList, new Date()),
    [savedPhrases, progressList]
  );

  const startFreshSession = async () => {
    if (!settings) return;
    const now = new Date();
    const todayStr = getLearningDay(now, settings.day_boundary_hour);
    const localProgressMap = new Map<number, UserWordProgress>(progressMap);

    const nowMs = now.getTime();
    const dueProgress = progressList.filter(
      (p) =>
        (p.status === 'learning' || p.status === 'review') &&
        p.due_at &&
        new Date(p.due_at).getTime() <= nowMs
    );

    if (loadPlan.shouldSoftReschedule && dueProgress.length > loadPlan.softRescheduleKeepCount) {
      const wordsMap = new Map<number, WordRecord>();
      words.forEach((w) => wordsMap.set(w.id, w));
      const { updatedProgress } = softRescheduleQueue(
        dueProgress,
        wordsMap,
        now,
        settings.rest_days,
        settings.day_boundary_hour,
        loadPlan.softRescheduleKeepCount,
        14
      );
      for (const up of updatedProgress) {
        localProgressMap.set(up.word_id, up);
        await saveProgressAndEvent(up, {
          id: `ev_soft_${Date.now()}_${up.word_id}`,
          word_id: up.word_id,
          course_id: activeCourseId,
          rating: 3,
          skill: up.weakest_skill,
          is_correct: true,
          response_ms: 0,
          event_type: 'soft_reschedule',
          learning_day: todayStr,
          created_at: now.toISOString(),
          synced: false,
        });
      }
    }

    const session = buildSessionPlan({
      sessionId: `sess_${Date.now()}`,
      courseId: activeCourseId,
      seasonId: settings.current_season_id,
      learningDay: todayStr,
      energy,
      quietMode,
      plan: loadPlan,
      words,
      progressMap: localProgressMap,
      grammarPoints,
      now,
      showVulgar: settings.show_vulgar,
    });
    session.is_consolidation_week = seasonWeek >= 4;

    await saveSessionAtomic(session);
    setActiveSession(session);
  };

  const handleNavSelect = (tab: NavTab) => {
    if (tab === 'session_launch') {
      if (resumableSession) {
        setActiveSession({ ...resumableSession, status: 'active', paused_at: null });
      } else {
        void startFreshSession();
      }
      return;
    }
    setActiveTab(tab);
  };

  const openWordById = (id: number) => {
    setLookupTerm(null);
    setSelectedWordId(id);
  };

  const openWordByTerm = (req: LookupTermRequest) => {
    setSelectedWordId(null);
    setLookupTerm(req);
  };

  const handleArchivePhrase = async (phrase: SavedPhrase) => {
    await upsertSavedPhrase({ ...phrase, status: 'archived' });
    await loadAllState();
    triggerToast('عبارت آرشیو شد', () => {
      void upsertSavedPhrase({ ...phrase, status: 'active' }).then(() => loadAllState());
    });
  };

  const handleKeepPhrase = async (phrase: SavedPhrase) => {
    await upsertSavedPhrase({ ...phrase, last_practiced_at: new Date().toISOString() });
    await loadAllState();
    triggerToast(`«${phrase.phrase_en}» برای ۳۰ روز دیگر نگه داشته شد`);
  };

  if (loading && !settings) {
    return <AppSplashScreen progress={loadProgress} stageLabel={loadStageLabel} />;
  }

  if (errorMsg || !settings || !currentSeason) {
    return (
      <AppErrorScreen
        message={errorMsg || 'خطا در راه‌اندازی'}
        onRetry={() => window.location.reload()}
      />
    );
  }

  return (
    <div
      className={`relative min-h-[100dvh] w-full overflow-x-hidden transition-colors duration-500 bg-[#F7F8FC] text-zinc-900 dark:bg-[#0E1017] dark:text-zinc-100 ${
        settings.reduced_motion ? 'joy-reduced-motion' : ''
      }`}
    >
      {splashVisible && (
        <AppSplashScreen
          progress={loadProgress}
          stageLabel={loadStageLabel}
          exiting={splashExiting}
        />
      )}

      {/* Full-Bleed Animated Liquid Ambient Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className={`joy-blob-a absolute -top-24 -right-20 w-80 h-80 sm:w-96 sm:h-96 rounded-full blur-3xl transition-colors duration-700 ${
            loadPlan.isReturnSession
              ? 'bg-amber-300/38 dark:bg-amber-500/22'
              : 'bg-fuchsia-300/38 dark:bg-fuchsia-600/22'
          }`}
        />
        <div
          className={`joy-blob-b absolute top-40 -left-24 w-72 h-72 sm:w-96 sm:h-96 rounded-full blur-3xl transition-colors duration-700 ${
            loadPlan.isReturnSession
              ? 'bg-rose-300/32 dark:bg-rose-600/18'
              : 'bg-sky-300/38 dark:bg-indigo-600/24'
          }`}
        />
        <div className="joy-blob-a absolute -bottom-24 right-10 w-80 h-80 sm:w-[28rem] sm:h-[28rem] rounded-full blur-3xl bg-violet-200/50 dark:bg-violet-700/20" />
      </div>

      {/* Main App Shell or Full-Screen Session Flow */}
      {activeSession ? (
        <SessionView
          initialSession={activeSession}
          settings={settings}
          words={words}
          grammarPoints={grammarPoints}
          knownWordsSet={knownWordsSet}
          soundEffects={soundEffects}
          seasonTitle={currentSeason.title_fa}
          seasonProgressPercent={seasonProgressPercent}
          leitnerDueCount={leitnerSummary.totalDue}
          getWordHydrated={getHydratedWord}
          onQuietModeChange={(q) => void handleChangeQuietMode(q)}
          onAccentChange={handleAccentChange}
          onLookupTerm={openWordByTerm}
          onTriggerToast={triggerToast}
          onGoToLeitner={() => {
            setActiveSession(null);
            setActiveTab('leitner');
            void loadAllState();
          }}
          onExitSession={async () => {
            setActiveSession(null);
            setActiveTab('today');
            await loadAllState();
          }}
        />
      ) : showMovieView ? (
        <main
          key="movie"
          className="relative z-10 w-full max-w-[460px] md:max-w-[780px] lg:max-w-[960px] mx-auto px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-16"
        >
          <MovieView
            settings={settings}
            courseLabel={
              activeCourse.sourceLanguage === 'it'
                ? 'ایتالیایی'
                : activeCourse.sourceLanguage === 'en'
                ? 'انگلیسی'
                : activeCourse.nativeName
            }
            sourceLangCode={activeCourse.sourceLanguage}
            lexiconIndex={lexiconIndex}
            progressMap={progressMap}
            wordSheetOpen={selectedWordId !== null || Boolean(lookupTerm)}
            onOpenWord={openWordById}
            onLookupTerm={openWordByTerm}
            onClose={() => setShowMovieView(false)}
            onTriggerToast={triggerToast}
          />
        </main>
      ) : (
        <>
          <main
            key={activeTab}
            className="relative z-10 w-full max-w-[460px] md:max-w-[780px] lg:max-w-[920px] mx-auto px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-32"
          >
            {activeTab === 'today' && (
              <TodayView
                settings={settings}
                currentSeason={currentSeason}
                energy={energy}
                quietMode={quietMode}
                loadPlan={loadPlan}
                seasonWeek={seasonWeek}
                seasonProgressPercent={seasonProgressPercent}
                resumableSession={resumableSession}
                savedPhrasesCount={activePhrasesCount}
                leitnerDueCount={leitnerSummary.totalDue}
                leitnerTotalCount={leitnerSummary.totalCards}
                isDark={isDark}
                isOnline={isOnline}
                onEnergyChange={setEnergy}
                onCycleQuietMode={handleCycleQuietMode}
                onToggleTheme={() => void handleToggleTheme()}
                onStartSession={() => void startFreshSession()}
                onResumeSession={() =>
                  resumableSession &&
                  setActiveSession({ ...resumableSession, status: 'active', paused_at: null })
                }
                onNavigate={handleNavSelect}
                onOpenPhrases={() => setShowPhraseQueue(true)}
                onOpenQuickLevel={() => setShowQuickLevel(true)}
                onOpenMovie={() => setShowMovieView(true)}
              />
            )}

            {activeTab === 'leitner' && (
              <LeitnerView
                words={words}
                progressList={progressList}
                savedPhrases={savedPhrases}
                settings={settings}
                quietMode={quietMode}
                soundEffects={soundEffects}
                onCycleQuietMode={handleCycleQuietMode}
                onOpenWord={openWordById}
                onDataChanged={() => void loadAllState()}
                onTriggerToast={triggerToast}
              />
            )}

            {activeTab === 'progress' && (
              <ProgressView
                settings={settings}
                seasons={seasons}
                missions={missions}
                progressList={progressList}
                reviewEvents={reviewEvents}
                missionAttempts={missionAttempts}
                quietMode={quietMode}
                seasonProgressPercent={seasonProgressPercent}
                onOpenMirror={() => setShowTodayMirror(true)}
                onRefresh={() => void loadAllState()}
                onTriggerToast={triggerToast}
              />
            )}

            {activeTab === 'words' && (
              <WordsAndSettingsView
                words={words}
                lexiconIndex={lexiconIndex}
                courses={courses}
                activeCourse={activeCourse}
                progressList={progressList}
                settings={settings}
                quietMode={quietMode}
                isDark={isDark}
                soundEffects={soundEffects}
                onToggleSoundEffects={toggleSoundEffects}
                onOpenWord={openWordById}
                onSwitchCourse={(id) => void handleSwitchCourse(id)}
                onSettingsChanged={(next) => setSettings(next)}
                onOpenOnboarding={() => setShowOnboarding(true)}
                onDataChanged={() => void loadAllState()}
                onTriggerToast={triggerToast}
              />
            )}
          </main>

          <LiquidGlassNav
            activeTab={activeTab}
            onSelectTab={handleNavSelect}
            hasResumableSession={Boolean(resumableSession)}
          />
        </>
      )}

      {/* First-launch / Re-run Onboarding Wizard */}
      {(!settings.onboarding_done || showOnboarding) && (
        <OnboardingWizard
          initialSettings={settings}
          onComplete={async (patch) => {
            const next = await updateSettings(patch);
            setSettings(next);
            setShowOnboarding(false);
            await loadAllState();
            const namePart = next.display_name ? `${next.display_name}، ` : '';
            triggerToast(`${namePart}تنظیمات اولیه با موفقیت ذخیره شد!`);
          }}
        />
      )}

      {/* Overlays & Bottom-Sheet Modals */}
      {showTodayMirror && (
        <ProgressMirrorSheet
          summary={{
            wordsProduced: progressList.filter((p) => p.production_score >= 50).length,
            leitnerDueCount: leitnerSummary.totalDue,
            abilityText: currentSeason.capability_fa,
            isReturn: loadPlan.isReturnSession,
            seasonTitle: currentSeason.title_fa,
            seasonProgress: seasonProgressPercent,
          }}
          onClose={() => setShowTodayMirror(false)}
          onGoToLeitner={() => {
            setShowTodayMirror(false);
            setActiveTab('leitner');
          }}
        />
      )}

      {showPhraseQueue && (
        <PhraseQueueSheet
          phrases={savedPhrases}
          accent={settings.accent}
          quietMode={quietMode}
          onClose={() => setShowPhraseQueue(false)}
          onArchive={(p) => void handleArchivePhrase(p)}
          onKeep={(p) => void handleKeepPhrase(p)}
          onPracticeNow={() => {
            setShowPhraseQueue(false);
            void startFreshSession();
          }}
        />
      )}

      {showQuickLevel && (
        <QuickLevelCheckSheet
          words={words}
          progressList={progressList}
          restDays={settings.rest_days}
          boundaryHour={settings.day_boundary_hour}
          onClose={() => setShowQuickLevel(false)}
          onComplete={(knownCount) => {
            setShowQuickLevel(false);
            void loadAllState();
            triggerToast(`لبهٔ دانش تو تنظیم شد! ${toFaDigits(knownCount)} بازهٔ ساده برایت رد شدند.`);
          }}
        />
      )}

      <WordDetailSheet
        wordId={selectedWordId}
        lookupTerm={lookupTerm}
        settings={settings}
        quietMode={quietMode}
        savedPhrases={savedPhrases}
        leitnerBox1Count={leitnerSummary.boxes[0]?.total ?? 0}
        onClose={() => {
          setSelectedWordId(null);
          setLookupTerm(null);
        }}
        onUpdated={() => void loadAllState()}
        onAccentChange={handleAccentChange}
        onTriggerToast={triggerToast}
      />

      {/* Floating Undoable Toast */}
      {toast && (
        <div className="fixed top-[max(1rem,env(safe-area-inset-top))] inset-x-4 z-[60] flex justify-center pointer-events-none">
          <div className="pointer-events-auto joy-pop flex items-center justify-between gap-3 px-4 py-3 rounded-2xl text-xs font-bold max-w-[460px] shadow-2xl bg-zinc-900/95 text-white border border-white/10 dark:bg-zinc-100 dark:text-zinc-950 dark:border-white">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 shrink-0 text-fuchsia-400 dark:text-violet-600" />
              <span className="leading-relaxed">{toast.message}</span>
            </div>
            {toast.undoAction && (
              <button
                type="button"
                onClick={() => {
                  toast.undoAction?.();
                  setToast(null);
                }}
                className="px-2.5 py-1 rounded-full shrink-0 transition font-extrabold bg-white/15 hover:bg-white/25 text-amber-300 dark:bg-zinc-900 dark:hover:bg-zinc-800"
              >
                برگردان
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
