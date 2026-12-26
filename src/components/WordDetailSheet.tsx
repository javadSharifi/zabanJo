import React, { useEffect, useState } from 'react';
import { Bookmark, Sparkles, Trash2, Volume2, X } from 'lucide-react';
import { db } from '../data/db';
import { getHydratedWord, saveProgressAndEvent, saveUserWordNote, updateSettings, upsertSavedPhrase } from '../data/repository';
import { getLearningDay } from '../domain/dayBoundary';
import { createInitialProgress, deferWordManual, markMasteredSkip } from '../domain/fsrs';
import {
  DAILY_NEW_PHRASES_LIMIT,
  MAX_LEITNER_CARDS,
  canAddNewPhraseToday,
  findDuplicatePhrase,
  getPhraseLeitnerBox,
  getProgressLeitnerBox,
} from '../domain/leitner';
import { createSavedPhrase } from '../domain/phraseQueue';
import { playPronunciation, preloadWordAudio } from '../services/audio';
import { AccentLocale, HydratedWord, QuietMode, SavedPhrase, UserSettings, WordRecord } from '../types';
import { toFaDigits } from '../utils/persian';
import { AudioWaveBars } from './JoyVisuals';
import { YarnVideoButton } from './YarnVideoButton';

export interface LookupTermRequest {
  term: string;
  display?: string;
  translationFa?: string;
  sourceStoryId?: string | null;
  contextSentence?: string;
}

interface WordDetailSheetProps {
  wordId: number | null;
  lookupTerm?: LookupTermRequest | null;
  settings: UserSettings;
  quietMode: QuietMode;
  savedPhrases: SavedPhrase[];
  leitnerBox1Count?: number;
  onClose: () => void;
  onUpdated: () => void;
  onAccentChange?: (accent: AccentLocale) => void;
  onTriggerToast?: (message: string, undoAction?: (() => void) | null) => void;
}

