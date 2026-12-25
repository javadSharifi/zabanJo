import React, { useMemo } from 'react';
import {
  BatteryCharging,
  Check,
  ChevronLeft,
  Clock,
  Coffee,
  Feather,
  HeartHandshake,
  Moon,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import { NavTab } from '../../components/LiquidGlassNav';
import {
  AudioModePill,
  BentoIconLevel,
  BentoIconPhrases,
  BentoIconSeason,
  BentoIconStory,
  LiquidSeasonVessel,
  StripedLiquidBar,
  UserAvatarSVG,
} from '../../components/JoyVisuals';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import { getLearningDay } from '../../domain/dayBoundary';
import { LoadBudgetPlan } from '../../domain/loadGovernor';
import { EnergyMode, QuietMode, SeasonRecord, SessionRecord, UserSettings } from '../../types';
import { toFaDigits } from '../../utils/persian';

interface TodayViewProps {
  settings: UserSettings;
  currentSeason: SeasonRecord;
  energy: EnergyMode;
  quietMode: QuietMode;
  loadPlan: LoadBudgetPlan;
  seasonWeek: number;
  seasonProgressPercent: number;
  resumableSession: SessionRecord | null;
  savedPhrasesCount: number;
  leitnerDueCount: number;
  leitnerTotalCount: number;
  isDark: boolean;
  isOnline: boolean;
  onEnergyChange: (mode: EnergyMode) => void;
  onCycleQuietMode: () => void;
  onToggleTheme: () => void;
  onStartSession: () => void;
  onResumeSession: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenPhrases: () => void;
  onOpenQuickLevel: () => void;
}

const WEEKDAY_MAP: { jsDay: number; label: string }[] = [
  { jsDay: 6, label: 'ش' },
  { jsDay: 0, label: '۱ش' },
  { jsDay: 1, label: '۲ش' },
  { jsDay: 2, label: '۳ش' },
  { jsDay: 3, label: '۴ش' },
  { jsDay: 4, label: '۵ش' },
  { jsDay: 5, label: 'جمعه' },
];

const ENERGY_CARDS: {
  id: EnergyMode;
  label: string;
  baseMin: number;
  icon: typeof Coffee;
}[] = [
  { id: 'tired', label: 'خسته‌ام', baseMin: 5, icon: Coffee },
  { id: 'normal', label: 'معمولی', baseMin: 15, icon: Zap },
  { id: 'energetic', label: 'انرژی دارم', baseMin: 25, icon: BatteryCharging },
];

export const TodayView: React.FC<TodayViewProps> = ({
  settings,
  currentSeason,
  energy,
  quietMode,
  loadPlan,
  seasonWeek,
  seasonProgressPercent,
  resumableSession,
  savedPhrasesCount,
  leitnerDueCount,
  leitnerTotalCount,
  isDark,
  isOnline,
  onEnergyChange,
  onCycleQuietMode,
  onToggleTheme,
  onStartSession,
  onResumeSession,
  onNavigate,
  onOpenPhrases,
  onOpenQuickLevel,
}) => {
  const effectiveMinutes = Math.max(5, Math.round(loadPlan.timeBudgetSec / 60));
  const effectiveNewWords = loadPlan.maxNewWords;
  const isReturn = loadPlan.isReturnSession;

  const weekDays = useMemo(() => {
    const now = new Date();
    const todayStr = getLearningDay(now, settings.day_boundary_hour);
    const activeSet = new Set(settings.active_days);
    const restSet = new Set(settings.rest_days);

    // Find start of Persian week (Saturday = 6)
    const todayJsDay = now.getDay();
    const diffFromSat = (todayJsDay + 1) % 7;
    const satDate = new Date(now.getTime() - diffFromSat * 86400000);

    return WEEKDAY_MAP.map((entry, idx) => {
      const date = new Date(satDate.getTime() + idx * 86400000);
      const dayStr = getLearningDay(date, settings.day_boundary_hour);
      const isToday = dayStr === todayStr;
      const isDone = activeSet.has(dayStr);
      const isRest = restSet.has(entry.jsDay);
      const isPast = dayStr < todayStr;

      let status: 'done' | 'today' | 'rest' | 'away' | 'future' = 'future';
      if (isDone) status = 'done';
      else if (isToday) status = 'today';
      else if (isRest) status = 'rest';
      else if (isPast && isReturn) status = 'away';
      else status = 'future';

      return { ...entry, status, isToday, isRest };
    });
  }, [settings.active_days, settings.rest_days, settings.day_boundary_hour, isReturn]);

  const userName = settings.display_name?.trim();
  const greetingText = isReturn
    ? userName
      ? `خوش برگشتی، ${userName}!`
      : 'خوش برگشتی!'
    : userName
    ? `سلام ${userName}، آمادهٔ امروز؟`
    : 'سلام، آمادهٔ امروز؟';

  return (
    <div className="space-y-4">
      {/* Top Header: Avatar + Warm Greeting + AudioModePill + Theme Toggle */}
      <header className="joy-enter flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <UserAvatarSVG />
            <span
              className={`absolute -bottom-0.5 -left-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0E1017] ${
                isOnline ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              title={isOnline ? 'آنلاین' : 'آفلاین'}
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold tracking-tight leading-snug truncate">
              {greetingText}
            </h1>
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
              {currentSeason.title_fa} · هفتهٔ {toFaDigits(seasonWeek)} از ۴
              {settings.preferred_time_fa ? ` · ${settings.preferred_time_fa}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <AudioModePill quietMode={quietMode} onCycle={onCycleQuietMode} compact />
          <button
            type="button"
            onClick={onToggleTheme}
            className="joy-glass w-9 h-9 rounded-full flex items-center justify-center transition active:scale-90 shrink-0"
            aria-label={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تیره'}
          >
            {isDark ? (
              <Sun className="w-4 h-4 text-amber-300" />
            ) : (
              <Moon className="w-4 h-4 text-zinc-700" />
            )}
          </button>
        </div>
      </header>

      {/* Optional compact PWA Install pill */}
      <div className="flex justify-start empty:hidden">
        <PWAInstallButton compact />
      </div>

      {/* Warm Return-After-Break Banner */}
      {isReturn && (
        <div className="joy-pop rounded-[26px] p-4 border relative overflow-hidden bg-gradient-to-l from-amber-50 via-rose-50 to-white border-amber-200/80 shadow-sm dark:from-amber-500/20 dark:via-rose-500/18 dark:to-violet-500/15 dark:border-amber-400/35">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 to-rose-500 flex items-center justify-center text-white shrink-0 shadow-md joy-float">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                امروز جلسهٔ سبک برگشت داریم
              </p>
              <p className="text-xs leading-relaxed mt-1 text-zinc-600 dark:text-zinc-300">
                مرورهای قبلی آرام در روزهای آینده پخش شدند؛ هیچ بدهی و جریمه‌ای در کار نیست.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Resumable Paused Session Banner */}
      {resumableSession && (
        <div className="joy-pop rounded-[24px] p-3.5 flex items-center justify-between gap-3 border bg-violet-50/90 border-violet-200 text-zinc-900 dark:bg-violet-500/20 dark:border-violet-400/35 dark:text-zinc-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold truncate">جلسهٔ نیمه‌تمام ذخیره شده</p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                مرحلهٔ {toFaDigits(resumableSession.current_index + 1)} از{' '}
                {toFaDigits(resumableSession.items.length)} · تا ۲ ساعت قابل ادامه
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onResumeSession}
            className="px-3.5 py-2 rounded-full bg-violet-600 text-white text-xs font-bold shadow-sm active:scale-95 transition whitespace-nowrap shrink-0"
          >
            ادامه از همان‌جا
          </button>
        </div>
      )}

      {/* HERO CARD: Season Capability + Liquid Vessel + 7-Day Calm Rhythm */}
      <section className="joy-enter joy-delay-1 joy-card rounded-[30px] p-5 transition-all">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-violet-500/10 text-violet-700 dark:bg-violet-500/22 dark:text-violet-200 dark:border dark:border-violet-400/25">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>توانایی هدف این فصل</span>
            </div>
            <h2 className="text-[16px] font-extrabold leading-relaxed">
              {currentSeason.capability_fa}
            </h2>
            <p className="text-xs flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 flex-wrap">
              <Clock className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
              <span>
                جلسهٔ امروز: حدود{' '}
                <strong className="text-zinc-900 dark:text-white tabular-nums">
                  {toFaDigits(effectiveMinutes)} دقیقه
                </strong>
                {effectiveNewWords > 0
                  ? ` · ${toFaDigits(effectiveNewWords)} واژهٔ تازه`
                  : ' · فقط مرور سبک'}
              </span>
            </p>
          </div>

          <LiquidSeasonVessel percent={seasonProgressPercent} />
        </div>

        {/* 7-Day Calm Rhythm */}
        <div className="mt-5 pt-4 border-t border-zinc-200/70 dark:border-white/10">
          <div className="flex items-center justify-between gap-1.5">
            {weekDays.map((d, idx) => (
              <div key={idx} className="flex flex-col items-center gap-1.5 flex-1 min-w-0">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300 ${
                    d.status === 'done'
                      ? 'bg-gradient-to-br from-fuchsia-500 to-violet-500 text-white shadow-[0_6px_14px_rgba(192,38,211,0.35)]'
                      : d.status === 'today'
                      ? 'bg-fuchsia-50 border-2 border-fuchsia-400 text-fuchsia-600 dark:bg-fuchsia-500/20 dark:border-fuchsia-400 dark:text-fuchsia-200'
                      : d.status === 'rest'
                      ? 'bg-emerald-50 text-emerald-600 border border-emerald-200/80 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/35'
                      : d.status === 'away'
                      ? 'bg-amber-50 text-amber-500 dark:bg-amber-500/20 dark:text-amber-300'
                      : 'bg-zinc-100 text-zinc-400 dark:bg-white/[0.07] dark:text-zinc-400'
                  }`}
                >
                  {d.status === 'done' && <Check className="w-4 h-4 stroke-[3]" />}
                  {d.status === 'today' && <span className="w-2.5 h-2.5 rounded-full bg-fuchsia-400 animate-pulse" />}
                  {d.status === 'rest' && <Feather className="w-3.5 h-3.5" />}
                  {d.status === 'away' && <span className="w-2 h-2 rounded-full bg-amber-400" />}
                </div>
                <span
                  className={`text-[10px] font-bold truncate ${
                    d.status === 'today'
                      ? 'text-fuchsia-600 dark:text-fuchsia-300'
                      : d.status === 'rest'
                      ? 'text-emerald-600 dark:text-emerald-300'
                      : 'text-zinc-400'
                  }`}
                >
                  {d.status === 'rest' ? 'استراحت' : d.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3 ENERGY SELECTOR CAPSULES */}
      <section className="joy-enter joy-delay-2 space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-extrabold text-zinc-600 dark:text-zinc-300">
            الان چقدر انرژی داری؟
          </span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            سقف بار خودکار تنظیم می‌شود
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {ENERGY_CARDS.map((mode) => {
            const Icon = mode.icon;
            const selected = energy === mode.id;
            const displayMin = isReturn ? Math.max(5, Math.round(mode.baseMin / 2)) : mode.baseMin;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onEnergyChange(mode.id)}
                className={`relative rounded-[22px] p-3 text-center transition-all duration-300 active:scale-95 ${
                  selected
                    ? 'bg-zinc-900 text-white shadow-[0_10px_24px_rgba(24,24,27,0.22)] scale-[1.03] dark:bg-white dark:text-zinc-950 dark:shadow-[0_10px_24px_rgba(255,255,255,0.18)]'
                    : 'joy-glass text-zinc-700 dark:text-zinc-100'
                }`}
              >
                <div className="flex flex-col items-center gap-1.5">
                  <Icon
                    className={`w-4 h-4 transition-transform duration-300 ${
                      selected
                        ? 'text-fuchsia-400 scale-110 dark:text-violet-600'
                        : 'text-zinc-500 dark:text-zinc-300'
                    }`}
                  />
                  <span className="text-xs font-extrabold">{mode.label}</span>
                  <span
                    className={`text-[10px] font-semibold tabular-nums ${
                      selected
                        ? 'text-zinc-300 dark:text-zinc-600'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {toFaDigits(displayMin)} دقیقه
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* BIG FLOATING LIQUID GLASS START SESSION CTA */}
      <button
        type="button"
        onClick={resumableSession ? onResumeSession : onStartSession}
        className={`joy-enter joy-delay-3 joy-shimmer-btn group relative w-full rounded-[26px] p-4 flex items-center justify-between text-white overflow-hidden transition-all duration-300 active:scale-[0.97] hover:scale-[1.01] ${
          isReturn
            ? 'bg-gradient-to-l from-amber-500 via-rose-500 to-fuchsia-600 shadow-[0_14px_32px_rgba(244,63,94,0.38)]'
            : 'bg-gradient-to-l from-violet-600 via-fuchsia-500 to-indigo-600 shadow-[0_14px_32px_rgba(139,92,246,0.4)]'
        }`}
      >
        <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/25 to-transparent pointer-events-none" />
        <div className="relative flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center shadow-inner group-hover:scale-110 group-hover:rotate-3 transition duration-300 shrink-0">
            <Play className="w-5 h-5 fill-white text-white mr-0.5" />
          </div>
          <div className="text-right min-w-0">
            <div className="text-base font-black tracking-tight truncate">
              {resumableSession
                ? 'ادامهٔ جلسهٔ امروز'
                : isReturn
                ? 'شروع جلسهٔ سبک برگشت'
                : 'شروع جلسهٔ امروز'}
            </div>
            <div className="text-[11px] text-white/90 font-medium mt-0.5 truncate">
              شروع با یک برد ۳ ثانیه‌ای آسان · {toFaDigits(effectiveMinutes)} دقیقه
            </div>
          </div>
        </div>
        <div className="relative w-9 h-9 rounded-full bg-white/15 border border-white/25 flex items-center justify-center group-hover:-translate-x-1 transition duration-300 shrink-0">
          <ChevronLeft className="w-5 h-5" />
        </div>
      </button>

      {/* BENTO GRID (2-col on mobile, 4-col on md+) */}
      <section className="joy-enter joy-delay-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('leitner')}
          className="joy-card group rounded-[26px] p-4 text-right flex flex-col justify-between min-h-[128px] transition-all duration-300 active:scale-[0.96] hover:-translate-y-0.5"
        >
          <div>
            <h3 className="text-sm font-extrabold">جعبهٔ لایتنر</h3>
            <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400 tabular-nums">
              {leitnerDueCount > 0
                ? `${toFaDigits(leitnerDueCount)} کارت آمادهٔ مرور`
                : `${toFaDigits(leitnerTotalCount)} کارت در ۵ جعبه`}
            </p>
          </div>
          <div className="flex items-end justify-between mt-3">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500/12 text-orange-700 dark:bg-orange-500/22 dark:text-orange-200">
              ۵ جعبه
            </span>
            <div className="joy-float group-hover:scale-110 transition duration-300">
              <BentoIconStory />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenPhrases}
          className="joy-card group rounded-[26px] p-4 text-right flex flex-col justify-between min-h-[128px] transition-all duration-300 active:scale-[0.96] hover:-translate-y-0.5"
        >
          <div>
            <h3 className="text-sm font-extrabold">صف عبارت‌ها</h3>
            <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400 tabular-nums">
              {toFaDigits(savedPhrasesCount)} از ۳۰ جای فعال
            </p>
          </div>
          <div className="flex items-end justify-between mt-3">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-500/12 text-violet-700 dark:bg-violet-500/22 dark:text-violet-200">
              صف کنترل‌شده
            </span>
            <div className="joy-float-slow group-hover:scale-110 transition duration-300">
              <BentoIconPhrases />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenQuickLevel}
          className="joy-card group rounded-[26px] p-4 text-right flex flex-col justify-between min-h-[128px] transition-all duration-300 active:scale-[0.96] hover:-translate-y-0.5"
        >
          <div>
            <h3 className="text-sm font-extrabold">لبهٔ دانش من</h3>
            <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400">
              تست ۲ دقیقه‌ای اختیاری
            </p>
          </div>
          <div className="flex items-end justify-between mt-3">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/12 text-sky-700 dark:bg-sky-500/22 dark:text-sky-200">
              تطبیقی
            </span>
            <div className="joy-float-slow group-hover:scale-110 transition duration-300">
              <BentoIconLevel />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('progress')}
          className="joy-card group rounded-[26px] p-4 text-right flex flex-col justify-between min-h-[128px] transition-all duration-300 active:scale-[0.96] hover:-translate-y-0.5"
        >
          <div>
            <h3 className="text-sm font-extrabold">مسیر فصل {toFaDigits(currentSeason.id)}</h3>
            <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400 truncate">
              هفتهٔ ۴: تثبیت آرام
            </p>
          </div>
          <div className="flex items-end justify-between mt-3">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/22 dark:text-emerald-200 tabular-nums">
              {toFaDigits(settings.return_days_count)} برگشت موفق
            </span>
            <div className="joy-float group-hover:scale-110 transition duration-300">
              <BentoIconSeason />
            </div>
          </div>
        </button>
      </section>

      {/* Leitner Quick Review Bar */}
      <button
        type="button"
        onClick={() => onNavigate('leitner')}
        className="joy-enter joy-delay-5 joy-card w-full text-right cursor-pointer rounded-[24px] p-4 flex items-center justify-between gap-3 transition active:scale-[0.98]"
      >
        <div className="space-y-2 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold truncate">
              مرور ذخیره‌شده‌ها در جعبهٔ لایتنر
            </span>
            <span className="text-[11px] font-bold text-fuchsia-600 dark:text-fuchsia-300 whitespace-nowrap tabular-nums">
              {toFaDigits(leitnerDueCount)} آماده / {toFaDigits(leitnerTotalCount)} کل
            </span>
          </div>
          <StripedLiquidBar
            percent={
              leitnerTotalCount > 0
                ? Math.round(((leitnerTotalCount - leitnerDueCount) / leitnerTotalCount) * 100)
                : 0
            }
            height="h-2.5"
          />
        </div>
      </button>
    </div>
  );
};
