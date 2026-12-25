import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Headphones,
  Mic,
  MicOff,
  Pause,
  RotateCcw,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ProgressMirrorSheet } from '../../components/JoySheets';
import {
  AudioModePill,
  AudioWaveBars,
  StripedLiquidBar,
  TappableEnglishSentence,
} from '../../components/JoyVisuals';
import { LookupTermRequest } from '../../components/WordDetailSheet';
import { YarnVideoButton } from '../../components/YarnVideoButton';
import { diffLearningDays, getLearningDay } from '../../domain/dayBoundary';
import {
  createInitialProgress,
  deferWordManual,
  markMasteredSkip,
  resolveMasteredCheck,
  scheduleFsrs,
} from '../../domain/fsrs';
import {
  shouldContinueAddingNewWord,
  transformExerciseForQuietMode,
} from '../../domain/sessionPlanner';
import { resolveCourseLangTag } from '../../domain/courses';
import { evaluateSpokenAttempt } from '../../domain/speechMatch';
import { requestMicrophonePermission } from '../../services/permissions';
import {
  recordSessionCompletion,
  saveProgressAndEvent,
  saveSessionAtomic,
  saveUserWordNote,
  updateSettings,
} from '../../data/repository';
import {
  playPronunciation,
  playRewardChime,
  preloadWordAudio,
  stopActivePlayback,
  triggerHaptic,
} from '../../services/audio';
import {
  AccentLocale,
  FsrsRating,
  GrammarPointRecord,
  HydratedWord,
  QuietMode,
  SessionExerciseKind,
  SessionItemRecord,
  SessionRecord,
  UserSettings,
  UserWordProgress,
  WordRecord,
} from '../../types';
import { toFaDigits } from '../../utils/persian';

interface SessionViewProps {
  initialSession: SessionRecord;
  settings: UserSettings;
  words: WordRecord[];
  grammarPoints: GrammarPointRecord[];
  knownWordsSet: Set<string>;
  soundEffects: boolean;
  seasonTitle: string;
  seasonProgressPercent: number;
  leitnerDueCount: number;
  getWordHydrated: (wordId: number) => Promise<HydratedWord | null>;
  onQuietModeChange: (q: QuietMode) => void;
  onAccentChange: (accent: AccentLocale) => void;
  onLookupTerm: (req: LookupTermRequest) => void;
  onTriggerToast: (message: string, undoAction?: (() => void) | null) => void;
  onGoToLeitner: () => void;
  onExitSession: (updatedSettings?: UserSettings) => void;
}

const CARD_GRADIENTS = [
  'from-violet-500/25 via-fuchsia-400/20 to-sky-400/25',
  'from-sky-500/25 via-indigo-400/20 to-purple-400/25',
  'from-amber-400/25 via-rose-400/20 to-fuchsia-400/20',
  'from-emerald-400/25 via-teal-400/20 to-sky-400/25',
  'from-pink-400/25 via-violet-400/20 to-indigo-400/20',
];

const KIND_STAGE_LABEL: Record<SessionExerciseKind, string> = {
  warmup_win: 'برد ۳ ثانیه‌ای',
  new_word_intro: 'واژه در بافت',
  recognition: 'تشخیص سریع',
  listening_discriminate: 'شنیدن و تشخیص',
  cloze: 'تولید فعال',
  spelling: 'تمرین املا',
  speaking: 'تلفظ با میکروفون',
  mastered_check: 'چک ماندگاری',
  sentence_order: 'ساخت جمله',
  shadowing: 'سایه‌زنی زنده',
  quiet_syllable_ipa: 'تشخیص IPA ساکت',
  stubborn_treatment: 'درمان ویژه',
  grammar_drill: 'نکتهٔ کاربردی',
  mission_wrap: 'تولید پایانی',
};

function buildClozeParts(sentence: string, targetWord: string): {
  before: string;
  after: string;
  matched: string;
} {
  const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`\\b(${escaped}[a-z]*)\\b`, 'i');
  const match = sentence.match(regex);
  if (!match || match.index === undefined) {
    return { before: sentence, after: '', matched: targetWord };
  }
  const idx = match.index;
  return {
    before: sentence.slice(0, idx),
    after: sentence.slice(idx + match[0].length),
    matched: match[0],
  };
}

