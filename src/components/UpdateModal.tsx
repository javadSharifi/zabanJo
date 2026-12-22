import React from 'react';
import { RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import {
  APP_VERSION,
  applyUpdate,
  dismissUpdateModal,
  usePwaUpdate,
} from '../services/pwaUpdate';

export const UpdateModal: React.FC = () => {
  const { needRefresh, dismissed, updating, availableVersion, availableBuildId } = usePwaUpdate();

  if (!needRefresh || dismissed) return null;

  const targetLabel = availableVersion
    ? `نسخهٔ ${availableVersion}`
    : availableBuildId
    ? `ساخت ${availableBuildId.slice(0, 8)}`
    : 'نسخهٔ جدید';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="joy-update-title"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-zinc-950/55 backdrop-blur-md joy-backdrop-in"
    >
      <div className="relative w-full max-w-sm joy-card rounded-[32px] p-6 text-center space-y-4 overflow-hidden joy-pop border border-white/80 dark:border-white/15">
        {/* Soft top aura */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-32 rounded-full blur-3xl bg-violet-400/35 dark:bg-violet-500/25"
        />

        <button
          type="button"
          aria-label="بستن اعلان بروزرسانی"
          disabled={updating}
          onClick={dismissUpdateModal}
          className="absolute top-4 left-4 w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/10 transition disabled:opacity-40"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Hero icon */}
        <div className="relative mx-auto w-16 h-16 rounded-[22px] bg-gradient-to-br from-violet-600 via-fuchsia-500 to-sky-500 flex items-center justify-center shadow-[0_14px_32px_-8px_rgba(124,58,237,0.55)]">
          <Sparkles className="w-7 h-7 text-white" />
        </div>

        <div className="relative space-y-1.5">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-violet-500/12 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200">
            {targetLabel} آماده است
          </span>
          <h2
            id="joy-update-title"
            className="text-lg font-extrabold text-zinc-900 dark:text-white"
          >
            بروزرسانی جدید joy آمد!
          </h2>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            برای دسترسی به آخرین امکانات، بهبودها و رفع باگ‌ها، برنامه را هم‌اکنون به آخرین نسخه بروز کنید.
          </p>
        </div>

        <div className="flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>پیشرفت، واژگان و یادداشت‌های شما کاملاً محفوظ می‌مانند</span>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={updating}
            onClick={() => void applyUpdate()}
            className="w-full min-h-[48px] rounded-2xl bg-gradient-to-l from-violet-600 via-fuchsia-600 to-indigo-600 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-violet-600/30 active:scale-[0.98] transition disabled:opacity-70"
          >
            <RefreshCw className={`w-4 h-4 ${updating ? 'animate-spin' : ''}`} />
            <span>{updating ? 'در حال دریافت آخرین نسخه...' : 'بروزرسانی و بارگذاری مجدد'}</span>
          </button>

          <button
            type="button"
            disabled={updating}
            onClick={dismissUpdateModal}
            className="w-full min-h-[40px] rounded-2xl text-xs font-bold text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white transition disabled:opacity-40"
          >
            بعداً یادآوری کن (نسخه فعلی {APP_VERSION})
          </button>
        </div>
      </div>
    </div>
  );
};
