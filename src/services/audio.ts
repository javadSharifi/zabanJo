import { AccentLocale, QuietMode, WordPronunciationRecord } from '../types';

let currentAudio: HTMLAudioElement | null = null;
let audioCtx: AudioContext | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesInitialized = false;
let activeUtterance: SpeechSynthesisUtterance | null = null;

// Cache verified playable object URLs so playback is instant and never drops mobile gesture tokens
const verifiedBlobCache = new Map<string, string>();
const failedUrlCache = new Set<string>();
const pendingProbes = new Map<string, Promise<string | null>>();

// Active language audio defaults (synced from App when user switches courses)
let activeAudioCourse = {
  langTagPrimary: 'en-US',
  langTagSecondary: 'en-GB',
  supportsLocalExampleTts: true,
};

export function setActiveAudioCourse(config: {
  langTagPrimary: string;
  langTagSecondary: string;
  supportsLocalExampleTts: boolean;
}): void {
  activeAudioCourse = config;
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
  preferredLocale: AccentLocale = 'us'
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (text && navigator.onLine !== false) {
    void probeAndCacheAudioUrl(buildApiPronounceUrl(text, preferredLocale));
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
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number, gainLevel: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainLevel, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (type === 'step') {
      const scale = [392, 440, 493.88, 523.25, 587.33, 659.25];
      const base = scale[Math.min(combo, scale.length - 1)];
      playTone(base, 0, 0.16, 0.045);
      playTone(base * 1.25, 0.06, 0.18, 0.03);
    } else if (type === 'miss') {
      playTone(246.94, 0, 0.18, 0.025);
    } else if (type === 'upgrade') {
      playTone(523.25, 0, 0.15, 0.05);
      playTone(659.25, 0.09, 0.22, 0.05);
    } else if (type === 'complete') {
      playTone(392, 0, 0.18, 0.04);
      playTone(493.88, 0.09, 0.2, 0.045);
      playTone(587.33, 0.18, 0.28, 0.05);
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

/**
 * Normalizes English text strictly for TTS synthesis while keeping display text untouched.
 * Expands common abbreviations and clock formats that small TTS models often misread.
 */
export function normalizeTextForTts(text: string): string {
  return text
    .replace(/\bDr\./gi, 'Doctor')
    .replace(/\bMr\./gi, 'Mister')
    .replace(/\bMrs\./gi, 'Misses')
    .replace(/\bMs\./gi, 'Miss')
    .replace(/\bvs\./gi, 'versus')
    .replace(/\betc\./gi, 'et cetera')
    .replace(/\be\.g\./gi, 'for example')
    .replace(/\bi\.e\./gi, 'that is')
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_m, h: string, mm: string) =>
      mm === '00' ? `${h} o'clock` : `${h} ${mm}`
    )
    .replace(/\s+/g, ' ')
    .trim();
}

const AUDIO_START_TIMEOUT_MS = 3000;

function playAudioElementSync(srcUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
      }
      const audio = new Audio(srcUrl);
      audio.preload = 'auto';
      currentAudio = audio;
      let settled = false;
      const done = (ok: boolean) => {
        if (!settled) {
          settled = true;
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
      resolve(false);
    }
  });
}

/**
 * Isolated adapter for sentence/example TTS (designed to plug in `mesm-tts` Heart v2g+
 * rendering a temporary WAV Blob played via <audio> so iOS silent mode does not mute it).
 * Unlocks AudioContext synchronously inside the tap handler before any async work.
 */
export async function speakExample(
  text: string,
  quietMode: QuietMode,
  preferredLocale: AccentLocale = 'us',
  options?: { langTag?: string; supportsLocalExampleTts?: boolean }
): Promise<{ sourceUsed: 'local_tts_model' | 'api' | 'tts' | 'muted' | 'unavailable' }> {
  if (quietMode === 'silent') {
    return { sourceUsed: 'muted' };
  }

  // Synchronously unlock AudioContext on tap before any async WASM/network work (iOS Safari)
  getAudioContext();

  const langTag =
    options?.langTag ||
    (preferredLocale === 'uk'
      ? activeAudioCourse.langTagSecondary
      : activeAudioCourse.langTagPrimary);
  const isEnglish = langTag.toLowerCase().startsWith('en');
  const spokenText = isEnglish ? normalizeTextForTts(text) : text.trim();
  if (!spokenText) return { sourceUsed: 'unavailable' };

  // 1. Optional mesm-tts Heart v2g+ hook runs ONLY when language supports it (e.g. en-US)
  //    (return WAV Blob -> playAudioElementSync(objUrl))
  void (options?.supportsLocalExampleTts ?? activeAudioCourse.supportsLocalExampleTts);

  // 2. Existing same-origin /api/pronounce proxy when online (cached by Service Worker)
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const apiUrl = buildApiPronounceUrl(spokenText, preferredLocale, langTag);
    const cachedBlob = verifiedBlobCache.get(apiUrl);
    if (cachedBlob) {
      const ok = await playAudioElementSync(cachedBlob);
      if (ok) return { sourceUsed: 'api' };
    }
    const ok = await playAudioElementSync(apiUrl);
    if (ok) return { sourceUsed: 'api' };
  }

  // 3. Device SpeechSynthesis fallback strictly matching target langTag
  const ttsOk = await speakWithDeviceTts(spokenText, preferredLocale, langTag);
  if (ttsOk) return { sourceUsed: 'tts' };

  return { sourceUsed: 'unavailable' };
}

