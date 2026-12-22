import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`liquid-glass inline-flex items-center gap-2 rounded-full font-medium text-slate-900 dark:text-white transition-transform active:scale-95 whitespace-nowrap shrink-0 ${
          compact ? 'px-3.5 py-2 text-xs min-h-[40px]' : 'px-5 py-2.5 text-sm min-h-[44px]'
        }`}
      >
        <Download className="w-4 h-4 text-sky-600 dark:text-sky-400" />
        <span>نصب روی صفحهٔ اصلی</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`liquid-glass inline-flex items-center gap-2 rounded-full font-medium text-slate-900 dark:text-white transition-transform active:scale-95 whitespace-nowrap shrink-0 ${
            compact ? 'px-3.5 py-2 text-xs min-h-[40px]' : 'px-5 py-2.5 text-sm min-h-[44px]'
          }`}
        >
          <Share className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          <span>نصب در آیفون</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="راهنمای نصب در آیفون"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          >
            <div className="lesson-surface w-full max-w-sm rounded-3xl p-6 text-right">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  نصب joy روی صفحهٔ اصلی آیفون
                </h3>
                <button
                  type="button"
                  aria-label="بستن راهنما"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>دکمهٔ <strong>Share</strong> را در نوار پایین سافاری بزن.</li>
                <li>کمی پایین بیا و <strong>Add to Home Screen</strong> را انتخاب کن.</li>
                <li>حالا joy تمام‌صفحه و آفلاین روی گوشیت اجرا می‌شود.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-2xl bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 transition-colors"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
