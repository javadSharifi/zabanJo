import React, { useMemo, useState } from 'react';
import { Bookmark, Eye, EyeOff, Play, Sparkles } from 'lucide-react';
import {
  AudioModePill,
  AudioWaveBars,
  TappableEnglishSentence,
} from '../../components/JoyVisuals';
import { LookupTermRequest } from '../../components/WordDetailSheet';
import { computeStoryCoverage } from '../../domain/contentMapper';
import { getActivePhrases, MAX_ACTIVE_PHRASES } from '../../domain/phraseQueue';
import { playPronunciation } from '../../services/audio';
import { QuietMode, SavedPhrase, StoryRecord, UserSettings, UserWordProgress } from '../../types';
import { toFaDigits } from '../../utils/persian';

interface StoryViewProps {
  stories: StoryRecord[];
  progressList: UserWordProgress[];
  savedPhrases: SavedPhrase[];
  settings: UserSettings;
  quietMode: QuietMode;
  knownWordsSet: Set<string>;
  onCycleQuietMode: () => void;
  onOpenWord: (wordId: number) => void;
  onLookupTerm: (req: LookupTermRequest) => void;
  onOpenPhraseQueue: () => void;
}

const STORY_GRADIENTS = [
  'from-amber-400/30 via-rose-400/25 to-violet-500/30',
  'from-sky-400/30 via-indigo-400/25 to-fuchsia-500/30',
  'from-emerald-400/25 via-teal-400/20 to-sky-500/25',
  'from-pink-400/30 via-violet-400/25 to-indigo-400/30',
];

const PASS_STEPS = [
  { id: 1, label: '۱. فقط گوش بده' },
  { id: 2, label: '۲. زیرنویس انگلیسی' },
  { id: 3, label: '۳. چک کوتاه فارسی' },
  { id: 4, label: '۴. دوباره بدون زیرنویس' },
];

