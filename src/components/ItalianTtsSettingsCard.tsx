import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, Trash2, Volume2 } from 'lucide-react';
import {
  DEFAULT_ENGLISH_KITTEN_VOICE,
  DEFAULT_ITALIAN_VOICE,
  ENGLISH_KITTEN_VOICES,
  ITALIAN_VOICES,
  KittenLang,
} from '../domain/voiceEngines';
import {
  setEnglishVoicePreference,
  setItalianVoicePreference,
  speakExample,
} from '../services/audio';
import {
  KittenDownloadState,
  checkKittenCacheStatus,
  clearKittenCache,
  ensureKittenLangReady,
  getKittenDownloadState,
  subscribeKittenDownloadState,
} from '../services/tts/kittenNanoEngine';
import { EnglishKittenVoiceId, ItalianVoiceId, QuietMode } from '../types';
import { toFaDigits } from '../utils/persian';

interface ItalianTtsSettingsCardProps {
  lang?: KittenLang;
  selectedEnglishVoice?: EnglishKittenVoiceId;
  selectedVoice?: ItalianVoiceId;
  quietMode: QuietMode;
  onSelectEnglishVoice?: (voice: EnglishKittenVoiceId) => void;
  onSelectVoice: (voice: ItalianVoiceId) => void;
  onTriggerToast: (msg: string) => void;
}

const IT_TEST_SENTENCES = [
  { id: 'simple', label: 'جملهٔ ساده', text: 'Il cane è piccolo.' },
  { id: 'hard', label: 'اختصار و ساعت', text: 'Il Dott. Rossi arriva alle 10:30, ecc.' },
  { id: 'anchor', label: 'تکیهٔ اول (لنگر)', text: 'La mia àncora è pesante.' },
  { id: 'still', label: 'تکیهٔ دوم (هنوز)', text: 'Sono ancora qui.' },
];

const EN_TEST_SENTENCES = [
  { id: 'greeting', label: 'جملهٔ روزمره', text: 'Good morning! How is your day going?' },
  { id: 'work', label: 'اختصار و ساعت', text: 'Dr. Smith meets Mr. Ali at 10:30.' },
];

