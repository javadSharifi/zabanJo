/**
 * Backward-compatible Italian facade over the unified bilingual `kittenNanoEngine`.
 */
import {
  DEFAULT_ITALIAN_VOICE,
  ITALIAN_VOICES,
  KITTEN_CACHE_NAME,
  KittenDownloadState,
  KittenDownloadStatus,
  checkKittenCacheStatus,
  clearKittenCache,
  ensureKittenLangReady,
  getKittenDownloadState,
  isKittenLangReady,
  subscribeKittenDownloadState,
  synthesizeKittenWav,
} from './kittenNanoEngine';
import { ItalianVoiceId } from '../../types';

export const KITTEN_IT_CACHE_NAME = KITTEN_CACHE_NAME;
export {
  DEFAULT_ITALIAN_VOICE,
  ITALIAN_VOICES,
  getKittenDownloadState,
  subscribeKittenDownloadState,
};
export type { KittenDownloadState, KittenDownloadStatus };

export function isKittenItalianReady(): boolean {
  return isKittenLangReady('it');
}

export async function checkKittenItalianCacheStatus(): Promise<{
  allCached: boolean;
  cachedBytes: number;
}> {
  const res = await checkKittenCacheStatus('it');
  return { allCached: res.allCached, cachedBytes: res.cachedBytes };
}

export function ensureKittenItalianReady(): Promise<boolean> {
  return ensureKittenLangReady('it');
}

export function synthesizeItalianWav(
  text: string,
  voiceId: ItalianVoiceId = DEFAULT_ITALIAN_VOICE,
  speed = 1.0
) {
  return synthesizeKittenWav(text, 'it', voiceId, speed);
}

export function clearKittenItalianCache(): Promise<void> {
  return clearKittenCache();
}