export const StoryView: React.FC<StoryViewProps> = ({
  stories,
  progressList,
  savedPhrases,
  settings,
  quietMode,
  knownWordsSet,
  onCycleQuietMode,
  onOpenWord,
  onLookupTerm,
  onOpenPhraseQueue,
}) => {
  const [selectedStoryId, setSelectedStoryId] = useState<string>(stories[0]?.id ?? '');
  const [passStep, setPassStep] = useState<number>(2);
  const [showPersianCheck, setShowPersianCheck] = useState<boolean>(false); // Defaults OFF per spec!
  const [isReadingAloud, setIsReadingAloud] = useState<boolean>(false);

  const progressMap = useMemo(
    () => new Map(progressList.map((p) => [p.word_id, p])),
    [progressList]
  );

  const activePhrasesCount = useMemo(() => getActivePhrases(savedPhrases).length, [savedPhrases]);

  const currentStoryIndex = Math.max(
    0,
    stories.findIndex((s) => s.id === selectedStoryId)
  );
  const story = stories[currentStoryIndex] ?? stories[0];
  const currentCoverage = story ? computeStoryCoverage(story.word_ids, progressMap) : 0;
  const headerGradient = STORY_GRADIENTS[currentStoryIndex % STORY_GRADIENTS.length];

  const handleSelectPass = (id: number) => {
    setPassStep(id);
    if (id === 3) {
      setShowPersianCheck(true);
    } else if (id === 1 || id === 4) {
      setShowPersianCheck(false);
    }
  };

  const handleReadAloud = async () => {
    if (!story) return;
    if (quietMode === 'silent') return;
    const fullText = story.paragraphs.map((p) => p.en).join(' ');
    setIsReadingAloud(true);
    try {
      await playPronunciation({
        text: fullText,
        preferredLocale: settings.accent,
        quietMode,
      });
    } finally {
      window.setTimeout(() => setIsReadingAloud(false), 1200);
    }
  };

  if (!story) {
    return (
      <div className="joy-card rounded-[30px] p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
        داستانی برای نمایش وجود ندارد.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header className="joy-enter flex items-center justify-between gap-2 pt-1">
        <div>
          <h1 className="text-xl font-black tracking-tight">داستان و کلیپ</h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            روی هر کلمه‌ای که بلد نیستی ضربه بزن
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenPhraseQueue}
          className="joy-glass inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-extrabold transition active:scale-90 shrink-0"
        >
          <Bookmark className="w-3.5 h-3.5 text-fuchsia-400" />
          <span className="tabular-nums">
            صف ({toFaDigits(activePhrasesCount)}/{toFaDigits(MAX_ACTIVE_PHRASES)})
          </span>
        </button>
      </header>

      {/* Topic Selector */}
      <div className="joy-enter joy-delay-1 grid grid-cols-2 lg:grid-cols-3 gap-2.5">
        {stories.map((item) => {
          const active = item.id === story.id;
          const cov = computeStoryCoverage(item.word_ids, progressMap);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSelectedStoryId(item.id);
                setShowPersianCheck(false);
                setPassStep(2);
              }}
              className={`rounded-[22px] p-3.5 text-right transition-all duration-300 active:scale-95 border ${
                active
                  ? 'bg-zinc-900 text-white border-zinc-900 shadow-lg scale-[1.02] dark:bg-white dark:text-zinc-950 dark:border-white'
                  : 'joy-card'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5 gap-1">
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                    active
                      ? 'bg-fuchsia-500 text-white'
                      : 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200'
                  }`}
                >
                  {toFaDigits(cov)}٪ آشنا
                </span>
                <span className="font-en text-[10px] font-bold opacity-75">{item.cefr}</span>
              </div>
              <p className="text-xs font-extrabold line-clamp-1">{item.title_fa}</p>
              <p className="text-[10px] opacity-75 mt-0.5 truncate">
                {item.topic_title_fa} · {toFaDigits(item.duration_min)} دقیقه
              </p>
            </button>
          );
        })}
      </div>

      {/* Main Story Reader Card */}
      <article key={story.id} className="joy-enter joy-delay-2 joy-card rounded-[30px] overflow-hidden">
        {/* Atmospheric Header */}
        <div className={`relative p-5 bg-gradient-to-br ${headerGradient} space-y-3`}>
          <div className="hidden dark:block absolute inset-0 bg-black/28 pointer-events-none" />

          <div className="relative flex items-center justify-between gap-2 flex-wrap">
            <span className="px-3 py-1 rounded-full backdrop-blur-md text-[11px] font-extrabold bg-white/85 text-zinc-900 dark:bg-black/45 dark:text-white dark:border dark:border-white/15 tabular-nums">
              پوشش واژگان تو: {toFaDigits(currentCoverage)}٪
            </span>
            <AudioModePill quietMode={quietMode} onCycle={onCycleQuietMode} compact />
          </div>

          <div className="relative">
            <h2 dir="ltr" className="font-en text-lg font-black leading-snug text-zinc-900 dark:text-white text-right">
              {story.title_en}
            </h2>
            <p className="text-xs font-bold mt-0.5 text-zinc-700 dark:text-zinc-200">
              {story.title_fa}
            </p>
          </div>

          {/* Floating Glass Controls */}
          <div className="relative flex items-center gap-2 pt-1 flex-wrap">
            <button
              type="button"
              disabled={quietMode === 'silent'}
              onClick={() => void handleReadAloud()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-zinc-900 text-white text-xs font-bold shadow-md active:scale-95 transition disabled:opacity-45"
            >
              {isReadingAloud ? (
                <AudioWaveBars active colorClass="bg-fuchsia-400" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-white" />
              )}
              <span>شنیدن داستان</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPersianCheck((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold transition active:scale-95 ${
                showPersianCheck
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'bg-white/85 text-zinc-800 backdrop-blur-md dark:bg-black/45 dark:text-white dark:border dark:border-white/15'
              }`}
            >
              {showPersianCheck ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>{showPersianCheck ? 'بستن فارسی' : 'چک کوتاه فارسی'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* 4-Pass Scene Stepper */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {PASS_STEPS.map((p) => {
              const active = passStep === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPass(p.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition active:scale-95 shrink-0 ${
                    active
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl px-3.5 py-2 text-[11px] font-bold flex items-center gap-2 bg-violet-50 text-violet-700 border border-violet-200/70 dark:bg-fuchsia-500/15 dark:text-fuchsia-200 dark:border-fuchsia-400/25">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>هر کلمه یا عبارتی را بلد نیستی لمس کن تا مودال کاملش از پایین باز شود</span>
          </div>

          {passStep === 1 || passStep === 4 ? (
            <div className="rounded-2xl p-6 text-center space-y-3 bg-zinc-50 border border-zinc-200/60 dark:bg-white/[0.05] dark:border-white/10">
              <p className="text-sm font-extrabold">
                {passStep === 1
                  ? 'اول بدون متن گوش بده تا گوش با ریتم جمله گرم شود.'
                  : 'حالا دوباره بدون زیرنویس گوش بده و ببین چقدر راحت‌تر می‌فهمی!'}
              </p>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={quietMode === 'silent'}
                  onClick={() => void handleReadAloud()}
                  className="px-4 py-2.5 rounded-full bg-gradient-to-l from-violet-600 to-fuchsia-500 text-white text-xs font-extrabold active:scale-95 transition disabled:opacity-40"
                >
                  پخش صدا
                </button>
                <button
                  type="button"
                  onClick={() => setPassStep(2)}
                  className="px-4 py-2.5 rounded-full text-xs font-bold bg-zinc-200/80 text-zinc-800 dark:bg-white/10 dark:text-zinc-200 active:scale-95 transition"
                >
                  نمایش متن انگلیسی
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {story.paragraphs.map((para) => (
                <div key={para.id} className="space-y-2.5">
                  <p
                    dir="ltr"
                    className="font-en text-[15px] leading-8 font-medium text-zinc-800 dark:text-zinc-100 text-left"
                  >
                    <TappableEnglishSentence
                      text={para.en}
                      knownWordsSet={knownWordsSet}
                      onLookupWord={(clean, display) =>
                        onLookupTerm({
                          term: clean,
                          display,
                          sourceStoryId: story.id,
                        })
                      }
                    />
                  </p>

                  {/* Highlighted key phrases from this paragraph */}
                  {para.phrases.length > 0 && (
                    <div dir="ltr" className="flex items-center gap-1.5 flex-wrap">
                      {para.phrases.map((ph, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            if (ph.word_id) {
                              onOpenWord(ph.word_id);
                            } else {
                              onLookupTerm({
                                term: ph.en,
                                display: ph.en,
                                translationFa: ph.fa,
                                sourceStoryId: story.id,
                              });
                            }
                          }}
                          className="font-en inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold transition-all active:scale-95 bg-violet-500/12 text-violet-700 border-b-2 border-violet-400/60 hover:bg-violet-500/22 dark:bg-fuchsia-500/22 dark:text-fuchsia-200 dark:border-fuchsia-400/70 dark:hover:bg-fuchsia-500/35"
                        >
                          <span>{ph.en}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {showPersianCheck && (
                    <p className="joy-pop text-xs leading-relaxed pr-2.5 border-r-2 border-fuchsia-400/60 text-zinc-600 dark:text-zinc-300">
                      {para.fa}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </article>
    </div>
  );
};