export const SessionView: React.FC<SessionViewProps> = ({
  initialSession,
  settings,
  words,
  grammarPoints,
  knownWordsSet,
  soundEffects,
  seasonTitle,
  seasonProgressPercent,
  leitnerDueCount,
  getWordHydrated,
  onQuietModeChange,
  onAccentChange,
  onLookupTerm,
  onTriggerToast,
  onGoToLeitner,
  onExitSession,
}) => {
  const [session, setSession] = useState<SessionRecord>(initialSession);
  const [hydrated, setHydrated] = useState<HydratedWord | null>(null);
  const [confusableWord, setConfusableWord] = useState<WordRecord | null>(null);
  const [activeAccent, setActiveAccent] = useState<AccentLocale>(settings.accent);
  const [remainingSec, setRemainingSec] = useState<number>(() =>
    Math.max(0, initialSession.time_budget_sec - Math.floor(initialSession.elapsed_active_ms / 1000))
  );
  const [combo, setCombo] = useState(0);
  const [cardAnswered, setCardAnswered] = useState(false);
  const [cardResult, setCardResult] = useState<{ correct: boolean; message: string } | null>(null);
  const [warmupPickedId, setWarmupPickedId] = useState<number | null>(null);
  const [showMeaning, setShowMeaning] = useState(true);
  const [typedInput, setTypedInput] = useState('');
  const [showSpellingHint, setShowSpellingHint] = useState(false);
  const [selectedOrderTokens, setSelectedOrderTokens] = useState<string[]>([]);
  const [availableTokens, setAvailableTokens] = useState<string[]>([]);
  const [personalNoteSentence, setPersonalNoteSentence] = useState('');
  const [personalNoteKeyword, setPersonalNoteKeyword] = useState('');
  const [missionSelfDraft, setMissionSelfDraft] = useState('');
  const [showDeferMenu, setShowDeferMenu] = useState(false);
  const [showStubbornModal, setShowStubbornModal] = useState(false);
  const [audioFallbackNote, setAudioFallbackNote] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [shadowDone, setShadowDone] = useState(false);
  const [ipaChoiceIdx, setIpaChoiceIdx] = useState<number | null>(null);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [micTranscript, setMicTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const lastAutoPlayedItemRef = useRef<string | null>(null);
  const [showSummary, setShowSummary] = useState(
    initialSession.status === 'completed' || initialSession.status === 'partial_completed'
  );
  const [itemStartTime, setItemStartTime] = useState<number>(Date.now());

  useEffect(() => {
    setActiveAccent(settings.accent);
  }, [settings.accent]);

  const currentItem: SessionItemRecord | undefined = session.items[session.current_index];

  // Active countdown timer (does NOT count paused time)
  useEffect(() => {
    if (showSummary) return;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showSummary]);

  // Load hydrated word & reset card state when item changes
  useEffect(() => {
    if (!currentItem || showSummary) return;
    setCardAnswered(false);
    setCardResult(null);
    setWarmupPickedId(null);
    setShowMeaning(true);
    setTypedInput('');
    setShowSpellingHint(false);
    setShowDeferMenu(false);
    setShowStubbornModal(false);
    setAudioFallbackNote(null);
    setMissionSelfDraft('');
    setShadowDone(false);
    setIpaChoiceIdx(null);
    setMicTranscript('');
    setMicError(null);
    setIsListeningMic(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore abort error
      }
      recognitionRef.current = null;
    }
    setItemStartTime(Date.now());

    stopActivePlayback();
    let active = true;
    if (currentItem.word_id) {
      setHydrated((prev) => (prev && prev.word.id === currentItem.word_id ? prev : null));
      void getWordHydrated(currentItem.word_id).then((res) => {
        if (!active) return;
        setHydrated(res);
        if (res) {
          void preloadWordAudio(res.pronunciations, res.word.word, activeAccent);
          setPersonalNoteSentence(res.note?.personal_sentence ?? '');
          setPersonalNoteKeyword(res.note?.keyword_fa ?? '');
          if (res.word.confusables && res.word.confusables.length > 0) {
            const other = words.find((w) => w.id === res.word.confusables![0]) ?? null;
            setConfusableWord(other);
          } else {
            setConfusableWord(null);
          }
          const sample = res.examples[0]?.en ?? `I use ${res.word.word} every day.`;
          const tokens = sample.replace(/[.!?]+$/, '').split(/\s+/);
          const shuffled = tokens.slice().sort((a, b) => a.localeCompare(b));
          setAvailableTokens(shuffled);
          setSelectedOrderTokens([]);
        }
      });
    } else {
      setHydrated(null);
      setConfusableWord(null);
    }
    return () => {
      active = false;
    };
  }, [currentItem?.id, showSummary, getWordHydrated, words, activeAccent]);

  const recognitionChoices = useMemo(() => {
    if (!hydrated) return [];
    const targetTr = hydrated.word.translation_fa.trim().toLowerCase();
    const candidates = words.filter(
      (w) =>
        w.id !== hydrated.word.id &&
        (settings.show_vulgar || !w.is_vulgar) &&
        w.translation_fa.trim().toLowerCase() !== targetTr
    );
    const seedStr = `${currentItem?.id ?? ''}:${hydrated.word.id}`;
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const seed = Math.abs(h >>> 0);
    const pool = candidates.slice(0, Math.min(candidates.length, 60));
    const needed = currentItem?.kind === 'warmup_win' ? 1 : 3;
    const picked: WordRecord[] = [];
    const usedTr = new Set<string>([targetTr]);
    for (let i = 0; i < pool.length && picked.length < needed; i++) {
      const cand = pool[(seed + i * 7) % pool.length];
      const tr = cand.translation_fa.trim().toLowerCase();
      if (usedTr.has(tr)) continue;
      usedTr.add(tr);
      picked.push(cand);
    }
    return [hydrated.word, ...picked].sort((a, b) => a.word.localeCompare(b.word));
  }, [hydrated, words, settings.show_vulgar, currentItem?.kind, currentItem?.id]);

  const activeGrammar = useMemo(() => {
    if (!currentItem?.grammar_id) return null;
    return grammarPoints.find((g) => g.id === currentItem.grammar_id) ?? grammarPoints[0] ?? null;
  }, [currentItem?.grammar_id, grammarPoints]);

  const playChime = (type: 'step' | 'miss' | 'complete' | 'upgrade', comboCount = combo) => {
    if (!soundEffects) return;
    playRewardChime(type, comboCount, session.quiet_mode);
  };

  // Auto-play pronunciation once whenever the CURRENT item's hydrated word is ready
  useEffect(() => {
    if (!currentItem || !hydrated || showSummary) return;
    if (hydrated.word.id !== currentItem.word_id) return;
    if (session.quiet_mode === 'silent') return;
    // Don't spoil cloze / mastered_check missing word answers
    if (currentItem.kind === 'cloze' || currentItem.kind === 'mastered_check') return;
    if (lastAutoPlayedItemRef.current === currentItem.id) return;
    lastAutoPlayedItemRef.current = currentItem.id;

    const textToPlay =
      currentItem.kind === 'speaking' || currentItem.kind === 'shadowing'
        ? hydrated.examples[0]?.en ?? hydrated.word.word
        : hydrated.word.word;
    if (!textToPlay) return;
    void handlePlayWord(textToPlay);
  }, [currentItem?.id, currentItem?.word_id, hydrated?.word.id, showSummary, session.quiet_mode]);

  const stopMicRecognition = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListeningMic(false);
  };

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const handleStartMicCheck = async (targetWord: WordRecord, exampleSentence: string) => {
    if (isListeningMic) {
      stopMicRecognition();
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicError('این مرورگر از تشخیص گفتار پشتیبانی نمی‌کند؛ می‌توانی بلند تکرار کنی و ادامه دهی.');
      return;
    }

    setMicError(null);
    setMicTranscript('');
    // Stop any playing pronunciation before requesting/opening the microphone
    stopActivePlayback();

    const perm = await requestMicrophonePermission();
    if (perm === 'denied') {
      setMicError('دسترسی به میکروفون رد شده است. از نوار آدرس مرورگر (آیکون قفل) اجازهٔ میکروفون را فعال کن.');
      return;
    }
    if (perm === 'no_device') {
      setMicError('میکروفونی روی دستگاه پیدا نشد؛ می‌توانی بلند بخوانی و دستی ادامه دهی.');
      return;
    }
    if (perm === 'unsupported') {
      setMicError('در این مرورگر امکان دسترسی به میکروفون وجود ندارد (برای تست نیاز به HTTPS یا localhost است).');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = resolveCourseLangTag(session.course_id, activeAccent);
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    recognitionRef.current = rec;

    rec.onresult = (ev) => {
      const firstGroup = ev.results?.[0];
      let bestTranscript = '';
      let bestEval = { matched: false, wordFound: false, similarity: 0 };
      const altCount = firstGroup?.length ?? 0;
      for (let i = 0; i < altCount; i++) {
        const candidate = firstGroup[i]?.transcript?.trim() ?? '';
        if (!candidate) continue;
        const evalRes = evaluateSpokenAttempt(
          candidate,
          targetWord.word,
          exampleSentence,
          targetWord.forms
        );
        if (!bestTranscript || evalRes.similarity > bestEval.similarity) {
          bestTranscript = candidate;
          bestEval = evalRes;
        }
        if (evalRes.matched) break;
      }
      setMicTranscript(bestTranscript);
      setIsListeningMic(false);
      recognitionRef.current = null;

      setCardAnswered(true);
      setCardResult({
        correct: bestEval.matched,
        message: bestEval.matched
          ? `آفرین! تلفظ «${targetWord.word}» درست تشخیص داده شد.`
          : `نزدیک بود! دوباره بشنو و روی «${targetWord.word}» تمرکز کن.`,
      });
      if (bestEval.matched) {
        playChime('step', combo);
        setCombo((c) => c + 1);
      } else {
        playChime('miss', 0);
        setCombo(0);
      }
    };

    rec.onerror = (ev) => {
      setIsListeningMic(false);
      recognitionRef.current = null;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setMicError('دسترسی به میکروفون داده نشد. از تنظیمات مرورگر اجازه بده یا دستی ادامه بده.');
      } else if (ev.error === 'audio-capture') {
        setMicError('میکروفون در دسترس نیست یا برنامهٔ دیگری آن را اشغال کرده است.');
      } else if (ev.error === 'network') {
        setMicError('سرویس تشخیص گفتار در دسترس نیست (اینترنت را بررسی کن یا دستی ادامه بده).');
      } else if (ev.error === 'no-speech') {
        setMicError('صدایی شنیده نشد؛ دوباره روی میکروفون بزن و واضح‌تر بخون.');
      } else {
        setMicError('تشخیص صدا انجام نشد؛ می‌توانی دوباره امتحان کنی یا ادامه دهی.');
      }
    };

    rec.onend = () => {
      setIsListeningMic(false);
      recognitionRef.current = null;
    };

    try {
      setIsListeningMic(true);
      rec.start();
    } catch {
      setIsListeningMic(false);
      recognitionRef.current = null;
      setMicError('شروع میکروفون ممکن نشد؛ دوباره تلاش کن.');
    }
  };

  const handlePlayWord = async (textOverride?: string, locOverride?: AccentLocale) => {
    const text = textOverride || hydrated?.word.word || '';
    if (!text) return;
    const loc = locOverride ?? activeAccent;
    if (session.quiet_mode === 'silent') {
      setAudioFallbackNote('حالت کاملاً ساکت روشن است.');
      return;
    }
    setIsSpeaking(true);
    try {
      const res = await playPronunciation({
        text,
        preferredLocale: loc,
        pronunciations: hydrated?.pronunciations,
        quietMode: session.quiet_mode,
      });
      if (res.sourceUsed === 'tts') {
        setAudioFallbackNote('تلفظ با صدای دستگاه (TTS) پخش شد.');
      } else if (res.sourceUsed === 'other_locale') {
        setAudioFallbackNote('فایل بریتانیایی موجود نبود؛ صدای آمریکایی پخش شد.');
      } else if (res.sourceUsed === 'unavailable') {
        setAudioFallbackNote('پخش صوت در این مرورگر پشتیبانی نمی‌شود.');
      } else {
        setAudioFallbackNote(null);
      }
    } finally {
      window.setTimeout(() => setIsSpeaking(false), 900);
    }
  };

  const handleSwitchAccent = async (loc: AccentLocale) => {
    setActiveAccent(loc);
    onAccentChange(loc);
    await updateSettings({ accent: loc });
    if (hydrated?.word.word) {
      void handlePlayWord(hydrated.word.word, loc);
    }
  };

  // Switch Quiet Mode live mid-session without restarting
  const handleCycleQuietMode = async () => {
    const order: QuietMode[] = ['normal', 'quiet', 'silent'];
    const nextQuiet = order[(order.indexOf(session.quiet_mode) + 1) % order.length];
    onQuietModeChange(nextQuiet);
    const updatedItems = session.items.map((item, idx) => {
      if (idx < session.current_index || item.completed) return item;
      const transformed = transformExerciseForQuietMode(item.kind, nextQuiet);
      return {
        ...item,
        kind: transformed,
        skill:
          nextQuiet === 'silent' && item.skill === 'listening'
            ? ('recognition' as const)
            : item.skill,
      };
    });
    const nextSession: SessionRecord = {
      ...session,
      quiet_mode: nextQuiet,
      items: updatedItems,
    };
    setSession(nextSession);
    await saveSessionAtomic(nextSession);
    const msgs: Record<QuietMode, string> = {
      normal: 'صدا و تمرین گفتاری فعال شد',
      quiet: 'حالت بی‌صدا: تمرین‌های گفتاری به شنیدن و لمس تبدیل شدند',
      silent: 'حالت کاملاً ساکت: بدون نیاز به صدا یا صحبت',
    };
    onTriggerToast(msgs[nextQuiet]);
  };

  const commitItemAndAdvance = async (params: {
    rating: FsrsRating | null;
    isCorrect: boolean;
    skippedMastered?: boolean;
    deferredDays?: number;
    parkedStubborn?: boolean;
    produced?: boolean;
    learnedNew?: boolean;
  }) => {
    if (!currentItem) return;
    const now = new Date();
    const learningDay = getLearningDay(now, settings.day_boundary_hour);
    const responseMs = Math.max(500, Date.now() - itemStartTime);

    if (
      hydrated &&
      params.rating &&
      !params.skippedMastered &&
      !params.deferredDays &&
      !params.parkedStubborn
    ) {
      const base =
        hydrated.progress ??
        createInitialProgress(hydrated.word.id, hydrated.word.course_id || session.course_id);
      const updatedProgress =
        currentItem.kind === 'mastered_check'
          ? resolveMasteredCheck(
              base,
              params.isCorrect,
              now,
              settings.rest_days,
              settings.day_boundary_hour
            )
          : scheduleFsrs(
              base,
              params.rating,
              currentItem.skill,
              now,
              settings.rest_days,
              settings.day_boundary_hour
            );
      await saveProgressAndEvent(updatedProgress, {
        id: `ev_${Date.now()}_${hydrated.word.id}`,
        word_id: hydrated.word.id,
        course_id: session.course_id,
        rating: params.rating,
        skill: currentItem.skill,
        is_correct: params.isCorrect,
        response_ms: responseMs,
        event_type: currentItem.kind === 'mastered_check' ? 'mastered_check' : 'review',
        learning_day: learningDay,
        created_at: now.toISOString(),
        synced: false,
      });
    }

    const rawUpdatedItems = session.items.map((it, idx) =>
      idx === session.current_index
        ? {
            ...it,
            completed: true,
            is_correct: params.isCorrect,
            rating: params.rating,
            skipped_mastered: Boolean(params.skippedMastered),
            deferred_days: params.deferredDays ?? null,
            parked_stubborn: Boolean(params.parkedStubborn),
            answered_at: now.toISOString(),
          }
        : it
    );
    // If user marked a word as "mastered_skip" mid-session, also drop any later queued cards (e.g. spelling) for that same word.
    const updatedItems =
      params.skippedMastered && currentItem.word_id
        ? rawUpdatedItems.filter(
            (it, idx) => idx <= session.current_index || it.word_id !== currentItem.word_id
          )
        : rawUpdatedItems;

    const nextIndex = session.current_index + 1;
    const nextItem = updatedItems[nextIndex];
    const timeUp = remainingSec <= 0;
    const skipNewDueToTime =
      nextItem?.kind === 'new_word_intro' && !shouldContinueAddingNewWord(remainingSec);

    const shouldFinishNow =
      nextIndex >= updatedItems.length ||
      timeUp ||
      (skipNewDueToTime && nextIndex >= updatedItems.length - 1);

    const correctCount = session.correct_count + (params.isCorrect ? 1 : 0);
    const answeredCount = session.answered_count + (params.skippedMastered ? 0 : 1);
    const producedCount = session.produced_count + (params.produced ? 1 : 0);
    const newWordsLearned = session.new_words_learned + (params.learnedNew ? 1 : 0);
    const elapsedActiveMs = (session.time_budget_sec - remainingSec) * 1000;

    if (shouldFinishNow) {
      const capabilitySummary = session.is_return_session
        ? 'برگشتن همیشه از ادامه دادن سخت‌تره؛ دمت گرم که اومدی.'
        : producedCount > 0
        ? `امروز ${toFaDigits(producedCount)} بار خودت واژه یا جمله تولید کردی و ${toFaDigits(leitnerDueCount)} کارت در لایتنر منتظر مرورند.`
        : `امروز ${toFaDigits(correctCount)} کلمه و نکته را با موفقیت مرور و تثبیت کردی.`;

      const completedSession: SessionRecord = {
        ...session,
        items: updatedItems,
        current_index: Math.min(nextIndex, updatedItems.length - 1),
        status: 'completed',
        ended_at: now.toISOString(),
        elapsed_active_ms: elapsedActiveMs,
        correct_count: correctCount,
        answered_count: answeredCount,
        produced_count: producedCount,
        new_words_learned: newWordsLearned,
        capability_summary_fa: capabilitySummary,
      };
      await saveSessionAtomic(completedSession);
      await recordSessionCompletion(completedSession, now, settings);
      setSession(completedSession);
      playChime('complete', combo);
      triggerHaptic('success', settings.reduced_motion);
      setShowSummary(true);
      return;
    }

    let resolvedNextIndex = nextIndex;
    if (skipNewDueToTime) {
      const wrapIdx = updatedItems.findIndex(
        (it, idx) => idx > nextIndex && it.kind !== 'new_word_intro'
      );
      resolvedNextIndex = wrapIdx >= 0 ? wrapIdx : updatedItems.length - 1;
    }

    const nextSession: SessionRecord = {
      ...session,
      items: updatedItems,
      current_index: resolvedNextIndex,
      elapsed_active_ms: elapsedActiveMs,
      correct_count: correctCount,
      answered_count: answeredCount,
      produced_count: producedCount,
      new_words_learned: newWordsLearned,
    };
    await saveSessionAtomic(nextSession);
    setSession(nextSession);
  };

  const handleMasteredSkipInstant = async () => {
    if (!hydrated) return;
    const now = new Date();
    const base =
      hydrated.progress ??
      createInitialProgress(hydrated.word.id, hydrated.word.course_id || session.course_id);
    const skipped = markMasteredSkip(base, now, settings.rest_days, settings.day_boundary_hour);
    await saveProgressAndEvent(skipped, {
      id: `ev_skip_${Date.now()}_${hydrated.word.id}`,
      word_id: hydrated.word.id,
      course_id: session.course_id,
      rating: 4,
      skill: 'recognition',
      is_correct: true,
      response_ms: Date.now() - itemStartTime,
      event_type: 'mastered_skip',
      learning_day: getLearningDay(now, settings.day_boundary_hour),
      created_at: now.toISOString(),
      synced: false,
    });
    triggerHaptic('light', settings.reduced_motion);
    onTriggerToast(`«${hydrated.word.word}» رد شد (از سهمیهٔ امروز کم نشد)`, () => {
      void saveProgressAndEvent(base);
    });
    await commitItemAndAdvance({ rating: null, isCorrect: true, skippedMastered: true });
  };

  const handleManualDefer = async (days: 7 | 14 | 30) => {
    if (!hydrated) return;
    const now = new Date();
    const base =
      hydrated.progress ??
      createInitialProgress(hydrated.word.id, hydrated.word.course_id || session.course_id);
    const { updated, previousSnapshot } = deferWordManual(
      base,
      days,
      now,
      settings.rest_days,
      settings.day_boundary_hour
    );
    await saveProgressAndEvent(updated, {
      id: `ev_def_${Date.now()}_${hydrated.word.id}`,
      word_id: hydrated.word.id,
      course_id: session.course_id,
      rating: 4,
      skill: 'recognition',
      is_correct: true,
      response_ms: Date.now() - itemStartTime,
      event_type: 'manual_defer',
      learning_day: getLearningDay(now, settings.day_boundary_hour),
      created_at: now.toISOString(),
      synced: false,
    });
    const lbl = days === 7 ? '۱ هفته دیگر' : days === 14 ? '۲ هفته دیگر' : '۱ ماه دیگر';
    onTriggerToast(`«${hydrated.word.word}» برای ${lbl} زمان‌بندی شد`, () => {
      void saveProgressAndEvent(previousSnapshot);
    });
    setShowDeferMenu(false);
    triggerHaptic('light', settings.reduced_motion);
    await commitItemAndAdvance({ rating: null, isCorrect: true, deferredDays: days });
  };

  const handleParkStubborn = async () => {
    if (!hydrated) return;
    const base =
      hydrated.progress ??
      createInitialProgress(hydrated.word.id, hydrated.word.course_id || session.course_id);
    await saveProgressAndEvent({
      ...base,
      status: 'parked',
      due_at: null,
      updated_at: new Date().toISOString(),
    });
    setShowStubbornModal(false);
    onTriggerToast('کلمه موقتاً کنار گذاشته شد و با درمان آماده برمی‌گردد');
    await commitItemAndAdvance({ rating: null, isCorrect: true, parkedStubborn: true });
  };

  const handlePauseAndExit = async () => {
    const now = new Date();
    const paused: SessionRecord = {
      ...session,
      status: 'paused_resumable',
      paused_at: now.toISOString(),
      elapsed_active_ms: (session.time_budget_sec - remainingSec) * 1000,
    };
    await saveSessionAtomic(paused);
    onTriggerToast('جلسه ذخیره شد؛ تا ۲ ساعت دیگر می‌توانی از همان‌جا ادامه دهی.');
    onExitSession();
  };

  const handleFinishEarlyNoPenalty = async () => {
    const now = new Date();
    const finished: SessionRecord = {
      ...session,
      status: 'completed',
      ended_at: now.toISOString(),
      elapsed_active_ms: (session.time_budget_sec - remainingSec) * 1000,
      capability_summary_fa: 'تا همین‌جا عالی پیش رفتی؛ بقیهٔ تمرین‌ها آرام به بعد منتقل شدند.',
    };
    await saveSessionAtomic(finished);
    await recordSessionCompletion(finished, now, settings);
    setSession(finished);
    playChime('complete', combo);
    setShowSummary(true);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const word = hydrated?.word;
  const ratingPreviews = useMemo(() => {
    if (!word || !currentItem) return null;
    const now = new Date();
    const todayStr = getLearningDay(now, settings.day_boundary_hour);
    const baseProgress =
      hydrated?.progress ??
      createInitialProgress(word.id, word.course_id || session.course_id);
    const formatPreview = (rating: FsrsRating): string => {
      const next = scheduleFsrs(
        baseProgress,
        rating,
        currentItem.skill,
        now,
        settings.rest_days,
        settings.day_boundary_hour
      );
      if (next.status === 'parked' || !next.due_at) return 'توقف موقت';
      const days = Math.max(
        1,
        diffLearningDays(todayStr, getLearningDay(new Date(next.due_at), settings.day_boundary_hour))
      );
      if (days === 1) return 'فردا';
      if (days >= 30) {
        const months = Math.round(days / 30);
        return `~${toFaDigits(months)} ماه`;
      }
      return `${toFaDigits(days)} روز`;
    };
    return {
      1: formatPreview(1),
      2: formatPreview(2),
      3: formatPreview(3),
      4: formatPreview(4),
    } as Record<FsrsRating, string>;
  }, [word, hydrated?.progress, currentItem, session.course_id, settings.day_boundary_hour, settings.rest_days]);

  if (showSummary) {
    return (
      <div className="min-h-[100dvh] w-full flex items-center justify-center p-4">
        <ProgressMirrorSheet
          summary={{
            wordsProduced: Math.max(1, session.produced_count || session.correct_count),
            leitnerDueCount,
            abilityText:
              session.capability_summary_fa ||
              `امروز ${toFaDigits(session.correct_count)} پاسخ موفق داشتی و ${toFaDigits(session.produced_count)} مورد را خودت تولید کردی.`,
            isReturn: session.is_return_session,
            seasonTitle,
            seasonProgress: Math.min(100, seasonProgressPercent + (session.is_return_session ? 4 : 6)),
          }}
          onClose={() => onExitSession()}
          onGoToday={() => onExitSession()}
          onGoToLeitner={() => {
            onGoToLeitner();
          }}
        />
      </div>
    );
  }

  if (!currentItem) return null;

  const progressPct = Math.round(
    ((session.current_index + 1) / Math.max(1, session.items.length)) * 100
  );
  const activePron = hydrated ? hydrated.pronunciations[activeAccent] : null;
  const fallbackPron = hydrated
    ? hydrated.pronunciations[activeAccent === 'us' ? 'uk' : 'us']
    : null;
  const shownIpa = activePron?.ipa || fallbackPron?.ipa || '';
  const isFallbackTts = activePron
    ? Boolean(activePron.fallback_tts || activePron.status === 'missing')
    : true;
  const headerGradient = CARD_GRADIENTS[(word?.id ?? 0) % CARD_GRADIENTS.length];
  const stageLabel = KIND_STAGE_LABEL[currentItem.kind] ?? 'تمرین';

  return (
    <div className="relative z-20 min-h-[100dvh] w-full max-w-[540px] mx-auto flex flex-col px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* Top Floating Session Controls */}
      <div className="pb-2 space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handlePauseAndExit()}
              className="joy-glass inline-flex items-center gap-1 px-3 py-2 rounded-full text-xs font-bold transition active:scale-90"
              title="توقف موقت (تا ۲ ساعت قابل ادامه)"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>توقف</span>
            </button>
            <button
              type="button"
              onClick={() => void handleFinishEarlyNoPenalty()}
              className="px-2.5 py-2 rounded-full text-[11px] font-bold transition active:scale-95 text-zinc-500 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
            >
              تمامش کن
            </button>
          </div>

          <AudioModePill
            quietMode={session.quiet_mode}
            onCycle={() => void handleCycleQuietMode()}
            compact
          />
        </div>

        {/* Thin Progress Bar + Remaining Time */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
            <span>
              مرحلهٔ {toFaDigits(session.current_index + 1)} از {toFaDigits(session.items.length)} ·{' '}
              {stageLabel}
            </span>
            <span className="font-en inline-flex items-center gap-1 text-fuchsia-600 dark:text-fuchsia-300 tabular-nums">
              <Clock className="w-3 h-3" />
              {formatTimer(remainingSec)}
            </span>
          </div>
          <StripedLiquidBar
            percent={progressPct}
            height="h-2.5"
            warm={session.is_return_session}
          />
        </div>

        {audioFallbackNote && (
          <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 text-center">
            {audioFallbackNote}
          </p>
        )}
      </div>

      {/* Main Single-Task Body */}
      <div className="flex-1 py-2 flex flex-col justify-start sm:justify-center gap-4 sm:gap-5">
        {/* ==================== 1. WARMUP 3-SECOND EASY WIN ==================== */}
        {currentItem.kind === 'warmup_win' && word && (
          <div key={currentItem.id} className="joy-enter flex flex-col gap-4 sm:gap-5">
            <div className="joy-card rounded-[30px] p-6 relative overflow-hidden">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold mb-4 bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200">
                <Sparkles className="w-3.5 h-3.5" />
                <span>گرم‌کردن سریع · برد ۳ ثانیه‌ای</span>
              </div>

              <div className="text-center py-5 space-y-2">
                <h2 dir="ltr" className="font-en text-4xl font-black tracking-tight">
                  {word.word}
                </h2>
                {shownIpa && (
                  <p dir="ltr" className="font-en text-sm font-medium text-zinc-500 dark:text-zinc-400">
                    {shownIpa}
                  </p>
                )}
                {session.quiet_mode !== 'silent' && (
                  <button
                    type="button"
                    onClick={() => void handlePlayWord(word.word)}
                    className="joy-glass mt-3 inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-bold transition active:scale-90"
                  >
                    <Volume2 className="w-4 h-4 text-violet-600 dark:text-fuchsia-300" />
                    <span>پخش تلفظ</span>
                    <AudioWaveBars
                      active={isSpeaking}
                      colorClass="bg-violet-600 dark:bg-fuchsia-300"
                    />
                  </button>
                )}
              </div>

              <p className="text-center text-xs mt-2 text-zinc-500 dark:text-zinc-400">
                معنی این واژهٔ آشنا کدام است؟
              </p>

              <div className="flex justify-center mt-3">
                <button
                  type="button"
                  onClick={() => {
                    playChime('step', combo);
                    void handleMasteredSkipInstant();
                  }}
                  className="px-3.5 py-2 rounded-2xl text-[11px] font-extrabold transition active:scale-95 bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border dark:border-emerald-400/25"
                >
                  اینو کاملاً بلدم (دیگه نیار)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pb-2">
              {recognitionChoices.map((opt) => {
                const isTarget = opt.id === word.id;
                const isPicked = warmupPickedId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setWarmupPickedId(opt.id);
                      if (isTarget) {
                        playChime('step', combo);
                        triggerHaptic('light', settings.reduced_motion);
                        setCombo((c) => c + 1);
                        window.setTimeout(() => {
                          void commitItemAndAdvance({ rating: 4, isCorrect: true });
                        }, 560);
                      } else {
                        setCombo(0);
                        playChime('miss', 0);
                        onTriggerToast(`تقریباً! دوباره نگاه کن: «${word.word}» یعنی ${word.translation_fa}`);
                      }
                    }}
                    className={`min-h-[64px] px-3 rounded-[24px] font-extrabold text-sm sm:text-base transition-all duration-300 active:scale-95 ${
                      isPicked && isTarget
                        ? 'bg-emerald-500 text-white shadow-[0_10px_25px_rgba(16,185,129,0.4)] scale-[1.03] joy-success-pulse'
                        : isPicked && !isTarget
                        ? 'bg-amber-400/20 border border-amber-400 text-amber-800 dark:text-amber-100'
                        : 'joy-card hover:border-fuchsia-400/60'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 justify-center">
                      {isPicked && isTarget && <CheckCircle2 className="w-5 h-5 shrink-0" />}
                      <span>{opt.translation_fa}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== 2. ENRICHED NEW WORD INTRO CARD ==================== */}
        {currentItem.kind === 'new_word_intro' && word && (
          <div key={currentItem.id} className="joy-enter flex flex-col gap-4">
            <div className="joy-card rounded-[32px] overflow-hidden relative">
              {/* Top Gradient Scene Header */}
              <div className={`relative h-36 bg-gradient-to-br ${headerGradient} p-4 flex flex-col justify-between`}>
                <div className="hidden dark:block absolute inset-0 bg-black/25 pointer-events-none" />

                <div className="relative flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-en px-2.5 py-1 rounded-full text-[11px] font-extrabold shadow-sm bg-white/90 text-zinc-900 dark:bg-zinc-900/90 dark:text-white dark:border dark:border-white/15">
                      {word.cefr_confidence === 'exact_word' ? word.cefr : `~${word.cefr}`}
                    </span>
                    {word.part_of_speech.length > 0 && (
                      <span className="font-en px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md bg-white/75 text-zinc-800 dark:bg-black/45 dark:text-zinc-100">
                        {word.part_of_speech.join(' · ')}
                      </span>
                    )}
                  </div>

                  {/* US / UK Accent Switcher */}
                  <div className="inline-flex rounded-full p-0.5 backdrop-blur-md text-[11px] font-bold bg-white/80 dark:bg-black/45 dark:border dark:border-white/15">
                    {(['us', 'uk'] as AccentLocale[]).map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => void handleSwitchAccent(loc)}
                        className={`font-en px-2.5 py-1 rounded-full uppercase transition ${
                          activeAccent === loc
                            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                            : 'text-zinc-600 dark:text-zinc-200'
                        }`}
                      >
                        {loc}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Word + Floating Glass Audio Button */}
                <div className="relative flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <h2 dir="ltr" className="font-en text-3xl font-black tracking-tight text-zinc-900 dark:text-white truncate">
                      {word.word}
                    </h2>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      {shownIpa && (
                        <span dir="ltr" className="font-en text-xs font-semibold text-zinc-700 dark:text-zinc-100">
                          {shownIpa}
                        </span>
                      )}
                      {isFallbackTts && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-black/10 text-zinc-800 dark:bg-white/20 dark:text-white">
                          صدای دستگاه (TTS)
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handlePlayWord(word.word)}
                    disabled={session.quiet_mode === 'silent'}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition active:scale-90 shrink-0 ${
                      session.quiet_mode === 'silent'
                        ? 'opacity-40 bg-zinc-400 text-white'
                        : 'joy-glass text-violet-700 dark:text-fuchsia-300 shadow-lg'
                    }`}
                    aria-label="پخش تلفظ کلمه"
                  >
                    {isSpeaking ? (
                      <AudioWaveBars active colorClass="bg-violet-700 dark:bg-fuchsia-300" />
                    ) : (
                      <Volume2 className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Reading Area */}
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 flex-1 min-w-0">
                    {showMeaning ? (
                      <>
                        <p className="text-base font-extrabold">{word.translation_fa}</p>
                        {word.explanation_fa && (
                          <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                            {word.explanation_fa}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs italic py-2 text-zinc-500 dark:text-zinc-400">
                        معنی برای تمرین یادآوری پنهان شده است...
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMeaning((m) => !m)}
                    className="p-2 rounded-xl shrink-0 transition active:scale-90 bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200 dark:hover:bg-white/15"
                    title="نمایش یا پنهان کردن معنی"
                    aria-label={showMeaning ? 'پنهان کردن معنی' : 'نمایش معنی'}
                  >
                    {showMeaning ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Interactive Tappable Example */}
                {hydrated?.examples[0] && (
                  <div className="rounded-2xl p-3.5 space-y-1.5 transition border bg-zinc-50 border-zinc-200/60 dark:bg-white/[0.06] dark:border-white/[0.09]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-semibold leading-relaxed text-left flex-1" dir="ltr">
                        <TappableEnglishSentence
                          text={hydrated.examples[0].en}
                          knownWordsSet={knownWordsSet}
                          onLookupWord={(clean, display) =>
                            onLookupTerm({ term: clean, display })
                          }
                        />
                      </div>
                      {session.quiet_mode !== 'silent' && (
                        <button
                          type="button"
                          onClick={() => void handlePlayWord(hydrated.examples[0].en)}
                          className="p-1.5 rounded-full shrink-0 transition active:scale-90 bg-violet-500/10 text-violet-600 dark:bg-violet-500/20 dark:text-fuchsia-300"
                          aria-label="پخش جملهٔ مثال"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {showMeaning && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {hydrated.examples[0].fa}
                      </p>
                    )}
                    <p className="text-[10px] pt-0.5 text-violet-600/80 dark:text-fuchsia-300/80">
                      روی هر کلمه‌ای که بلد نیستی ضربه بزن تا از پایین باز شود
                    </p>
                  </div>
                )}

                <YarnVideoButton word={word.word} />

                {/* Signature Control Strip */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      playChime('step', combo);
                      void handleMasteredSkipInstant();
                    }}
                    className="py-2.5 px-2 rounded-2xl text-[11px] font-extrabold transition active:scale-95 bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border dark:border-emerald-400/25"
                  >
                    اینو کاملاً بلدم
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowDeferMenu((d) => !d)}
                    className="py-2.5 px-2 rounded-2xl text-[11px] font-extrabold transition active:scale-95 bg-violet-500/12 text-violet-700 dark:bg-violet-500/22 dark:text-violet-200 dark:border dark:border-violet-400/25"
                  >
                    بلدم، دیرتر بیار
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowStubbornModal(true)}
                    className="py-2.5 px-2 rounded-2xl text-[11px] font-extrabold transition active:scale-95 bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-200 dark:border dark:border-amber-400/25"
                  >
                    الان نه (سخت)
                  </button>
                </div>

                {/* Manual Defer Quick Popover */}
                {showDeferMenu && (
                  <div className="joy-pop rounded-2xl p-3 border space-y-2 bg-violet-50 border-violet-200/80 dark:bg-violet-500/20 dark:border-violet-400/35">
                    <p className="text-[11px] font-bold text-violet-800 dark:text-violet-100">
                      کی دوباره بیاید؟ (اگر روز استراحت بود خودکار جابه‌جا می‌شود)
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { days: 7, label: '۱ هفته دیگر' },
                        { days: 14, label: '۲ هفته دیگر' },
                        { days: 30, label: '۱ ماه دیگر' },
                      ] as const).map((opt) => (
                        <button
                          key={opt.days}
                          type="button"
                          onClick={() => void handleManualDefer(opt.days)}
                          className="py-2 rounded-xl text-xs font-extrabold shadow-sm active:scale-95 transition bg-white text-zinc-900 dark:bg-[#141620] dark:text-white dark:border dark:border-white/15"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                playChime('step', combo);
                setCombo((c) => c + 1);
                void commitItemAndAdvance({ rating: 3, isCorrect: true, learnedNew: true });
              }}
              className="w-full py-4 rounded-[24px] font-extrabold text-sm active:scale-[0.98] transition bg-zinc-900 text-white hover:bg-zinc-800 shadow-[0_10px_28px_rgba(24,24,27,0.22)] dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-100 dark:shadow-[0_10px_28px_rgba(255,255,255,0.14)]"
            >
              ادامه به تمرین کاربردی
            </button>
          </div>
        )}

        {/* ==================== 3. RECOGNITION & LISTENING ==================== */}
        {(currentItem.kind === 'recognition' || currentItem.kind === 'listening_discriminate') && word && (
          <div key={currentItem.id} className="joy-enter flex flex-col gap-4">
            <div className="joy-card rounded-[30px] p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-violet-500/12 text-violet-700 dark:bg-violet-500/22 dark:text-violet-200">
                  {currentItem.kind === 'listening_discriminate' ? (
                    <Headphones className="w-3.5 h-3.5" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{currentItem.prompt_fa}</span>
                </span>
              </div>

              <div className="text-center py-4 space-y-2">
                {currentItem.kind === 'listening_discriminate' && !cardAnswered ? (
                  <button
                    type="button"
                    onClick={() => void handlePlayWord(word.word)}
                    className="w-20 h-20 mx-auto rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white flex flex-col items-center justify-center gap-1 shadow-[0_14px_32px_rgba(168,85,247,0.45)] active:scale-90 transition"
                  >
                    {isSpeaking ? <AudioWaveBars active colorClass="bg-white" /> : <Volume2 className="w-7 h-7" />}
                    <span className="text-[10px] font-bold">پخش</span>
                  </button>
                ) : (
                  <>
                    <p dir="ltr" className="font-en text-3xl sm:text-4xl font-black tracking-tight">
                      {word.word}
                    </p>
                    {shownIpa && (
                      <p dir="ltr" className="font-en text-sm text-zinc-500 dark:text-zinc-400">
                        {shownIpa}
                      </p>
                    )}
                    {session.quiet_mode !== 'silent' && (
                      <button
                        type="button"
                        onClick={() => void handlePlayWord(word.word)}
                        className="joy-glass mt-2 inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold active:scale-90 transition"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-violet-600 dark:text-fuchsia-300" />
                        <span>شنیدن</span>
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {recognitionChoices.map((choice) => {
                  const isTarget = choice.id === word.id;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={cardAnswered}
                      onClick={() => {
                        setCardAnswered(true);
                        setCardResult({
                          correct: isTarget,
                          message: isTarget
                            ? `درست بود! ${word.translation_fa}`
                            : `نزدیک بود! معنی دقیق: ${word.translation_fa}`,
                        });
                        if (isTarget) {
                          playChime('step', combo);
                          setCombo((c) => c + 1);
                        } else {
                          playChime('miss', 0);
                          setCombo(0);
                        }
                      }}
                      className={`min-h-[54px] rounded-2xl px-4 py-3 text-sm font-bold text-right border transition active:scale-95 ${
                        cardAnswered && isTarget
                          ? 'bg-emerald-500 text-white border-emerald-500 shadow-md joy-success-pulse'
                          : 'bg-zinc-50 border-zinc-200/70 text-zinc-800 hover:bg-zinc-100 dark:bg-white/[0.07] dark:border-white/10 dark:text-zinc-100 dark:hover:bg-white/12'
                      }`}
                    >
                      {choice.translation_fa}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ==================== 4. CLOZE & MASTERED CHECK ==================== */}
        {(currentItem.kind === 'cloze' || currentItem.kind === 'mastered_check') && word && (
          <div key={currentItem.id} className="joy-enter flex flex-col gap-4">
            {(() => {
              const ex = hydrated?.examples[0] ?? {
                en: `We use ${word.word} in daily life.`,
                fa: word.translation_fa,
              };
              const cloze = buildClozeParts(ex.en, word.word);
              return (
                <div className="joy-card rounded-[30px] p-6 space-y-5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/22 dark:text-indigo-200">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{currentItem.kind === 'mastered_check' ? 'چک سریع ماندگاری' : 'تولید در جملهٔ واقعی'}</span>
                  </div>

                  <div className="space-y-2 py-2">
                    <p dir="ltr" className="font-en text-lg font-extrabold leading-relaxed text-center">
                      <TappableEnglishSentence
                        text={cloze.before}
                        knownWordsSet={knownWordsSet}
                        onLookupWord={(clean, display) => onLookupTerm({ term: clean, display })}
                      />{' '}
                      <span className="inline-block min-w-[92px] border-b-2 px-1 border-fuchsia-500 text-fuchsia-600 dark:border-fuchsia-400 dark:text-fuchsia-300">
                        {cardAnswered ? cloze.matched : typedInput || '______'}
                      </span>{' '}
                      <TappableEnglishSentence
                        text={cloze.after}
                        knownWordsSet={knownWordsSet}
                        onLookupWord={(clean, display) => onLookupTerm({ term: clean, display })}
                      />
                    </p>
                    <p className="text-xs text-center text-zinc-500 dark:text-zinc-400">{ex.fa}</p>
                  </div>

                  {!cardAnswered && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const normalized = typedInput.trim().toLowerCase();
                        const accepted = [
                          word.word.toLowerCase(),
                          cloze.matched.toLowerCase(),
                          ...word.forms.map((f) => f.toLowerCase()),
                        ];
                        const ok = accepted.includes(normalized);
                        setCardAnswered(true);
                        setCardResult({
                          correct: ok,
                          message: ok
                            ? `عالی! «${cloze.matched}» دقیقاً درست است.`
                            : `نزدیک بود! شکل درست: ${cloze.matched}`,
                        });
                        if (ok) {
                          playChime('step', combo);
                          setCombo((c) => c + 1);
                        } else {
                          playChime('miss', 0);
                          setCombo(0);
                        }
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        dir="ltr"
                        value={typedInput}
                        onChange={(e) => setTypedInput(e.target.value)}
                        placeholder="Type the English word..."
                        className="font-en flex-1 rounded-2xl px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:border dark:border-white/10"
                      />
                      <button
                        type="submit"
                        className="px-5 py-3 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-500 text-white text-xs font-extrabold whitespace-nowrap shrink-0 active:scale-95 transition"
                      >
                        بررسی
                      </button>
                    </form>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* ==================== 4B. SPELLING PRACTICE (MEANING -> TYPE WORD) ==================== */}
        {currentItem.kind === 'spelling' && word && (
          <div key={currentItem.id} className="joy-enter flex-1 flex flex-col justify-between gap-4">
            <div className="joy-card rounded-[30px] p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تمرین املای کلمه</span>
                </span>
                {word.part_of_speech.length > 0 && (
                  <span className="font-en text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {word.part_of_speech.join(' · ')}
                  </span>
                )}
              </div>

              <div className="text-center py-3 space-y-2.5">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  املای این معنی را بنویس:
                </p>
                <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                  {word.translation_fa}
                </h2>
                {showSpellingHint && (
                  <p dir="ltr" className="font-en text-sm font-extrabold tracking-widest text-violet-600 dark:text-fuchsia-300">
                    {word.word[0]}
                    {word.word
                      .slice(1)
                      .replace(/[^\s-]/g, ' _ ')}
                    <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 ml-2">
                      ({word.word.length} حرف)
                    </span>
                  </p>
                )}
                <div className="flex items-center justify-center gap-2 pt-1">
                  {session.quiet_mode !== 'silent' && (
                    <button
                      type="button"
                      onClick={() => void handlePlayWord(word.word)}
                      className="joy-glass inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold active:scale-90 transition"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-violet-600 dark:text-fuchsia-300" />
                      <span>پخش تلفظ</span>
                    </button>
                  )}
                  {!showSpellingHint && !cardAnswered && (
                    <button
                      type="button"
                      onClick={() => setShowSpellingHint(true)}
                      className="px-3.5 py-2 rounded-full text-xs font-bold transition active:scale-95 bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200"
                    >
                      راهنما (حرف اول)
                    </button>
                  )}
                </div>
              </div>

              {!cardAnswered && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const normalized = typedInput.trim().toLowerCase();
                    if (!normalized) return;
                    const accepted = [
                      word.word.toLowerCase(),
                      ...word.forms.map((f) => f.toLowerCase()),
                    ];
                    const ok = accepted.includes(normalized);
                    setCardAnswered(true);
                    setCardResult({
                      correct: ok,
                      message: ok
                        ? `آفرین! املای «${word.word}» کاملاً درست است.`
                        : `املای درست: ${word.word}`,
                    });
                    if (ok) {
                      playChime('step', combo);
                      setCombo((c) => c + 1);
                    } else {
                      playChime('miss', 0);
                      setCombo(0);
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    dir="ltr"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={typedInput}
                    onChange={(e) => setTypedInput(e.target.value)}
                    placeholder="Type the spelling..."
                    className="font-en flex-1 rounded-2xl px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:border dark:border-white/10"
                  />
                  <button
                    type="submit"
                    className="px-5 py-3 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-500 text-white text-xs font-extrabold whitespace-nowrap shrink-0 active:scale-95 transition"
                  >
                    بررسی
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* ==================== 4C. SPEAKING / MICROPHONE PRONUNCIATION CHECK ==================== */}
        {currentItem.kind === 'speaking' && word && (
          <div key={currentItem.id} className="joy-enter flex-1 flex flex-col justify-between gap-4">
            {(() => {
              const ex = hydrated?.examples[0] ?? {
                en: `I use ${word.word} every day.`,
                fa: word.translation_fa,
              };
              return (
                <div className="joy-card rounded-[30px] p-6 space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-sky-500/12 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">
                      <Mic className="w-3.5 h-3.5" />
                      <span>تلفظ و خواندن با میکروفون</span>
                    </span>
                    <span className="font-en text-xs font-extrabold text-violet-700 dark:text-violet-300">
                      {word.word}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                    جملهٔ زیر را با صدای بلند بخوان تا بررسی کنیم کلمهٔ{' '}
                    <strong dir="ltr" className="font-en text-zinc-900 dark:text-white">
                      {word.word}
                    </strong>{' '}
                    را درست تلفظ کرده‌ای یا نه:
                  </p>

                  <div className="rounded-2xl p-4 border text-center space-y-2 bg-gradient-to-br from-sky-500/8 to-violet-500/8 border-sky-400/20 dark:from-sky-500/14 dark:to-violet-500/14 dark:border-sky-400/25">
                    <p dir="ltr" className="font-en text-lg font-extrabold leading-relaxed">
                      <TappableEnglishSentence
                        text={ex.en}
                        knownWordsSet={knownWordsSet}
                        onLookupWord={(clean, display) => onLookupTerm({ term: clean, display })}
                      />
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{ex.fa}</p>
                    {session.quiet_mode !== 'silent' && (
                      <button
                        type="button"
                        onClick={() => void handlePlayWord(ex.en)}
                        className="joy-glass mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-bold active:scale-90 transition"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-violet-600 dark:text-violet-300" />
                        <span>شنیدن دوباره</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleStartMicCheck(word, ex.en)}
                      aria-label={isListeningMic ? 'توقف ضبط' : 'شروع صحبت با میکروفون'}
                      className={`w-20 h-20 rounded-full flex flex-col items-center justify-center gap-1 text-white shadow-lg transition active:scale-90 ${
                        isListeningMic
                          ? 'bg-rose-500 shadow-rose-500/40 animate-pulse ring-4 ring-rose-400/35'
                          : 'bg-gradient-to-br from-sky-500 to-indigo-600 shadow-indigo-500/35'
                      }`}
                    >
                      {isListeningMic ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
                      <span className="text-[10px] font-bold">
                        {isListeningMic ? 'گوش می‌دهم' : 'شروع صحبت'}
                      </span>
                    </button>

                    {micTranscript && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-300 text-center">
                        شنیده شد:{' '}
                        <span dir="ltr" className="font-en font-bold text-zinc-900 dark:text-white">
                          "{micTranscript}"
                        </span>
                      </p>
                    )}

                    {micError && (
                      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 text-center leading-relaxed">
                        {micError}
                      </p>
                    )}

                    {!cardAnswered && (
                      <button
                        type="button"
                        onClick={() => {
                          setCardAnswered(true);
                          setCardResult({
                            correct: true,
                            message: 'تمرین تلفظ ثبت شد — آفرین که با صدای بلند خوندی!',
                          });
                        }}
                        className="text-[11px] font-bold text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white underline underline-offset-4"
                      >
                        میکروفون ندارم · بلند خوندم و ادامه می‌دم
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* ==================== 5. SHADOWING (LIVE, NO RECORDING) ==================== */}
        {currentItem.kind === 'shadowing' && word && (
          <div key={currentItem.id} className="joy-enter flex flex-col gap-4">
            <div className="joy-card rounded-[30px] p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-fuchsia-500/12 text-fuchsia-700 dark:bg-fuchsia-500/22 dark:text-fuchsia-200">
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>سایه‌زنی زنده</span>
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  <Shield className="w-3 h-3" />
                  <span>بدون ضبط صدا</span>
                </span>
              </div>

              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                جمله را بشنو و هم‌زمان یا بلافاصله با صدای خودت تکرار کن. روی هر کلمه ضربه بزنی اطلاعاتش باز می‌شود.
              </p>

              <div className="rounded-2xl p-4 border text-center space-y-2 bg-gradient-to-br from-violet-500/10 to-fuchsia-500/10 border-violet-400/20 dark:from-violet-500/18 dark:to-fuchsia-500/15 dark:border-violet-400/25">
                <p dir="ltr" className="text-lg font-extrabold leading-relaxed">
                  <TappableEnglishSentence
                    text={hydrated?.examples[0]?.en ?? `I use ${word.word} every day.`}
                    knownWordsSet={knownWordsSet}
                    onLookupWord={(clean, display) => onLookupTerm({ term: clean, display })}
                  />
                </p>
                {hydrated?.examples[0]?.fa && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{hydrated.examples[0].fa}</p>
                )}
              </div>

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void handlePlayWord(hydrated?.examples[0]?.en ?? word.word);
                    setShadowDone(true);
                  }}
                  className={`w-20 h-20 rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white flex flex-col items-center justify-center gap-1 shadow-[0_14px_32px_rgba(168,85,247,0.45)] active:scale-90 transition ${
                    isSpeaking ? 'scale-105' : ''
                  }`}
                >
                  {isSpeaking ? <AudioWaveBars active colorClass="bg-white" /> : <Volume2 className="w-7 h-7" />}
                  <span className="text-[10px] font-bold">پخش مدل</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  playChime('step', combo);
                  void commitItemAndAdvance({ rating: 3, isCorrect: true, produced: true });
                }}
                className="w-full py-4 rounded-[24px] font-extrabold text-sm active:scale-[0.98] transition bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
              >
                {shadowDone ? 'بلند تکرارش کردم · بعدی' : 'تکرار کردم · ادامه'}
              </button>
              <button
                type="button"
                onClick={() => void handleCycleQuietMode()}
                className="w-full py-3 rounded-[20px] text-xs font-bold transition active:scale-95 text-violet-700 bg-violet-500/10 dark:text-violet-200 dark:bg-violet-500/20 dark:border dark:border-violet-400/25"
              >
                الان نمی‌توانم حرف بزنم ← تبدیل به حالت بی‌صدا
              </button>
            </div>
          </div>
        )}

        {/* ==================== 6. SENTENCE ORDER CHIP BUILDER ==================== */}
        {currentItem.kind === 'sentence_order' && word && (
          <div key={currentItem.id} className="joy-enter flex flex-col gap-4">
            <div className="joy-card rounded-[30px] p-5 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-violet-500/15 text-violet-700 dark:bg-violet-500/22 dark:text-violet-200">
                  <Headphones className="w-3.5 h-3.5" />
                  <span>ساخت جمله در بافت</span>
                </span>
                {session.quiet_mode !== 'silent' && (
                  <button
                    type="button"
                    onClick={() => void handlePlayWord(hydrated?.examples[0]?.en ?? word.word)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-fuchsia-300"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>بشنو</span>
                  </button>
                )}
              </div>

              <p className="text-xs font-bold text-zinc-600 dark:text-zinc-300">
                تکه‌های جمله را مرتب کن: «{hydrated?.examples[0]?.fa ?? word.translation_fa}»
              </p>

              <div
                dir="ltr"
                className="min-h-[56px] rounded-2xl p-2.5 flex flex-wrap gap-1.5 items-center bg-zinc-100/85 dark:bg-white/[0.07] dark:border dark:border-white/10"
              >
                {selectedOrderTokens.length === 0 ? (
                  <span className="text-xs px-2 text-zinc-500 dark:text-zinc-400">
                    روی کلمه‌های پایین ضربه بزن...
                  </span>
                ) : (
                  selectedOrderTokens.map((tok, i) => (
                    <button
                      key={`${tok}_${i}`}
                      type="button"
                      disabled={cardAnswered}
                      onClick={() => {
                        setSelectedOrderTokens((prev) => prev.filter((_, idx) => idx !== i));
                        setAvailableTokens((prev) => [...prev, tok]);
                      }}
                      className="joy-pop font-en px-3 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-bold shadow-sm"
                    >
                      {tok}
                    </button>
                  ))
                )}
              </div>

              <div dir="ltr" className="flex flex-wrap gap-2 justify-center pt-1">
                {availableTokens.map((tok, i) => (
                  <button
                    key={`${tok}_avail_${i}`}
                    type="button"
                    disabled={cardAnswered}
                    onClick={() => {
                      setAvailableTokens((prev) => prev.filter((_, idx) => idx !== i));
                      setSelectedOrderTokens((prev) => [...prev, tok]);
                    }}
                    className="font-en px-3.5 py-2 rounded-xl text-xs font-bold transition active:scale-90 bg-white border border-zinc-200 shadow-sm text-zinc-800 dark:bg-white/12 dark:text-white dark:border-white/15"
                  >
                    {tok}
                  </button>
                ))}
              </div>
            </div>

            {!cardAnswered && selectedOrderTokens.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const target = (hydrated?.examples[0]?.en ?? `I use ${word.word} every day.`)
                    .replace(/[.!?]+$/, '')
                    .toLowerCase();
                  const ok = selectedOrderTokens.join(' ').toLowerCase() === target;
                  setCardAnswered(true);
                  setCardResult({
                    correct: ok,
                    message: ok
                      ? 'ترتیب جمله کاملاً درست بود!'
                      : `جملهٔ مدل: ${hydrated?.examples[0]?.en ?? target}`,
                  });
                  playChime(ok ? 'step' : 'miss', ok ? combo : 0);
                }}
                className="w-full py-4 rounded-[24px] font-extrabold text-sm bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 active:scale-[0.98] transition"
              >
                بررسی ترتیب جمله
              </button>
            )}
          </div>
        )}

        {/* ==================== 7. SILENT IPA RECOGNITION ==================== */}
        {currentItem.kind === 'quiet_syllable_ipa' && word && (
          <div key={currentItem.id} className="joy-enter flex flex-col gap-4">
            <div className="joy-card rounded-[30px] p-6 space-y-5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-amber-500/15 text-amber-800 dark:bg-amber-500/22 dark:text-amber-200">
                <VolumeX className="w-3.5 h-3.5" />
                <span>حالت کاملاً ساکت · تشخیص IPA</span>
              </div>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                بدون نیاز به صدا، کدام آوانویسی IPA مربوط به واژهٔ{' '}
                <strong dir="ltr" className="font-en text-zinc-900 dark:text-white">{word.word}</strong> است؟
              </p>
              <div className="space-y-2.5 font-en">
                {[
                  { ipa: shownIpa || `/${word.word}/`, correct: true },
                  { ipa: `/${word.word.slice(0, 2)}ˈ${word.word.slice(2)}/`, correct: false },
                ]
                  .sort((a, b) => a.ipa.localeCompare(b.ipa))
                  .map((opt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={cardAnswered}
                      onClick={() => {
                        setIpaChoiceIdx(idx);
                        setCardAnswered(true);
                        setCardResult({
                          correct: opt.correct,
                          message: opt.correct
                            ? 'تشخیص IPA کاملاً درست بود!'
                            : `آوانگاری دقیق: ${shownIpa || word.word}`,
                        });
                        playChime(opt.correct ? 'step' : 'miss', combo);
                      }}
                      className={`w-full p-4 rounded-2xl text-center text-base font-bold transition active:scale-95 ${
                        ipaChoiceIdx === idx
                          ? opt.correct
                            ? 'bg-emerald-500 text-white joy-success-pulse'
                            : 'bg-amber-400/20 text-amber-800 border border-amber-400 dark:bg-amber-500/22 dark:text-amber-200'
                          : 'bg-zinc-50 border border-zinc-200/80 text-zinc-800 dark:bg-white/[0.07] dark:text-zinc-100 dark:border-white/10'
                      }`}
                    >
                      {opt.ipa}
                    </button>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* ==================== 8. STUBBORN TREATMENT CARD ==================== */}
        {currentItem.kind === 'stubborn_treatment' && word && (
          <div key={currentItem.id} className="joy-enter joy-card rounded-[30px] p-5 space-y-4">
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 space-y-1.5">
              <p className="text-xs font-extrabold text-amber-800 dark:text-amber-200">
                درمان متفاوت برای «{word.word}»
              </p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-300">
                وقتی کلمه‌ای سخت است، با یک زاویهٔ تازه برمی‌گردد
              </p>
              {confusableWord && (
                <p className="text-xs pt-1">
                  <strong className="font-en">{word.word}</strong> ≠{' '}
                  <strong className="font-en">{confusableWord.word}</strong> ({confusableWord.translation_fa})
                </p>
              )}
            </div>

            {!cardAnswered && (
              <div className="space-y-2.5">
                <input
                  value={personalNoteKeyword}
                  onChange={(e) => setPersonalNoteKeyword(e.target.value)}
                  placeholder="کلیدواژهٔ فارسی (حافظه‌یار)..."
                  className="w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 dark:bg-white/10 dark:text-white dark:border dark:border-white/10"
                />
                <input
                  dir="ltr"
                  value={personalNoteSentence}
                  onChange={(e) => setPersonalNoteSentence(e.target.value)}
                  placeholder="Write a personal sentence..."
                  className="font-en w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 dark:bg-white/10 dark:text-white dark:border dark:border-white/10"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await saveUserWordNote(word.id, personalNoteSentence, personalNoteKeyword);
                      setCardAnswered(true);
                      setCardResult({
                        correct: true,
                        message: 'درمان ثبت شد و کلمه با جملهٔ شخصی برمی‌گردد.',
                      });
                    }}
                    className="py-3.5 rounded-2xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 text-xs font-extrabold"
                  >
                    ذخیره و ادامه
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleParkStubborn()}
                    className="py-3.5 rounded-2xl bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 text-xs font-bold"
                  >
                    فعلاً کنار بگذار
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== 9. GRAMMAR DRILL ==================== */}
        {currentItem.kind === 'grammar_drill' && activeGrammar && (
          <div key={currentItem.id} className="joy-enter joy-card rounded-[30px] p-5 space-y-4">
            <div className="rounded-2xl p-4 space-y-2 bg-violet-50/80 border border-violet-200/70 dark:bg-violet-500/14 dark:border-violet-400/25">
              <p className="text-sm font-black text-violet-900 dark:text-fuchsia-200">
                {activeGrammar.title_fa}
              </p>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                {activeGrammar.explanation_fa}
              </p>
              <div className="pt-1 space-y-1">
                {activeGrammar.examples.map((ex, i) => (
                  <p key={i} dir="ltr" className="font-en text-xs font-semibold text-left">
                    • {ex.en}
                  </p>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-bold text-zinc-600 dark:text-zinc-300">
                {activeGrammar.drill_prompt_fa}
              </p>
              <p dir="ltr" className="font-en text-base font-extrabold text-center py-2">
                {activeGrammar.drill_sentence_before} _____ {activeGrammar.drill_sentence_after}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {activeGrammar.drill_options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    disabled={cardAnswered}
                    onClick={() => {
                      const ok = opt === activeGrammar.drill_answer;
                      setCardAnswered(true);
                      setCardResult({
                        correct: ok,
                        message: ok
                          ? 'دقیقاً درست بود!'
                          : `گزینهٔ درست: ${activeGrammar.drill_answer}`,
                      });
                      playChime(ok ? 'step' : 'miss', combo);
                    }}
                    className={`font-en py-3 rounded-2xl border text-xs font-extrabold transition active:scale-95 ${
                      cardAnswered && opt === activeGrammar.drill_answer
                        ? 'bg-emerald-500 text-white border-emerald-500 joy-success-pulse'
                        : 'bg-zinc-50 border-zinc-200/80 dark:bg-white/[0.07] dark:border-white/10'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ==================== 10. MISSION WRAP ==================== */}
        {currentItem.kind === 'mission_wrap' && (
          <div key={currentItem.id} className="joy-enter joy-card rounded-[30px] p-5 space-y-4">
            <p className="text-sm font-black">
              تولید کوتاه پایانی (مقایسه با جملهٔ مدل)
            </p>
            <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              یک یا دو جمله دربارهٔ امروز یا صبح خودت بنویس تا با نمونهٔ مدل مقایسه کنی:
            </p>
            <textarea
              dir="ltr"
              rows={3}
              value={missionSelfDraft}
              onChange={(e) => setMissionSelfDraft(e.target.value)}
              placeholder="Write 1–2 short English sentences..."
              className="font-en w-full rounded-2xl p-3.5 text-sm outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 dark:bg-white/10 dark:text-white dark:border dark:border-white/10"
            />
            {!cardAnswered && (
              <button
                type="button"
                onClick={() => {
                  setCardAnswered(true);
                  setCardResult({
                    correct: true,
                    message:
                      'جملهٔ مدل برای مقایسه: Every morning I wake up early, drink coffee, and get ready for work.',
                  });
                  playChime('step', combo);
                }}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-500 text-white text-sm font-extrabold active:scale-[0.98] transition"
              >
                مقایسه با جملهٔ مدل
              </button>
            )}
          </div>
        )}

        {/* Calm Feedback + Automatic FSRS Scheduling (Single Continue Button) */}
        {cardAnswered && cardResult && (
          <div className="joy-pop space-y-3 pt-1">
            <div
              className={`rounded-2xl px-4 py-3 text-xs font-bold text-center border ${
                cardResult.correct
                  ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-700 dark:bg-emerald-500/20 dark:border-emerald-400/35 dark:text-emerald-200'
                  : 'bg-amber-500/10 border-amber-400/30 text-amber-800 dark:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-100'
              }`}
            >
              {cardResult.message}
            </div>

            <button
              type="button"
              onClick={() => {
                const autoRating: FsrsRating = cardResult.correct
                  ? currentItem.kind === 'spelling' && showSpellingHint
                    ? 2
                    : 3
                  : 1;
                void commitItemAndAdvance({
                  rating: autoRating,
                  isCorrect: cardResult.correct,
                  produced: currentItem.skill === 'production',
                });
              }}
              className="w-full py-4 rounded-[24px] bg-gradient-to-l from-violet-600 to-indigo-600 text-white font-extrabold text-sm shadow-[0_10px_24px_rgba(99,102,241,0.32)] active:scale-[0.98] transition"
            >
              {session.current_index >= session.items.length - 1
                ? 'پایان جلسه و دیدن آینهٔ پیشرفت'
                : 'ادامه'}
            </button>
          </div>
        )}
      </div>

      {/* Stubborn Word Treatment Bottom Sheet (triggered from new_word_intro) */}
      {showStubbornModal && word && (
        <div
          onClick={() => setShowStubbornModal(false)}
          className="joy-backdrop-in fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end justify-center p-2.5 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="joy-sheet-in w-full max-w-[460px] rounded-[34px] p-5 space-y-4 bg-white text-zinc-900 shadow-2xl dark:bg-[#171923] dark:text-zinc-100 dark:border dark:border-white/15 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="w-10 h-1.5 rounded-full bg-zinc-400/40 mx-auto -mt-1" />
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">درمان متفاوت برای «{word.word}»</h3>
                <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400">
                  وقتی کلمه‌ای سخت است، با یک زاویهٔ تازه برمی‌گردد
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStubbornModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confusableWord && (
              <div className="rounded-2xl p-3 border text-xs space-y-1 bg-violet-500/10 border-violet-400/20 text-zinc-700 dark:bg-violet-500/18 dark:border-violet-400/30 dark:text-zinc-100">
                <p className="font-bold text-violet-700 dark:text-violet-200">
                  مقایسه با کلمهٔ شبیه:
                </p>
                <p>
                  <strong className="font-en">{word.word}</strong> ({word.translation_fa}) ≠{' '}
                  <strong className="font-en">{confusableWord.word}</strong> ({confusableWord.translation_fa})
                </p>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-bold block">کلیدواژهٔ فارسی (حافظه‌یار):</label>
              <input
                value={personalNoteKeyword}
                onChange={(e) => setPersonalNoteKeyword(e.target.value)}
                placeholder="یک نشانهٔ ساده بنویس..."
                className="w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:border dark:border-white/10"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold block">یک جمله از زندگی خودت (اختیاری):</label>
              <input
                dir="ltr"
                value={personalNoteSentence}
                onChange={(e) => setPersonalNoteSentence(e.target.value)}
                placeholder="Write a short sentence..."
                className="font-en w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:border dark:border-white/10"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  await saveUserWordNote(word.id, personalNoteSentence, personalNoteKeyword);
                  setShowStubbornModal(false);
                  onTriggerToast('یادداشت شخصی ذخیره شد');
                  await commitItemAndAdvance({ rating: 2, isCorrect: true, learnedNew: true });
                }}
                className="flex-1 py-3.5 rounded-2xl text-xs font-extrabold bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
              >
                ذخیره و رد کردن فعلی
              </button>
              <button
                type="button"
                onClick={() => void handleParkStubborn()}
                className="px-4 py-3.5 rounded-2xl text-xs font-bold bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
              >
                رد کن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
