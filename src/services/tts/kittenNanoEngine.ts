/**
 * Unified lazy-loaded Kitten TTS 2 Nano (int4 ONNX) browser engine for English & Italian.
 *
 * - Zero initial load overhead: never fetched unless the user selects Kitten Nano or taps download.
 * - Shares ONNX Runtime WASM, espeak-ng WASM, vocab.json, and config.json across languages in
 *   Cache Storage (`joy-kitten-it-v1`) so adding a second language only downloads its model + voices.
 * - Emits 24 kHz mono 16-bit WAV Blob URLs played via `<audio>` (safe from iPhone silent switch).
 * - Keeps espeak-ng (GPL-3.0-or-later) isolated behind `phonemizerAdapter.ts`.
 */

import { normalizeItalianForTts } from '../../domain/italianTextNormalizer';
import { NpyFloat32Array, parseNpzFloat32Map } from '../../domain/npzReader';
import { normalizeTextForTts } from '../../domain/ttsTextNormalizer';
import {
  DEFAULT_ENGLISH_KITTEN_VOICE,
  DEFAULT_ITALIAN_VOICE,
  ENGLISH_KITTEN_VOICES,
  ITALIAN_VOICES,
  KittenAssetSpec,
  KittenLang,
  getKittenAssetsForLang,
  getTotalKittenBytes,
} from '../../domain/voiceEngines';
import { KITTEN_SAMPLE_RATE, createWavBlobUrl } from '../../domain/wavEncoder';
import { EnglishKittenVoiceId, ItalianVoiceId } from '../../types';
import { getPhonemizerAdapter } from './phonemizerAdapter';

export const KITTEN_CACHE_NAME = 'joy-kitten-it-v1';
export {
  DEFAULT_ENGLISH_KITTEN_VOICE,
  DEFAULT_ITALIAN_VOICE,
  ENGLISH_KITTEN_VOICES,
  ITALIAN_VOICES,
};
export type { KittenAssetSpec, KittenLang };

export type KittenDownloadStatus = 'idle' | 'downloading' | 'initializing' | 'ready' | 'error';

export interface KittenDownloadState {
  status: KittenDownloadStatus;
  activeLang: KittenLang | null;
  readyLangs: KittenLang[];
  stageLabelFa: string;
  currentFile: string | null;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  fromCache: boolean;
  initTimeMs: number | null;
  errorMessage: string | null;
  fileBreakdown: Array<{ id: string; label: string; bytes: number; cached: boolean }>;
  phonemizerLicense: string;
}

const DEFAULT_IT_TOTAL = getTotalKittenBytes('it');

let state: KittenDownloadState = {
  status: 'idle',
  activeLang: null,
  readyLangs: [],
  stageLabelFa: 'هنوز دانلود نشده',
  currentFile: null,
  loadedBytes: 0,
  totalBytes: DEFAULT_IT_TOTAL,
  percent: 0,
  fromCache: false,
  initTimeMs: null,
  errorMessage: null,
  fileBreakdown: [],
  phonemizerLicense: getPhonemizerAdapter().license,
};

type StateListener = (next: KittenDownloadState) => void;
const listeners = new Set<StateListener>();

function emit(patch: Partial<KittenDownloadState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getKittenDownloadState(): KittenDownloadState {
  return state;
}

export function subscribeKittenDownloadState(listener: StateListener): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

// Shared lazy runtime handles
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ortModule: any | null = null;
let vocabMap: Map<string, number> | null = null;
let ortWasmBlobUrl: string | null = null;
let ortMjsBlobUrl: string | null = null;
let phonemizerPrepared = false;

// Per-language ONNX sessions and voice maps
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sessions = new Map<KittenLang, any>();
const voicesMaps = new Map<KittenLang, Map<string, NpyFloat32Array>>();
const initPromises = new Map<KittenLang, Promise<boolean>>();

export function isKittenLangReady(lang: KittenLang): boolean {
  return sessions.has(lang) && voicesMaps.has(lang) && vocabMap !== null;
}

async function openModelCache(): Promise<Cache | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    return await window.caches.open(KITTEN_CACHE_NAME);
  } catch {
    return null;
  }
}

