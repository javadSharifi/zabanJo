import { AccentLocale } from '../types';

export const DEFAULT_COURSE_ID = 'en-fa';

export interface CourseProfile {
  /** Course identifier matching JSON `lang`, e.g. 'en-fa', 'de-fa', 'es-fa' */
  id: string;
  sourceLanguage: string;
  targetLanguage: string;
  codeBadge: string;
  titleFa: string;
  nativeName: string;
  textDirection: 'ltr' | 'rtl';
  ttsLocalePrimary: string;
  ttsLocaleSecondary: string;
  accentLabels: {
    primary: string;
    secondary: string;
  };
  /** Base URL path holding words-index.json and packs/*.json */
  dataDir: string;
  /** Only true when a bundled local sentence TTS (e.g. mesm-tts Heart) matches this language */
  supportsLocalExampleTts: boolean;
  /** Deterministic DB primary-key offset so every course's JSON can safely start at id: 1 */
  idOffset: number;
  /** Whether a starter bundle is expected in /public/data by default */
  bundled: boolean;
  /** Bundled compact v4 content version for automatic offline-safe upgrade */
  bundledVersion?: string;
  /** Total word count in the bundled compact v4 pack (for display before lazy load) */
  bundledWordCount?: number;
}

export const COURSE_REGISTRY: CourseProfile[] = [
  {
    id: 'en-fa',
    sourceLanguage: 'en',
    targetLanguage: 'fa',
    codeBadge: 'EN',
    titleFa: 'انگلیسی روزمره برای فارسی‌زبانان',
    nativeName: 'English',
    textDirection: 'ltr',
    ttsLocalePrimary: 'en-US',
    ttsLocaleSecondary: 'en-GB',
    accentLabels: { primary: 'آمریکایی (US)', secondary: 'بریتانیایی (UK)' },
    dataDir: '/data',
    supportsLocalExampleTts: true,
    idOffset: 0,
    bundled: true,
    bundledVersion: '2026-12-22',
    bundledWordCount: 7000,
  },
  {
    id: 'it-fa',
    sourceLanguage: 'it',
    targetLanguage: 'fa',
    codeBadge: 'IT',
    titleFa: 'ایتالیایی روزمره برای فارسی‌زبانان',
    nativeName: 'Italiano',
    textDirection: 'ltr',
    ttsLocalePrimary: 'it-IT',
    ttsLocaleSecondary: 'it-IT',
    accentLabels: { primary: 'ایتالیا (IT)', secondary: 'ایتالیا (IT)' },
    dataDir: '/data/courses/it-fa',
    supportsLocalExampleTts: false,
    idOffset: 600_000,
    bundled: true,
    bundledVersion: 'it-fa-v4-1',
    bundledWordCount: 7000,
  },
  {
    id: 'de-fa',
    sourceLanguage: 'de',
    targetLanguage: 'fa',
    codeBadge: 'DE',
    titleFa: 'آلمانی روزمره برای فارسی‌زبانان',
    nativeName: 'Deutsch',
    textDirection: 'ltr',
    ttsLocalePrimary: 'de-DE',
    ttsLocaleSecondary: 'de-AT',
    accentLabels: { primary: 'آلمان (DE)', secondary: 'اتریش (AT)' },
    dataDir: '/data/courses/de-fa',
    supportsLocalExampleTts: false,
    idOffset: 100_000,
    bundled: false,
  },
  {
    id: 'es-fa',
    sourceLanguage: 'es',
    targetLanguage: 'fa',
    codeBadge: 'ES',
    titleFa: 'اسپانیایی روزمره برای فارسی‌زبانان',
    nativeName: 'Español',
    textDirection: 'ltr',
    ttsLocalePrimary: 'es-ES',
    ttsLocaleSecondary: 'es-MX',
    accentLabels: { primary: 'اسپانیا (ES)', secondary: 'مکزیک (MX)' },
    dataDir: '/data/courses/es-fa',
    supportsLocalExampleTts: false,
    idOffset: 200_000,
    bundled: false,
  },
  {
    id: 'fr-fa',
    sourceLanguage: 'fr',
    targetLanguage: 'fa',
    codeBadge: 'FR',
    titleFa: 'فرانسوی روزمره برای فارسی‌زبانان',
    nativeName: 'Français',
    textDirection: 'ltr',
    ttsLocalePrimary: 'fr-FR',
    ttsLocaleSecondary: 'fr-CA',
    accentLabels: { primary: 'فرانسه (FR)', secondary: 'کانادا (CA)' },
    dataDir: '/data/courses/fr-fa',
    supportsLocalExampleTts: false,
    idOffset: 300_000,
    bundled: false,
  },
  {
    id: 'tr-fa',
    sourceLanguage: 'tr',
    targetLanguage: 'fa',
    codeBadge: 'TR',
    titleFa: 'ترکی استانبولی برای فارسی‌زبانان',
    nativeName: 'Türkçe',
    textDirection: 'ltr',
    ttsLocalePrimary: 'tr-TR',
    ttsLocaleSecondary: 'tr-TR',
    accentLabels: { primary: 'ترکیه (TR)', secondary: 'ترکیه (TR)' },
    dataDir: '/data/courses/tr-fa',
    supportsLocalExampleTts: false,
    idOffset: 400_000,
    bundled: false,
  },
  {
    id: 'ar-fa',
    sourceLanguage: 'ar',
    targetLanguage: 'fa',
    codeBadge: 'AR',
    titleFa: 'عربی روزمره برای فارسی‌زبانان',
    nativeName: 'العربية',
    textDirection: 'rtl',
    ttsLocalePrimary: 'ar-SA',
    ttsLocaleSecondary: 'ar-SA',
    accentLabels: { primary: 'عربی (AR)', secondary: 'عربی (AR)' },
    dataDir: '/data/courses/ar-fa',
    supportsLocalExampleTts: false,
    idOffset: 500_000,
    bundled: false,
  },
];