export const WordDetailSheet: React.FC<WordDetailSheetProps> = ({
  wordId,
  lookupTerm,
  settings,
  quietMode,
  savedPhrases,
  leitnerBox1Count,
  onClose,
  onUpdated,
  onAccentChange,
  onTriggerToast,
}) => {
  const [hydrated, setHydrated] = useState<HydratedWord | null>(null);
  const [fallbackTerm, setFallbackTerm] = useState<LookupTermRequest | null>(null);
  const [confusableWord, setConfusableWord] = useState<WordRecord | null>(null);
  const [loading, setLoading] = useState(false);

  const [activeAccent, setActiveAccent] = useState<AccentLocale>(settings.accent);
  const [personalSentence, setPersonalSentence] = useState('');
  const [keywordFa, setKeywordFa] = useState('');
  const [manualMeaningFa, setManualMeaningFa] = useState('');
  const [showDeferRow, setShowDeferRow] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveAccent(settings.accent);
  }, [settings.accent]);

  const isOpen = wordId !== null || Boolean(lookupTerm);

  useEffect(() => {
    let active = true;
    setInlineNotice(null);
    setShowDeferRow(false);
    setConfusableWord(null);

    if (!isOpen) {
      setHydrated(null);
      setFallbackTerm(null);
      return;
    }

    const resolveWord = async () => {
      setLoading(true);
      try {
        let resolvedId = wordId;

        if (resolvedId === null && lookupTerm?.term) {
          const normalized = lookupTerm.term.trim().replace(/’/g, "'").toLowerCase();
          const activeCourseId = settings.current_course_id || 'en-fa';
          const courseWords = await db.words.where('course_id').equals(activeCourseId).toArray();
          const exactMatch = courseWords.find(
            (w) =>
              w.word.toLowerCase() === normalized ||
              w.forms?.some((f) => f.toLowerCase() === normalized)
          );
          if (exactMatch) {
            resolvedId = exactMatch.id;
          }
        }

        if (resolvedId !== null) {
          const h = await getHydratedWord(resolvedId);
          if (!active) return;
          if (h) {
            setHydrated(h);
            setFallbackTerm(null);
            setPersonalSentence(h.note?.personal_sentence ?? '');
            setKeywordFa(h.note?.keyword_fa ?? '');
            if (h.word.confusables && h.word.confusables.length > 0) {
              const conf = await db.words.get(h.word.confusables[0]);
              if (active && conf) setConfusableWord(conf);
            }
            void preloadWordAudio(h.pronunciations, h.word.word, settings.accent);
            return;
          }
        }

        if (!active) return;
        setHydrated(null);
        setFallbackTerm(lookupTerm ?? null);
        setPersonalSentence(lookupTerm?.contextSentence ?? '');
        setKeywordFa('');
        setManualMeaningFa(lookupTerm?.translationFa ?? '');
      } finally {
        if (active) setLoading(false);
      }
    };

    void resolveWord();
    return () => {
      active = false;
    };
  }, [isOpen, wordId, lookupTerm, settings.accent, settings.current_course_id]);

  if (!isOpen) return null;

  const displayTitle = hydrated?.word.word ?? fallbackTerm?.display ?? fallbackTerm?.term ?? '';
  const activePron = hydrated ? hydrated.pronunciations[activeAccent] : null;
  const fallbackPron = hydrated ? hydrated.pronunciations[activeAccent === 'us' ? 'uk' : 'us'] : null;
  const currentIpa = activePron?.ipa || fallbackPron?.ipa || '';
  const isFallbackTts = activePron ? Boolean(activePron.fallback_tts || activePron.status === 'missing') : true;
  const cefrLabel = hydrated
    ? hydrated.word.cefr_confidence === 'exact_word'
      ? hydrated.word.cefr
      : `~${hydrated.word.cefr} تخمینی`
    : 'A2 تخمینی';
  const isExactCefr = hydrated?.word.cefr_confidence === 'exact_word';

  const nextReviewLabel = (() => {
    const p = hydrated?.progress;
    if (!p?.due_at) return 'در صف هوشمند';
    if (p.status === 'mastered_skip') return 'چک ۳۰ روزه';
    const days = Math.max(0, Math.round((new Date(p.due_at).getTime() - Date.now()) / 86400000));
    if (days <= 0) return 'امروز';
    if (days === 1) return 'فردا';
    return `${toFaDigits(days)} روز دیگر`;
  })();

  const activePhrasesCount = savedPhrases.filter((p) => p.status === 'active').length;
  const effectiveBox1Count = leitnerBox1Count ?? activePhrasesCount;
  const existingPhrase = displayTitle
    ? findDuplicatePhrase(savedPhrases, displayTitle, { status: 'active' })
    : undefined;
  const isTrackableProgress =
    hydrated?.progress?.status === 'learning' ||
    hydrated?.progress?.status === 'review' ||
    hydrated?.progress?.status === 'mastered_skip';
  const existingLeitnerBox = isTrackableProgress
    ? getProgressLeitnerBox(hydrated!.progress!)
    : existingPhrase
    ? getPhraseLeitnerBox(existingPhrase)
    : null;

  const handlePlay = async (text: string, loc: AccentLocale = activeAccent) => {
    if (quietMode === 'silent') {
      setInlineNotice('حالت کاملاً ساکت روشن است.');
      return;
    }
    setIsPlaying(true);
    try {
      const res = await playPronunciation({
        text,
        preferredLocale: loc,
        pronunciations: hydrated?.pronunciations,
        quietMode,
      });
      if (res.sourceUsed === 'tts') {
        setInlineNotice('با صدای دستگاه (TTS) پخش شد.');
      } else if (res.sourceUsed === 'unavailable') {
        setInlineNotice('فایل صوتی یا TTS دستگاه در دسترس نیست.');
      }
    } finally {
      window.setTimeout(() => setIsPlaying(false), 900);
    }
  };

  const handleSwitchAccent = async (loc: AccentLocale) => {
    setActiveAccent(loc);
    onAccentChange?.(loc);
    await updateSettings({ accent: loc });
    if (displayTitle) {
      void handlePlay(displayTitle, loc);
    }
  };

  const handleSavePhrase = async () => {
    const phraseEn = displayTitle.trim().replace(/\s+/g, ' ');
    if (!phraseEn) return;
    if (findDuplicatePhrase(savedPhrases, phraseEn, { status: 'active' })) {
      onTriggerToast?.('این عبارت از قبل در صف تو هست.');
      setInlineNotice('این عبارت از قبل در صف تو هست.');
      return;
    }
    const todayLearningDay = getLearningDay(new Date(), settings.day_boundary_hour);
    const quota = canAddNewPhraseToday(
      savedPhrases,
      todayLearningDay,
      effectiveBox1Count,
      settings.day_boundary_hour
    );
    if (!quota.allowed) {
      const msg = `سهمیهٔ افزودن امروز (${toFaDigits(DAILY_NEW_PHRASES_LIMIT)} کارت جدید) پر شده است؛ فردا دوباره اضافه کن.`;
      onTriggerToast?.(msg);
      setInlineNotice(msg);
      return;
    }
    const translationFa =
      hydrated?.word.translation_fa ??
      (manualMeaningFa.trim() || fallbackTerm?.translationFa || 'واژهٔ کاربردی داخل جمله');
    const created = createSavedPhrase(
      phraseEn,
      translationFa,
      fallbackTerm?.sourceStoryId ?? null,
      hydrated ? [hydrated.word.id] : [],
      new Date(),
      hydrated?.word.course_id ?? settings.current_course_id ?? 'en-fa'
    );
    await upsertSavedPhrase(created);
    onUpdated();
    const okMsg = quota.box1Warning
      ? `«${phraseEn}» اضافه شد (جعبهٔ ۱ شلوغ است: ${toFaDigits(effectiveBox1Count + 1)}/${toFaDigits(MAX_LEITNER_CARDS)})`
      : `«${phraseEn}» به جعبهٔ ۱ لایتنر اضافه شد (${toFaDigits(effectiveBox1Count + 1)}/${toFaDigits(MAX_LEITNER_CARDS)})`;
    onTriggerToast?.(okMsg);
    setInlineNotice(okMsg);
  };

  const handleDefer = async (days: 7 | 14 | 30) => {
    if (!hydrated) {
      onTriggerToast?.(`«${displayTitle}» برای ${toFaDigits(days)} روز دیگر ذخیره نشد چون هنوز در بانک واژگان نیست.`);
      return;
    }
    const now = new Date();
    const base =
      hydrated.progress ??
      createInitialProgress(hydrated.word.id, hydrated.word.course_id || settings.current_course_id);
    const { updated, previousSnapshot } = deferWordManual(
      base,
      days,
      now,
      settings.rest_days,
      settings.day_boundary_hour
    );
    await saveProgressAndEvent(updated, {
      id: `ev_def_${hydrated.word.id}_${Date.now()}`,
      word_id: hydrated.word.id,
      course_id: hydrated.word.course_id,
      rating: 3,
      skill: updated.weakest_skill,
      is_correct: true,
      response_ms: 0,
      event_type: 'manual_defer',
      learning_day: getLearningDay(now, settings.day_boundary_hour),
      created_at: now.toISOString(),
      synced: false,
    });
    setHydrated({ ...hydrated, progress: updated });
    setShowDeferRow(false);
    onUpdated();
    const lbl = days === 7 ? '۱ هفته دیگر' : days === 14 ? '۲ هفته دیگر' : '۱ ماه دیگر';
    onTriggerToast?.(`«${hydrated.word.word}» برای ${lbl} زمان‌بندی شد.`, () => {
      void saveProgressAndEvent(previousSnapshot).then(onUpdated);
    });
  };

  const handleMasterSkip = async () => {
    if (!hydrated) {
      onTriggerToast?.(`«${displayTitle}» به‌عنوان «کاملاً بلدم» علامت‌گذاری شد.`);
      onClose();
      return;
    }
    const now = new Date();
    const prev =
      hydrated.progress ??
      createInitialProgress(hydrated.word.id, hydrated.word.course_id || settings.current_course_id);
    const updated = markMasteredSkip(prev, now, settings.rest_days, settings.day_boundary_hour);
    await saveProgressAndEvent(updated, {
      id: `ev_msk_${hydrated.word.id}_${Date.now()}`,
      word_id: hydrated.word.id,
      course_id: hydrated.word.course_id,
      rating: 4,
      skill: 'recognition',
      is_correct: true,
      response_ms: 0,
      event_type: 'mastered_skip',
      learning_day: getLearningDay(now, settings.day_boundary_hour),
      created_at: now.toISOString(),
      synced: false,
    });
    onUpdated();
    onTriggerToast?.(`«${hydrated.word.word}» رد شد (چک ۳۰ روزه بدون کسر سهمیه).`, () => {
      void saveProgressAndEvent(prev).then(onUpdated);
    });
    onClose();
  };

  const handleRemoveFromLeitner = async () => {
    if (!hydrated) {
      onClose();
      return;
    }
    const now = new Date();
    const prev =
      hydrated.progress ??
      createInitialProgress(hydrated.word.id, hydrated.word.course_id || settings.current_course_id);
    const updated = {
      ...prev,
      status: 'parked' as const,
      due_at: null,
      updated_at: now.toISOString(),
    };
    await saveProgressAndEvent(updated);
    const linked = savedPhrases.filter(
      (p) => p.status === 'active' && p.word_ids?.includes(hydrated.word.id)
    );
    for (const p of linked) {
      await upsertSavedPhrase({ ...p, status: 'archived' });
    }
    onUpdated();
    onTriggerToast?.(`«${hydrated.word.word}» به‌عنوان سخت کنار گذاشته شد و از لایتنر حذف شد.`, () => {
      void Promise.all([
        saveProgressAndEvent(prev),
        ...linked.map((p) => upsertSavedPhrase(p)),
      ]).then(onUpdated);
    });
    onClose();
  };

  const handleSaveNote = async () => {
    if (!hydrated) {
      onTriggerToast?.('برای ذخیرهٔ یادداشت، ابتدا عبارت را به صف عبارت‌ها اضافه کن.');
      return;
    }
    const saved = await saveUserWordNote(hydrated.word.id, personalSentence, keywordFa);
    setHydrated({ ...hydrated, note: saved });
    onUpdated();
    onTriggerToast?.('یادداشت شخصی با موفقیت ذخیره شد.');
    setInlineNotice('یادداشت شخصی ذخیره شد.');
  };

  return (
    <div
      onClick={onClose}
      className="joy-backdrop-in fixed inset-0 z-50 bg-black/55 backdrop-blur-[7px] flex items-end justify-center p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`جزئیات واژه ${displayTitle}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="joy-sheet-in w-full max-w-[480px] max-h-[86dvh] overflow-y-auto no-scrollbar rounded-[36px] p-5 space-y-4 border bg-white text-zinc-900 border-white shadow-[0_-16px_50px_rgba(30,27,75,0.2)] dark:bg-[#161823] dark:text-zinc-100 dark:border-white/15 dark:shadow-[0_-16px_50px_rgba(0,0,0,0.65)] pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="w-11 h-1.5 rounded-full bg-zinc-400/40 mx-auto -mt-1" />

        {loading && !displayTitle ? (
          <div className="py-12 text-center text-xs font-bold text-zinc-500 dark:text-zinc-400">
            در حال بارگذاری...
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 dir="ltr" className="font-en text-2xl font-black tracking-tight break-words">
                    {displayTitle}
                  </h3>
                  <span
                    className={`font-en text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                      isExactCefr
                        ? 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/22 dark:text-sky-200'
                        : 'bg-zinc-200/80 text-zinc-600 dark:bg-white/12 dark:text-zinc-300'
                    }`}
                  >
                    {cefrLabel}
                  </span>
                  {hydrated && hydrated.word.part_of_speech.length > 0 && (
                    <span className="font-en text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                      {hydrated.word.part_of_speech.join(' · ')}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {currentIpa && (
                    <span dir="ltr" className="font-en text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                      {currentIpa}
                    </span>
                  )}
                  <div className="inline-flex rounded-full p-0.5 text-[10px] font-bold bg-zinc-100 dark:bg-white/10">
                    {(['us', 'uk'] as AccentLocale[]).map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => void handleSwitchAccent(loc)}
                        className={`font-en px-2 py-0.5 rounded-full uppercase transition ${
                          activeAccent === loc
                            ? 'bg-violet-600 text-white'
                            : 'text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {loc}
                      </button>
                    ))}
                  </div>
                  {isFallbackTts && (
                    <span className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                      TTS دستگاه
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePlay(displayTitle)}
                  disabled={quietMode === 'silent'}
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition active:scale-90 ${
                    quietMode === 'silent'
                      ? 'opacity-40 bg-zinc-400 text-white'
                      : 'bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow-[0_8px_20px_rgba(168,85,247,0.4)]'
                  }`}
                  aria-label="پخش تلفظ"
                >
                  {isPlaying ? <AudioWaveBars active colorClass="bg-white" /> : <Volume2 className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-9 h-9 rounded-full flex items-center justify-center transition active:scale-90 bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
                  aria-label="بستن"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {inlineNotice && (
              <div className="joy-pop rounded-2xl px-3.5 py-2 text-[11px] font-bold bg-emerald-500/12 text-emerald-700 border border-emerald-400/30 dark:bg-emerald-500/20 dark:text-emerald-200">
                {inlineNotice}
              </div>
            )}

            {/* Meaning Box */}
            <div className="rounded-2xl p-4 space-y-2 border bg-violet-50/80 border-violet-200/70 dark:bg-violet-500/14 dark:border-violet-400/25">
              <p className="text-base font-black text-violet-900 dark:text-fuchsia-200">
                {hydrated?.word.translation_fa ??
                  (manualMeaningFa.trim() || fallbackTerm?.translationFa || 'در دیکشنری آفلاین پیدا نشد')}
              </p>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                {hydrated?.word.explanation_fa ||
                  'اگر معنی این واژه را می‌دانی می‌توانی همین‌جا بنویسی و همراه با تلفظ به جعبهٔ ۱ لایتنر اضافه کنی.'}
              </p>
              {!hydrated && (
                <input
                  dir="rtl"
                  value={manualMeaningFa}
                  onChange={(e) => setManualMeaningFa(e.target.value)}
                  placeholder="معنی فارسی (اختیاری)..."
                  className="w-full rounded-xl px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-white text-zinc-900 placeholder-zinc-400 border border-violet-200/80 dark:bg-black/30 dark:text-white dark:placeholder-zinc-400 dark:border-violet-400/30"
                />
              )}
              {fallbackTerm?.contextSentence && (
                <div className="rounded-xl px-3 py-2 border bg-white/75 border-violet-200/60 dark:bg-black/25 dark:border-white/10">
                  <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 mb-0.5">
                    جملهٔ زیرنویس:
                  </p>
                  <p dir="ltr" className="font-en text-xs font-semibold text-left text-zinc-800 dark:text-zinc-100 leading-relaxed">
                    {fallbackTerm.contextSentence}
                  </p>
                </div>
              )}
            </div>

            {/* Mnemonic & Confusable */}
            {(hydrated?.word.mnemonic_fa || confusableWord) && (
              <div className="grid grid-cols-1 gap-2">
                {hydrated?.word.mnemonic_fa && (
                  <div className="rounded-2xl px-3.5 py-2.5 text-xs flex items-start gap-2 border bg-amber-50 border-amber-200/80 text-amber-900 dark:bg-amber-500/15 dark:border-amber-400/25 dark:text-amber-100">
                    <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                    <span>
                      <strong>کلیدواژهٔ حافظه:</strong> {hydrated.word.mnemonic_fa}
                    </span>
                  </div>
                )}
                {confusableWord && (
                  <div className="rounded-2xl px-3.5 py-2.5 text-xs border bg-zinc-50 border-zinc-200/70 text-zinc-700 dark:bg-white/[0.06] dark:border-white/10 dark:text-zinc-200">
                    <strong>مقایسه:</strong> <span dir="ltr" className="font-en font-bold">{displayTitle}</span> ≠{' '}
                    <span dir="ltr" className="font-en font-bold">{confusableWord.word}</span> ({confusableWord.translation_fa})
                  </div>
                )}
              </div>
            )}

            {/* Examples */}
            {hydrated && hydrated.examples.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-extrabold text-zinc-500 dark:text-zinc-400">
                  مثال در بافت واقعی (برای شنیدن ضربه بزن):
                </p>
                {hydrated.examples.slice(0, 3).map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => void handlePlay(ex.en)}
                    className="w-full text-right cursor-pointer rounded-2xl p-3.5 space-y-1 transition active:scale-[0.98] border bg-zinc-50 hover:bg-zinc-100 border-zinc-200/60 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] dark:border-white/10"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p dir="ltr" className="font-en text-xs font-bold leading-relaxed text-left flex-1">
                        {ex.en}
                      </p>
                      {quietMode !== 'silent' && (
                        <Volume2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-violet-600 dark:text-fuchsia-300" />
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{ex.fa}</p>
                  </button>
                ))}
              </div>
            )}

            {/* Quick Actions */}
            <div className="space-y-2.5 pt-1">
              {existingLeitnerBox !== null ? (
                <div className="w-full py-3 px-4 rounded-2xl bg-violet-500/12 text-violet-700 border border-violet-500/20 dark:bg-violet-500/20 dark:text-violet-200 dark:border-violet-400/30 text-xs font-extrabold flex items-center justify-center gap-2">
                  <Bookmark className="w-4 h-4 fill-current" />
                  <span>در جعبهٔ {toFaDigits(existingLeitnerBox)} لایتنر</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSavePhrase()}
                  className="joy-shimmer-btn relative overflow-hidden w-full py-3.5 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(168,85,247,0.35)] active:scale-[0.98] transition"
                >
                  <Bookmark className="w-4 h-4" />
                  <span>
                    افزودن به جعبهٔ ۱ لایتنر ({toFaDigits(effectiveBox1Count)}/{toFaDigits(MAX_LEITNER_CARDS)})
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeferRow((v) => !v)}
                  className="py-2.5 px-3 rounded-2xl text-xs font-extrabold transition active:scale-95 bg-zinc-100 text-zinc-800 dark:bg-white/10 dark:text-zinc-100 dark:border dark:border-white/12"
                >
                  بلدم، دیرتر بیار ({nextReviewLabel})
                </button>
                <button
                  type="button"
                  onClick={() => void handleMasterSkip()}
                  className="py-2.5 px-3 rounded-2xl text-xs font-extrabold transition active:scale-95 bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border dark:border-emerald-400/30"
                >
                  اینو کاملاً بلدم
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleRemoveFromLeitner()}
                className="w-full py-2.5 px-3 rounded-2xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition active:scale-95 bg-rose-500/10 text-rose-700 hover:bg-rose-500/15 dark:bg-rose-500/18 dark:text-rose-200 dark:border dark:border-rose-400/25"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>سخت · حذف از لایتنر</span>
              </button>

              <YarnVideoButton word={displayTitle} />

              {showDeferRow && (
                <div className="joy-pop grid grid-cols-3 gap-2 pt-0.5">
                  {([
                    { days: 7, lbl: '۱ هفته دیگر' },
                    { days: 14, lbl: '۲ هفته دیگر' },
                    { days: 30, lbl: '۱ ماه دیگر' },
                  ] as const).map((item) => (
                    <button
                      key={item.days}
                      type="button"
                      onClick={() => void handleDefer(item.days)}
                      className="py-2 rounded-xl text-xs font-bold transition active:scale-95 bg-zinc-100 text-zinc-800 hover:bg-violet-600 hover:text-white dark:bg-white/10 dark:text-zinc-100 dark:border dark:border-white/10"
                    >
                      {item.lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Personal Note & Mnemonic */}
            {hydrated && (
              <div className="pt-2 border-t space-y-2 border-zinc-200/70 dark:border-white/10">
                <label className="text-[11px] font-extrabold block text-zinc-500 dark:text-zinc-400">
                  جمله یا کلیدواژهٔ شخصی من:
                </label>
                <input
                  dir="rtl"
                  value={keywordFa}
                  onChange={(e) => setKeywordFa(e.target.value)}
                  placeholder="کلیدواژهٔ فارسی (اختیاری)..."
                  className="w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:placeholder-zinc-400 dark:border dark:border-white/10"
                />
                <div className="flex gap-2">
                  <input
                    dir="ltr"
                    value={personalSentence}
                    onChange={(e) => setPersonalSentence(e.target.value)}
                    placeholder="Write your own example..."
                    className="font-en flex-1 rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:placeholder-zinc-400 dark:border dark:border-white/10"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveNote()}
                    className="px-4 py-2.5 rounded-2xl text-xs font-extrabold active:scale-95 transition bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                  >
                    ذخیره
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