async function fetchAssetWithCache(
  spec: KittenAssetSpec,
  cache: Cache | null,
  onDelta: (bytes: number) => void
): Promise<{ buffer: ArrayBuffer; cached: boolean }> {
  if (cache) {
    try {
      const hit = await cache.match(spec.url);
      if (hit && hit.ok) {
        const buffer = await hit.arrayBuffer();
        if (buffer.byteLength > 0) {
          onDelta(buffer.byteLength);
          return { buffer, cached: true };
        }
      }
    } catch {
      // fallback to network
    }
  }

  const res = await fetch(spec.url, { mode: 'cors' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${spec.label}`);
  }

  let buffer: ArrayBuffer;
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        received += value.byteLength;
        onDelta(value.byteLength);
      }
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    buffer = merged.buffer;
  } else {
    buffer = await res.arrayBuffer();
    onDelta(buffer.byteLength);
  }

  if (buffer.byteLength === 0) {
    throw new Error(`Empty response for ${spec.label}`);
  }

  if (cache) {
    try {
      await cache.put(
        spec.url,
        new Response(buffer.slice(0), {
          status: 200,
          headers: {
            'Content-Type': spec.contentType,
            'Content-Length': String(buffer.byteLength),
          },
        })
      );
    } catch (cacheErr) {
      console.warn('[kitten-nano] Could not cache', spec.label, cacheErr);
    }
  }

  return { buffer, cached: false };
}

/**
 * Checks local Cache Storage ONLY (0 network requests) for shared & language-specific files.
 */
export async function checkKittenCacheStatus(lang: KittenLang): Promise<{
  allCached: boolean;
  sharedCached: boolean;
  langCached: boolean;
  cachedBytes: number;
}> {
  const cache = await openModelCache();
  if (!cache) {
    return { allCached: false, sharedCached: false, langCached: false, cachedBytes: 0 };
  }
  const assets = getKittenAssetsForLang(lang);
  let sharedCached = true;
  let langCached = true;
  let cachedBytes = 0;
  for (const spec of assets) {
    const hit = await cache.match(spec.url);
    if (!hit) {
      if (spec.shared) sharedCached = false;
      else langCached = false;
    } else {
      const cl = Number(hit.headers.get('content-length') || 0);
      cachedBytes += cl > 0 ? cl : spec.expectedBytes;
    }
  }
  return {
    allCached: sharedCached && langCached,
    sharedCached,
    langCached,
    cachedBytes,
  };
}

/**
 * Lazily downloads & initializes Kitten TTS 2 Nano (int4 ONNX) for the requested language (`'en'` | `'it'`).
 * Concurrent calls for the same language share a single-flight promise.
 */
export async function ensureKittenLangReady(lang: KittenLang): Promise<boolean> {
  if (isKittenLangReady(lang)) return true;
  const existing = initPromises.get(lang);
  if (existing) return existing;

  const job = (async (): Promise<boolean> => {
    const startedAt = performance.now();
    const assets = getKittenAssetsForLang(lang);
    const totalExpected = assets.reduce((s, a) => s + a.expectedBytes, 0);
    const breakdown: Array<{ id: string; label: string; bytes: number; cached: boolean }> = [];
    let loadedBytes = 0;

    emit({
      status: 'downloading',
      activeLang: lang,
      stageLabelFa:
        lang === 'it'
          ? 'در حال دریافت موتور و صدای ایتالیایی...'
          : 'در حال دریافت موتور و صدای انگلیسی...',
      currentFile: null,
      loadedBytes: 0,
      totalBytes: totalExpected,
      percent: 1,
      errorMessage: null,
      fileBreakdown: [],
    });

    try {
      const cache = await openModelCache();
      const buffers = new Map<string, ArrayBuffer>();
      let allFromCache = true;

      for (const spec of assets) {
        emit({
          currentFile: spec.label,
          stageLabelFa: `دریافت ${spec.label}...`,
        });
        const { buffer, cached } = await fetchAssetWithCache(spec, cache, (delta) => {
          loadedBytes += delta;
          const pct = Math.min(94, Math.max(1, Math.round((loadedBytes / totalExpected) * 94)));
          emit({ loadedBytes, percent: pct });
        });
        if (!cached) allFromCache = false;
        buffers.set(spec.id, buffer);
        breakdown.push({ id: spec.id, label: spec.label, bytes: buffer.byteLength, cached });
      }

      emit({
        status: 'initializing',
        currentFile: null,
        stageLabelFa: 'در حال راه‌اندازی موتور عصبی آفلاین...',
        percent: 96,
        fromCache: allFromCache,
        fileBreakdown: breakdown,
      });

      // Parse shared vocab.json once
      if (!vocabMap) {
        const vocabText = new TextDecoder('utf-8').decode(buffers.get('vocab')!);
        const vocabObj = JSON.parse(vocabText) as Record<string, number>;
        const nextVocab = new Map<string, number>();
        for (const [k, v] of Object.entries(vocabObj)) {
          nextVocab.set(k, v);
        }
        vocabMap = nextVocab;
      }

      // Parse language voice pack
      const voicesKey = lang === 'it' ? 'voices-it' : 'voices-en';
      const defaultVoice = lang === 'it' ? DEFAULT_ITALIAN_VOICE : DEFAULT_ENGLISH_KITTEN_VOICE;
      const nextVoices = await parseNpzFloat32Map(buffers.get(voicesKey)!);
      if (!nextVoices.has(defaultVoice)) {
        throw new Error(`voices_${lang}.npz missing default voice "${defaultVoice}"`);
      }

      // Prepare shared isolated phonemizer adapter (espeak-ng WASM)
      if (!phonemizerPrepared) {
        const espeakWasmBuf = buffers.get('espeak-wasm')!;
        await getPhonemizerAdapter().prepare(async () => espeakWasmBuf.slice(0));
        phonemizerPrepared = true;
      }

      // Dynamically load shared ONNX Runtime Web (WASM-only entry for smallest JS chunk)
      if (!ortModule) {
        const ort = await import('onnxruntime-web/wasm');
        ort.env.wasm.numThreads = 1; // Works cleanly without COOP/COEP headers (Safari/iOS/iframe safe)
        ort.env.wasm.simd = true;

        const mjsBuf = buffers.get('ort-mjs')!;
        const wasmBuf = buffers.get('ort-wasm')!;
        if (!ortMjsBlobUrl) {
          ortMjsBlobUrl = URL.createObjectURL(
            new Blob([mjsBuf.slice(0)], { type: 'text/javascript' })
          );
        }
        if (!ortWasmBlobUrl) {
          ortWasmBlobUrl = URL.createObjectURL(
            new Blob([wasmBuf.slice(0)], { type: 'application/wasm' })
          );
        }
        ort.env.wasm.wasmPaths = {
          mjs: ortMjsBlobUrl,
          wasm: ortWasmBlobUrl,
        };
        ortModule = ort;
      }

      const modelKey = lang === 'it' ? 'model-it' : 'model-en';
      const modelBuf = buffers.get(modelKey)!;
      const createdSession = await ortModule.InferenceSession.create(new Uint8Array(modelBuf), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });

      sessions.set(lang, createdSession);
      voicesMaps.set(lang, nextVoices);

      const initTimeMs = Math.round(performance.now() - startedAt);
      const exactTotal = breakdown.reduce((s, f) => s + f.bytes, 0);
      const readyLangs = Array.from(sessions.keys());

      emit({
        status: 'ready',
        activeLang: lang,
        readyLangs,
        currentFile: null,
        stageLabelFa: allFromCache
          ? 'آمادهٔ پخش آفلاین از کش محلی'
          : 'دانلود و کش آفلاین کامل شد',
        loadedBytes: exactTotal,
        totalBytes: exactTotal,
        percent: 100,
        fromCache: allFromCache,
        initTimeMs,
        errorMessage: null,
        fileBreakdown: breakdown,
      });

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[kitten-nano:${lang}] Failed to load/initialize:`, err);
      emit({
        status: 'error',
        activeLang: lang,
        currentFile: null,
        stageLabelFa: 'مدل آفلاین در دسترس نیست؛ پخش با صدای دستگاه ادامه می‌یابد.',
        errorMessage: msg,
        fileBreakdown: breakdown,
      });
      return false;
    } finally {
      initPromises.delete(lang);
    }
  })();

  initPromises.set(lang, job);
  return job;
}