const REGISTRY_BY_ID = new Map(COURSE_REGISTRY.map((c) => [c.id, c]));

const RTL_LANGS = new Set(['ar', 'fa', 'he', 'ur']);

const DEFAULT_LOCALE_BY_SOURCE: Record<string, string> = {
  en: 'en-US',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  tr: 'tr-TR',
  ar: 'ar-SA',
  it: 'it-IT',
  pt: 'pt-BR',
  ja: 'ja-JP',
  ko: 'ko-KR',
  ru: 'ru-RU',
};

function computeFallbackOffset(courseId: string): number {
  let hash = 0;
  for (let i = 0; i < courseId.length; i++) {
    hash = (hash * 31 + courseId.charCodeAt(i)) >>> 0;
  }
  return 900_000 + (hash % 50) * 100_000;
}

/**
 * Returns the CourseProfile for a known course id, or builds a safe fallback
 * profile for any custom `<source>-<target>` compact v4 JSON uploaded by the user.
 */
export function getCourseProfile(courseId?: string | null): CourseProfile {
  const id = (courseId || DEFAULT_COURSE_ID).trim().toLowerCase() || DEFAULT_COURSE_ID;
  const known = REGISTRY_BY_ID.get(id);
  if (known) return known;

  const [sourceLanguage = 'en', targetLanguage = 'fa'] = id.split('-');
  const primary = DEFAULT_LOCALE_BY_SOURCE[sourceLanguage] ?? sourceLanguage;
  const code = sourceLanguage.toUpperCase().slice(0, 3);

  return {
    id,
    sourceLanguage,
    targetLanguage,
    codeBadge: code,
    titleFa: `دورهٔ ${code} برای فارسی‌زبانان`,
    nativeName: code,
    textDirection: RTL_LANGS.has(sourceLanguage) ? 'rtl' : 'ltr',
    ttsLocalePrimary: primary,
    ttsLocaleSecondary: primary,
    accentLabels: { primary: code, secondary: code },
    dataDir: `/data/courses/${id}`,
    supportsLocalExampleTts: sourceLanguage === 'en',
    idOffset: computeFallbackOffset(id),
    bundled: false,
  };
}

export function getCourseIdOffset(courseId?: string | null): number {
  return getCourseProfile(courseId).idOffset;
}

export function getCourseDataPaths(courseId?: string | null): {
  indexUrl: string;
  packUrl: (relativePath: string) => string;
} {
  const profile = getCourseProfile(courseId);
  const base = profile.dataDir.replace(/\/$/, '');
  return {
    indexUrl: `${base}/words-index.json`,
    packUrl: (relativePath: string) => `${base}/${relativePath.replace(/^\//, '')}`,
  };
}

export function resolveCourseLangTag(courseId: string | null | undefined, accent: AccentLocale): string {
  const profile = getCourseProfile(courseId);
  return accent === 'uk' ? profile.ttsLocaleSecondary : profile.ttsLocalePrimary;
}

export function filterRecordsByCourse<T extends { course_id: string }>(
  records: T[],
  courseId: string
): T[] {
  return records.filter((r) => (r.course_id || DEFAULT_COURSE_ID) === courseId);
}
