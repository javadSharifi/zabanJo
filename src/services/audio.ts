import { normalizeItalianForTts } from '../domain/italianTextNormalizer';
import { normalizeTextForTts } from '../domain/ttsTextNormalizer';
import {
  DEFAULT_ENGLISH_KITTEN_VOICE,
  DEFAULT_ITALIAN_VOICE,
} from '../domain/voiceEngines';
import {
  ensureKittenLangReady,
  isKittenLangReady,
  synthesizeKittenWav,
} from './tts/kittenNanoEngine';
import {
  AccentLocale,
  EnglishKittenVoiceId,
  ItalianVoiceId,
  QuietMode,
  VoiceEngineId,
  WordPronunciationRecord,
} from '../types';

export { normalizeTextForTts };

let currentAudio: HTMLAudioElement | null = null;
let currentBlobUrlToRevoke: string | null = null;
let audioCtx: AudioContext | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesInitialized = false;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activePlaybackSeq = 0;

// Cache verified playable object URLs so playback is instant and never drops mobile gesture tokens
const verifiedBlobCache = new Map<string, string>();
const failedUrlCache = new Set<string>();
const pendingProbes = new Map<string, Promise<string | null>>();

// Active language audio defaults (synced from App when user switches courses or settings)
let activeAudioCourse = {
  langTagPrimary: 'en-US',
  langTagSecondary: 'en-GB',
  supportsLocalExampleTts: true,
  voiceEngine: 'device' as VoiceEngineId,
  englishVoice: DEFAULT_ENGLISH_KITTEN_VOICE as EnglishKittenVoiceId,
  italianVoice: DEFAULT_ITALIAN_VOICE as ItalianVoiceId,
};

export function setActiveAudioCourse(config: {
  langTagPrimary: string;
  langTagSecondary: string;
  supportsLocalExampleTts: boolean;
  voiceEngine?: VoiceEngineId;
  englishVoice?: EnglishKittenVoiceId;
  italianVoice?: ItalianVoiceId;
}): void {
  activeAudioCourse = {
    ...activeAudioCourse,
    ...config,
    voiceEngine: config.voiceEngine ?? activeAudioCourse.voiceEngine,
    englishVoice: config.englishVoice ?? activeAudioCourse.englishVoice,
    italianVoice: config.italianVoice ?? activeAudioCourse.italianVoice,
  };
  // Lazily download Kitten Nano ONLY when user explicitly chose kitten-nano engine
  if (activeAudioCourse.voiceEngine === 'kitten-nano') {
    const base = config.langTagPrimary.toLowerCase().split('-')[0];
    if (base === 'it' || base === 'en') {
      void ensureKittenLangReady(base);
    }
  }
}

export function setEnglishVoicePreference(voice: EnglishKittenVoiceId): void {
  activeAudioCourse = { ...activeAudioCourse, englishVoice: voice };
}

export function setItalianVoicePreference(voice: ItalianVoiceId): void {
  activeAudioCourse = { ...activeAudioCourse, italianVoice: voice };
}

export function stopActivePlayback(): void {
  activePlaybackSeq += 1;
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = '';
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (currentBlobUrlToRevoke) {
    try {
      URL.revokeObjectURL(currentBlobUrlToRevoke);
    } catch {
      // ignore
    }
    currentBlobUrlToRevoke = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }
  activeUtterance = null;
}

function buildApiPronounceUrl(text: string, locale: AccentLocale, langTag?: string): string {
  const params = new URLSearchParams({
    text: text.trim(),
    locale,
  });
  if (langTag) {
    params.set('lang', langTag);
  }
  return `/api/pronounce?${params.toString()}`;
}

function initVoiceList(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const list = window.speechSynthesis.getVoices();
    if (list.length > 0) {
      cachedVoices = list;
    }
    if (!voicesInitialized) {
      voicesInitialized = true;
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        try {
          cachedVoices = window.speechSynthesis.getVoices();
        } catch {
          // ignore
        }
      });
    }
  } catch {
    // ignore
  }
}

if (typeof window !== 'undefined') {
  initVoiceList();
}

