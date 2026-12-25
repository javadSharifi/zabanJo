import React, { useState } from 'react';
import { Clapperboard, ExternalLink, Maximize2, X } from 'lucide-react';

interface YarnVideoButtonProps {
  word: string;
  compact?: boolean;
  className?: string;
}

export function buildYarnSearchUrl(word: string): string {
  return `https://getyarn.io/yarn-find?text=${encodeURIComponent(word.trim())}`;
}

export const YarnVideoButton: React.FC<YarnVideoButtonProps> = ({
  word,
  compact = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const cleanWord = word.trim();
  if (!cleanWord) return null;

  const url = buildYarnSearchUrl(cleanWord);

  const openPopup = () => {
    const w = Math.min(960, window.screen.availWidth - 40);
    const h = Math.min(720, window.screen.availHeight - 60);
    const left = Math.max(0, Math.round((window.screen.availWidth - w) / 2));
    const top = Math.max(0, Math.round((window.screen.availHeight - h) / 2));
    window.open(
      url,
      'joy_yarn_video',
      `width=${w},height=${h},left=${left},top=${top},noopener,noreferrer,resizable=yes,scrollbars=yes`
    );
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={`inline-flex items-center justify-center gap-1.5 font-extrabold transition active:scale-95 ${
          compact
            ? 'px-2.5 py-1.5 rounded-xl text-[11px] bg-sky-500/12 text-sky-700 hover:bg-sky-500/18 dark:bg-sky-500/20 dark:text-sky-200 dark:border dark:border-sky-400/25'
            : 'w-full py-2.5 px-3 rounded-2xl text-xs bg-sky-500/12 text-sky-700 hover:bg-sky-500/18 dark:bg-sky-500/20 dark:text-sky-200 dark:border dark:border-sky-400/25'
        } ${className}`}
        title={`دیدن ویدیوی واقعی «${cleanWord}» در فیلم‌ها`}
      >
        <Clapperboard className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'ویدیو' : 'دیدن ویدیو در فیلم‌ها (GetYarn)'}</span>
      </button>

      {open && (
        <div
          onClick={() => setOpen(false)}
          className="joy-backdrop-in fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`ویدیوهای واقعی برای ${cleanWord}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="joy-pop w-full max-w-[390px] rounded-[28px] p-5 space-y-4 bg-white text-zinc-900 shadow-2xl dark:bg-[#171923] dark:text-zinc-100 dark:border dark:border-white/15"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/15 text-sky-600 dark:bg-sky-500/25 dark:text-sky-300 flex items-center justify-center shrink-0">
                  <Clapperboard className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-black">
                    ویدیوی «<span dir="ltr" className="font-en">{cleanWord}</span>» در فیلم‌ها
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    جستجو در سایت GetYarn
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="بستن"
                className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-200 flex items-center justify-center active:scale-90 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl p-3.5 text-xs leading-relaxed bg-zinc-50 border border-zinc-200/70 text-zinc-600 dark:bg-white/[0.05] dark:border-white/10 dark:text-zinc-300 space-y-1.5">
              <p>
                سایت <span dir="ltr" className="font-en font-bold">getyarn.io</span> به دلیل محدودیت امنیتی (<span dir="ltr" className="font-en">X-Frame-Options</span>) اجازهٔ باز شدن داخل کادر داخلی اپ را نمی‌دهد.
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                می‌توانی با یکی از دکمه‌های زیر همان صفحه را به‌صورت پنجرهٔ شناور یا تب جدید باز کنی:
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={openPopup}
                className="w-full py-3 rounded-2xl bg-gradient-to-l from-sky-600 to-indigo-600 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-md shadow-sky-500/25 active:scale-95 transition"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>باز کردن در پنجرهٔ شناور</span>
              </button>

              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-100 dark:hover:bg-white/15 text-xs font-extrabold inline-flex items-center justify-center gap-2 active:scale-95 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>باز کردن در تب جدید</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
