import React from 'react';
import { Headphones, Volume2, VolumeX } from 'lucide-react';
import { QuietMode } from '../types';
import { toFaDigits } from '../utils/persian';

export const UserAvatarSVG: React.FC = () => (
  <svg width="42" height="42" viewBox="0 0 42 42" fill="none" className="rounded-full shadow-sm shrink-0">
    <defs>
      <linearGradient id="joyAvBg" x1="0" y1="0" x2="42" y2="42" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FDE68A" />
        <stop offset="0.55" stopColor="#F9A8D4" />
        <stop offset="1" stopColor="#C4B5FD" />
      </linearGradient>
    </defs>
    <rect width="42" height="42" rx="21" fill="url(#joyAvBg)" />
    <circle cx="21" cy="17" r="7" fill="#FFF7ED" />
    <path
      d="M13.5 16.5C13.5 11.8 16.8 9 21 9C25.2 9 28.5 11.8 28.5 16.5C26.5 14.5 23.8 13.8 21 13.8C18.2 13.8 15.5 14.5 13.5 16.5Z"
      fill="#4C1D95"
    />
    <circle cx="18.6" cy="17.2" r="1" fill="#3B0764" />
    <circle cx="23.4" cy="17.2" r="1" fill="#3B0764" />
    <path d="M18.8 20.2C19.5 21 22.5 21 23.2 20.2" stroke="#9D174D" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M9.5 36.5C11.2 30.2 15.5 27.5 21 27.5C26.5 27.5 30.8 30.2 32.5 36.5" fill="#7C3AED" />
    <path d="M16 28.2L21 32.5L26 28.2" stroke="#F5D0FE" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const GlossyCrownSVG: React.FC<{ size?: number; warm?: boolean }> = ({ size = 78, warm = false }) => (
  <svg width={size} height={size} viewBox="0 0 88 88" fill="none">
    <defs>
      <linearGradient id="joyCrownMain" x1="12" y1="18" x2="74" y2="70" gradientUnits="userSpaceOnUse">
        <stop stopColor={warm ? '#FDE047' : '#F472B6'} />
        <stop offset="0.52" stopColor={warm ? '#FB923C' : '#E879F9'} />
        <stop offset="1" stopColor={warm ? '#F43F5E' : '#8B5CF6'} />
      </linearGradient>
      <linearGradient id="joyCrownGloss" x1="20" y1="22" x2="46" y2="54" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FFFFFF" stopOpacity="0.85" />
        <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
      </linearGradient>
    </defs>
    <ellipse cx="44" cy="74" rx="26" ry="6" fill={warm ? '#FB923C' : '#C084FC'} fillOpacity="0.22" />
    <path
      d="M16 32L29 44L44 22L59 44L72 32L66 62C65.4 65 62.8 67 59.8 67H28.2C25.2 67 22.6 65 22 62L16 32Z"
      fill="url(#joyCrownMain)"
    />
    <path
      d="M22 36L31 45L44 27L52 39"
      stroke="url(#joyCrownGloss)"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="16" cy="29" r="4.5" fill={warm ? '#FEF08A' : '#FBCFE8'} />
    <circle cx="44" cy="19" r="5.5" fill={warm ? '#FDE047' : '#F5D0FE'} />
    <circle cx="72" cy="29" r="4.5" fill={warm ? '#FEF08A' : '#DDD6FE'} />
    <rect x="26" y="57" width="36" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.35" />
    <circle cx="44" cy="51" r="4.5" fill="#FFFFFF" fillOpacity="0.88" />
  </svg>
);

export const BentoIconStory: React.FC = () => (
  <svg width="42" height="42" viewBox="0 0 46 46" fill="none">
    <defs>
      <linearGradient id="joyBookG" x1="8" y1="6" x2="38" y2="40" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FB923C" />
        <stop offset="1" stopColor="#F43F5E" />
      </linearGradient>
    </defs>
    <rect x="8" y="7" width="28" height="33" rx="7" fill="url(#joyBookG)" />
    <rect x="13" y="11" width="22" height="25" rx="4" fill="#FFF7ED" fillOpacity="0.92" />
    <path d="M17 18H30M17 23H28M17 28H24" stroke="#FB7185" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M12 7V40" stroke="#9F1239" strokeOpacity="0.22" strokeWidth="2.5" />
  </svg>
);

export const BentoIconPhrases: React.FC = () => (
  <svg width="42" height="42" viewBox="0 0 46 46" fill="none">
    <defs>
      <linearGradient id="joyCardsG" x1="6" y1="8" x2="38" y2="40" gradientUnits="userSpaceOnUse">
        <stop stopColor="#A855F7" />
        <stop offset="1" stopColor="#EC4899" />
      </linearGradient>
    </defs>
    <rect x="12" y="7" width="25" height="29" rx="7" transform="rotate(8 12 7)" fill="#DDD6FE" />
    <rect x="8" y="10" width="26" height="30" rx="7" fill="url(#joyCardsG)" />
    <path d="M15 20H27M15 26H23" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
    <circle cx="28" cy="32" r="3" fill="#FDE047" />
  </svg>
);

export const BentoIconLevel: React.FC = () => (
  <svg width="42" height="42" viewBox="0 0 46 46" fill="none">
    <defs>
      <linearGradient id="joyLevelG" x1="8" y1="8" x2="38" y2="38" gradientUnits="userSpaceOnUse">
        <stop stopColor="#38BDF8" />
        <stop offset="1" stopColor="#6366F1" />
      </linearGradient>
    </defs>
    <circle cx="23" cy="23" r="16" fill="url(#joyLevelG)" />
    <circle cx="23" cy="23" r="11" fill="#FFFFFF" fillOpacity="0.22" />
    <path d="M29 17L25.5 25.5L17 29L20.5 20.5L29 17Z" fill="#FFFFFF" />
    <circle cx="23" cy="23" r="2.2" fill="#4F46E5" />
  </svg>
);

export const BentoIconSeason: React.FC = () => (
  <svg width="42" height="42" viewBox="0 0 46 46" fill="none">
    <defs>
      <linearGradient id="joySeasonG" x1="8" y1="6" x2="38" y2="40" gradientUnits="userSpaceOnUse">
        <stop stopColor="#34D399" />
        <stop offset="1" stopColor="#0D9488" />
      </linearGradient>
    </defs>
    <rect x="7" y="9" width="32" height="28" rx="9" fill="url(#joySeasonG)" />
    <path d="M14 27L20 21L25 25L32 17" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="32" cy="17" r="3" fill="#FEF08A" />
  </svg>
);

export const StripedLiquidBar: React.FC<{
  percent: number;
  height?: string;
  warm?: boolean;
}> = ({ percent, height = 'h-3.5', warm = false }) => {
  const clamped = Math.max(4, Math.min(100, percent));
  return (
    <div
      className={`relative w-full ${height} rounded-full overflow-hidden bg-black/[0.06] border border-white/80 dark:bg-white/12 dark:border-white/15`}
    >
      <div
        className={`h-full rounded-full transition-all duration-700 ease-out relative overflow-hidden ${
          warm ? 'joy-striped-warm' : 'joy-striped-primary'
        }`}
        style={{ width: `${clamped}%` }}
      >
        <div className="absolute inset-0 bg-gradient-to-b from-white/35 to-transparent" />
      </div>
      <div
        className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-white shadow-[0_2px_12px_rgba(168,85,247,0.5)] border-2 transition-all duration-700 ease-out pointer-events-none ${
          warm ? 'border-amber-400' : 'border-fuchsia-400'
        }`}
        style={{ right: `calc(${clamped}% - 8px)` }}
      />
    </div>
  );
};

export const LiquidSeasonVessel: React.FC<{ percent: number }> = ({ percent }) => {
  const clamped = Math.max(8, Math.min(100, percent));
  return (
    <div className="relative w-16 h-20 rounded-[22px] overflow-hidden shrink-0 border transition-transform duration-500 hover:scale-105 bg-white/65 border-white/95 shadow-[inset_0_2px_12px_rgba(255,255,255,0.95),0_8px_20px_rgba(139,92,246,0.16)] dark:bg-white/[0.07] dark:border-white/25 dark:shadow-[inset_0_2px_10px_rgba(255,255,255,0.14),0_8px_22px_rgba(168,85,247,0.22)]">
      <div
        className="absolute bottom-0 left-0 right-0 transition-all duration-1000 ease-out bg-gradient-to-t from-violet-600 via-fuchsia-500 to-pink-400"
        style={{ height: `${clamped}%` }}
      >
        <div className="absolute -top-2 left-0 right-0 h-4 bg-white/40 rounded-[50%] blur-[1px] joy-wave" />
        <span className="absolute bottom-2 left-3 w-1.5 h-1.5 rounded-full bg-white/65 joy-bubble-1" />
        <span className="absolute bottom-4 right-3.5 w-1 h-1 rounded-full bg-white/55 joy-bubble-2" />
      </div>
      <div className="absolute top-2 bottom-2 left-1.5 w-2 rounded-full bg-gradient-to-b from-white/70 via-white/15 to-transparent pointer-events-none" />
      <div className="absolute inset-0 flex items-center justify-center">
        <span
          className={`text-xs font-extrabold tracking-tight tabular-nums ${
            clamped >= 52
              ? 'text-white drop-shadow-[0_1px_5px_rgba(0,0,0,0.65)]'
              : 'text-violet-700 dark:text-white dark:drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]'
          }`}
        >
          {toFaDigits(Math.round(percent))}٪
        </span>
      </div>
    </div>
  );
};

export const AudioWaveBars: React.FC<{ active?: boolean; colorClass?: string }> = ({
  active = false,
  colorClass = 'bg-white',
}) => (
  <span className="inline-flex items-end gap-[2.5px] h-3.5 px-0.5" aria-hidden="true">
    <span className={`w-[2.5px] rounded-full ${colorClass} ${active ? 'joy-eq-1' : 'h-1.5 opacity-60'}`} />
    <span className={`w-[2.5px] rounded-full ${colorClass} ${active ? 'joy-eq-2' : 'h-3 opacity-80'}`} />
    <span className={`w-[2.5px] rounded-full ${colorClass} ${active ? 'joy-eq-3' : 'h-2 opacity-60'}`} />
  </span>
);

export const AudioModePill: React.FC<{
  quietMode: QuietMode;
  onCycle: () => void;
  compact?: boolean;
}> = ({ quietMode, onCycle, compact = false }) => {
  const config = {
    normal: {
      icon: Volume2,
      label: compact ? 'صدا روشن' : 'صدا و صحبت روشن',
      tone: 'text-emerald-700 dark:text-emerald-300',
      dot: 'bg-emerald-400',
    },
    quiet: {
      icon: Headphones,
      label: compact ? 'بی‌صدا' : 'بی‌صدا (فقط هدفون)',
      tone: 'text-violet-700 dark:text-violet-200',
      dot: 'bg-violet-400',
    },
    silent: {
      icon: VolumeX,
      label: 'کاملاً ساکت',
      tone: 'text-amber-700 dark:text-amber-300',
      dot: 'bg-amber-400',
    },
  }[quietMode];

  const Icon = config.icon;

  return (
    <button
      type="button"
      onClick={onCycle}
      title="تغییر حالت صدا (روشن / بی‌صدا / کاملاً ساکت)"
      aria-label={`تغییر حالت صدا، الان ${config.label}`}
      className={`joy-glass inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full text-xs font-bold transition-all duration-200 active:scale-90 whitespace-nowrap shrink-0 ${config.tone}`}
    >
      <span className={`w-2 h-2 rounded-full ${config.dot} animate-pulse shrink-0`} />
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{config.label}</span>
    </button>
  );
};

export const TappableEnglishSentence: React.FC<{
  text: string;
  onLookupWord: (cleanTerm: string, displayTerm?: string) => void;
  className?: string;
  knownWordsSet?: Set<string>;
}> = ({ text, onLookupWord, className = '', knownWordsSet }) => {
  const tokens = text.split(/(\s+)/);
  return (
    <span dir="ltr" className={`font-en ${className}`}>
      {tokens.map((tok, idx) => {
        if (/^\s+$/.test(tok)) return <span key={idx}>{tok}</span>;
        const clean = tok.replace(/[^a-zA-Z'-]/g, '').toLowerCase();
        if (!clean || clean.length < 2) return <span key={idx}>{tok}</span>;
        const isInBank = knownWordsSet?.has(clean);

        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onLookupWord(clean, tok.replace(/[.,!?;:"'()]/g, ''));
            }}
            className={`inline rounded-md px-0.5 transition-all duration-200 active:scale-95 ${
              isInBank
                ? 'border-b border-dashed border-violet-400/70 dark:border-fuchsia-400/60 hover:bg-violet-500/15 hover:text-violet-800 dark:hover:bg-fuchsia-500/25 dark:hover:text-fuchsia-200'
                : 'hover:bg-black/5 dark:hover:bg-white/15'
            }`}
            title="ضربه بزن برای دیدن معنی و تلفظ"
          >
            {tok}
          </button>
        );
      })}
    </span>
  );
};

export const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: () => void;
  label?: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    className={`w-12 h-7 rounded-full p-1 transition-colors duration-300 flex items-center shrink-0 ${
      checked
        ? 'bg-violet-600 justify-start'
        : 'bg-zinc-300 dark:bg-white/20 justify-end'
    }`}
  >
    <span className="w-5 h-5 rounded-full bg-white shadow-md transition-transform" />
  </button>
);