function pickVoiceForTag(locale: AccentLocale, langTag?: string): SpeechSynthesisVoice | null {
  initVoiceList();
  const voices = cachedVoices;
  if (!voices.length) return null;

  const targetLang = (langTag || (locale === 'uk' ? 'en-GB' : 'en-US')).toLowerCase().replace('_', '-');
  const exact = voices.filter((v) => v.lang.toLowerCase().replace('_', '-') === targetLang);
  if (exact.length > 0) {
    return exact.find((v) => v.localService) ?? exact[0];
  }

  const baseLang = targetLang.split('-')[0];
  const sameBase = voices.filter((v) => v.lang.toLowerCase().startsWith(baseLang));
  if (sameBase.length > 0) {
    return sameBase.find((v) => v.localService) ?? sameBase[0];
  }
  return null;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

async function probeAndCacheAudioUrl(url: string): Promise<string | null> {
  if (verifiedBlobCache.has(url)) return verifiedBlobCache.get(url)!;
  if (failedUrlCache.has(url)) return null;
  if (pendingProbes.has(url)) return pendingProbes.get(url)!;

  const job = (async (): Promise<string | null> => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, { signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) {
        failedUrlCache.add(url);
        return null;
      }
      const ct = res.headers.get('content-type') || '';
      if (ct && !ct.includes('audio') && !ct.includes('octet-stream') && !ct.includes('ogg')) {
        failedUrlCache.add(url);
        return null;
      }
      const blob = await res.blob();
      if (!blob || blob.size < 256) {
        failedUrlCache.add(url);
        return null;
      }
      const objUrl = URL.createObjectURL(blob);
      verifiedBlobCache.set(url, objUrl);
      return objUrl;
    } catch {
      failedUrlCache.add(url);
      return null;
    } finally {
      pendingProbes.delete(url);
    }
  })();

  pendingProbes.set(url, job);
  return job;
}

/**
 * Preloads the pronunciation MP3 silently when a card/sheet renders so
 * clicking Play starts immediately with 0 network wait.
 */
export async function preloadWordAudio(
  pronunciations?: {
    us: WordPronunciationRecord | null;
    uk: WordPronunciationRecord | null;
  },
  text?: string,
  preferredLocale: AccentLocale = 'us',
  langTag?: string
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (text && navigator.onLine !== false) {
    const resolvedLang =
      langTag ||
      (preferredLocale === 'uk'
        ? activeAudioCourse.langTagSecondary
        : activeAudioCourse.langTagPrimary);
    void probeAndCacheAudioUrl(buildApiPronounceUrl(text, preferredLocale, resolvedLang));
  }
  if (!pronunciations) return;
  const urls = [pronunciations.us?.audio_url, pronunciations.uk?.audio_url].filter(
    (u): u is string =>
      Boolean(u) && !u!.includes('api.dictionaryapi.dev/media/pronunciations')
  );
  for (const url of urls) {
    void probeAndCacheAudioUrl(url);
  }
}

/**
 * Plays subtle musical step reward (ascending gentle notes on consecutive wins,
 * soft base tone on miss, zero harsh buzzer).
 */
export function playRewardChime(
  type: 'step' | 'miss' | 'complete' | 'upgrade',
  combo = 0,
  quietMode: QuietMode = 'normal'
): void {
  if (quietMode === 'silent') return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      gainLevel: number,
      wave: OscillatorType = 'sine'
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainLevel, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.04);
    };

    if (type === 'step') {
      const scale = [392, 440, 493.88, 523.25, 587.33, 659.25];
      const base = scale[Math.min(combo, scale.length - 1)];
      playTone(base, 0, 0.16, 0.06);
      playTone(base * 1.25, 0.06, 0.18, 0.04);
    } else if (type === 'miss') {
      playTone(246.94, 0, 0.18, 0.035);
    } else if (type === 'upgrade') {
      playTone(523.25, 0, 0.16, 0.07);
      playTone(659.25, 0.09, 0.24, 0.07);
    } else if (type === 'complete') {
      // Celebratory victory fanfare (C5 - E5 - G5 - C6 arpeggio + warm final chord)
      playTone(523.25, 0.0, 0.18, 0.11, 'triangle');
      playTone(659.25, 0.1, 0.18, 0.11, 'triangle');
      playTone(783.99, 0.2, 0.2, 0.12, 'triangle');
      // Rich final victory chord with sparkle overtone
      playTone(523.25, 0.34, 0.65, 0.075, 'sine');
      playTone(659.25, 0.34, 0.65, 0.065, 'sine');
      playTone(783.99, 0.34, 0.68, 0.07, 'sine');
      playTone(1046.5, 0.34, 0.78, 0.12, 'triangle');
      playTone(1567.98, 0.42, 0.45, 0.035, 'sine');
    }
  } catch {
    // Ignore audio context restrictions silently
  }
}

