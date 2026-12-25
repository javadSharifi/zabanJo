import React, { useEffect, useState } from 'react';
import { Download, Trash2, Volume2 } from 'lucide-react';
import { StripedLiquidBar } from './JoyVisuals';
import { speakExample, setItalianVoicePreference } from '../services/audio';
import {
  DEFAULT_ITALIAN_VOICE,
  ITALIAN_VOICES,
  KittenDownloadState,
  checkKittenItalianCacheStatus,
  clearKittenItalianCache,
  ensureKittenItalianReady,
  getKittenDownloadState,
  subscribeKittenDownloadState,
} from '../services/tts/kittenItalianEngine';
import { ItalianVoiceId, QuietMode } from '../types';
import { toFaDigits } from '../utils/persian';

interface ItalianTtsSettingsCardProps {
  selectedVoice?: ItalianVoiceId;
  quietMode: QuietMode;
  onSelectVoice: (voice: ItalianVoiceId) => void;
  onTriggerToast: (msg: string) => void;
}

const IT_TEST_SENTENCES = [
  { id: 'simple', label: 'جملهٔ ساده', text: 'Il cane è piccolo.' },
  {
    id: 'hard',
    label: 'اختصار و ساعت (Dott. / 10:30)',
    text: 'Il Dott. Rossi arriva alle 10:30, ecc.',
  },
  { id: 'anchor', label: 'تکیهٔ اول (àncora = لنگر)', text: 'La mia àncora è pesante.' },
  { id: 'still', label: 'تکیهٔ دوم (ancora = هنوز)', text: 'Sono ancora qui.' },
];

function formatBytesMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${toFaDigits(mb.toFixed(2))} MB`;
}

export const ItalianTtsSettingsCard: React.FC<ItalianTtsSettingsCardProps> = ({
  selectedVoice,
  quietMode,
  onSelectVoice,
  onTriggerToast,
}) => {
  const voiceId: ItalianVoiceId = selectedVoice ?? DEFAULT_ITALIAN_VOICE;
  const [dlState, setDlState] = useState<KittenDownloadState>(() => getKittenDownloadState());
  const [cachedInfo, setCachedInfo] = useState<{ allCached: boolean; cachedBytes: number } | null>(
    null
  );
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeKittenDownloadState(setDlState);
    // Read-only local Cache Storage check — zero network requests
    void checkKittenItalianCacheStatus().then(setCachedInfo);
    return unsub;
  }, []);

  useEffect(() => {
    if (dlState.status === 'ready') {
      void checkKittenItalianCacheStatus().then(setCachedInfo);
    }
  }, [dlState.status]);

  const handleChooseVoice = (id: ItalianVoiceId, name: string) => {
    setItalianVoicePreference(id);
    onSelectVoice(id);
    onTriggerToast(`صدای ایتالیایی روی ${name} تنظیم شد.`);
  };

  const handleDownloadModel = async () => {
    const ok = await ensureKittenItalianReady();
    if (ok) {
      onTriggerToast('مدل ایتالیایی Kitten Nano دانلود و آفلاین ذخیره شد.');
    } else {
      onTriggerToast('دانلود انجام نشد؛ پخش ایتالیایی موقتاً با صدای دستگاه ادامه می‌یابد.');
    }
  };

  const handleClearCache = async () => {
    await clearKittenItalianCache();
    setCachedInfo({ allCached: false, cachedBytes: 0 });
    setLastResult(null);
    onTriggerToast('کش آفلاین مدل ایتالیایی پاک شد.');
  };

  const handleTestSentence = async (id: string, text: string) => {
    setPlayingId(id);
    try {
      const res = await speakExample(text, 'it', 'us', {
        quietMode,
        italianVoice: voiceId,
      });
      if (res.sourceUsed === 'local_tts_model') {
        const ms = res.synthTimeMs ?? 0;
        const dur = res.durationSec ? res.durationSec.toFixed(1) : '—';
        setLastResult(`پخش با Kitten Nano (${voiceId}) · تولید: ${toFaDigits(ms)}ms · مدت: ${toFaDigits(dur)}s`);
      } else if (res.sourceUsed === 'tts') {
        setLastResult('پخش با صدای دستگاه (it-IT) — تا آماده شدن مدل');
      } else if (res.sourceUsed === 'muted') {
        setLastResult('حالت بی‌صدا فعال است (بدون پخش صوتی)');
      } else {
        setLastResult('پخش در دسترس نبود');
      }
    } finally {
      setPlayingId(null);
    }
  };

  const isBusy = dlState.status === 'downloading' || dlState.status === 'initializing';
  const showProgress =
    isBusy || dlState.status === 'ready' || Boolean(cachedInfo?.allCached);
  const shownPercent =
    dlState.status === 'ready' || cachedInfo?.allCached ? 100 : dlState.percent;

  return (
    <section
      id="italian-tts-settings"
      className="joy-card rounded-[26px] p-4 space-y-3 lg:col-span-2"
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
            صدای مثال ایتالیایی (Kitten TTS 2 Nano · int4)
          </h3>
          <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            دانلود تنبل (فقط هنگام نیاز) · ذخیره آفلاین در دستگاه · بدون ضبط صدای کاربر
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
            dlState.status === 'ready' || cachedInfo?.allCached
              ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200'
              : dlState.status === 'error'
              ? 'bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-200'
              : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
          }`}
        >
          {dlState.status === 'ready' || cachedInfo?.allCached
            ? 'آفلاین آماده'
            : isBusy
            ? 'در حال دریافت...'
            : dlState.status === 'error'
            ? 'حالت جایگزین دستگاه'
            : 'دانلود نشده'}
        </span>
      </div>

      {/* Download progress & cache controls */}
      {showProgress && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
            <span className="truncate">{dlState.stageLabelFa}</span>
            <span className="tabular-nums shrink-0 mr-2">
              {toFaDigits(shownPercent)}٪ · {formatBytesMb(dlState.loadedBytes || cachedInfo?.cachedBytes || 0)}
            </span>
          </div>
          <StripedLiquidBar percent={shownPercent} height="h-2" />
        </div>
      )}

      {dlState.status === 'error' && dlState.errorMessage && (
        <p className="text-[10px] text-amber-700 dark:text-amber-300">
          {dlState.stageLabelFa}
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => void handleDownloadModel()}
          disabled={isBusy}
          className="px-4 py-2 rounded-2xl text-xs font-extrabold inline-flex items-center gap-1.5 bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 active:scale-95 transition disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>
            {dlState.status === 'ready' || cachedInfo?.allCached
              ? 'مدل ایتالیایی کش شده است'
              : isBusy
              ? 'در حال دانلود...'
              : 'دانلود آفلاین مدل ایتالیایی'}
          </span>
        </button>

        {(dlState.status === 'ready' || cachedInfo?.allCached) && (
          <button
            type="button"
            onClick={() => void handleClearCache()}
            className="px-3 py-2 rounded-2xl text-[11px] font-bold inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 active:scale-95 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>پاک‌کردن کش</span>
          </button>
        )}
      </div>

      {/* 4 Italian voices — shown only after the model is downloaded */}
      {dlState.status === 'ready' || cachedInfo?.allCached ? (
        <div className="space-y-2 pt-1">
          <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
            انتخاب گویندهٔ ایتالیایی:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {ITALIAN_VOICES.map((v) => {
              const active = v.id === voiceId;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleChooseVoice(v.id, v.name)}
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
      ) : (
        <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
          پس از دانلود مدل، انتخاب از میان ۴ گویندهٔ ایتالیایی (Francesca، Alessandro، Giorgio، Davide) اینجا فعال می‌شود.
        </p>
      )}

      {/* Test playback sentences */}
      <div className="pt-2 border-t border-zinc-200/70 dark:border-white/10 space-y-2">
        <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
          آزمایش سریع پخش مثال‌های ایتالیایی:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {IT_TEST_SENTENCES.map((s) => (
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
                    ? 'text-fuchsia-500 animate-pulse'
                    : 'text-violet-600 dark:text-fuchsia-300'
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

      <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
        نکتهٔ لایسنس: مدل و صداها Apache-2.0 هستند. تبدیل متن به فونم ایتالیایی فعلاً از
        espeak-ng (لایسنس GPL-3.0) پشت آداپتور قابل تعویض انجام می‌شود؛ پیش از انتشار عمومی اپ باید بررسی شود.
      </p>
    </section>
  );
};
