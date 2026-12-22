import React, { useState } from 'react';
import { BookOpen, Compass, Coffee, Film, MessageCircle, Sun } from 'lucide-react';

interface WordArtworkProps {
  word: string;
  cefr: string;
  tags: string[];
  imageUrl?: string | null;
  alt?: string | null;
  className?: string;
}

const PALETTES = [
  'from-sky-500/25 via-blue-600/15 to-indigo-900/25',
  'from-emerald-500/25 via-teal-600/15 to-slate-900/25',
  'from-amber-500/25 via-orange-600/15 to-slate-900/25',
  'from-violet-500/25 via-indigo-600/15 to-slate-900/25',
];

function pickIcon(tags: string[]) {
  if (tags.includes('cafe_food')) return Coffee;
  if (tags.includes('city_travel')) return Compass;
  if (tags.includes('movie_opinion')) return Film;
  if (tags.includes('coffee_chat')) return MessageCircle;
  if (tags.includes('daily_routine')) return Sun;
  return BookOpen;
}

export const WordArtwork: React.FC<WordArtworkProps> = ({
  word,
  cefr,
  tags,
  imageUrl,
  alt,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const paletteIdx = word.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % PALETTES.length;
  const Icon = pickIcon(tags);

  if (imageUrl && !imgFailed) {
    return (
      <div className={`relative overflow-hidden rounded-2xl bg-slate-200 dark:bg-slate-800 ${className}`}>
        <img
          src={imageUrl}
          alt={alt || word}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-transparent" />
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${PALETTES[paletteIdx]} border border-slate-200/70 dark:border-white/10 flex items-center justify-between px-5 py-4 ${className}`}
      aria-hidden="true"
    >
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-white/80 dark:bg-slate-900/75 flex items-center justify-center shadow-sm">
          <Icon className="w-5 h-5 text-sky-600 dark:text-sky-400" />
        </div>
        <div className="text-right">
          <p className="font-en text-sm font-semibold text-slate-900 dark:text-white tracking-tight">
            {word}
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-300">سطح {cefr}</p>
        </div>
      </div>
      <svg className="w-16 h-12 opacity-30 text-sky-700 dark:text-sky-300" viewBox="0 0 80 48" fill="none">
        <circle cx="56" cy="24" r="18" stroke="currentColor" strokeWidth="2" />
        <circle cx="32" cy="24" r="11" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
      </svg>
    </div>
  );
};
