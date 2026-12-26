import React from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  Bookmark,
  Check,
  RotateCcw,
  Trash2,
  Volume2,
} from 'lucide-react';
import { GRADUATION_STABILITY_DAYS, LeitnerCardItem, LeitnerSummary } from '../../domain/leitner';
import { SavedPhrase } from '../../types';
import { toFaDigits } from '../../utils/persian';
import { BOX_TONES } from './boxTones';

interface LeitnerCardListProps {
  listView: 'cards' | 'learned' | 'archived';
  onChangeListView: (view: 'cards' | 'learned' | 'archived') => void;
  summary: LeitnerSummary;
  filteredCards: LeitnerCardItem[];
  learnedCards: LeitnerCardItem[];
  archivedPhrases: SavedPhrase[];
  textDirection: 'ltr' | 'rtl';
  onOpenWord: (wordId: number) => void;
  onPlayTerm: (text: string) => void;
  onArchivePhrase: (phrase: SavedPhrase) => void;
  onRestorePhrase: (phrase: SavedPhrase) => void;
  onDeletePhrase: (phrase: SavedPhrase) => void;
  onReturnLearnedToBox1: (card: LeitnerCardItem) => void;
}

export const LeitnerCardList: React.FC<LeitnerCardListProps> = ({
  listView,
  onChangeListView,
  summary,
  filteredCards,
  learnedCards,
  archivedPhrases,
  textDirection,
  onOpenWord,
  onPlayTerm,
  onArchivePhrase,
  onRestorePhrase,
  onDeletePhrase,
  onReturnLearnedToBox1,
}) => {
  return (
    <div className="space-y-3">
      {/* Source Filter Switcher (Active Boxes + Learned + Archive) */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => onChangeListView('cards')}
          className={`px-3.5 py-2 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition active:scale-95 ${
            listView === 'cards'
              ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
              : 'joy-glass text-zinc-600 dark:text-zinc-300'
          }`}
        >
          همهٔ کارت‌ها ({toFaDigits(Math.max(0, summary.totalCards - learnedCards.length))})
        </button>

        <button
          type="button"
          onClick={() => onChangeListView(listView === 'learned' ? 'cards' : 'learned')}
          className={`px-3.5 py-2 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition active:scale-95 inline-flex items-center gap-1 ${
            listView === 'learned'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'joy-glass text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>تثبیت‌شده ({toFaDigits(learnedCards.length)})</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeListView(listView === 'archived' ? 'cards' : 'archived')}
          className={`px-3.5 py-2 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition active:scale-95 inline-flex items-center gap-1 ${
            listView === 'archived'
              ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
              : 'joy-glass text-zinc-600 dark:text-zinc-300'
          }`}
        >
          <Archive className="w-3.5 h-3.5" />
          <span>آرشیو ({toFaDigits(summary.archivedPhrasesCount)})</span>
        </button>
      </div>

      {/* Cards / Learned / Archived Phrases List */}
      {listView === 'learned' ? (
        <div className="space-y-2">
          {learnedCards.length === 0 ? (
            <div className="joy-card rounded-[24px] p-7 text-center space-y-2">
              <Award className="w-7 h-7 mx-auto text-emerald-500 opacity-85" />
              <p className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
                هنوز کارتی به تثبیت بلندمدت نرسیده است
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                وقتی پایداری حافظهٔ یک کارت به حداقل {toFaDigits(GRADUATION_STABILITY_DAYS)} روز برسد، اینجا نمایش داده می‌شود.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {learnedCards.map((card) => (
                <div
                  key={card.key}
                  onClick={() => {
                    if (card.word) onOpenWord(card.word.id);
                  }}
                  className={`joy-card rounded-[22px] p-3.5 flex items-center justify-between gap-2.5 border border-emerald-500/20 ${
                    card.word ? 'cursor-pointer active:scale-[0.98]' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        dir={textDirection}
                        className="font-en text-sm font-black truncate"
                      >
                        {card.term}
                      </span>
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-200 inline-flex items-center gap-0.5">
                        <Check className="w-3 h-3" />
                        تثبیت بلندمدت
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {card.translationFa}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayTerm(card.term);
                      }}
                      aria-label={`پخش ${card.term}`}
                      className="w-9 h-9 rounded-full bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/22 dark:text-emerald-200 flex items-center justify-center active:scale-90 transition"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onReturnLearnedToBox1(card);
                      }}
                      title="برگرداندن به جعبهٔ ۱"
                      aria-label={`برگرداندن ${card.term} به جعبهٔ ۱`}
                      className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300 flex items-center justify-center active:scale-90 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : listView === 'archived' ? (
        <div className="space-y-2">
          {archivedPhrases.length === 0 ? (
            <div className="joy-card rounded-[24px] p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              هنوز عبارتی آرشیو نشده است.
            </div>
          ) : (
            archivedPhrases.map((p) => (
              <div
                key={p.id}
                className="joy-card rounded-[22px] p-3.5 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p dir={textDirection} className="font-en text-sm font-black truncate">
                    {p.phrase_en}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {p.translation_fa}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRestorePhrase(p)}
                    className="px-3 py-1.5 rounded-xl bg-violet-500/12 text-violet-700 dark:bg-violet-500/22 dark:text-violet-200 text-[11px] font-bold active:scale-95 transition"
                  >
                    بازگردانی
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePhrase(p)}
                    aria-label={`حذف ${p.phrase_en}`}
                    className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300 flex items-center justify-center active:scale-95 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="joy-card rounded-[26px] p-8 text-center space-y-2">
          <Bookmark className="w-7 h-7 mx-auto text-violet-400 opacity-80" />
          <p className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
            این فیلتر فعلاً خالی است
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            با دکمهٔ «افزودن» بالا یا آیکون نشان‌گذاری روی هر واژه، کارتت را به جعبهٔ ۱ اضافه کن.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredCards.slice(0, 60).map((card) => (
            <div
              key={card.key}
              onClick={() => {
                if (card.word) onOpenWord(card.word.id);
              }}
              className={`joy-card rounded-[22px] p-3.5 flex items-center justify-between gap-2.5 transition ${
                card.word ? 'cursor-pointer active:scale-[0.98]' : ''
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    dir={textDirection}
                    className="font-en text-sm font-black truncate"
                  >
                    {card.term}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${BOX_TONES[card.box].badge}`}
                  >
                    جعبه {toFaDigits(card.box)}
                  </span>
                  {card.isDue && (
                    <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-rose-500 text-white">
                      مرور امروز
                    </span>
                  )}
                  {card.isMasteredCheck && (
                    <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-200">
                      چک دوره‌ای
                    </span>
                  )}
                  {card.isLeech && (
                    <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200 inline-flex items-center gap-0.5">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {toFaDigits(card.lapses)}× فراموشی
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {card.translationFa}
                </p>
                {card.contextNote && (
                  <p className="text-[10px] text-zinc-400 dark:text-zinc-500 truncate">
                    سرنخ: {card.contextNote}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayTerm(card.term);
                  }}
                  aria-label={`پخش ${card.term}`}
                  className="w-9 h-9 rounded-full bg-violet-500/12 text-violet-600 dark:bg-violet-500/22 dark:text-fuchsia-300 flex items-center justify-center active:scale-90 transition"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
                {card.kind === 'phrase' && card.phrase && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onArchivePhrase(card.phrase!);
                    }}
                    aria-label={`آرشیو ${card.term}`}
                    title="توقف موقت / آرشیو"
                    className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-500 dark:bg-white/10 dark:text-zinc-300 flex items-center justify-center active:scale-90 transition"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