function tokenizeIpa(ipa: string, vocab: Map<string, number>, maxTokens = 508): number[] {
  const ids: number[] = [];
  for (const ch of ipa) {
    const id = vocab.get(ch);
    if (id !== undefined) {
      ids.push(id);
      if (ids.length >= maxTokens) break;
    }
  }
  return ids;
}

/**
 * Synthesizes an English or Italian sentence into a 24 kHz WAV Blob URL.
 * Returns null if not ready or on any error so callers fall back silently to device TTS.
 */
export async function synthesizeKittenWav(
  text: string,
  lang: KittenLang,
  voiceId?: EnglishKittenVoiceId | ItalianVoiceId,
  speed = 1.0
): Promise<{
  wavUrl: string;
  durationSec: number;
  synthTimeMs: number;
  ipa: string;
  tokenCount: number;
} | null> {
  const langSession = sessions.get(lang);
  const langVoices = voicesMaps.get(lang);
  if (!langSession || !langVoices || !ortModule || !vocabMap) {
    return null;
  }

  try {
    const t0 = performance.now();
    const normalized =
      lang === 'it' ? normalizeItalianForTts(text) : normalizeTextForTts(text);
    if (!normalized) return null;

    const espeakLang = lang === 'it' ? 'it' : 'en-us';
    const ipa = await getPhonemizerAdapter().textToIpa(normalized, espeakLang);
    const tokenIds = tokenizeIpa(ipa, vocabMap, 508);
    if (tokenIds.length === 0) {
      console.warn(`[kitten-nano:${lang}] Empty token sequence for IPA:`, ipa);
      return null;
    }

    const padded = new BigInt64Array(tokenIds.length + 2);
    padded[0] = 0n;
    for (let i = 0; i < tokenIds.length; i++) {
      padded[i + 1] = BigInt(tokenIds[i]);
    }
    padded[padded.length - 1] = 0n;

    const fallbackVoice = lang === 'it' ? DEFAULT_ITALIAN_VOICE : DEFAULT_ENGLISH_KITTEN_VOICE;
    const requestedKey = (voiceId || fallbackVoice).toLowerCase();
    const resolvedKey = langVoices.has(requestedKey) ? requestedKey : fallbackVoice;
    const voiceEntry = langVoices.get(resolvedKey)!;
    const rows = voiceEntry.shape[0] || 510;
    const cols = voiceEntry.shape[1] || 256;
    const styleIdx = Math.min(Math.max(1, tokenIds.length), rows - 1);
    const styleSlice = voiceEntry.data.slice(styleIdx * cols, (styleIdx + 1) * cols);

    const inputIdsTensor = new ortModule.Tensor('int64', padded, [1, padded.length]);
    const styleTensor = new ortModule.Tensor('float32', styleSlice, [1, cols]);
    const speedTensor = new ortModule.Tensor('float32', new Float32Array([speed]), [1]);

    const outputs = await langSession.run({
      input_ids: inputIdsTensor,
      style: styleTensor,
      speed: speedTensor,
    });

    const rawWave = outputs.waveform?.data as Float32Array | undefined;
    if (!rawWave || rawWave.length === 0) {
      console.warn(`[kitten-nano:${lang}] Empty waveform output`);
      return null;
    }

    const wavUrl = createWavBlobUrl(rawWave, KITTEN_SAMPLE_RATE);
    const durationSec = rawWave.length / KITTEN_SAMPLE_RATE;
    const synthTimeMs = Math.round(performance.now() - t0);

    return {
      wavUrl,
      durationSec,
      synthTimeMs,
      ipa,
      tokenCount: tokenIds.length,
    };
  } catch (err) {
    console.error(`[kitten-nano:${lang}] Synthesis failed:`, err);
    return null;
  }
}

export async function clearKittenCache(): Promise<void> {
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete(KITTEN_CACHE_NAME);
    } catch {
      // ignore
    }
  }
  sessions.clear();
  voicesMaps.clear();
  vocabMap = null;
  phonemizerPrepared = false;
  emit({
    status: 'idle',
    activeLang: null,
    readyLangs: [],
    currentFile: null,
    stageLabelFa: 'کش مدل آفلاین پاک شد',
    loadedBytes: 0,
    percent: 0,
    fromCache: false,
    initTimeMs: null,
    errorMessage: null,
    fileBreakdown: [],
  });
}
