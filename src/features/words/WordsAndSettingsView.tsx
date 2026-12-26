import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Globe,
  Layers,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Upload,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { ItalianTtsSettingsCard } from '../../components/ItalianTtsSettingsCard';
import { StripedLiquidBar, ToggleSwitch } from '../../components/JoyVisuals';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import {
  NotificationPermissionStatus,
  getNotificationStatus,
  requestNotificationPermission,
  showLocalNotification,
} from '../../services/permissions';
import { db } from '../../data/db';
import {
  exportProgressBackup,
  importProgressBackup,
  updateSettings,
  upsertContentJson,
} from '../../data/repository';
import {
  COURSE_REGISTRY,
  CourseProfile,
  getCourseDataPaths,
  getCourseProfile,
  resolveCourseLangTag,
} from '../../domain/courses';
import { LexiconSearchIndex, searchLexicon } from '../../domain/lexiconIndex';
import { playPronunciation } from '../../services/audio';
import {
  CloudUser,
  clearCloudSession,
  getLastCloudSyncedAt,
  getStoredCloudUser,
  loginCloudAccount,
  registerCloudAccount,
  syncWithCloudflare,
} from '../../services/cloudflareSync';
import {
  AccentLocale,
  CourseRecord,
  QuietMode,
  ThemeMode,
  UserSettings,
  UserWordProgress,
  WordPronunciationRecord,
  WordRecord,
} from '../../types';
import { toFaDigits } from '../../utils/persian';

interface WordsAndSettingsViewProps {
  words: WordRecord[];
  lexiconIndex: LexiconSearchIndex;
  courses: CourseRecord[];
  activeCourse: CourseProfile;
  progressList: UserWordProgress[];
  settings: UserSettings;
  quietMode: QuietMode;
  isDark: boolean;
  soundEffects: boolean;
  onToggleSoundEffects: () => void;
  onOpenWord: (wordId: number) => void;
  onSwitchCourse: (courseId: string) => void;
  onSettingsChanged: (next: UserSettings) => void;
  onOpenOnboarding?: () => void;
  onDataChanged: () => void;
  onTriggerToast: (message: string) => void;
}

const WEEKDAY_REST_OPTIONS = [
  { jsDay: 6, label: 'ش' },
  { jsDay: 0, label: '۱ش' },
  { jsDay: 1, label: '۲ش' },
  { jsDay: 2, label: '۳ش' },
  { jsDay: 3, label: '۴ش' },
  { jsDay: 4, label: '۵ش' },
  { jsDay: 5, label: 'جمعه' },
];

const CEFR_LEVELS: { id: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'; label: string }[] = [
  { id: 'A1', label: 'مبتدی' },
  { id: 'A2', label: 'پایه' },
  { id: 'B1', label: 'متوسط' },
  { id: 'B2', label: 'فرامتوسط' },
  { id: 'C1', label: 'پیشرفته' },
  { id: 'C2', label: 'مسلط' },
];

type CefrFilter = 'all' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

function getCefrOrder(cefr: string): number {
  const idx = CEFR_LEVELS.findIndex((l) => l.id === cefr.toUpperCase());
  return idx >= 0 ? idx : CEFR_LEVELS.length;
}

function getWordStatusVisuals(status?: UserWordProgress['status']) {
  if (status === 'mastered_skip') {
    return {
      cardClass:
        'border border-emerald-400/50 bg-emerald-500/[0.08] dark:border-emerald-400/35 dark:bg-emerald-500/[0.14]',
      wordClass: 'text-emerald-800 dark:text-emerald-200',
      badgeLabel: 'بلدم',
      badgeClass:
        'bg-emerald-500/18 text-emerald-800 dark:bg-emerald-500/28 dark:text-emerald-100',
      showCheck: true,
    };
  }
  if (status === 'review') {
    return {
      cardClass:
        'border border-sky-400/45 bg-sky-500/[0.07] dark:border-sky-400/35 dark:bg-sky-500/[0.13]',
      wordClass: 'text-sky-900 dark:text-sky-200',
      badgeLabel: 'یادگرفته‌شده',
      badgeClass: 'bg-sky-500/18 text-sky-800 dark:bg-sky-500/28 dark:text-sky-100',
      showCheck: true,
    };
  }
  if (status === 'learning') {
    return {
      cardClass:
        'border border-violet-400/40 bg-violet-500/[0.06] dark:border-violet-400/35 dark:bg-violet-500/[0.12]',
      wordClass: 'text-violet-900 dark:text-violet-200',
      badgeLabel: 'در حال یادگیری',
      badgeClass:
        'bg-violet-500/15 text-violet-700 dark:bg-violet-500/25 dark:text-violet-200',
      showCheck: false,
    };
  }
  if (status === 'parked') {
    return {
      cardClass:
        'border border-amber-400/45 bg-amber-500/[0.07] dark:border-amber-400/35 dark:bg-amber-500/[0.12]',
      wordClass: 'text-amber-900 dark:text-amber-200',
      badgeLabel: 'سخت',
      badgeClass: 'bg-amber-500/18 text-amber-800 dark:bg-amber-500/25 dark:text-amber-100',
      showCheck: false,
    };
  }
  return {
    cardClass: 'joy-card',
    wordClass: '',
    badgeLabel: null,
    badgeClass: '',
    showCheck: false,
  };
}

