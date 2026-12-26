import { LeitnerBox } from '../../domain/leitner';

export const BOX_TONES: Record<LeitnerBox, { bg: string; active: string; badge: string }> = {
  1: {
    bg: 'bg-rose-500/8 border-rose-500/25',
    active: 'bg-rose-600 text-white border-rose-600 shadow-md',
    badge: 'bg-rose-500/15 text-rose-700 dark:bg-rose-500/25 dark:text-rose-200',
  },
  2: {
    bg: 'bg-amber-500/8 border-amber-500/25',
    active: 'bg-amber-500 text-white border-amber-500 shadow-md',
    badge: 'bg-amber-500/15 text-amber-700 dark:bg-amber-500/25 dark:text-amber-200',
  },
  3: {
    bg: 'bg-sky-500/8 border-sky-500/25',
    active: 'bg-sky-600 text-white border-sky-600 shadow-md',
    badge: 'bg-sky-500/15 text-sky-700 dark:bg-sky-500/25 dark:text-sky-200',
  },
  4: {
    bg: 'bg-violet-500/8 border-violet-500/25',
    active: 'bg-violet-600 text-white border-violet-600 shadow-md',
    badge: 'bg-violet-500/15 text-violet-700 dark:bg-violet-500/25 dark:text-violet-200',
  },
  5: {
    bg: 'bg-emerald-500/8 border-emerald-500/25',
    active: 'bg-emerald-600 text-white border-emerald-600 shadow-md',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-200',
  },
};