function formatBytesMbLtr(bytes: number): string {
  const mb = Math.max(0, bytes) / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export const ItalianTtsSettingsCard: React.FC<ItalianTtsSettingsCardProps> = ({
  lang = 'it',
  selectedEnglishVoice,
  selectedVoice,
  quietMode,
  onSelectEnglishVoice,
  onSelectVoice,
  onTriggerToast,
}) => {
  const isItalian = lang === 'it';
  const langLabelFa = isItalian ? 'ایتالیایی' : 'انگلیسی';
  const enVoiceId: EnglishKittenVoiceId = selectedEnglishVoice ?? DEFAULT_ENGLISH_KITTEN_VOICE;
  const itVoiceId: ItalianVoiceId = selectedVoice ?? DEFAULT_ITALIAN_VOICE;
  const activeVoiceId = isItalian ? itVoiceId : enVoiceId;

  const [dlState, setDlState] = useState<KittenDownloadState>(() => getKittenDownloadState());
  const [cachedInfo, setCachedInfo] = useState<{ allCached: boolean; cachedBytes: number } | null>(
    null
  );
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  useEffect(() => {
    const unsub = subscribeKittenDownloadState(setDlState);
    void checkKittenCacheStatus(lang).then((res) =>
      setCachedInfo({ allCached: res.allCached, cachedBytes: res.cachedBytes })
    );
    setLastResult(null);
    return unsub;
  }, [lang]);

  useEffect(() => {
    if (dlState.readyLangs.includes(lang)) {
      void checkKittenCacheStatus(lang).then((res) =>
        setCachedInfo({ allCached: res.allCached, cachedBytes: res.cachedBytes })
      );
    }
  }, [dlState.readyLangs, lang]);

  const isThisLangReady =
    dlState.readyLangs.includes(lang) || Boolean(cachedInfo?.allCached);
  const isThisLangBusy =
    dlState.activeLang === lang &&
    (dlState.status === 'downloading' || dlState.status === 'initializing');
  const isThisLangError = dlState.activeLang === lang && dlState.status === 'error';

  const shownPercent = isThisLangReady ? 100 : isThisLangBusy ? dlState.percent : 0;
  const shownBytes = isThisLangReady
    ? cachedInfo?.cachedBytes || dlState.totalBytes || 0
    : dlState.loadedBytes || 0;

  const handleChooseItalianVoice = (id: ItalianVoiceId, name: string) => {
    setItalianVoicePreference(id);
    onSelectVoice(id);
    onTriggerToast(`گویندهٔ ایتالیایی روی ${name} تنظیم شد.`);
  };

  const handleChooseEnglishVoice = (id: EnglishKittenVoiceId, name: string) => {
    setEnglishVoicePreference(id);
    onSelectEnglishVoice?.(id);
    onTriggerToast(`گویندهٔ انگلیسی روی ${name} تنظیم شد.`);
  };

  const handleDownloadModel = async () => {
    if (isThisLangReady || isThisLangBusy) return;
    const ok = await ensureKittenLangReady(lang);
    if (ok) {
      onTriggerToast(`صدای آفلاین ${langLabelFa} دانلود و ذخیره شد.`);
    } else {
      onTriggerToast(`دانلود انجام نشد؛ پخش ${langLabelFa} موقتاً با صدای دستگاه انجام می‌شود.`);
    }
  };

  const handleClearCache = async () => {
    setShowClearConfirm(false);
    await clearKittenCache();
    setCachedInfo({ allCached: false, cachedBytes: 0 });
    setLastResult(null);
    onTriggerToast('حافظهٔ مدل‌های صوتی آفلاین پاک شد.');
  };

  const handleTestSentence = async (id: string, text: string) => {
    setPlayingId(id);
    try {
      const res = await speakExample(text, isItalian ? 'it' : 'en', 'us', {
        lang: isItalian ? 'it' : 'en',
        quietMode,
        englishVoice: enVoiceId,
        italianVoice: itVoiceId,
      });
      if (res.sourceUsed === 'local_tts_model') {
        const ms = res.synthTimeMs ?? 0;
        const dur = res.durationSec ? res.durationSec.toFixed(1) : '—';
        setLastResult(
          `پخش آفلاین با ${activeVoiceId} · تولید ${toFaDigits(ms)}ms · مدت ${toFaDigits(dur)}s`
        );
      } else if (res.sourceUsed === 'tts') {
        setLastResult(
          isItalian
            ? 'پخش با صدای دستگاه (it-IT)'
            : 'پخش با صدای دستگاه (en-US)'
        );
      } else if (res.sourceUsed === 'muted') {
        setLastResult('حالت بی‌صدا فعال است.');
      } else {
        setLastResult('پخش در دسترس نبود.');
      }
    } finally {
      setPlayingId(null);
    }
  };

  const testSentences = isItalian ? IT_TEST_SENTENCES : EN_TEST_SENTENCES;

  return (
    <section
      id="italian-tts-settings"
      className="joy-card rounded-[26px] p-4 space-y-3.5 lg:col-span-2"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
            صدای آفلاین {langLabelFa} (Kitten TTS 2 Nano)
          </h3>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            {isItalian
              ? '۴ گویندهٔ ایتالیایی · ذخیرهٔ دائمی روی دستگاه'
              : '۱۰ گویندهٔ انگلیسی · ذخیرهٔ دائمی روی دستگاه'}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
            isThisLangReady
              ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200'
              : isThisLangBusy
              ? 'bg-violet-500/12 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200'
              : isThisLangError
              ? 'bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-200'
              : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
          }`}
        >
          {isThisLangReady && <CheckCircle2 className="w-3 h-3" />}
          {isThisLangBusy && <Loader2 className="w-3 h-3 animate-spin" />}
          <span>
            {isThisLangReady
              ? 'آمادهٔ پخش آفلاین'
              : isThisLangBusy
              ? 'در حال دانلود...'
              : isThisLangError
              ? 'استفاده از صدای دستگاه'
              : 'دانلود نشده'}
          </span>
        </span>
      </div>

      {/* Clean Download / Status Panel */}
      <div className="rounded-2xl p-3.5 border bg-zinc-50/90 border-zinc-200/70 dark:bg-white/[0.04] dark:border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-extrabold text-zinc-800 dark:text-zinc-100">
              {isThisLangReady
                ? `بستهٔ صدای ${langLabelFa} روی دستگاه ذخیره شده`
                : isThisLangBusy
                ? dlState.stageLabelFa
                : isThisLangError
                ? 'دانلود ناموفق بود؛ دوباره تلاش کن'
                : `برای استفاده از گوینده‌های ${langLabelFa}، بستهٔ صوتی را دانلود کن`}
            </p>
            {(isThisLangReady || isThisLangBusy) && (
              <p
                dir="ltr"
                className="font-en text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums text-right"
              >
                {shownPercent}%{shownBytes > 0 ? ` · ${formatBytesMbLtr(shownBytes)}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isThisLangReady ? (
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="px-3 py-2 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 bg-white border border-zinc-200 text-zinc-700 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:bg-white/10 dark:border-white/15 dark:text-zinc-200 dark:hover:bg-rose-500/20 dark:hover:text-rose-200 active:scale-95 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>پاک‌کردن حافظه</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleDownloadModel()}
                disabled={isThisLangBusy}
                className="px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 active:scale-95 transition disabled:opacity-50"
              >
                {isThisLangBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>
                  {isThisLangBusy
                    ? 'در حال دریافت...'
                    : `دانلود صدای ${langLabelFa}`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Minimal sleek progress bar */}
        {(isThisLangBusy || isThisLangReady) && (
          <div className="h-1.5 w-full rounded-full overflow-hidden bg-zinc-200/80 dark:bg-white/10">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isThisLangReady
                  ? 'bg-emerald-500'
                  : 'bg-gradient-to-l from-indigo-500 to-sky-400'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, shownPercent))}%` }}
            />
          </div>
        )}
      </div>

      {/* Voice Selector for the active language */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
          انتخاب گویندهٔ {langLabelFa}:
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {isItalian
            ? ITALIAN_VOICES.map((v) => {
                const active = v.id === itVoiceId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleChooseItalianVoice(v.id, v.name)}
                    className={`p-2.5 rounded-2xl text-right border transition active:scale-95 ${
                      active
                        ? 'bg-violet-500/12 border-violet-500/50 text-violet-900 dark:bg-violet-500/22 dark:border-violet-400/55 dark:text-white'
                        : 'bg-zinc-50 border-zinc-200/70 text-zinc-700 dark:bg-white/[0.05] dark:border-white/10 dark:text-zinc-200'
                    }`}
                  >
                    <p className="font-en text-xs font-extrabold">{v.name}</p>
                    <p className="text-[10px] opacity-80 mt-0.5">{v.genderFa}</p>
                  </button>
                );
              })
            : ENGLISH_KITTEN_VOICES.map((v) => {
                const active = v.id === enVoiceId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleChooseEnglishVoice(v.id, v.name)}
                    className={`p-2.5 rounded-2xl text-right border transition active:scale-95 ${
                      active
                        ? 'bg-violet-500/12 border-violet-500/50 text-violet-900 dark:bg-violet-500/22 dark:border-violet-400/55 dark:text-white'
                        : 'bg-zinc-50 border-zinc-200/70 text-zinc-700 dark:bg-white/[0.05] dark:border-white/10 dark:text-zinc-200'
                    }`}
                  >
                    <p className="font-en text-xs font-extrabold">{v.name}</p>
                    <p className="text-[10px] opacity-80 mt-0.5">{v.genderFa}</p>
                  </button>
                );
              })}
        </div>
      </div>

      {/* Test playback sentences */}
      <div className="pt-2 border-t border-zinc-200/70 dark:border-white/10 space-y-2">
        <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
          آزمایش سریع پخش {langLabelFa}:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {testSentences.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => void handleTestSentence(s.id, s.text)}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-right bg-zinc-50 border border-zinc-200/70 hover:bg-violet-500/8 dark:bg-white/[0.04] dark:border-white/10 dark:hover:bg-violet-500/15 transition active:scale-[0.98]"
            >
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 truncate">
                  {s.label}
                </p>
                <p dir="ltr" className="font-en text-xs font-semibold truncate">
                  {s.text}
                </p>
              </div>
              <Volume2
                className={`w-4 h-4 shrink-0 ${
                  playingId === s.id
                    ? 'text-indigo-500 animate-pulse'
                    : 'text-violet-600 dark:text-violet-300'
                }`}
              />
            </button>
          ))}
        </div>
        {lastResult && (
          <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
            {lastResult}
          </p>
        )}
      </div>

      {/* Confirmation Modal for Clearing Cached Voice Models */}
      {showClearConfirm && (
        <div
          onClick={() => setShowClearConfirm(false)}
          className="joy-backdrop-in fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تأیید پاک‌کردن حافظهٔ صدا"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="joy-pop w-full max-w-[360px] rounded-[28px] p-5 space-y-4 bg-white text-zinc-900 shadow-2xl dark:bg-[#171923] dark:text-zinc-100 dark:border dark:border-white/15"
          >
            <div className="w-11 h-11 rounded-2xl bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300 flex items-center justify-center">
              <Trash2 className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h4 className="text-base font-black">پاک‌کردن حافظهٔ صدای آفلاین</h4>
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                مطمئنی می‌خوای فایل‌های دانلودشدهٔ صدای آفلاین پاک بشن؟ برای استفادهٔ دوباره لازمه مجدد دانلودشون کنی.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="py-3 rounded-2xl text-xs font-extrabold bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200 active:scale-95 transition"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => void handleClearCache()}
                className="py-3 rounded-2xl text-xs font-extrabold bg-rose-600 text-white hover:bg-rose-700 shadow-md shadow-rose-500/25 active:scale-95 transition"
              >
                بله، پاک کن
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
