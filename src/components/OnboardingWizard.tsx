import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  Globe,
  RefreshCw,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import { GlossyCrownSVG, StripedLiquidBar } from './JoyVisuals';
import { COURSE_REGISTRY, DEFAULT_COURSE_ID } from '../domain/courses';
import {
  DEFAULT_ENGLISH_KITTEN_VOICE,
  DEFAULT_ITALIAN_VOICE,
  ENGLISH_KITTEN_VOICES,
  ITALIAN_VOICES,
  KittenLang,
  formatMiB,
  getVoiceEngineOptionsForLang,
} from '../domain/voiceEngines';
import { speakExample } from '../services/audio';
import {
  KittenDownloadState,
  checkKittenCacheStatus,
  ensureKittenLangReady,
  getKittenDownloadState,
  subscribeKittenDownloadState,
} from '../services/tts/kittenNanoEngine';
import {
  EnglishKittenVoiceId,
  ItalianVoiceId,
  UserSettings,
  VoiceEngineId,
} from '../types';
import { toFaDigits } from '../utils/persian';

interface OnboardingWizardProps {
  initialSettings: UserSettings;
  onComplete: (patch: Partial<UserSettings>) => Promise<void>;
}

type WizardStep = 'name' | 'language' | 'voice' | 'downloading';

