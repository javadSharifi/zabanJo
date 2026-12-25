import React, { useMemo, useState } from 'react';
import { Flame, HeartHandshake, Sparkles, TrendingUp } from 'lucide-react';
import {
  MissionAttemptRecord,
  QuietMode,
  ReviewEvent,
  SeasonMissionRecord,
  SeasonRecord,
  UserSettings,
  UserWordProgress,
} from '../../types';
import { toFaDigits } from '../../utils/persian';

interface ProgressViewProps {
  settings: UserSettings;
  seasons: SeasonRecord[];
  missions: SeasonMissionRecord[];
  progressList: UserWordProgress[];
  reviewEvents: ReviewEvent[];
  missionAttempts: MissionAttemptRecord[];
  quietMode: QuietMode;
  seasonProgressPercent: number;
  onOpenMirror: () => void;
  onRefresh: () => void;
  onTriggerToast: (message: string) => void;
}

type ChartRange = 'week' | 'month' | 'year';

interface ChartBucket {
  key: string;
  label: string;
  fullLabel: string;
  count: number;
}

function toLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toLocalMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  settings,
  progressList,
  reviewEvents,
  onOpenMirror,
}) => {
  const [chartRange, setChartRange] = useState<ChartRange>('week');
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const recognizedCount = progressList.filter(
      (p) => p.recognition_score >= 50 || p.reps >= 1
    ).length;
    const producedCount = progressList.filter((p) => p.production_score >= 50).length;
    const total = Math.max(1, progressList.length);
    const recognizedPct = Math.min(100, Math.round((recognizedCount / total) * 100));
    const producedPct = Math.min(100, Math.round((producedCount / total) * 100));

    const now = Date.now();
    const d7 = reviewEvents.filter((e) => now - new Date(e.created_at).getTime() <= 7 * 86400000);
    const d30 = reviewEvents.filter((e) => now - new Date(e.created_at).getTime() <= 30 * 86400000);
    const recall7 =
      d7.length > 0 ? Math.round((d7.filter((e) => e.is_correct).length / d7.length) * 100) : 0;
    const recall30 =
      d30.length > 0 ? Math.round((d30.filter((e) => e.is_correct).length / d30.length) * 100) : 0;

    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    const activeThisMonth = settings.active_days.filter((d) =>
      d.startsWith(currentMonthPrefix)
    ).length;

    return {
      recognizedCount,
      producedCount,
      recognizedPct,
      producedPct,
      recall7,
      recall30,
      hasEvents: reviewEvents.length > 0,
      activeThisMonth,
    };
  }, [progressList, reviewEvents, settings.active_days]);

  const chartData = useMemo(() => {
    // Collect unique word IDs touched per day/month from reviewEvents + progressList fallback
    const wordsByDay = new Map<string, Set<number>>();
    const wordsByMonth = new Map<string, Set<number>>();

    const recordWord = (iso: string | null | undefined, wordId: number) => {
      if (!iso) return;
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return;
      const dayKey = toLocalDayKey(dt);
      const monthKey = toLocalMonthKey(dt);
      if (!wordsByDay.has(dayKey)) wordsByDay.set(dayKey, new Set());
      wordsByDay.get(dayKey)!.add(wordId);
      if (!wordsByMonth.has(monthKey)) wordsByMonth.set(monthKey, new Set());
      wordsByMonth.get(monthKey)!.add(wordId);
    };

    for (const ev of reviewEvents) {
      if (ev.event_type === 'soft_reschedule') continue;
      recordWord(ev.created_at, ev.word_id);
    }
    for (const p of progressList) {
      if (p.status === 'new') continue;
      recordWord(p.last_review_at || p.updated_at, p.word_id);
    }

    const now = new Date();
    const buckets: ChartBucket[] = [];

    const weekdayShort = new Intl.DateTimeFormat('fa-IR', { weekday: 'narrow' });
    const monthShort = new Intl.DateTimeFormat('fa-IR', { month: 'short' });
    const fullDayFmt = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'short' });
    const fullMonthFmt = new Intl.DateTimeFormat('fa-IR', { month: 'long', year: 'numeric' });

    if (chartRange === 'week') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = toLocalDayKey(d);
        buckets.push({
          key,
          label: weekdayShort.format(d),
          fullLabel: fullDayFmt.format(d),
          count: wordsByDay.get(key)?.size ?? 0,
        });
      }
    } else if (chartRange === 'month') {
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = toLocalDayKey(d);
        const showTick = i === 0 || i === 29 || i % 7 === 0;
        buckets.push({
          key,
          label: showTick ? toFaDigits(d.getDate()) : '',
          fullLabel: fullDayFmt.format(d),
          count: wordsByDay.get(key)?.size ?? 0,
        });
      }
    } else {
      for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = toLocalMonthKey(d);
        buckets.push({
          key,
          label: monthShort.format(d).slice(0, 3),
          fullLabel: fullMonthFmt.format(d),
          count: wordsByMonth.get(key)?.size ?? 0,
        });
      }
    }

    const totalWords = buckets.reduce((sum, b) => sum + b.count, 0);
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    return { buckets, totalWords, maxCount };
  }, [chartRange, progressList, reviewEvents]);

  const activeBucket =
    chartData.buckets.find((b) => b.key === selectedBucketKey) ??
    chartData.buckets[chartData.buckets.length - 1];

  return (
    <div className="space-y-4">
      <header className="joy-enter flex items-center justify-between gap-2 pt-1">
        <div>
          <h1 className="text-xl font-black tracking-tight">پیشرفت واقعی</h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            بر اساس توانایی و برگشت‌پذیری، نه امتیاز خام
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenMirror}
          className="joy-glass px-3 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 transition active:scale-90 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-violet-500" />
          <span>آینهٔ امروز</span>
        </button>
      </header>

      {/* Key Metric Cards */}
      <div className="joy-enter joy-delay-1 grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="joy-card rounded-[26px] p-4 space-y-2">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-amber-400 to-rose-500 text-white flex items-center justify-center shadow-sm">
            <HeartHandshake className="w-4 h-4" />
          </div>
          <div>
            <p className="text-2xl font-black tabular-nums">
              {toFaDigits(settings.return_days_count)} برگشت
            </p>
            <p className="text-[11px] font-semibold leading-snug text-zinc-500 dark:text-zinc-400">
              برگشت موفق بعد از وقفه
            </p>
          </div>
        </div>

        <div className="joy-card rounded-[26px] p-4 space-y-2">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-500 text-white flex items-center justify-center shadow-sm">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div>
            <p className="text-2xl font-black tabular-nums">
              {metrics.hasEvents ? `${toFaDigits(metrics.recall7)}٪` : '—'}{' '}
              <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
                / {metrics.hasEvents ? `${toFaDigits(metrics.recall30)}٪` : '—'}
              </span>
            </p>
            <p className="text-[11px] font-semibold leading-snug text-zinc-500 dark:text-zinc-400">
              یادآوری واقعی ۷ و ۳۰ روزه
            </p>
          </div>
        </div>

        <div className="joy-card col-span-2 md:col-span-1 rounded-[26px] p-4 flex md:block items-center justify-between gap-3 space-y-0 md:space-y-2">
          <div className="w-10 h-10 rounded-full bg-gradient-to-t from-orange-600 via-amber-500 to-yellow-300 text-white flex items-center justify-center shrink-0 joy-flame-badge">
            <Flame className="w-5 h-5 fill-white/95 text-orange-100 joy-flame drop-shadow-[0_1px_2px_rgba(234,88,12,0.65)]" />
          </div>
          <div className="flex-1 md:flex-none">
            <p className="text-2xl font-black tabular-nums">
              {toFaDigits(metrics.activeThisMonth)} روز
            </p>
            <p className="text-[11px] font-semibold leading-snug text-zinc-500 dark:text-zinc-400">
              روز فعال در این ماه (بدون استرس زنجیره)
            </p>
          </div>
        </div>
      </div>

      {/* Learned Words Chart (Week / Month / Year) */}
      <section className="joy-enter joy-delay-3 joy-card rounded-[28px] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-extrabold">نمودار کلمات یادگرفته‌شده</h2>
            <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400 tabular-nums">
              {chartRange === 'week'
                ? `${toFaDigits(chartData.totalWords)} واژه در ۷ روز اخیر`
                : chartRange === 'month'
                ? `${toFaDigits(chartData.totalWords)} واژه در ۳۰ روز اخیر`
                : `${toFaDigits(chartData.totalWords)} واژه در ۱۲ ماه اخیر`}
            </p>
          </div>

          <div className="inline-flex rounded-full p-1 bg-zinc-100 dark:bg-white/10">
            {(
              [
                { id: 'week', label: 'هفته' },
                { id: 'month', label: 'ماه' },
                { id: 'year', label: 'سال' },
              ] as { id: ChartRange; label: string }[]
            ).map((tab) => {
              const active = chartRange === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setChartRange(tab.id);
                    setSelectedBucketKey(null);
                  }}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                    active
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-white'
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected bucket callout */}
        {activeBucket && (
          <div className="flex items-center justify-between text-xs px-3.5 py-2 rounded-2xl bg-violet-500/8 border border-violet-400/15 dark:bg-violet-500/15 dark:border-violet-400/25">
            <span className="font-semibold text-zinc-600 dark:text-zinc-300">
              {activeBucket.fullLabel}
            </span>
            <span className="font-black text-violet-700 dark:text-violet-200 tabular-nums">
              {toFaDigits(activeBucket.count)} واژه
            </span>
          </div>
        )}

        {/* Responsive Line Chart */}
        {(() => {
          const width = 560;
          const height = 160;
          const padX = 20;
          const padTop = 18;
          const padBottom = 18;
          const innerW = width - padX * 2;
          const innerH = height - padTop - padBottom;
          const count = chartData.buckets.length;
          const points = chartData.buckets.map((bucket, i) => {
            const x = count <= 1 ? width / 2 : padX + (i / (count - 1)) * innerW;
            const y = padTop + innerH - (bucket.count / chartData.maxCount) * innerH;
            return { ...bucket, x, y };
          });
          const linePath = points
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
            .join(' ');
          const areaPath =
            points.length > 0
              ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
              : '';

          return (
            <div className="space-y-2" dir="ltr">
              <div className="relative w-full h-44">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="w-full h-full overflow-visible"
                  role="img"
                  aria-label="نمودار خطی کلمات یادگرفته‌شده"
                >
                  <defs>
                    <linearGradient id="joyLineArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366f1" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.02" />
                    </linearGradient>
                    <linearGradient id="joyLineStroke" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#6366f1" />
                      <stop offset="55%" stopColor="#8b5cf6" />
                      <stop offset="100%" stopColor="#0ea5e9" />
                    </linearGradient>
                  </defs>

                  {/* Subtle Horizontal Grid Lines */}
                  {[0, 0.5, 1].map((ratio) => {
                    const gy = padTop + innerH * ratio;
                    return (
                      <line
                        key={ratio}
                        x1={padX}
                        x2={width - padX}
                        y1={gy}
                        y2={gy}
                        stroke="currentColor"
                        strokeOpacity="0.1"
                        strokeDasharray={ratio === 1 ? undefined : '4 5'}
                        strokeWidth="1"
                      />
                    );
                  })}

                  {/* Gradient Area */}
                  {areaPath && <path d={areaPath} fill="url(#joyLineArea)" />}

                  {/* Main Smooth Line */}
                  {linePath && (
                    <path
                      d={linePath}
                      fill="none"
                      stroke="url(#joyLineStroke)"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Interactive Data Dots */}
                  {points.map((p) => {
                    const isSelected = activeBucket?.key === p.key;
                    return (
                      <g
                        key={p.key}
                        className="cursor-pointer"
                        onClick={() => setSelectedBucketKey(p.key)}
                        onMouseEnter={() => setSelectedBucketKey(p.key)}
                      >
                        <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
                        {isSelected && (
                          <circle cx={p.x} cy={p.y} r="8" fill="#6366f1" fillOpacity="0.2" />
                        )}
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={isSelected ? 5 : p.count > 0 ? 3.5 : 2.5}
                          fill={isSelected ? '#6366f1' : p.count > 0 ? '#8b5cf6' : '#cbd5e1'}
                          stroke="#ffffff"
                          strokeWidth={isSelected ? 2 : 1.5}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* X-Axis Labels */}
              <div className="flex items-center justify-between px-3">
                {chartData.buckets.map((bucket) => (
                  <button
                    key={bucket.key}
                    type="button"
                    onClick={() => setSelectedBucketKey(bucket.key)}
                    className={`text-[9px] sm:text-[10px] font-bold transition truncate ${
                      activeBucket?.key === bucket.key
                        ? 'text-violet-700 dark:text-violet-300'
                        : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    {bucket.label || '\u00A0'}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}
      </section>
    </div>
  );
};
