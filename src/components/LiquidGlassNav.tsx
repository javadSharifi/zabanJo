import React from 'react';
import { Home, Layers, Play, Settings, TrendingUp } from 'lucide-react';

export type NavTab = 'today' | 'session_launch' | 'leitner' | 'progress' | 'words';

interface LiquidGlassNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  hasResumableSession: boolean;
  returnMode?: boolean;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: React.FC<{ className?: string }>;
  isAction?: boolean;
}[] = [
  { id: 'today', label: 'امروز', icon: Home },
  { id: 'session_launch', label: 'جلسه', icon: Play, isAction: true },
  { id: 'leitner', label: 'لایتنر', icon: Layers },
  { id: 'progress', label: 'پیشرفت', icon: TrendingUp },
  { id: 'words', label: 'واژگان', icon: Settings },
];

export const LiquidGlassNav: React.FC<LiquidGlassNavProps> = ({
  activeTab,
  onSelectTab,
  hasResumableSession,
  returnMode = false,
}) => {
  return (
    <div
      style={{ bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))' }}
      className="fixed inset-x-4 z-30 flex justify-center pointer-events-none"
    >
      <nav
        aria-label="ناوبری اصلی"
        className="joy-glass pointer-events-auto flex items-center justify-between gap-1 px-2 py-2 rounded-full w-full max-w-[404px] transition-all duration-300"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          if (item.isAction) {
            const actionLabel = hasResumableSession ? 'ادامه درس' : 'شروع درس';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex items-center justify-center gap-1.5 h-11 px-4 rounded-full font-bold text-xs text-white transition-all duration-200 active:scale-95 whitespace-nowrap shrink-0 ${
                  returnMode
                    ? 'bg-gradient-to-l from-amber-500 to-rose-500 shadow-[0_6px_16px_rgba(244,63,94,0.3)]'
                    : 'bg-gradient-to-l from-violet-600 to-indigo-600 shadow-[0_6px_16px_rgba(99,102,241,0.32)] hover:brightness-105'
                }`}
                aria-label={hasResumableSession ? 'ادامه درس ذخیره‌شده' : 'شروع درس امروز'}
              >
                <Icon className="w-3.5 h-3.5 fill-current shrink-0" />
                <span>{actionLabel}</span>
              </button>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={item.label}
              className={`flex items-center justify-center gap-1.5 h-11 rounded-full transition-all duration-300 active:scale-90 whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 px-4 shadow-md'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white w-11'
              }`}
            >
              <Icon className="w-[19px] h-[19px] shrink-0" />
              {isActive && <span className="text-xs font-bold">{item.label}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