export function triggerHaptic(kind: 'light' | 'double' | 'success', reducedMotion = false): void {
  if (reducedMotion || typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
  try {
    if (kind === 'light') navigator.vibrate(10);
    else if (kind === 'double') navigator.vibrate([12, 45, 16]);
    else if (kind === 'success') navigator.vibrate([14, 40, 22]);
  } catch {
    // Ignore on unsupported browsers
  }
}

export function speakWithDeviceTts(
  text: string,
  locale: AccentLocale,
  langTag?: string
): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve(false);
      return;
    }
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }
      if (synth.speaking || synth.pending) {
        synth.cancel();
      }

      const resolvedTag = langTag || (locale === 'uk' ? 'en-GB' : 'en-US');
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = resolvedTag;
      utterance.rate = 0.92;
      utterance.volume = 1;
      utterance.pitch = 1;

      const voice = pickVoiceForTag(locale, resolvedTag);
      if (voice) {
        utterance.voice = voice;
      }

      let settled = false;
      const done = (ok: boolean) => {
        if (!settled) {
          settled = true;
          if (activeUtterance === utterance) {
            activeUtterance = null;
          }
          resolve(ok);
        }
      };

      utterance.onend = () => done(true);
      utterance.onerror = () => done(false);

      activeUtterance = utterance;
      synth.speak(utterance);

      window.setTimeout(() => done(true), Math.min(9000, Math.max(2500, text.length * 90)));
    } catch {
      resolve(false);
    }
  });
}

// normalizeTextForTts is re-exported from '../domain/ttsTextNormalizer' above.

const AUDIO_START_TIMEOUT_MS = 3000;

function playAudioElementSync(
  srcUrl: string,
  opts?: { revokeOnDone?: boolean; expectedSeq?: number }
): Promise<boolean> {
  return new Promise((resolve) => {
    if (opts?.expectedSeq !== undefined && opts.expectedSeq !== activePlaybackSeq) {
      if (opts.revokeOnDone) {
        try {
          URL.revokeObjectURL(srcUrl);
        } catch {
          // ignore
        }
      }
      resolve(false);
      return;
    }

    try {
      if (currentAudio) {
        try {
          currentAudio.pause();
          currentAudio.src = '';
        } catch {
          // ignore
        }
        currentAudio = null;
      }
      if (currentBlobUrlToRevoke) {
        try {
          URL.revokeObjectURL(currentBlobUrlToRevoke);
        } catch {
          // ignore
        }
        currentBlobUrlToRevoke = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
            window.speechSynthesis.cancel();
          }
        } catch {
          // ignore
        }
      }

      const audio = new Audio(srcUrl);
      audio.preload = 'auto';
      currentAudio = audio;
      if (opts?.revokeOnDone) {
        currentBlobUrlToRevoke = srcUrl;
      }

      let settled = false;
      const done = (ok: boolean) => {
        if (!settled) {
          settled = true;
          if (currentAudio === audio) {
            currentAudio = null;
          }
          if (opts?.revokeOnDone) {
            try {
              URL.revokeObjectURL(srcUrl);
            } catch {
              // ignore
            }
            if (currentBlobUrlToRevoke === srcUrl) {
              currentBlobUrlToRevoke = null;
            }
          }
          resolve(ok);
        }
      };

      audio.onended = () => done(true);
      audio.onerror = () => done(false);
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => done(false));
      }
      window.setTimeout(() => {
        if (!settled && audio.readyState < 2) {
          done(false);
        }
      }, AUDIO_START_TIMEOUT_MS);
    } catch {
      if (opts?.revokeOnDone) {
        try {
          URL.revokeObjectURL(srcUrl);
        } catch {
          // ignore
        }
      }
      resolve(false);
    }
  });
}