/**
 * Reliable multi-tier pronunciation playback with strict accent & language honesty:
 * - Single-word US/primary: recorded `a` -> /api/pronounce (online) -> device TTS matching langTag
 * - Single-word UK/secondary: recorded `ak` ONLY -> /api/pronounce (online) -> device TTS matching langTag
 *   (Never plays unspecified or US `a` labeled as UK.)
 * - Multi-word examples: routed through speakExample() adapter.
 */
export async function playPronunciation(params: {
  text: string;
  preferredLocale: AccentLocale;
  langTag?: string;
  supportsLocalExampleTts?: boolean;
  pronunciations?: {
    us: WordPronunciationRecord | null;
    uk: WordPronunciationRecord | null;
  };
  quietMode: QuietMode;
}): Promise<{ sourceUsed: 'local' | 'api' | 'other_locale' | 'tts' | 'muted' | 'unavailable' }> {
  const { text, preferredLocale, langTag, supportsLocalExampleTts, pronunciations, quietMode } = params;

  if (quietMode === 'silent') {
    return { sourceUsed: 'muted' };
  }

  const resolvedTag =
    langTag ||
    (preferredLocale === 'uk'
      ? activeAudioCourse.langTagSecondary
      : activeAudioCourse.langTagPrimary);

  // Multi-word examples/phrases go through the isolated speakExample() adapter
  if (text.trim().includes(' ')) {
    const ex = await speakExample(text, quietMode, preferredLocale, {
      langTag: resolvedTag,
      supportsLocalExampleTts,
    });
    return {
      sourceUsed: ex.sourceUsed === 'local_tts_model' ? 'local' : ex.sourceUsed,
    };
  }

  // Synchronously unlock AudioContext inside tap handler (iOS Safari)
  getAudioContext();

  const primary = pronunciations?.[preferredLocale] ?? null;

  // 1. Local bundled asset for the exact requested locale
  if (primary?.local_path) {
    const ok = await playAudioElementSync(primary.local_path);
    if (ok) return { sourceUsed: 'local' };
  }

  // 2. Recorded dictionary MP3 URL (strictly `a` for US/primary, `ak` for UK/secondary) with 3s start timeout
  if (primary?.audio_url) {
    const cachedBlob = verifiedBlobCache.get(primary.audio_url);
    if (cachedBlob) {
      const ok = await playAudioElementSync(cachedBlob);
      if (ok) return { sourceUsed: 'api' };
    } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      const ok = await playAudioElementSync(primary.audio_url);
      if (ok) return { sourceUsed: 'api' };
    }
  }

  // 3. Same-origin /api/pronounce MP3 proxy (exists in server.ts; gracefully skipped if pure static or offline)
  const apiUrl = buildApiPronounceUrl(text, preferredLocale, resolvedTag);
  const cachedApiBlob = verifiedBlobCache.get(apiUrl);
  if (cachedApiBlob) {
    const ok = await playAudioElementSync(cachedApiBlob);
    if (ok) return { sourceUsed: 'api' };
  }
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const ok = await playAudioElementSync(apiUrl);
    if (ok) return { sourceUsed: 'api' };
  }

  // 4. Device TTS fallback strictly matching the requested locale & language
  const ttsText = resolvedTag.toLowerCase().startsWith('en') ? normalizeTextForTts(text) : text.trim();
  const ttsOk = await speakWithDeviceTts(ttsText, preferredLocale, resolvedTag);
  if (ttsOk) {
    return { sourceUsed: 'tts' };
  }

  return { sourceUsed: 'unavailable' };
}