const SUPPORTED_ONBOARDING_COURSES = [
  {
    id: 'en-fa',
    code: 'EN',
    title: 'English',
    subtitleFa: 'انگلیسی روزمره · بستهٔ کامل',
    tagFa: 'آماده',
  },
  {
    id: 'it-fa',
    code: 'IT',
    title: 'Italiano',
    subtitleFa: 'ایتالیایی · با صدای آفلاین',
    tagFa: 'موتور صدا آماده',
  },
];

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  initialSettings,
  onComplete,
}) => {
  const [step, setStep] = useState<WizardStep>('name');
  const [displayName, setDisplayName] = useState(initialSettings.display_name ?? '');
  const [courseId, setCourseId] = useState(initialSettings.current_course_id || DEFAULT_COURSE_ID);
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineId>(
    initialSettings.voice_engine ?? 'device'
  );
  const [enVoice, setEnVoice] = useState<EnglishKittenVoiceId>(
    initialSettings.english_voice ?? DEFAULT_ENGLISH_KITTEN_VOICE
  );
  const [itVoice, setItVoice] = useState<ItalianVoiceId>(
    initialSettings.italian_voice ?? DEFAULT_ITALIAN_VOICE
  );
  const [cacheInfo, setCacheInfo] = useState<{
    allCached: boolean;
    sharedCached: boolean;
    langCached: boolean;
    cachedBytes: number;
  }>({ allCached: false, sharedCached: false, langCached: false, cachedBytes: 0 });
  const [dlState, setDlState] = useState<KittenDownloadState>(() => getKittenDownloadState());
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedLang: KittenLang = courseId === 'it-fa' ? 'it' : 'en';

  useEffect(() => {
    const unsub = subscribeKittenDownloadState(setDlState);
    return unsub;
  }, []);

  // Read-only local Cache Storage check whenever language changes (0 network requests)
  useEffect(() => {
    let active = true;
    void checkKittenCacheStatus(selectedLang).then((info) => {
      if (active) setCacheInfo(info);
    });
    return () => {
      active = false;
    };
  }, [selectedLang]);

  const engineOptions = getVoiceEngineOptionsForLang(
    selectedLang,
    cacheInfo.sharedCached,
    cacheInfo.langCached
  );
  const selectedEngineOption = engineOptions.find((e) => e.id === voiceEngine) ?? engineOptions[0];

  const finishWithSettings = async (overrideEngine?: VoiceEngineId) => {
    if (saving) return;
    setSaving(true);
    try {
      await onComplete({
        display_name: displayName.trim() || undefined,
        current_course_id: courseId,
        current_season_id: 1,
        voice_engine: overrideEngine ?? voiceEngine,
        english_voice: enVoice,
        italian_voice: itVoice,
        onboarding_done: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewVoice = async (id: EnglishKittenVoiceId | ItalianVoiceId) => {
    if (selectedLang === 'it') {
      setItVoice(id as ItalianVoiceId);
    } else {
      setEnVoice(id as EnglishKittenVoiceId);
    }
    setPreviewingVoice(id);
    try {
      const sampleText =
        selectedLang === 'it'
          ? 'Ciao! Piacere di conoscerti, iniziamo insieme.'
          : 'Hello! Nice to meet you, let us start learning together.';
      await speakExample(sampleText, selectedLang, 'us', {
        quietMode: 'normal',
        englishVoice: selectedLang === 'en' ? (id as EnglishKittenVoiceId) : undefined,
        italianVoice: selectedLang === 'it' ? (id as ItalianVoiceId) : undefined,
      });
    } finally {
      setPreviewingVoice((cur) => (cur === id ? null : cur));
    }
  };

  const startDownloadAndStayForVoicePick = async () => {
    setStep('downloading');
    const ok = await ensureKittenLangReady(selectedLang);
    if (ok) {
      const info = await checkKittenCacheStatus(selectedLang);
      setCacheInfo(info);
    }
  };

  const handleVoiceContinue = () => {
    if (voiceEngine === 'device' || cacheInfo.langCached) {
      void finishWithSettings(voiceEngine);
    } else {
      void startDownloadAndStayForVoicePick();
    }
  };

  const stepIndex = step === 'name' ? 0 : step === 'language' ? 1 : step === 'voice' ? 2 : 3;
  const ringRadius = 62;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const clampedPct = Math.max(0, Math.min(100, dlState.percent));
  const ringDashOffset = ringCircumference * (1 - clampedPct / 100);

  return (
    <div
      id="onboarding-wizard"
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 sm:p-6 overflow-y-auto bg-[#F7F8FC] text-zinc-900 dark:bg-[#0E1017] dark:text-zinc-100"
    >
      {/* Liquid ambient backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="joy-blob-a absolute -top-24 -right-20 w-80 h-80 sm:w-96 sm:h-96 rounded-full blur-3xl bg-fuchsia-300/40 dark:bg-fuchsia-600/24" />
        <div className="joy-blob-b absolute top-40 -left-24 w-72 h-72 sm:w-96 sm:h-96 rounded-full blur-3xl bg-sky-300/40 dark:bg-indigo-600/26" />
        <div className="joy-blob-a absolute -bottom-24 right-10 w-80 h-80 rounded-full blur-3xl bg-violet-200/55 dark:bg-violet-700/22" />
      </div>

      <div className="relative z-10 w-full max-w-[460px] joy-card rounded-[34px] p-6 sm:p-7 space-y-5 shadow-[0_24px_60px_rgba(124,58,237,0.16)]">
        {/* Progress Dots */}
        <div className="flex items-center justify-between gap-2">
          <span className="font-en text-xs font-black tracking-wide text-violet-600 dark:text-fuchsia-300">
            joy
          </span>
          <div className="flex items-center gap-1.5" aria-label="مراحل راه‌اندازی">
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all duration-500 ${
                  idx === stepIndex || (step === 'downloading' && idx === 2)
                    ? 'w-7 bg-gradient-to-l from-violet-600 to-fuchsia-500'
                    : idx < stepIndex
                    ? 'w-3 bg-violet-400/70'
                    : 'w-2 bg-zinc-300/80 dark:bg-white/20'
                }`}
              />
            ))}
          </div>
          <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
            {toFaDigits(Math.min(stepIndex + 1, 3))} / ۳
          </span>
        </div>

        {/* ==================== STEP 1: NAME ==================== */}
        {step === 'name' && (
          <div key="ob-name" className="joy-enter space-y-5 text-center">
            <div className="flex justify-center joy-float pt-1">
              <GlossyCrownSVG size={80} />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl font-black tracking-tight">سلام! اسمت چیه؟</h1>
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                تا هر روز توی joy با اسم خودت خوش‌آمد بگم و تمرین‌های امروزت را آماده کنم.
              </p>
            </div>

            <div className="space-y-2 text-right">
              <label htmlFor="ob-name-input" className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300 block px-1">
                نام یا اسم مستعار
              </label>
              <input
                id="ob-name-input"
                type="text"
                dir="auto"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setStep('language');
                }}
                placeholder="مثلاً علی یا سارا..."
                maxLength={32}
                className="w-full px-4 py-3.5 rounded-2xl text-sm font-bold outline-none border transition bg-white/85 border-zinc-200 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 text-zinc-900 placeholder-zinc-400 dark:bg-white/[0.08] dark:border-white/15 dark:text-white dark:placeholder-zinc-400"
              />
            </div>

            <button
              type="button"
              onClick={() => setStep('language')}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-pink-500 text-white text-sm font-extrabold shadow-lg shadow-violet-500/25 inline-flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <span>ادامه</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ==================== STEP 2: LANGUAGE ==================== */}
        {step === 'language' && (
          <div key="ob-lang" className="joy-enter space-y-4">
            <div className="space-y-1 text-center">
              <div className="w-11 h-11 rounded-2xl mx-auto bg-gradient-to-br from-sky-400 to-violet-600 text-white flex items-center justify-center shadow-md mb-2">
                <Globe className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-black">
                {displayName.trim() ? `${displayName.trim()}، ` : ''}چه زبانی می‌خوای یاد بگیری؟
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                هر زمان خواستی می‌تونی از تنظیمات زبان جدید اضافه کنی.
              </p>
            </div>

            <div className="space-y-2.5">
              {SUPPORTED_ONBOARDING_COURSES.map((c) => {
                const active = courseId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCourseId(c.id)}
                    className={`w-full p-4 rounded-[22px] border text-right flex items-center justify-between gap-3 transition active:scale-[0.98] ${
                      active
                        ? 'bg-violet-500/12 border-violet-500/60 shadow-sm dark:bg-violet-500/22 dark:border-violet-400/60'
                        : 'bg-white/75 border-zinc-200/80 hover:border-violet-300 dark:bg-white/[0.05] dark:border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-11 h-11 rounded-2xl font-en text-sm font-black flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow'
                            : 'bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200'
                        }`}
                      >
                        {c.code}
                      </span>
                      <div className="min-w-0">
                        <p className="font-en text-sm font-black truncate">{c.title}</p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {c.subtitleFa}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                        active
                          ? 'bg-violet-600 text-white'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                      }`}
                    >
                      {active ? 'انتخاب‌شده' : c.tagFa}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap justify-center pt-1">
              {COURSE_REGISTRY.filter((r) => r.id !== 'en-fa' && r.id !== 'it-fa').map((r) => (
                <span
                  key={r.id}
                  className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-zinc-100/90 text-zinc-500 dark:bg-white/[0.07] dark:text-zinc-400"
                >
                  {r.nativeName} (با فایل JSON)
                </span>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStep('name')}
                className="px-4 py-3.5 rounded-2xl bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 text-xs font-bold inline-flex items-center gap-1 active:scale-95 transition"
              >
                <ArrowRight className="w-4 h-4" />
                <span>قبلی</span>
              </button>
              <button
                type="button"
                onClick={() => setStep('voice')}
                className="flex-1 py-3.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-pink-500 text-white text-sm font-extrabold shadow-lg shadow-violet-500/25 inline-flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                <span>انتخاب موتور صدا</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ==================== STEP 3: VOICE ENGINE & SIZE ==================== */}
        {step === 'voice' && (
          <div key="ob-voice" className="joy-enter space-y-4">
            <div className="space-y-1 text-center">
              <div className="w-11 h-11 rounded-2xl mx-auto bg-gradient-to-br from-fuchsia-500 to-violet-600 text-white flex items-center justify-center shadow-md mb-2">
                <Volume2 className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-black">با چه صدایی تمرین کنیم؟</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                حجم دقیق هر موتور را قبل از دانلود ببین.
              </p>
            </div>

            <div className="space-y-2.5">
              {engineOptions.map((opt) => {
                const active = voiceEngine === opt.id;
                const isKitten = opt.id === 'kitten-nano';
                return (
                  <div
                    key={opt.id}
                    className={`rounded-[22px] border transition ${
                      active
                        ? 'bg-violet-500/10 border-violet-500/60 shadow-sm dark:bg-violet-500/20 dark:border-violet-400/60'
                        : 'bg-white/75 border-zinc-200/80 dark:bg-white/[0.05] dark:border-white/10'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setVoiceEngine(opt.id)}
                      className="w-full p-4 text-right flex items-start justify-between gap-2.5 active:scale-[0.99] transition"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                            isKitten
                              ? 'bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white'
                              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          }`}
                        >
                          {isKitten ? (
                            <Sparkles className="w-4 h-4" />
                          ) : (
                            <Zap className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-black leading-snug">
                            {opt.titleFa}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                            {opt.subtitleFa}
                          </p>
                          <p className="text-[10px] font-bold text-violet-600 dark:text-fuchsia-300 mt-1">
                            {opt.speedNoteFa}
                          </p>
                        </div>
                      </div>
                      <span
                        dir="ltr"
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black whitespace-nowrap shrink-0 tabular-nums ${
                          opt.deltaBytes === 0
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                            : 'bg-violet-600 text-white'
                        }`}
                      >
                        {toFaDigits(opt.badgeFa)}
                      </span>
                    </button>

                    {/* Voice character picker inside Kitten Nano card — only after downloaded */}
                    {isKitten && active && (
                      <div className="px-4 pb-3.5 pt-2 border-t border-violet-500/15 space-y-2">
                        {cacheInfo.langCached ? (
                          <>
                            <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-300">
                              انتخاب و شنیدن گوینده ({selectedLang === 'it' ? 'ایتالیایی' : 'انگلیسی'}):
                            </p>
                            <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                              {(selectedLang === 'it'
                                ? ITALIAN_VOICES
                                : ENGLISH_KITTEN_VOICES
                              ).map((v) => {
                                const picked =
                                  selectedLang === 'it' ? itVoice === v.id : enVoice === v.id;
                                const isPreviewing = previewingVoice === v.id;
                                return (
                                  <button
                                    key={v.id}
                                    type="button"
                                    onClick={() => void handlePreviewVoice(v.id)}
                                    className={`px-2.5 py-2 rounded-xl text-right border transition active:scale-95 flex items-center justify-between gap-1.5 ${
                                      picked
                                        ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                                        : 'bg-white/80 text-zinc-700 border-zinc-200/80 dark:bg-white/[0.06] dark:text-zinc-200 dark:border-white/10'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <p className="font-en text-[11px] font-black truncate">{v.name}</p>
                                      <p className="text-[9px] opacity-85 truncate">{v.genderFa}</p>
                                    </div>
                                    <Volume2
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isPreviewing ? 'animate-pulse' : 'opacity-75'
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        ) : (
                          <div className="space-y-1">
                            <p className="text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
                              پس از اتمام دانلود می‌تونی گوینده‌ها را بشنوی و یکی را انتخاب کنی.
                            </p>
                            {cacheInfo.sharedCached && (
                              <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                                موتورهای مشترک از قبل کش شده‌اند؛ فقط مدل این زبان دانلود می‌شود.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="text-[10px] text-center text-zinc-500 dark:text-zinc-400 leading-relaxed">
              موتور فوق‌سبک <span className="font-en font-bold">mesm-tts Heart v2g+</span> (~۱.۶ MB) هنوز در این نسخه نصب نشده است.
              در صورت انتخاب Kitten Nano، فونم‌ساز از <span className="font-en">espeak-ng</span> (لایسنس GPL-3.0) استفاده می‌کند.
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStep('language')}
                className="px-4 py-3.5 rounded-2xl bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 text-xs font-bold inline-flex items-center gap-1 active:scale-95 transition"
              >
                <ArrowRight className="w-4 h-4" />
                <span>قبلی</span>
              </button>
              <button
                type="button"
                onClick={handleVoiceContinue}
                disabled={saving}
                className="flex-1 py-3.5 rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-pink-500 text-white text-sm font-extrabold shadow-lg shadow-violet-500/25 inline-flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
              >
                {selectedEngineOption.requiresDownload && voiceEngine === 'kitten-nano' ? (
                  <>
                    <Download className="w-4 h-4" />
                    <span>
                      دانلود (<span dir="ltr">{toFaDigits(formatMiB(selectedEngineOption.deltaBytes))} MB</span>) و انتخاب گوینده
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>شروع یادگیری</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ==================== STEP 4: ANIMATED DOWNLOAD ==================== */}
        {step === 'downloading' && (
          <div key="ob-dl" className="joy-enter space-y-5 text-center py-2">
            {/* Animated circular progress ring + rising liquid sphere */}
            <div className="relative w-40 h-40 mx-auto flex items-center justify-center">
              <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 144 144">
                <defs>
                  <linearGradient id="joyDlRing" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#7C3AED" />
                    <stop offset="50%" stopColor="#D946EF" />
                    <stop offset="100%" stopColor="#38BDF8" />
                  </linearGradient>
                </defs>
                <circle
                  cx="72"
                  cy="72"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  className="text-zinc-200/80 dark:text-white/10"
                />
                <circle
                  cx="72"
                  cy="72"
                  r={ringRadius}
                  fill="none"
                  stroke={dlState.status === 'error' ? '#F59E0B' : 'url(#joyDlRing)'}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                  className="transition-all duration-300 ease-out"
                />
              </svg>

              {/* Inner liquid filling orb */}
              <div className="relative w-28 h-28 rounded-full overflow-hidden border border-white/80 dark:border-white/20 bg-white/55 dark:bg-white/[0.06] shadow-inner flex items-center justify-center">
                <div
                  className={`absolute bottom-0 left-0 right-0 transition-all duration-500 ease-out ${
                    dlState.status === 'error'
                      ? 'bg-gradient-to-t from-amber-500/80 to-orange-400/70'
                      : dlState.status === 'ready'
                      ? 'bg-gradient-to-t from-emerald-500 via-teal-400 to-cyan-300'
                      : 'bg-gradient-to-t from-violet-600/85 via-fuchsia-500/75 to-pink-400/70'
                  }`}
                  style={{ height: `${Math.max(8, clampedPct)}%` }}
                >
                  <div className="absolute -top-2 left-0 right-0 h-4 bg-white/40 rounded-[50%] blur-[1px] joy-wave" />
                </div>

                <div className="relative z-10 text-center">
                  {dlState.status === 'ready' ? (
                    <Check className="w-10 h-10 text-white mx-auto drop-shadow" />
                  ) : (
                    <>
                      <p className="text-2xl font-black tabular-nums text-zinc-900 dark:text-white drop-shadow-sm">
                        {toFaDigits(clampedPct)}٪
                      </p>
                      {(dlState.status === 'downloading' || dlState.status === 'initializing') && (
                        <div className="flex items-end justify-center gap-1 h-4 mt-1">
                          <span className="w-1 bg-white/90 rounded-full animate-bounce h-2.5 [animation-delay:0ms]" />
                          <span className="w-1 bg-white/90 rounded-full animate-bounce h-4 [animation-delay:120ms]" />
                          <span className="w-1 bg-white/90 rounded-full animate-bounce h-3 [animation-delay:240ms]" />
                          <span className="w-1 bg-white/90 rounded-full animate-bounce h-3.5 [animation-delay:360ms]" />
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg font-black">
                {dlState.status === 'ready'
                  ? 'صدای آفلاین آماده شد!'
                  : dlState.status === 'error'
                  ? 'دانلود انجام نشد'
                  : dlState.status === 'initializing'
                  ? 'در حال آماده‌سازی موتور عصبی...'
                  : 'در حال دانلود صدای آفلاین...'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate px-2">
                {dlState.stageLabelFa}
              </p>
              <p
                dir="ltr"
                className="text-xs font-extrabold text-violet-700 dark:text-fuchsia-300 tabular-nums"
              >
                {toFaDigits(formatMiB(dlState.loadedBytes))} /{' '}
                {toFaDigits(formatMiB(dlState.totalBytes))} MB
              </p>
            </div>

            <StripedLiquidBar percent={clampedPct} height="h-2.5" />

            {dlState.status === 'ready' && (
              <div className="space-y-3 pt-1 text-right">
                <div className="space-y-2">
                  <p className="text-[11px] font-extrabold text-zinc-700 dark:text-zinc-200 text-center">
                    حالا گویندهٔ دلخواهت را انتخاب کن (با لمس هر گزینه، نمونه پخش می‌شود):
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                    {(selectedLang === 'it' ? ITALIAN_VOICES : ENGLISH_KITTEN_VOICES).map((v) => {
                      const picked = selectedLang === 'it' ? itVoice === v.id : enVoice === v.id;
                      const isPreviewing = previewingVoice === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => void handlePreviewVoice(v.id)}
                          className={`px-3 py-2.5 rounded-xl text-right border transition active:scale-95 flex items-center justify-between gap-1.5 ${
                            picked
                              ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                              : 'bg-white/80 text-zinc-700 border-zinc-200/80 dark:bg-white/[0.06] dark:text-zinc-200 dark:border-white/10'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-en text-xs font-black truncate">{v.name}</p>
                            <p className="text-[9px] opacity-85 truncate">{v.genderFa}</p>
                          </div>
                          <Volume2
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isPreviewing ? 'animate-pulse' : 'opacity-75'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void finishWithSettings('kitten-nano')}
                  disabled={saving}
                  className="w-full py-3.5 rounded-2xl bg-emerald-600 text-white text-sm font-extrabold shadow-lg shadow-emerald-500/25 active:scale-[0.98] transition disabled:opacity-60"
                >
                  ورود به برنامه
                </button>
              </div>
            )}

            {dlState.status === 'error' && (
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => void startDownloadAndStayForVoicePick()}
                  className="w-full py-3 rounded-2xl bg-violet-600 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 active:scale-95 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>تلاش دوباره</span>
                </button>
                <button
                  type="button"
                  onClick={() => void finishWithSettings('device')}
                  className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 text-xs font-bold active:scale-95 transition"
                >
                  فعلاً با صدای دستگاه ادامه بده (۰ MB)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
