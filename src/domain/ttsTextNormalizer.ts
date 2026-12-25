/**
 * Pure English text normalizer strictly for TTS synthesis while keeping display text untouched.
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