function resolveExampleLang(
  langOrQuiet: QuietMode | string | undefined,
  preferredLocale: AccentLocale,
  options?: { lang?: string; langTag?: string }
): { baseLang: string; langTag: string } {
  const explicit =
    options?.lang ||
    options?.langTag ||
    (langOrQuiet && langOrQuiet !== 'normal' && langOrQuiet !== 'quiet' && langOrQuiet !== 'silent'
      ? langOrQuiet
      : undefined);

  if (explicit) {
    const clean = explicit.trim();
    const base = clean.toLowerCase().split('-')[0];
    if (base === 'it') return { baseLang: 'it', langTag: clean.includes('-') ? clean : 'it-IT' };
    if (base === 'en') {
      return {
        baseLang: 'en',
        langTag: clean.includes('-') ? clean : preferredLocale === 'uk' ? 'en-GB' : 'en-US',
      };
    }
    return { baseLang: base, langTag: clean };
  }

  const fallbackTag =
    preferredLocale === 'uk'
      ? activeAudioCourse.langTagSecondary
      : activeAudioCourse.langTagPrimary;
  return { baseLang: fallbackTag.toLowerCase().split('-')[0] || 'en', langTag: fallbackTag };
}

/**
 * Isolated adapter for sentence/example TTS:
 * - `en` (US only): future `mesm-tts` Heart v2g+ hook -> `/api/pronounce` -> device TTS.
 *   (`mesm-tts` is never spoken as UK or Italian.)
 * - `it`: Kitten TTS 2 Nano (int4 ONNX, lazy download + Cache Storage offline, 24 kHz WAV via `<audio>`).
 *   While downloading (or on any error), plays immediately with device `it-IT` TTS so the button is never silent.
 *
 * Also accepts direct `speakExample(text, 'it')` or `speakExample(text, 'en')` calls
 * as well as existing `(text, quietMode, preferredLocale, options)` callers.
 */
