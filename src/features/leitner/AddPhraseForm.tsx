import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { toFaDigits } from '../../utils/persian';

interface AddPhraseFormProps {
  textDirection: 'ltr' | 'rtl';
  sourceLanguage: string;
  addedToday: number;
  dailyLimit: number;
  box1Warning: boolean;
  box1Count: number;
  box1SoftMax: number;
  onSubmit: (term: string, meaning: string, contextNote: string) => Promise<boolean>;
}

export const AddPhraseForm: React.FC<AddPhraseFormProps> = ({
  textDirection,
  sourceLanguage,
  addedToday,
  dailyLimit,
  box1Warning,
  box1Count,
  box1SoftMax,
  onSubmit,
}) => {
  const [term, setTerm] = useState('');
  const [meaning, setMeaning] = useState('');
  const [contextNote, setContextNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!term.trim() || !meaning.trim() || submitting) return;
    setSubmitting(true);
    try {
      const ok = await onSubmit(term, meaning, contextNote);
      if (ok) {
        setTerm('');
        setMeaning('');
        setContextNote('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const dailyReached = addedToday >= dailyLimit;

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="joy-pop joy-card rounded-[26px] p-4 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
          افزودن کلمه یا عبارت جدید به جعبهٔ ۱
        </p>
        <span className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
          سهمیهٔ امروز: {toFaDigits(addedToday)}/{toFaDigits(dailyLimit)}
        </span>
      </div>

      {box1Warning && (
        <div className="rounded-xl px-3 py-2 bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-[11px] font-bold flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            جعبهٔ ۱ کمی شلوغ شده ({toFaDigits(box1Count)}/{toFaDigits(box1SoftMax)}). برای حفظ آرامش مرور، بهتر است اول چند کارت را مرور کنی؛ ولی افزودن کارت جدید قفل نیست.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input
          type="text"
          required
          dir={textDirection}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder={
            sourceLanguage === 'it'
              ? 'مثلاً: Che bella giornata!'
              : 'مثلاً: take your time'
          }
          className="font-en rounded-xl px-3 py-2.5 text-xs font-bold outline-none border bg-white/85 border-zinc-200 focus:border-violet-500 text-zinc-900 dark:bg-white/[0.08] dark:border-white/15 dark:text-white"
        />
        <input
          type="text"
          required
          value={meaning}
          onChange={(e) => setMeaning(e.target.value)}
          placeholder="معنی فارسی..."
          className="rounded-xl px-3 py-2.5 text-xs font-bold outline-none border bg-white/85 border-zinc-200 focus:border-violet-500 text-zinc-900 dark:bg-white/[0.08] dark:border-white/15 dark:text-white"
        />
      </div>

      <input
        type="text"
        value={contextNote}
        onChange={(e) => setContextNote(e.target.value)}
        placeholder="جملهٔ مثال یا سرنخ حافظه (اختیاری — برای تثبیت بهتر)..."
        className="w-full rounded-xl px-3 py-2 text-[11px] font-semibold outline-none border bg-white/75 border-zinc-200 focus:border-violet-500 text-zinc-800 dark:bg-white/[0.06] dark:border-white/12 dark:text-zinc-100"
      />

      <button
        type="submit"
        disabled={submitting || dailyReached}
        className="w-full py-2.5 rounded-xl bg-violet-600 text-white text-xs font-extrabold active:scale-95 transition disabled:opacity-45"
      >
        {dailyReached
          ? `سهمیهٔ افزودن امروز (${toFaDigits(dailyLimit)} کارت) پر شده`
          : 'ذخیره در جعبهٔ ۱'}
      </button>
    </form>
  );
};
