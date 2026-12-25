import { EnglishKittenVoiceId, ItalianVoiceId, VoiceEngineId } from '../types';

export type KittenLang = 'en' | 'it';

const HF_BASE = 'https://huggingface.co/KittenML/kitten-tts-2-nano/resolve/main';

export interface KittenAssetSpec {
  id: string;
  label: string;
  url: string;
  expectedBytes: number;
  contentType: string;
  shared: boolean;
}

/**
 * Shared runtime/vocab assets downloaded ONCE and reused across all Kitten Nano languages.
 * Exact byte sizes verified live against Hugging Face and local installed packages.
 */
export const KITTEN_SHARED_ASSETS: KittenAssetSpec[] = [
  {
    id: 'vocab',
    label: 'vocab.json',
    url: `${HF_BASE}/vocab.json`,
    expectedBytes: 1_313,
    contentType: 'application/json',
    shared: true,
  },
  {
    id: 'config',
    label: 'config.json',
    url: `${HF_BASE}/config.json`,
    expectedBytes: 21_108,
    contentType: 'application/json',
    shared: true,
  },
  {
    id: 'ort-mjs',
    label: 'ort-wasm-simd-threaded.mjs',
    url: '/vendor/kitten-tts/ort-wasm-simd-threaded.mjs',
    expectedBytes: 24_738,
    contentType: 'text/javascript',
    shared: true,
  },
  {
    id: 'ort-wasm',
    label: 'ort-wasm-simd-threaded.wasm',
    url: '/vendor/kitten-tts/ort-wasm-simd-threaded.wasm',
    expectedBytes: 14_848_852,
    contentType: 'application/wasm',
    shared: true,
  },
  {
    id: 'espeak-wasm',
    label: 'espeak-ng.wasm',
    url: '/vendor/kitten-tts/espeak-ng.wasm',
    expectedBytes: 18_485_010,
    contentType: 'application/wasm',
    shared: true,
  },
];

export const KITTEN_LANG_ASSETS: Record<KittenLang, KittenAssetSpec[]> = {
  en: [
    {
      id: 'model-en',
      label: 'kitten_tts_2_nano_en_int4.onnx',
      url: `${HF_BASE}/kitten_tts_2_nano_en_int4.onnx`,
      expectedBytes: 8_832_023,
      contentType: 'application/octet-stream',
      shared: false,
    },
    {
      id: 'voices-en',
      label: 'voices_en.npz',
      url: `${HF_BASE}/voices_en.npz`,
      expectedBytes: 5_224_846,
      contentType: 'application/octet-stream',
      shared: false,
    },
  ],
  it: [
    {
      id: 'model-it',
      label: 'kitten_tts_2_nano_it_int4.onnx',
      url: `${HF_BASE}/kitten_tts_2_nano_it_int4.onnx`,
      expectedBytes: 8_832_665,
      contentType: 'application/octet-stream',
      shared: false,
    },
    {
      id: 'voices-it',
      label: 'voices_it.npz',
      url: `${HF_BASE}/voices_it.npz`,
      expectedBytes: 2_089_974,
      contentType: 'application/octet-stream',
      shared: false,
    },
  ],
};

export interface KittenVoiceOption<TId extends string = string> {
  id: TId;
  name: string;
  genderFa: string;
}

export const DEFAULT_ENGLISH_KITTEN_VOICE: EnglishKittenVoiceId = 'eleanor';
export const DEFAULT_ITALIAN_VOICE: ItalianVoiceId = 'francesca';

