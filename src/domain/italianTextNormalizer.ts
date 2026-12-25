/**
 * Pure Italian text normalizer strictly for TTS input.
 * Display and stored sentence text remain completely untouched.
 */

const IT_UNITS = [
  'zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove',
  'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici',
  'diciassette', 'diciotto', 'diciannove',
];

const IT_TENS = [
  '', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta',
];

export function numberToItalianWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return String(n);
  if (n < 20) return IT_UNITS[n];
  if (n < 100) {
    const tensIdx = Math.floor(n / 10);
    const unit = n % 10;
    const tensWord = IT_TENS[tensIdx];
    if (unit === 0) return tensWord;
    // Elision before uno and otto in Italian (e.g. ventuno, trentotto)
    const stem = unit === 1 || unit === 8 ? tensWord.slice(0, -1) : tensWord;
    const unitWord = unit === 3 ? 'tré' : IT_UNITS[unit];
    return `${stem}${unitWord}`;
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rest = n % 100;
    const prefix = hundreds === 1 ? 'cento' : `${IT_UNITS[hundreds]}cento`;
    if (rest === 0) return prefix;
    return `${prefix}${numberToItalianWords(rest)}`;
  }
  return String(n);
}

/**
 * Normalizes Italian abbreviations, clock times, and small numbers for clearer TTS pronunciation.
 * Preserves Italian diacritics/accents (e.g. è, àncora vs ancora) so stress rules stay intact.
 */
export function normalizeItalianForTts(text: string): string {
  return (
    text
      // Titles & abbreviations (longest first so Sig.ra doesn't match Sig.)
      .replace(/\bSig\.ra\b\.?/gi, 'Signora')
      .replace(/\bSig\.na\b\.?/gi, 'Signorina')
      .replace(/\bSig\./gi, 'Signor')
      .replace(/\bDott\.ssa\b\.?/gi, 'Dottoressa')
      .replace(/\bDott\./gi, 'Dottore')
      .replace(/\bProf\.ssa\b\.?/gi, 'Professoressa')
      .replace(/\bProf\./gi, 'Professore')
      .replace(/\bAvv\./gi, 'Avvocato')
      .replace(/\becc\./gi, 'eccetera')
      .replace(/\b(?:n|N)\.\s*(?=\d|[a-zà-ù])/g, 'numero ')
      // Clock times: 10:30 -> dieci e trenta, 08:00 -> otto, 10:15 -> dieci e quindici
      .replace(/\b(\d{1,2}):(\d{2})\b/g, (_m, rawH: string, rawM: string) => {
        const h = Number(rawH);
        const mm = Number(rawM);
        if (h < 0 || h > 23 || mm < 0 || mm > 59) return `${rawH}:${rawM}`;
        const hWord = numberToItalianWords(h);
        if (mm === 0) return hWord;
        return `${hWord} e ${numberToItalianWords(mm)}`;
      })
      // Standalone small integers (0..999)
      .replace(/\b(\d{1,3})\b/g, (_m, rawN: string) => {
        const n = Number(rawN);
        return numberToItalianWords(n);
      })
      .replace(/\s+/g, ' ')
      .trim()
  );
}
