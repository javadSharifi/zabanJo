import { UserWordProgress } from '../types';

export interface SubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface SubtitleToken {
  raw: string;
  clean: string;
  isWord: boolean;
}

const TIMESTAMP_RE =
  /(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function parseTimeParts(
  hoursRaw: string | undefined,
  minutesRaw: string,
  secondsRaw: string,
  msRaw: string
): number {
  const hours = hoursRaw ? parseInt(hoursRaw.replace(':', ''), 10) : 0;
  const minutes = parseInt(minutesRaw, 10);
  const seconds = parseInt(secondsRaw, 10);
  const ms = parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10);
  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
}

function cleanCueText(rawLines: string[]): string {
  return rawLines
    .join('\n')
    .replace(/\{\\[^}]*\}/g, '') // ASS/SSA positioning tags like {\an8}
    .replace(/<[^>]+>/g, '') // HTML/VTT styling tags like <i>, <font>, <c.color>
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\u200e|\u200f/g, '')
    .trim();
}

/**
 * Parses both SRT and WebVTT subtitle content entirely client-side.
 */
export function parseSubtitleText(rawInput: string): SubtitleCue[] {
  const normalized = rawInput
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);

    if (lines.length === 0) continue;

    // Skip WebVTT metadata headers & comments
    const head = lines[0].trim();
    if (
      head === 'WEBVTT' ||
      head.startsWith('WEBVTT ') ||
      head.startsWith('WEBVTT\t') ||
      head.startsWith('NOTE') ||
      head.startsWith('STYLE') ||
      head.startsWith('REGION')
    ) {
      continue;
    }

    let timeLineIdx = -1;
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      if (TIMESTAMP_RE.test(lines[i])) {
        timeLineIdx = i;
        break;
      }
    }
    if (timeLineIdx === -1) continue;

    const match = lines[timeLineIdx].match(TIMESTAMP_RE);
    if (!match) continue;

    const startSec = parseTimeParts(match[1], match[2], match[3], match[4]);
    const endSec = parseTimeParts(match[5], match[6], match[7], match[8]);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
      continue;
    }

    const text = cleanCueText(lines.slice(timeLineIdx + 1));
    if (!text) continue;

    cues.push({
      id: `cue_${cues.length}_${Math.round(startSec * 1000)}`,
      startSec,
      endSec,
      text,
    });
  }

  cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  return cues;
}

/**
 * Binary-search lookup for the currently active subtitle cue.
 */
export function findActiveCueIndex(cues: SubtitleCue[], timeSec: number): number {
  if (cues.length === 0) return -1;
  let lo = 0;
  let hi = cues.length - 1;
  let candidate = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startSec <= timeSec) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidate === -1) return -1;
  const cue = cues[candidate];
  if (timeSec <= cue.endSec) return candidate;

  // Handle slightly overlapping cues where an earlier cue ends later
  for (let i = candidate - 1; i >= Math.max(0, candidate - 4); i--) {
    if (timeSec >= cues[i].startSec && timeSec <= cues[i].endSec) {
      return i;
    }
  }
  return -1;
}

export function formatVideoTime(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return '00:00';
  const sec = Math.floor(totalSec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function normalizeSubtitleWord(rawToken: string): string {
  return rawToken
    .replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '')
    .replace(/’/g, "'")
    .toLowerCase();
}

/**
 * Splits subtitle text into whitespace/newline separators and clickable Unicode word tokens.
 */
export function tokenizeSubtitleLine(text: string): SubtitleToken[] {
  const parts = text.split(/(\s+)/);
  const tokens: SubtitleToken[] = [];
  for (const raw of parts) {
    if (!raw) continue;
    if (/^\s+$/.test(raw)) {
      tokens.push({ raw, clean: '', isWord: false });
      continue;
    }
    const clean = normalizeSubtitleWord(raw);
    tokens.push({
      raw,
      clean,
      isWord: clean.length >= 2 && /[\p{L}]/u.test(clean),
    });
  }
  return tokens;
}

/**
 * Returns true if the user already knows / has practiced the word.
 * Unknown or unpracticed words return false so the subtitle highlights them in purple.
 */
export function isWordKnownInSubtitle(
  wordId: number | null,
  progressMap: Map<number, UserWordProgress>
): boolean {
  if (wordId === null) return false;
  const p = progressMap.get(wordId);
  if (!p) return false;
  return p.status === 'mastered_skip' || p.status === 'review' || p.reps >= 1;
}

/**
 * Reads a subtitle file safely, falling back from UTF-8 to Windows-1256 if Persian mojibake is detected.
 */
export async function readSubtitleFileText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  const replacementCount = (utf8.match(/\uFFFD/g) || []).length;
  if (replacementCount > 2) {
    try {
      return new TextDecoder('windows-1256').decode(buf);
    } catch {
      return utf8;
    }
  }
  return utf8;
}