export const ENGLISH_KITTEN_VOICES: KittenVoiceOption<EnglishKittenVoiceId>[] = [
  { id: 'eleanor', name: 'Eleanor', genderFa: 'زنانه · راوی آرام' },
  { id: 'martha', name: 'Martha', genderFa: 'زنانه · خبری' },
  { id: 'serena', name: 'Serena', genderFa: 'زنانه · ملایم' },
  { id: 'iris', name: 'Iris', genderFa: 'زنانه · راهنما' },
  { id: 'grace', name: 'Grace', genderFa: 'زنانه · لطیف' },
  { id: 'edith', name: 'Edith', genderFa: 'زنانه · نرم' },
  { id: 'otis', name: 'Otis', genderFa: 'مردانه · بم' },
  { id: 'vincent', name: 'Vincent', genderFa: 'مردانه · آرام' },
  { id: 'max', name: 'Max', genderFa: 'مردانه · پرانرژی' },
  { id: 'danny', name: 'Danny', genderFa: 'مردانه · صمیمی' },
];

export const ITALIAN_VOICES: KittenVoiceOption<ItalianVoiceId>[] = [
  { id: 'francesca', name: 'Francesca', genderFa: 'صدای زنانه ۱' },
  { id: 'alessandro', name: 'Alessandro', genderFa: 'صدای مردانه ۱' },
  { id: 'giorgio', name: 'Giorgio', genderFa: 'صدای مردانه ۲' },
  { id: 'davide', name: 'Davide', genderFa: 'صدای مردانه ۳' },
];

export function getKittenAssetsForLang(lang: KittenLang): KittenAssetSpec[] {
  return [...KITTEN_LANG_ASSETS[lang], ...KITTEN_SHARED_ASSETS];
}

export function getTotalKittenBytes(lang: KittenLang): number {
  return getKittenAssetsForLang(lang).reduce((sum, a) => sum + a.expectedBytes, 0);
}

export function getLangOnlyKittenBytes(lang: KittenLang): number {
  return KITTEN_LANG_ASSETS[lang].reduce((sum, a) => sum + a.expectedBytes, 0);
}

export function getSharedKittenBytes(): number {
  return KITTEN_SHARED_ASSETS.reduce((sum, a) => sum + a.expectedBytes, 0);
}

export function formatMiB(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

export interface VoiceEngineDescriptor {
  id: VoiceEngineId;
  titleFa: string;
  subtitleFa: string;
  badgeFa: string;
  totalBytes: number;
  deltaBytes: number;
  requiresDownload: boolean;
  speedNoteFa: string;
}

export function getVoiceEngineOptionsForLang(
  lang: KittenLang,
  sharedAlreadyCached: boolean,
  langAlreadyCached: boolean
): VoiceEngineDescriptor[] {
  const fullBytes = getTotalKittenBytes(lang);
  const deltaBytes = langAlreadyCached
    ? 0
    : sharedAlreadyCached
    ? getLangOnlyKittenBytes(lang)
    : fullBytes;

  return [
    {
      id: 'device',
      titleFa: 'صدای خود دستگاه (فوری)',
      subtitleFa: 'بدون دانلود اضافه؛ از صدای پیش‌فرض گوشی یا مرورگر استفاده می‌کند.',
      badgeFa: '۰ MB · فوری',
      totalBytes: 0,
      deltaBytes: 0,
      requiresDownload: false,
      speedNoteFa: 'شروع لحظه‌ای',
    },
    {
      id: 'kitten-nano',
      titleFa: 'Kitten TTS 2 Nano (هوش عصبی آفلاین)',
      subtitleFa:
        lang === 'it'
          ? 'خروجی ۲۴kHz با ۴ صدای ایتالیایی و کش آفلاین دائمی در دستگاه.'
          : 'خروجی ۲۴kHz با ۱۰ صدای انگلیسی و کش آفلاین دائمی در دستگاه.',
      badgeFa: langAlreadyCached
        ? 'کش شده · آماده'
        : sharedAlreadyCached
        ? `+${formatMiB(deltaBytes)} MB`
        : `${formatMiB(fullBytes)} MB`,
      totalBytes: fullBytes,
      deltaBytes,
      requiresDownload: !langAlreadyCached,
      speedNoteFa: '۱ تا ۳ ثانیه تولید / ۲۴kHz',
    },
  ];
}
