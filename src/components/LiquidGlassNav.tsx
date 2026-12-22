import React from 'react';
import { BookOpen, Home, Play, Settings, TrendingUp } from 'lucide-react';

export type NavTab = 'today' | 'session_launch' | 'story' | 'progress' | 'words';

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
  { id: 'story', label: 'داستان', icon: BookOpen },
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
        className="joy-glass pointer-events-auto flex items-center justify-between gap-1 px-2 py-2 rounded-full w-full max-w-[392px] transition-all duration-300"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          if (item.isAction) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative overflow-hidden joy-shimmer-btn flex items-center justify-center gap-1.5 h-11 px-3.5 rounded-full font-bold text-xs text-white transition-all duration-200 active:scale-90 whitespace-nowrap shrink-0 ${
                  returnMode
                    ? 'bg-gradient-to-l from-amber-500 to-rose-500 shadow-[0_6px_18px_rgba(244,63,94,0.42)]'
                    : 'bg-gradient-to-l from-violet-600 to-fuchsia-500 shadow-[0_6px_18px_rgba(168,85,247,0.42)]'
                }`}
                aria-label={hasResumableSession ? 'ادامه جلسه ذخیره شده' : 'شروع جلسه'}
              >
                <Icon className="w-4 h-4 fill-current shrink-0" />
                <span>{hasResumableSession ? 'ادامه' : item.label}</span>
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
