import React, { useMemo, useState } from 'react';
import { Calendar, HeartHandshake, Sparkles, TrendingUp } from 'lucide-react';
import { StripedLiquidBar } from '../../components/JoyVisuals';
import { saveMissionAttempt } from '../../data/repository';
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

const DAY_NAMES: Record<number, string> = {
  0: 'یکشنبه',
  1: 'دوشنبه',
  2: 'سه‌شنبه',
  3: 'چهارشنبه',
  4: 'پنجشنبه',
  5: 'جمعه',
  6: 'شنبه',
};

export const ProgressView: React.FC<ProgressViewProps> = ({
  settings,
  seasons,
  missions,
  progressList,
  reviewEvents,
  missionAttempts,
  quietMode,
  seasonProgressPercent,
  onOpenMirror,
  onRefresh,
  onTriggerToast,
}) => {
  const [activeMarker, setActiveMarker] = useState<1 | 30 | 60 | 90 | null>(null);
  const [draft, setDraft] = useState('');
  const [showSample, setShowSample] = useState(false);

  const metrics = useMemo(() => {
    const recognizedCount = progressList.filter((p) => p.recognition_score >= 50 || p.reps >= 1).length;
    const producedCount = progressList.filter((p) => p.production_score >= 50).length;
    const total = Math.max(1, progressList.length);
    const recognizedPct = Math.min(100, Math.round((recognizedCount / total) * 100));
    const producedPct = Math.min(100, Math.round((producedCount / total) * 100));

    const now = Date.now();
    const d7 = reviewEvents.filter((e) => now - new Date(e.created_at).getTime() <= 7 * 86400000);
    const d30 = reviewEvents.filter((e) => now - new Date(e.created_at).getTime() <= 30 * 86400000);
    const recall7 = d7.length > 0 ? Math.round((d7.filter((e) => e.is_correct).length / d7.length) * 100) : 0;
    const recall30 = d30.length > 0 ? Math.round((d30.filter((e) => e.is_correct).length / d30.length) * 100) : 0;

    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    const activeThisMonth = settings.active_days.filter((d) => d.startsWith(currentMonthPrefix)).length;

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

  const currentMission = missions.find((m) => m.season_id === settings.current_season_id) ?? missions[0];
  const restDayLabels = settings.rest_days.map((d) => DAY_NAMES[d] ?? '').filter(Boolean);

  const handleSaveMission = async (dayMarker: 1 | 30 | 60 | 90) => {
    if (!currentMission || !draft.trim()) return;
    await saveMissionAttempt({
      id: `ma_${Date.now()}`,
      season_id: currentMission.season_id,
      day_marker: dayMarker,
      prompt_en: currentMission.prompt_en,
      user_response: draft.trim(),
      self_rating: 'ready',
      quiet_mode_used: quietMode,
      created_at: new Date().toISOString(),
    });
    setDraft('');
    setActiveMarker(null);
    setShowSample(false);
    onRefresh();
    onTriggerToast(`مأموریت روز ${toFaDigits(dayMarker)} ثبت شد.`);
  };

  const milestoneRows: { marker: 1 | 30 | 60 | 90; label: string; title: string; fallbackDesc: string }[] = [
    {
      marker: 1,
      label: 'روز ۱',
      title: 'مأموریت مبنا (معرفی کوتاه)',
      fallbackDesc: '۴ جملهٔ ساده با مکث · بدون ضبط',
    },
    {
      marker: 30,
      label: 'روز ۳۰',
      title: 'پایان فصل ۱ · معرفی یک‌دقیقه‌ای',
      fallbackDesc: `در مسیر تکمیل (${toFaDigits(seasonProgressPercent)}٪ آماده)`,
    },
    {
      marker: 60,
      label: 'روز ۶۰',
      title: 'پایان فصل ۲ · نقش‌آفرینی سفر و غذا',
      fallbackDesc: 'با پیشرفت فصل دوم فعال می‌شود',
    },
    {
      marker: 90,
      label: 'روز ۹۰',
      title: 'پایان فصل ۳ · روایت یک داستان واقعی',
      fallbackDesc: 'مقایسهٔ پیشرفت سه‌ماهه',
    },
  ];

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
          <Sparkles className="w-3.5 h-3.5 text-fuchsia-400" />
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
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Calendar className="w-4 h-4" />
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

      {/* Recognition vs Production Bridge */}
      <section className="joy-enter joy-delay-2 joy-card rounded-[28px] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold">فاصلهٔ شناخت تا گفتن</h2>
          <span className="text-[11px] font-bold text-violet-600 dark:text-fuchsia-300">
            رشد پیوسته
          </span>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-bold">
              <span>می‌شناسم (درک شنیداری و متن)</span>
              <span className="text-violet-600 dark:text-violet-300 tabular-nums">
                {toFaDigits(metrics.recognizedCount)} واژه
              </span>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden bg-zinc-100 dark:bg-white/12">
              <div
                className="h-full rounded-full bg-gradient-to-l from-violet-500 to-sky-400 transition-all duration-1000"
                style={{ width: `${Math.max(4, metrics.recognizedPct)}%` }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-bold">
              <span>می‌توانم بگویم (تولید فعال)</span>
              <span className="text-fuchsia-600 dark:text-fuchsia-300 tabular-nums">
                {toFaDigits(metrics.producedCount)} واژه
              </span>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden bg-zinc-100 dark:bg-white/12">
              <div
                className="h-full rounded-full bg-gradient-to-l from-fuchsia-500 to-pink-400 transition-all duration-1000"
                style={{ width: `${Math.max(4, metrics.producedPct)}%` }}
              />
            </div>
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
          هفتهٔ چهارم هر فصل، ورود واژهٔ تازه نصف می‌شود تا این دو نوار به هم نزدیک‌تر شوند.
        </p>
      </section>

      {/* Ability Mission Milestones + Interactive Log */}
      <section className="joy-enter joy-delay-3 joy-card rounded-[28px] p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold">مقایسهٔ مأموریت‌های توانایی</h2>
          {currentMission && (
            <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 truncate">
              {currentMission.title_fa}
            </span>
          )}
        </div>

        <div className="space-y-2.5">
          {milestoneRows.map((m) => {
            const latest = missionAttempts.find((a) => a.day_marker === m.marker);
            const isActive = m.marker === 30;
            const isOpen = activeMarker === m.marker;

            return (
              <div
                key={m.marker}
                className={`rounded-2xl p-3.5 border space-y-2.5 ${
                  isActive
                    ? 'bg-violet-500/10 border-violet-400/35 dark:bg-violet-500/20 dark:border-violet-400/40'
                    : 'bg-zinc-50/90 border-zinc-200/60 dark:bg-white/[0.05] dark:border-white/[0.08]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-black shrink-0 ${
                        latest
                          ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/22 dark:text-emerald-200'
                          : isActive
                          ? 'bg-fuchsia-500 text-white'
                          : 'bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                      }`}
                    >
                      {m.label}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold">{m.title}</p>
                      <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400 break-words">
                        {latest ? `«${latest.user_response}»` : m.fallbackDesc}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMarker(isOpen ? null : m.marker);
                      setShowSample(false);
                    }}
                    className="px-2.5 py-1 rounded-xl text-[10px] font-extrabold shrink-0 bg-zinc-200/80 text-zinc-700 hover:bg-violet-600 hover:text-white dark:bg-white/10 dark:text-zinc-200 transition active:scale-95"
                  >
                    {isOpen ? 'بستن' : latest ? 'به‌روزرسانی' : 'ثبت'}
                  </button>
                </div>

                {isOpen && currentMission && (
                  <div className="joy-pop space-y-2.5 pt-2 border-t border-zinc-200/70 dark:border-white/10">
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-300">
                      {currentMission.prompt_fa}
                    </p>
                    <textarea
                      dir="ltr"
                      rows={2}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder={currentMission.prompt_en}
                      className="font-en w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-white text-zinc-900 placeholder-zinc-400 border border-zinc-200 dark:bg-white/10 dark:text-white dark:border-white/10"
                    />
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setShowSample((v) => !v)}
                        className="text-[11px] font-bold text-violet-600 dark:text-fuchsia-300"
                      >
                        {showSample ? 'پنهان کردن نمونه' : 'دیدن نمونهٔ پاسخ'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveMission(m.marker)}
                        className="px-4 py-2 rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 text-xs font-extrabold active:scale-95 transition"
                      >
                        ثبت مأموریت
                      </button>
                    </div>
                    {showSample && (
                      <p dir="ltr" className="font-en text-[11px] rounded-xl p-2.5 bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 text-left">
                        {currentMission.sample_answer_en}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4-Week Seasons Roadmap */}
      <section className="joy-enter joy-delay-4 joy-card rounded-[28px] p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-extrabold">فصل‌های چهارهفته‌ای</h2>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            روز استراحت: {restDayLabels.length > 0 ? restDayLabels.join('، ') : 'ندارد'}
          </span>
        </div>

        <div className="space-y-3">
          {seasons.map((s) => {
            const isActive = s.id === settings.current_season_id;
            return (
              <div key={s.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isActive ? 'bg-fuchsia-500' : 'bg-zinc-300 dark:bg-zinc-600'
                      }`}
                    />
                    {s.title_fa}: {s.capability_fa}
                  </span>
                </div>
                {isActive && <StripedLiquidBar percent={seasonProgressPercent} height="h-2.5" />}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