export async function speakExample(
  text: string,
  langOrQuietMode: QuietMode | string = 'normal',
  preferredLocale: AccentLocale = 'us',
  options?: {
    lang?: string;
    langTag?: string;
    quietMode?: QuietMode;
    supportsLocalExampleTts?: boolean;
    englishVoice?: EnglishKittenVoiceId;
    italianVoice?: ItalianVoiceId;
  }
): Promise<{
  sourceUsed: 'local_tts_model' | 'api' | 'tts' | 'muted' | 'unavailable';
  synthTimeMs?: number;
  durationSec?: number;
}> {
  const effectiveQuiet: QuietMode =
    options?.quietMode ??
    (langOrQuietMode === 'normal' || langOrQuietMode === 'quiet' || langOrQuietMode === 'silent'
      ? langOrQuietMode
      : 'normal');

  if (effectiveQuiet === 'silent') {
    return { sourceUsed: 'muted' };
  }

  // Interrupt any previous audio immediately (no concurrent overlapping playback)
  stopActivePlayback();
  const seq = activePlaybackSeq;

  // Synchronously unlock AudioContext inside tap handler before any async WASM/network work (iOS Safari)
  getAudioContext();

  const { baseLang, langTag } = resolveExampleLang(langOrQuietMode, preferredLocale, options);
  const rawTrimmed = text.trim();
  if (!rawTrimmed) return { sourceUsed: 'unavailable' };

  // === ITALIAN: Kitten TTS 2 Nano (int4 ONNX) when enabled or already ready ===
  if (baseLang === 'it') {
    const normalizedIt = normalizeItalianForTts(rawTrimmed);
    const voiceId = options?.italianVoice ?? activeAudioCourse.italianVoice ?? DEFAULT_ITALIAN_VOICE;
    const wantsKitten =
      activeAudioCourse.voiceEngine === 'kitten-nano' || isKittenLangReady('it');

    if (wantsKitten) {
      if (isKittenLangReady('it')) {
        const synth = await synthesizeKittenWav(normalizedIt, 'it', voiceId);
        if (synth && seq === activePlaybackSeq) {
          const ok = await playAudioElementSync(synth.wavUrl, {
            revokeOnDone: true,
            expectedSeq: seq,
          });
          if (ok) {
            return {
              sourceUsed: 'local_tts_model',
              synthTimeMs: synth.synthTimeMs,
              durationSec: synth.durationSec,
            };
          }
        }
      } else {
        // Lazy download in the background while speaking immediately with device it-IT TTS
        void ensureKittenLangReady('it');
      }
    }

    if (seq !== activePlaybackSeq) return { sourceUsed: 'unavailable' };
    const ttsOk = await speakWithDeviceTts(normalizedIt, 'us', 'it-IT');
    if (ttsOk) return { sourceUsed: 'tts' };
    return { sourceUsed: 'unavailable' };
  }

  // === ENGLISH & OTHER LANGUAGES ===
  const isEnglish = baseLang === 'en';
  const spokenText = isEnglish ? normalizeTextForTts(rawTrimmed) : rawTrimmed;
  if (!spokenText) return { sourceUsed: 'unavailable' };

  // 1. Optional Kitten TTS 2 Nano (English US only; NEVER speaks US voice as UK!)
  if (
    isEnglish &&
    preferredLocale === 'us' &&
    (activeAudioCourse.voiceEngine === 'kitten-nano' || Boolean(options?.englishVoice))
  ) {
    if (isKittenLangReady('en')) {
      const synth = await synthesizeKittenWav(
        spokenText,
        'en',
        options?.englishVoice ?? activeAudioCourse.englishVoice
      );
      if (synth && seq === activePlaybackSeq) {
        const ok = await playAudioElementSync(synth.wavUrl, {
          revokeOnDone: true,
          expectedSeq: seq,
        });
        if (ok) {
          return {
            sourceUsed: 'local_tts_model',
            synthTimeMs: synth.synthTimeMs,
            durationSec: synth.durationSec,
          };
        }
      }
    } else {
      void ensureKittenLangReady('en');
    }
  }

  // 2. Existing same-origin /api/pronounce proxy when online (cached by Service Worker)
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const apiUrl = buildApiPronounceUrl(spokenText, preferredLocale, langTag);
    const cachedBlob = verifiedBlobCache.get(apiUrl);
    if (cachedBlob) {
      const ok = await playAudioElementSync(cachedBlob, { expectedSeq: seq });
      if (ok) return { sourceUsed: 'api' };
    }
    const ok = await playAudioElementSync(apiUrl, { expectedSeq: seq });
    if (ok) return { sourceUsed: 'api' };
  }

  if (seq !== activePlaybackSeq) return { sourceUsed: 'unavailable' };

  // 3. Device SpeechSynthesis fallback strictly matching target langTag
  const ttsOk = await speakWithDeviceTts(spokenText, preferredLocale, langTag);
  if (ttsOk) return { sourceUsed: 'tts' };

  return { sourceUsed: 'unavailable' };
}

/**
 * Reliable multi-tier pronunciation playback with strict accent & language honesty:
 * - Single-word EN US/primary: recorded `a` -> /api/pronounce (online) -> device TTS matching langTag
 * - Single-word EN UK/secondary: recorded `ak` ONLY -> /api/pronounce (online) -> device TTS matching langTag
 *   (Never plays unspecified or US `a` labeled as UK.)
 * - Single-word IT: recorded `a` -> /api/pronounce?lang=it-IT -> Kitten Nano -> device `it-IT` TTS
 * - Multi-word examples: routed through speakExample() adapter.
 */