export const WordsAndSettingsView: React.FC<WordsAndSettingsViewProps> = ({
  words,
  lexiconIndex,
  courses,
  activeCourse,
  progressList,
  settings,
  quietMode,
  isDark,
  soundEffects,
  onToggleSoundEffects,
  onOpenWord,
  onSwitchCourse,
  onSettingsChanged,
  onOpenOnboarding,
  onDataChanged,
  onTriggerToast,
}) => {
  const PAGE_SIZE = 40;
  const [subTab, setSubTab] = useState<'words' | 'settings'>('words');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'not_known' | 'learning' | 'mastered_skip' | 'parked'>('all');
  const [cefrFilter, setCefrFilter] = useState<CefrFilter>('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [notifStatus, setNotifStatus] = useState<NotificationPermissionStatus>(() =>
    getNotificationStatus()
  );

  const [ipaMap, setIpaMap] = useState<Map<number, { us: string; uk: string }>>(new Map());
  const [offlinePercent, setOfflinePercent] = useState(0);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(() => getStoredCloudUser());
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => getLastCloudSyncedAt());
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudName, setCloudName] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const contentInputRef = useRef<HTMLInputElement | null>(null);

  const progressMap = useMemo(
    () => new Map(progressList.map((p) => [p.word_id, p])),
    [progressList]
  );

  // Load real IPAs from Dexie once
  useEffect(() => {
    let active = true;
    const loadPronunciations = async () => {
      const prons: WordPronunciationRecord[] = await db.word_pronunciations.toArray();
      if (!active) return;
      const map = new Map<number, { us: string; uk: string }>();
      for (const p of prons) {
        const cur = map.get(p.word_id) ?? { us: '', uk: '' };
        if (p.locale === 'us' && p.ipa) cur.us = p.ipa;
        if (p.locale === 'uk' && p.ipa) cur.uk = p.ipa;
        map.set(p.word_id, cur);
      }
      setIpaMap(map);
    };
    void loadPronunciations();
    return () => {
      active = false;
    };
  }, [words.length]);

  const cefrStats = useMemo(() => {
    const counts = new Map<string, { total: number; learned: number }>();
    for (const lvl of CEFR_LEVELS) {
      counts.set(lvl.id, { total: 0, learned: 0 });
    }
    for (const w of words) {
      if (!settings.show_vulgar && w.is_vulgar) continue;
      const key = w.cefr.toUpperCase();
      const entry = counts.get(key) ?? { total: 0, learned: 0 };
      entry.total += 1;
      const prog = progressMap.get(w.id);
      if (prog && (prog.status === 'review' || prog.status === 'mastered_skip')) {
        entry.learned += 1;
      }
      counts.set(key, entry);
    }
    return counts;
  }, [words, progressMap, settings.show_vulgar]);

  const filteredWords = useMemo(() => {
    const list = searchLexicon(lexiconIndex, search, {
      showVulgar: settings.show_vulgar,
      predicate:
        filter === 'all' && cefrFilter === 'all'
          ? undefined
          : (w) => {
              if (cefrFilter !== 'all' && w.cefr.toUpperCase() !== cefrFilter) {
                return false;
              }
              if (filter === 'all') return true;
              const prog = progressMap.get(w.id);
              if (filter === 'not_known') return !prog || prog.status === 'new';
              if (filter === 'learning') {
                return Boolean(prog && (prog.status === 'learning' || prog.status === 'review'));
              }
              if (filter === 'mastered_skip') return prog?.status === 'mastered_skip';
              if (filter === 'parked') return prog?.status === 'parked';
              return true;
            },
    });
    if (!search.trim() && cefrFilter === 'all') {
      return [...list].sort((a, b) => {
        const oa = getCefrOrder(a.cefr);
        const ob = getCefrOrder(b.cefr);
        if (oa !== ob) return oa - ob;
        return a.rank_order - b.rank_order;
      });
    }
    return list;
  }, [lexiconIndex, progressMap, filter, cefrFilter, search, settings.show_vulgar]);

  const groupedVisibleWords = useMemo(() => {
    const visible = filteredWords.slice(0, visibleLimit);
    const groups: { cefr: string; label: string; items: WordRecord[] }[] = [];
    const map = new Map<string, { cefr: string; label: string; items: WordRecord[] }>();
    for (const w of visible) {
      const key = w.cefr.toUpperCase();
      let g = map.get(key);
      if (!g) {
        const meta = CEFR_LEVELS.find((l) => l.id === key);
        g = { cefr: key, label: meta?.label ?? 'سایر', items: [] };
        map.set(key, g);
        groups.push(g);
      }
      g.items.push(w);
    }
    return groups;
  }, [filteredWords, visibleLimit]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [search, filter, cefrFilter]);

  const getNextReviewLabel = (wordId: number): string => {
    const p = progressMap.get(wordId);
    if (!p) return 'جدید';
    if (p.status === 'parked') return 'درمان ویژه';
    if (p.status === 'mastered_skip') return 'چک ۳۰ روزه';
    if (!p.due_at) return 'در صف هوشمند';
    const diffDays = Math.max(0, Math.round((new Date(p.due_at).getTime() - Date.now()) / 86400000));
    if (diffDays <= 0) return 'امروز';
    if (diffDays === 1) return 'فردا';
    return `${toFaDigits(diffDays)} روز دیگر`;
  };

  const patchSettings = async (patch: Partial<UserSettings>, toastMsg?: string) => {
    const next = await updateSettings(patch);
    onSettingsChanged(next);
    if (toastMsg) onTriggerToast(toastMsg);
  };

  const toggleRestDay = (jsDay: number) => {
    const has = settings.rest_days.includes(jsDay);
    const next = has
      ? settings.rest_days.filter((d) => d !== jsDay)
      : [...settings.rest_days, jsDay];
    void patchSettings({ rest_days: next }, 'توازن بار FSRS بر اساس روز استراحت به‌روز شد');
  };

  const handlePrepareOffline = async () => {
    if (offlineBusy) return;
    setOfflineBusy(true);
    setOfflinePercent(15);
    try {
      const cache = 'caches' in window ? await caches.open('joy-offline-pack-v1') : null;
      const coursePaths = getCourseDataPaths(activeCourse.id);
      const targets = [
        coursePaths.indexUrl,
        '/icon.svg',
        '/pwa-192x192.png',
        '/pwa-512x512.png',
      ];
      try {
        const idxRes = await fetch(coursePaths.indexUrl);
        if (idxRes.ok) {
          const idxJson = (await idxRes.json()) as { packs?: Record<string, string> };
          for (const rel of Object.values(idxJson.packs ?? {})) {
            targets.push(coursePaths.packUrl(rel));
          }
        }
      } catch {
        // ignore if offline
      }
      for (let i = 0; i < targets.length; i++) {
        try {
          if (cache) await cache.add(targets[i]);
        } catch {
          // ignore individual cache misses
        }
        setOfflinePercent(Math.round(25 + ((i + 1) / targets.length) * 60));
      }
      // Also pre-warm first 12 word pronunciations for current course & accent
      const sampleWords = words.slice(0, 12);
      const langTag = resolveCourseLangTag(activeCourse.id, settings.accent);
      if (cache && navigator.onLine !== false) {
        for (const w of sampleWords) {
          try {
            await cache.add(
              `/api/pronounce?text=${encodeURIComponent(w.word)}&locale=${settings.accent}&lang=${encodeURIComponent(langTag)}`
            );
          } catch {
            // ignore
          }
        }
      }
      setOfflinePercent(100);
      onTriggerToast('بستهٔ آفلاین فصل ۱ آمادهٔ استفاده بدون اینترنت شد!');
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleExportBackup = async () => {
    const json = await exportProgressBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `joy-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onTriggerToast('نسخهٔ پشتیبان پیشرفت (JSON) دانلود شد.');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importProgressBackup(text);
      onDataChanged();
      onTriggerToast(`پشتیبان بازیابی شد (${toFaDigits(res.restoredProgressCount)} رکورد).`);
    } catch (err) {
      onTriggerToast(err instanceof Error ? err.message : 'خطا در خواندن فایل پشتیبان.');
    } finally {
      e.target.value = '';
    }
  };

  const handleUpsertContent = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await upsertContentJson(parsed);
      onDataChanged();
      const targetCourse = getCourseProfile(res.courseId);
      setSyncNotice(
        `دورهٔ ${targetCourse.codeBadge} به‌روز شد: ${toFaDigits(res.importedCount)} واژه (پیشرفت‌ها دست‌نخورده ماندند).`
      );
      onTriggerToast(`${toFaDigits(res.importedCount)} واژه در دورهٔ ${targetCourse.nativeName} ثبت شد.`);
    } catch (err) {
      onTriggerToast(err instanceof Error ? err.message : 'خطا در به‌روزرسانی فایل JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4">
      {/* Liquid Glass Segmented Switcher */}
      <div className="joy-enter joy-glass p-1.5 rounded-full grid grid-cols-2 gap-1">
        {[
          { id: 'words' as const, label: `بانک واژگان (${toFaDigits(words.length)})` },
          { id: 'settings' as const, label: 'تنظیمات و آفلاین' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`py-2.5 rounded-full text-xs font-extrabold transition-all duration-300 ${
              subTab === t.id
                ? 'bg-zinc-900 text-white shadow dark:bg-white dark:text-zinc-950'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'words' ? (
        <div key="sub-words" className="joy-enter space-y-3.5">
          {/* Search Input */}
          <div className="joy-card rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5">
            <Search className="w-4 h-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جست‌وجوی کلمه انگلیسی یا معنی فارسی..."
              className="w-full bg-transparent text-xs font-medium outline-none text-zinc-900 placeholder-zinc-400 dark:text-white dark:placeholder-zinc-400"
            />
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {[
              { id: 'all' as const, label: 'همه' },
              { id: 'not_known' as const, label: 'بلد نیستم' },
              { id: 'learning' as const, label: 'در حال یادگیری' },
              { id: 'mastered_skip' as const, label: 'بلدم' },
              { id: 'parked' as const, label: 'سخت / کنارگذاشته' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition active:scale-95 shrink-0 ${
                  filter === f.id
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'bg-white text-zinc-600 border border-zinc-200/80 dark:bg-white/10 dark:text-zinc-200 dark:border-white/10'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* CEFR Level Section Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setCefrFilter('all')}
              className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold whitespace-nowrap transition active:scale-95 shrink-0 ${
                cefrFilter === 'all'
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 shadow-sm'
                  : 'bg-white text-zinc-600 border border-zinc-200/80 dark:bg-white/10 dark:text-zinc-200 dark:border-white/10'
              }`}
            >
              همهٔ سطوح
            </button>
            {CEFR_LEVELS.map((lvl) => {
              const stat = cefrStats.get(lvl.id) ?? { total: 0, learned: 0 };
              const active = cefrFilter === lvl.id;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setCefrFilter(lvl.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold whitespace-nowrap transition active:scale-95 shrink-0 tabular-nums ${
                    active
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'bg-white text-zinc-600 border border-zinc-200/80 dark:bg-white/10 dark:text-zinc-200 dark:border-white/10'
                  }`}
                >
                  <span className="font-en">{lvl.id}</span>
                  <span className="opacity-75 mr-1">
                    {toFaDigits(stat.learned)}/{toFaDigits(stat.total)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Color Legend */}
          <div className="flex items-center gap-3 flex-wrap px-1 text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/70" />
              بلدم
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-500/70" />
              یادگرفته‌شده
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-violet-500/70" />
              در حال یادگیری
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500/70" />
              سخت
            </span>
          </div>

          {/* Word Cards Grouped by CEFR Level */}
          <div className="space-y-4">
            {groupedVisibleWords.map((group) => {
              const stat = cefrStats.get(group.cefr) ?? { total: group.items.length, learned: 0 };
              return (
                <section key={group.cefr} className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <span className="font-en text-xs font-black px-2.5 py-0.5 rounded-full bg-zinc-900 text-white dark:bg-white dark:text-zinc-950">
                        {group.cefr}
                      </span>
                      <span className="text-xs font-bold text-zinc-600 dark:text-zinc-300">
                        {group.label}
                      </span>
                    </div>
                    <span className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {toFaDigits(stat.learned)} یادگرفته‌شده از {toFaDigits(stat.total)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                    {group.items.map((w) => {
                      const prog = progressMap.get(w.id);
                      const ipas = ipaMap.get(w.id);
                      const shownIpa =
                        (settings.accent === 'uk' ? ipas?.uk : ipas?.us) ||
                        ipas?.us ||
                        ipas?.uk ||
                        '';
                      const isExact = w.cefr_confidence === 'exact_word';
                      const visuals = getWordStatusVisuals(prog?.status);

                      return (
                        <div
                          key={w.id}
                          onClick={() => onOpenWord(w.id)}
                          className={`${visuals.cardClass} cursor-pointer rounded-[24px] p-4 flex items-center justify-between gap-3 transition duration-200 active:scale-[0.97] hover:-translate-y-0.5`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                dir={activeCourse.textDirection}
                                className={`font-en text-base font-black ${visuals.wordClass}`}
                              >
                                {w.word}
                              </span>
                              {shownIpa && (
                                <span
                                  dir="ltr"
                                  className="font-en text-[11px] text-zinc-500 dark:text-zinc-400"
                                >
                                  {shownIpa}
                                </span>
                              )}
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  isExact
                                    ? 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/22 dark:text-sky-200'
                                    : 'bg-zinc-200/80 text-zinc-600 dark:bg-white/12 dark:text-zinc-300'
                                }`}
                              >
                                {isExact ? w.cefr : `~${w.cefr} تخمینی`}
                              </span>
                              {visuals.badgeLabel && (
                                <span
                                  className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${visuals.badgeClass}`}
                                >
                                  {visuals.showCheck && <Check className="w-3 h-3" />}
                                  <span>{visuals.badgeLabel}</span>
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-semibold truncate text-zinc-600 dark:text-zinc-300">
                              {w.translation_fa}
                            </p>
                            <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                              مرور بعدی: {getNextReviewLabel(w.id)}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void playPronunciation({
                                text: w.word,
                                preferredLocale: settings.accent,
                                langTag: resolveCourseLangTag(activeCourse.id, settings.accent),
                                supportsLocalExampleTts: activeCourse.supportsLocalExampleTts,
                                quietMode,
                              });
                            }}
                            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition bg-violet-500/12 text-violet-600 dark:bg-violet-500/22 dark:text-fuchsia-300"
                            aria-label={`پخش تلفظ ${w.word}`}
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          {filteredWords.length > visibleLimit && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="joy-glass px-5 py-2.5 rounded-full text-xs font-extrabold text-violet-700 dark:text-violet-200 active:scale-95 transition"
              >
                نمایش {toFaDigits(Math.min(PAGE_SIZE, filteredWords.length - visibleLimit))} واژهٔ دیگر از{' '}
                {toFaDigits(filteredWords.length - visibleLimit)} باقی‌مانده
              </button>
            </div>
          )}

          {filteredWords.length === 0 && (
            <div className="joy-card rounded-[24px] p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              واژه‌ای با این فیلتر پیدا نشد.
            </div>
          )}
        </div>
      ) : (
        /* ==================== SETTINGS SUB-TAB ==================== */
        <div key="sub-settings" className="joy-enter grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {/* Appearance & Liquid Glass Performance */}
          <section className="joy-card rounded-[26px] p-4 space-y-3.5">
            <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
              ظاهر و حس Liquid Glass
            </h3>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {isDark ? (
                  <Moon className="w-4 h-4 text-violet-300" />
                ) : (
                  <Sun className="w-4 h-4 text-amber-500" />
                )}
                <span className="text-xs font-bold">حالت تیره (Dark Mode)</span>
              </div>
              <ToggleSwitch
                checked={isDark}
                label="تغییر حالت تیره"
                onChange={() =>
                  void patchSettings({ theme: isDark ? 'light' : 'dark' })
                }
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {(
                [
                  { id: 'light', label: 'روشن' },
                  { id: 'dark', label: 'تیره' },
                  { id: 'system', label: 'سیستم' },
                ] as { id: ThemeMode; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void patchSettings({ theme: t.id })}
                  className={`py-2 rounded-xl text-[11px] font-bold transition active:scale-95 ${
                    settings.theme === t.id
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 text-sky-400" />
                <div>
                  <span className="text-xs font-bold block">کاهش افکت شیشه و حرکت</span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    روان‌تر روی دستگاه‌های ضعیف‌تر
                  </span>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.reduced_motion}
                label="کاهش افکت شیشه و حرکت"
                onChange={() =>
                  void patchSettings({ reduced_motion: !settings.reduced_motion })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-fuchsia-400" />
                <span className="text-xs font-bold">گام موسیقی آرام برای پاسخ درست</span>
              </div>
              <ToggleSwitch
                checked={soundEffects}
                label="گام موسیقی آرام"
                onChange={onToggleSoundEffects}
              />
            </div>
          </section>

          {/* Languages & Courses Infrastructure */}
          <section className="joy-card rounded-[26px] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
                  زبان‌ها و دوره‌ها
                </h3>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  پیشرفت هر زبان کاملاً جداگانه ذخیره می‌شود
                </p>
              </div>
              <Globe className="w-4 h-4 text-violet-500 dark:text-violet-300 shrink-0" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(courses.length > 0
                ? courses
                : [
                    {
                      id: activeCourse.id,
                      source_language: activeCourse.sourceLanguage,
                      target_language: activeCourse.targetLanguage,
                      title_fa: activeCourse.titleFa,
                      content_version: settings.content_version,
                    },
                  ]
              ).map((c) => {
                const profile = getCourseProfile(c.id);
                const isCurrent = c.id === activeCourse.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => !isCurrent && onSwitchCourse(c.id)}
                    className={`p-3 rounded-2xl text-right border transition active:scale-95 ${
                      isCurrent
                        ? 'bg-violet-500/12 border-violet-500/50 text-violet-900 dark:bg-violet-500/22 dark:border-violet-400/55 dark:text-white'
                        : 'bg-zinc-50 border-zinc-200/70 text-zinc-700 dark:bg-white/[0.05] dark:border-white/10 dark:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-en text-[11px] font-black">{profile.codeBadge}</span>
                      {isCurrent ? (
                        <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-300">
                          فعال
                        </span>
                      ) : profile.bundledWordCount ? (
                        <span className="text-[9px] font-bold text-violet-600 dark:text-violet-300">
                          {toFaDigits(profile.bundledWordCount)} واژه
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs font-extrabold mt-1 truncate">{profile.nativeName}</p>
                    <p className="text-[10px] opacity-75 truncate">{c.title_fa}</p>
                  </button>
                );
              })}
            </div>

            <div className="pt-1 border-t border-zinc-200/70 dark:border-white/10 space-y-2">
              <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                زبان‌های آمادهٔ افزودن (فایل JSON نسخهٔ ۴ با lang مربوطه):
              </p>
              <div className="flex items-center gap-1.5 flex-wrap">
                {COURSE_REGISTRY.filter(
                  (reg) => !courses.some((c) => c.id === reg.id) && reg.id !== activeCourse.id
                ).map((reg) => (
                  <span
                    key={reg.id}
                    className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                  >
                    {reg.nativeName} ({reg.codeBadge})
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => contentInputRef.current?.click()}
                className="w-full py-2 rounded-xl text-[11px] font-bold bg-violet-500/10 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200 active:scale-95 transition"
              >
                افزودن بستهٔ زبان جدید (JSON)
              </button>
            </div>
          </section>

          {/* Accent Preference */}
          <section className="joy-card rounded-[26px] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
                لهجهٔ تلفظ ({activeCourse.nativeName})
              </h3>
              <Globe className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'us', title: activeCourse.accentLabels.primary, note: 'فایل a / سرور تلفظ' },
                  { id: 'uk', title: activeCourse.accentLabels.secondary, note: 'فایل ak / صدای دستگاه' },
                ] as { id: AccentLocale; title: string; note: string }[]
              ).map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() =>
                    void patchSettings({ accent: loc.id }, `لهجه روی ${loc.title} تنظیم شد`)
                  }
                  className={`p-3 rounded-2xl text-right border transition active:scale-95 ${
                    settings.accent === loc.id
                      ? 'bg-violet-500/12 border-violet-500/50 text-violet-800 dark:bg-violet-500/22 dark:border-violet-400/55 dark:text-violet-100'
                      : 'bg-zinc-50 border-zinc-200/70 text-zinc-700 dark:bg-white/[0.05] dark:border-white/10 dark:text-zinc-200'
                  }`}
                >
                  <p className="text-xs font-extrabold">{loc.title}</p>
                  <p className="text-[10px] opacity-80 mt-0.5">{loc.note}</p>
                </button>
              ))}
            </div>
          </section>

          {/* Profile Name & Voice Engine Selector */}
          <section className="joy-card rounded-[26px] p-4 space-y-3 lg:col-span-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
                  پروفایل و موتور صدا
                </h3>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  نام نمایشی: <span className="font-bold text-zinc-800 dark:text-zinc-100">{settings.display_name || 'ثبت نشده'}</span> · موتور فعال:{' '}
                  <span className="font-bold text-violet-600 dark:text-fuchsia-300">
                    {settings.voice_engine === 'kitten-nano' ? 'Kitten TTS 2 Nano (آفلاین)' : 'صدای دستگاه (۰ MB)'}
                  </span>
                </p>
              </div>
              {onOpenOnboarding && (
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="px-3.5 py-2 rounded-xl text-[11px] font-bold bg-violet-500/12 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200 active:scale-95 transition"
                >
                  تغییر نام / انتخاب دوبارهٔ موتور صدا
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  void patchSettings({ voice_engine: 'device' }, 'موتور صدا روی صدای دستگاه (۰ MB) تنظیم شد.')
                }
                className={`p-3 rounded-2xl text-right border transition active:scale-95 ${
                  (settings.voice_engine ?? 'device') === 'device'
                    ? 'bg-emerald-500/12 border-emerald-500/50 text-emerald-900 dark:bg-emerald-500/20 dark:border-emerald-400/55 dark:text-emerald-100'
                    : 'bg-zinc-50 border-zinc-200/70 text-zinc-700 dark:bg-white/[0.05] dark:border-white/10 dark:text-zinc-200'
                }`}
              >
                <p className="text-xs font-extrabold">صدای دستگاه</p>
                <p className="text-[10px] opacity-80 mt-0.5">۰ MB · فوری بدون دانلود</p>
              </button>
              <button
                type="button"
                onClick={() =>
                  void patchSettings({ voice_engine: 'kitten-nano' }, 'موتور صدا روی Kitten TTS 2 Nano تنظیم شد.')
                }
                className={`p-3 rounded-2xl text-right border transition active:scale-95 ${
                  settings.voice_engine === 'kitten-nano'
                    ? 'bg-violet-500/12 border-violet-500/50 text-violet-900 dark:bg-violet-500/22 dark:border-violet-400/55 dark:text-white'
                    : 'bg-zinc-50 border-zinc-200/70 text-zinc-700 dark:bg-white/[0.05] dark:border-white/10 dark:text-zinc-200'
                }`}
              >
                <p className="text-xs font-extrabold">Kitten TTS 2 Nano</p>
                <p className="text-[10px] opacity-80 mt-0.5">آفلاین · ۲۴kHz (EN / IT)</p>
              </button>
            </div>
          </section>

          {/* Language-specific Kitten TTS 2 Nano Card (only when user selects kitten-nano engine) */}
          {settings.voice_engine === 'kitten-nano' && (
            <ItalianTtsSettingsCard
              lang={activeCourse.sourceLanguage === 'it' ? 'it' : 'en'}
              selectedEnglishVoice={settings.english_voice}
              selectedVoice={settings.italian_voice}
              quietMode={quietMode}
              onSelectEnglishVoice={(voice) => void patchSettings({ english_voice: voice })}
              onSelectVoice={(voice) => void patchSettings({ italian_voice: voice })}
              onTriggerToast={onTriggerToast}
            />
          )}

          {/* Rest Days & 4 AM Day Boundary */}
          <section className="joy-card rounded-[26px] p-4 space-y-3.5">
            <div>
              <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
                روزهای استراحت و توازن بار
              </h3>
              <p className="text-[11px] mt-0.5 text-zinc-500 dark:text-zinc-400">
                مرورهای روز استراحت خودکار پخش می‌شوند تا فردایش سنگین نشود.
              </p>
            </div>
            <div className="flex items-center justify-between gap-1">
              {WEEKDAY_REST_OPTIONS.map((d) => {
                const isRest = settings.rest_days.includes(d.jsDay);
                return (
                  <button
                    key={d.jsDay}
                    type="button"
                    onClick={() => toggleRestDay(d.jsDay)}
                    className={`flex-1 py-2 rounded-xl text-[11px] font-extrabold transition active:scale-90 ${
                      isRest
                        ? 'bg-emerald-500 text-white shadow-sm'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.08] dark:text-zinc-300'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t flex items-center justify-between border-zinc-200/70 dark:border-white/10">
              <div>
                <p className="text-xs font-bold">مرز شروع روز یادگیری</p>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  تمرین نیمه‌شب به حساب همان روز بیداری
                </p>
              </div>
              <select
                value={settings.day_boundary_hour}
                onChange={(e) =>
                  void patchSettings({ day_boundary_hour: Number(e.target.value) })
                }
                className="font-en rounded-xl px-2.5 py-1.5 text-xs font-bold outline-none border bg-zinc-100 text-zinc-900 border-zinc-200 dark:bg-[#222534] dark:text-white dark:border-white/15"
              >
                <option value={3}>03:00</option>
                <option value={4}>04:00</option>
                <option value={5}>05:00</option>
              </select>
            </div>

            <div className="pt-2 border-t flex items-center justify-between gap-2 border-zinc-200/70 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-fuchsia-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold">فقط یک یادآوری آرام روزانه</p>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    ساعت {toFaDigits(settings.reminder_hour)}:۰۰ ·{' '}
                    {notifStatus === 'granted'
                      ? 'مجوز اعلان فعال است'
                      : notifStatus === 'denied'
                      ? 'مسدود شده در تنظیمات مرورگر'
                      : notifStatus === 'unsupported'
                      ? 'این مرورگر از اعلان پشتیبانی نمی‌کند'
                      : 'با فعال کردن، اجازهٔ اعلان گرفته می‌شود'}
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.reminder_enabled && notifStatus === 'granted'}
                label="یادآوری آرام روزانه"
                onChange={() => {
                  const turningOn = !(settings.reminder_enabled && notifStatus === 'granted');
                  if (!turningOn) {
                    void patchSettings({ reminder_enabled: false }, 'یادآوری روزانه خاموش شد.');
                    return;
                  }
                  void requestNotificationPermission().then(async (status) => {
                    setNotifStatus(status);
                    if (status === 'granted') {
                      await patchSettings(
                        { reminder_enabled: true },
                        'یادآوری روزانه فعال شد.'
                      );
                      void showLocalNotification(
                        'یادآوری آرام joy فعال شد',
                        `هر روز ساعت ${toFaDigits(settings.reminder_hour)}:۰۰ یک یادآوری کوتاه دریافت می‌کنی.`
                      );
                    } else if (status === 'denied') {
                      await patchSettings({ reminder_enabled: false });
                      onTriggerToast(
                        'مجوز اعلان رد شده است؛ از آیکون قفل کنار آدرس مرورگر اجازهٔ اعلان را فعال کن.'
                      );
                    } else if (status === 'default') {
                      await patchSettings({ reminder_enabled: false });
                      onTriggerToast('اجازهٔ اعلان داده نشد؛ هر زمان خواستی دوباره امتحان کن.');
                    } else {
                      await patchSettings({ reminder_enabled: false });
                      onTriggerToast('این مرورگر از اعلان پشتیبانی نمی‌کند.');
                    }
                  });
                }}
              />
            </div>
          </section>

          {/* Real Offline Pack, Backup & Upsert JSON */}
          <section className="joy-card rounded-[26px] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <WifiOff className="w-4 h-4 text-emerald-400" />
                <h3 className="text-xs font-extrabold">بستهٔ آفلاین واقعی و پشتیبان</h3>
              </div>
              <span className="text-xs font-black text-emerald-600 dark:text-emerald-300 tabular-nums">
                {toFaDigits(offlinePercent)}٪ کش‌شده
              </span>
            </div>

            <StripedLiquidBar percent={offlinePercent} height="h-2.5" />

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void handlePrepareOffline()}
                disabled={offlineBusy}
                className="flex-1 min-w-[160px] py-2.5 px-3 rounded-2xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-50 bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {offlinePercent >= 100
                    ? 'فصل ۱ کاملاً آمادهٔ سفر است'
                    : offlineBusy
                    ? 'در حال کش صدا و داده...'
                    : 'آماده‌سازی آفلاین قبل از سفر'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="px-3.5 py-2.5 rounded-2xl text-xs font-bold transition active:scale-95 bg-zinc-100 text-zinc-800 dark:bg-white/10 dark:text-zinc-100 dark:border dark:border-white/10"
              >
                پشتیبان
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap pt-1">
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json"
                onChange={(e) => void handleImportBackup(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 active:scale-95 transition"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>بازیابی پشتیبان</span>
              </button>

              <input
                ref={contentInputRef}
                type="file"
                accept="application/json"
                onChange={(e) => void handleUpsertContent(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => contentInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 active:scale-95 transition"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>به‌روزرسانی JSON واژگان</span>
              </button>

              <PWAInstallButton compact />
            </div>

            {syncNotice && (
              <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-300">{syncNotice}</p>
            )}

            <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
              وضعیت همگام‌سازی ابری:{' '}
              {cloudUser ? `متصل به کلادفلر (${cloudUser.email})` : 'حالت آفلاین محلی (IndexedDB)'}
            </p>
          </section>

          {/* Cloudflare Account & D1 Sync */}
          <section className="joy-card rounded-[26px] p-4 space-y-3 lg:col-span-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-sky-400" />
                <h3 className="text-xs font-extrabold">حساب کاربری و اتصال به کلادفلر</h3>
              </div>
              {cloudUser && lastSyncedAt && (
                <span className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                  آخرین همگام‌سازی: {new Date(lastSyncedAt).toLocaleString('fa-IR')}
                </span>
              )}
            </div>

            {cloudUser ? (
              <div className="space-y-3">
                <div className="rounded-2xl px-3.5 py-2.5 bg-sky-500/10 border border-sky-400/20 flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-xs font-extrabold text-zinc-900 dark:text-white">{cloudUser.name}</p>
                    <p className="font-en text-[11px] text-zinc-600 dark:text-zinc-300">{cloudUser.email}</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    متصل به Cloudflare D1
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={async () => {
                      setCloudBusy(true);
                      setCloudError(null);
                      try {
                        const res = await syncWithCloudflare();
                        setLastSyncedAt(res.syncedAt);
                        onDataChanged();
                        onTriggerToast(
                          `همگام‌سازی انجام شد (${toFaDigits(res.progressCount)} واژه).`
                        );
                      } catch (err) {
                        const msg = err instanceof Error ? err.message : 'خطا در همگام‌سازی.';
                        setCloudError(msg);
                        if (!getStoredCloudUser()) setCloudUser(null);
                        onTriggerToast(msg);
                      } finally {
                        setCloudBusy(false);
                      }
                    }}
                    className="flex-1 min-w-[160px] py-2.5 px-3 rounded-2xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-50 bg-sky-600 text-white"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${cloudBusy ? 'animate-spin' : ''}`} />
                    <span>{cloudBusy ? 'در حال همگام‌سازی...' : 'همگام‌سازی با کلادفلر'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={() => {
                      clearCloudSession();
                      setCloudUser(null);
                      setLastSyncedAt(null);
                      setCloudError(null);
                      onTriggerToast('از حساب کلادفلر خارج شدید (داده‌های محلی حفظ شدند).');
                    }}
                    className="px-3.5 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 active:scale-95 transition bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>خروج</span>
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCloudBusy(true);
                  setCloudError(null);
                  try {
                    const user =
                      authMode === 'register'
                        ? await registerCloudAccount(cloudEmail, cloudPassword, cloudName)
                        : await loginCloudAccount(cloudEmail, cloudPassword);
                    setCloudUser(user);
                    setCloudPassword('');
                    const syncRes = await syncWithCloudflare({ pullFirst: authMode === 'login' });
                    setLastSyncedAt(syncRes.syncedAt);
                    onDataChanged();
                    onTriggerToast(
                      authMode === 'register'
                        ? 'حساب کلادفلر ساخته و داده‌ها ذخیره شدند!'
                        : 'ورود و همگام‌سازی با کلادفلر انجام شد!'
                    );
                  } catch (err) {
                    setCloudError(err instanceof Error ? err.message : 'خطا در اتصال به کلادفلر.');
                  } finally {
                    setCloudBusy(false);
                  }
                }}
                className="space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-100 dark:bg-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setCloudError(null);
                    }}
                    className={`py-1.5 rounded-xl text-[11px] font-bold transition ${
                      authMode === 'login'
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-white/15 dark:text-white'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    ورود به حساب
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setCloudError(null);
                    }}
                    className={`py-1.5 rounded-xl text-[11px] font-bold transition ${
                      authMode === 'register'
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-white/15 dark:text-white'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    ساخت حساب جدید
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {authMode === 'register' && (
                    <input
                      type="text"
                      value={cloudName}
                      onChange={(e) => setCloudName(e.target.value)}
                      placeholder="نام (اختیاری)"
                      className="rounded-xl px-3 py-2 text-xs outline-none border bg-zinc-50 border-zinc-200 text-zinc-900 dark:bg-white/[0.06] dark:border-white/10 dark:text-white sm:col-span-2"
                    />
                  )}
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={cloudEmail}
                    onChange={(e) => setCloudEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="font-en rounded-xl px-3 py-2 text-xs outline-none border bg-zinc-50 border-zinc-200 text-zinc-900 dark:bg-white/[0.06] dark:border-white/10 dark:text-white"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    dir="ltr"
                    value={cloudPassword}
                    onChange={(e) => setCloudPassword(e.target.value)}
                    placeholder="رمز عبور (حداقل ۶ کاراکتر)"
                    className="rounded-xl px-3 py-2 text-xs outline-none border bg-zinc-50 border-zinc-200 text-zinc-900 dark:bg-white/[0.06] dark:border-white/10 dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={cloudBusy}
                  className="w-full py-2.5 rounded-2xl text-xs font-extrabold active:scale-95 transition disabled:opacity-50 bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                >
                  {cloudBusy
                    ? 'در حال اتصال...'
                    : authMode === 'register'
                    ? 'ثبت‌نام و ذخیره در کلادفلر'
                    : 'ورود و همگام‌سازی با کلادفلر'}
                </button>
              </form>
            )}

            {cloudError && (
              <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{cloudError}</p>
            )}
          </section>

          {/* Content Filter & Advanced Settings */}
          <section className="joy-card rounded-[26px] p-4 space-y-3 lg:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">پنهان کردن کلمات رکیک</span>
              <ToggleSwitch
                checked={!settings.show_vulgar}
                label="پنهان کردن کلمات رکیک"
                onChange={() =>
                  void patchSettings({ show_vulgar: !settings.show_vulgar })
                }
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAdvanced((a) => !a)}
              className="w-full pt-2 border-t flex items-center justify-between text-xs font-bold border-zinc-200/70 text-zinc-500 dark:border-white/10 dark:text-zinc-300"
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>تنظیمات پیشرفته (سقف کلمه جدید)</span>
              </span>
              {showAdvanced ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {showAdvanced && (
              <div className="joy-pop pt-2 border-t border-zinc-200/70 dark:border-white/10 flex items-center justify-between gap-3 flex-wrap">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-zinc-700 dark:text-zinc-200">
                    تعداد کلمهٔ تازه در هر جلسه
                  </p>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    در حالت «معمولی»، هر روز این تعداد کلمهٔ جدید یاد می‌گیری.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {[3, 5, 7].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => void patchSettings({ new_words_cap_normal: n })}
                      className={`px-3 h-8 rounded-xl text-xs font-black transition active:scale-90 tabular-nums ${
                        settings.new_words_cap_normal === n
                          ? 'bg-violet-600 text-white shadow-sm'
                          : 'bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200'
                      }`}
                    >
                      {toFaDigits(n)} کلمه
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