export async function playPronunciation(params: {
  text: string;
  preferredLocale: AccentLocale;
  langTag?: string;
  supportsLocalExampleTts?: boolean;
  italianVoice?: ItalianVoiceId;
  pronunciations?: {
    us: WordPronunciationRecord | null;
    uk: WordPronunciationRecord | null;
  };
  quietMode: QuietMode;
}): Promise<{ sourceUsed: 'local' | 'api' | 'other_locale' | 'tts' | 'muted' | 'unavailable' }> {
  const {
    text,
    preferredLocale,
    langTag,
    supportsLocalExampleTts,
    italianVoice,
    pronunciations,
    quietMode,
  } = params;

  if (quietMode === 'silent') {
    return { sourceUsed: 'muted' };
  }

  const resolvedTag =
    langTag ||
    (preferredLocale === 'uk'
      ? activeAudioCourse.langTagSecondary
      : activeAudioCourse.langTagPrimary);
  const isItalian = resolvedTag.toLowerCase().startsWith('it');

  // Multi-word examples/phrases go through the isolated speakExample() adapter
  if (text.trim().includes(' ')) {
    const ex = await speakExample(text, quietMode, preferredLocale, {
      langTag: resolvedTag,
      supportsLocalExampleTts,
      italianVoice,
    });
    return {
      sourceUsed: ex.sourceUsed === 'local_tts_model' ? 'local' : ex.sourceUsed,
    };
  }

  // Interrupt previous playback immediately
  stopActivePlayback();
  const seq = activePlaybackSeq;

  // Synchronously unlock AudioContext inside tap handler (iOS Safari)
  getAudioContext();

  const primary = isItalian ? pronunciations?.us ?? null : pronunciations?.[preferredLocale] ?? null;

  // 1. Local bundled asset for the exact requested locale
  if (primary?.local_path) {
    const ok = await playAudioElementSync(primary.local_path, { expectedSeq: seq });
    if (ok) return { sourceUsed: 'local' };
  }

  // 2. Recorded dictionary MP3 URL (strictly `a` for US/IT primary, `ak` for UK) with 3s start timeout
  if (primary?.audio_url) {
    const cachedBlob = verifiedBlobCache.get(primary.audio_url);
    if (cachedBlob) {
      const ok = await playAudioElementSync(cachedBlob, { expectedSeq: seq });
      if (ok) return { sourceUsed: 'api' };
    } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      const ok = await playAudioElementSync(primary.audio_url, { expectedSeq: seq });
      if (ok) return { sourceUsed: 'api' };
    }
  }

  // 3. Same-origin /api/pronounce MP3 proxy (exists in server.ts; gracefully skipped if pure static or offline)
  const apiUrl = buildApiPronounceUrl(text, preferredLocale, resolvedTag);
  const cachedApiBlob = verifiedBlobCache.get(apiUrl);
  if (cachedApiBlob) {
    const ok = await playAudioElementSync(cachedApiBlob, { expectedSeq: seq });
    if (ok) return { sourceUsed: 'api' };
  }
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const ok = await playAudioElementSync(apiUrl, { expectedSeq: seq });
    if (ok) return { sourceUsed: 'api' };
  }

  // 3b. For Italian single words only: try Kitten TTS 2 Nano before falling back to device it-IT TTS
  if (isItalian) {
    const normalizedIt = normalizeItalianForTts(text);
    const voiceId = italianVoice ?? activeAudioCourse.italianVoice ?? DEFAULT_ITALIAN_VOICE;
    if (isKittenLangReady('it')) {
      const synth = await synthesizeKittenWav(normalizedIt, 'it', voiceId);
      if (synth && seq === activePlaybackSeq) {
        const ok = await playAudioElementSync(synth.wavUrl, {
          revokeOnDone: true,
          expectedSeq: seq,
        });
        if (ok) return { sourceUsed: 'local' };
      }
    } else if (activeAudioCourse.voiceEngine === 'kitten-nano') {
      void ensureKittenLangReady('it');
    }
  }

  if (seq !== activePlaybackSeq) return { sourceUsed: 'unavailable' };

  // 4. Device TTS fallback strictly matching the requested locale & language
  const ttsText = isItalian
    ? normalizeItalianForTts(text)
    : resolvedTag.toLowerCase().startsWith('en')
    ? normalizeTextForTts(text)
    : text.trim();
  const ttsOk = await speakWithDeviceTts(ttsText, preferredLocale, resolvedTag);
  if (ttsOk) {
    return { sourceUsed: 'tts' };
  }

  return { sourceUsed: 'unavailable' };
}
