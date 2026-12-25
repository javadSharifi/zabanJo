import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Globe,
  List,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { LookupTermRequest } from '../../components/WordDetailSheet';
import { db } from '../../data/db';
import { LexiconSearchIndex, lookupWordIdByTerm } from '../../domain/lexiconIndex';
import {
  findActiveCueIndex,
  formatVideoTime,
  isWordKnownInSubtitle,
  parseSubtitleText,
  readSubtitleFileText,
  SubtitleCue,
  tokenizeSubtitleLine,
} from '../../domain/subtitles';
import { MovieItemRecord, UserSettings, UserWordProgress } from '../../types';
import { toFaDigits } from '../../utils/persian';

interface MovieViewProps {
  settings: UserSettings;
  courseLabel: string;
  sourceLangCode: string;
  lexiconIndex: LexiconSearchIndex;
  progressMap: Map<number, UserWordProgress>;
  wordSheetOpen: boolean;
  onOpenWord: (wordId: number) => void;
  onLookupTerm: (req: LookupTermRequest) => void;
  onClose: () => void;
  onTriggerToast: (message: string, undoAction?: (() => void) | null) => void;
}

type FontSizePreset = 'sm' | 'md' | 'lg';
const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;

const FONT_SIZE_CLASSES: Record<FontSizePreset, { primary: string; persian: string }> = {
  sm: { primary: 'text-sm sm:text-base', persian: 'text-xs sm:text-sm' },
  md: { primary: 'text-base sm:text-xl', persian: 'text-sm sm:text-base' },
  lg: { primary: 'text-lg sm:text-2xl', persian: 'text-base sm:text-lg' },
};

const createMovieId = () => `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const MovieView: React.FC<MovieViewProps> = ({
  settings,
  courseLabel,
  sourceLangCode,
  lexiconIndex,
  progressMap,
  wordSheetOpen,
  onOpenWord,
  onLookupTerm,
  onClose,
  onTriggerToast,
}) => {
  const courseId = settings.current_course_id || 'en-fa';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const primarySubInputRef = useRef<HTMLInputElement | null>(null);
  const persianSubInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const resumeOnSheetCloseRef = useRef<boolean>(false);
  const prevSheetOpenRef = useRef<boolean>(wordSheetOpen);
  const lastSavedPosRef = useRef<number>(0);

  // Recent movies library
  const [recentMovies, setRecentMovies] = useState<MovieItemRecord[]>([]);
  const [activeMovie, setActiveMovie] = useState<MovieItemRecord | null>(null);
  const [pendingMovieForFile, setPendingMovieForFile] = useState<MovieItemRecord | null>(null);

  // Source picker UI
  const [sourceTab, setSourceTab] = useState<'file' | 'url'>('file');
  const [urlInput, setUrlInput] = useState('');
  const [urlTitleInput, setUrlTitleInput] = useState('');
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Staged subtitles (can be loaded before or during playback)
  const [primarySubName, setPrimarySubName] = useState<string | null>(null);
  const [primarySubRaw, setPrimarySubRaw] = useState<string | null>(null);
  const [persianSubName, setPersianSubName] = useState<string | null>(null);
  const [persianSubRaw, setPersianSubRaw] = useState<string | null>(null);

  // Subtitle toggles & display
  const [showPrimarySub, setShowPrimarySub] = useState(true);
  const [showPersianSub, setShowPersianSub] = useState(true);
  const [highlightUnknown, setHighlightUnknown] = useState(true);
  const [primaryOffsetSec, setPrimaryOffsetSec] = useState(0);
  const [persianOffsetSec, setPersianOffsetSec] = useState(0);
  const [fontSize, setFontSize] = useState<FontSizePreset>('md');
  const [showTranscript, setShowTranscript] = useState(false);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Load recent movies from IndexedDB
  const loadRecentMovies = useCallback(async () => {
    const items = await db.movie_items
      .where('course_id')
      .equals(courseId)
      .toArray();
    items.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    setRecentMovies(items.slice(0, 12));
  }, [courseId]);

  useEffect(() => {
    void loadRecentMovies();
  }, [loadRecentMovies]);

  // Revoke any local object URL on unmount
  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-resume playback when WordDetailSheet closes if user tapped a word while playing
  useEffect(() => {
    const wasOpen = prevSheetOpenRef.current;
    prevSheetOpenRef.current = wordSheetOpen;
    if (wasOpen && !wordSheetOpen && resumeOnSheetCloseRef.current) {
      resumeOnSheetCloseRef.current = false;
      const v = videoRef.current;
      if (v) {
        void v.play().catch(() => {
          // ignore autoplay restriction
        });
      }
    }
  }, [wordSheetOpen]);

  // Persist current movie record helper
  const persistMovie = useCallback(
    async (record: MovieItemRecord) => {
      await db.movie_items.put(record);
      setActiveMovie(record);
      setRecentMovies((prev) => {
        const rest = prev.filter((item) => item.id !== record.id);
        return [record, ...rest].slice(0, 12);
      });
    },
    []
  );

  // Parsed subtitle cues
  const primaryCues = useMemo<SubtitleCue[]>(
    () => (primarySubRaw ? parseSubtitleText(primarySubRaw) : []),
    [primarySubRaw]
  );

  const persianCues = useMemo<SubtitleCue[]>(
    () => (persianSubRaw ? parseSubtitleText(persianSubRaw) : []),
    [persianSubRaw]
  );

  const activePrimaryIdx = useMemo(
    () => (primaryCues.length > 0 ? findActiveCueIndex(primaryCues, currentTime - primaryOffsetSec) : -1),
    [primaryCues, currentTime, primaryOffsetSec]
  );

  const activePersianIdx = useMemo(
    () => (persianCues.length > 0 ? findActiveCueIndex(persianCues, currentTime - persianOffsetSec) : -1),
    [persianCues, currentTime, persianOffsetSec]
  );

  const activePrimaryCue = activePrimaryIdx >= 0 ? primaryCues[activePrimaryIdx] : null;
  const activePersianCue = activePersianIdx >= 0 ? persianCues[activePersianIdx] : null;

  // Replace current blob URL safely
  const setLocalVideoBlob = (file: File): string => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    blobUrlRef.current = url;
    return url;
  };

  // Handle selecting a local video file
  const handleSelectVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setVideoError(null);
    const objectUrl = setLocalVideoBlob(file);
    const now = new Date().toISOString();

    if (pendingMovieForFile) {
      const updated: MovieItemRecord = {
        ...pendingMovieForFile,
        file_name: file.name,
        updated_at: now,
      };
      setPrimarySubName(updated.primary_sub_name);
      setPrimarySubRaw(updated.primary_sub_raw);
      setPersianSubName(updated.persian_sub_name);
      setPersianSubRaw(updated.persian_sub_raw);
      setPrimaryOffsetSec(updated.primary_offset_sec || 0);
      setPersianOffsetSec(updated.persian_offset_sec || 0);
      lastSavedPosRef.current = updated.last_position_sec || 0;
      setPendingMovieForFile(null);
      setVideoSrc(objectUrl);
      await persistMovie(updated);
      onTriggerToast(`فیلم «${updated.title}» با زیرنویس‌های ذخیره‌شده آماده شد`);
      return;
    }

    const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').trim() || file.name;
    const record: MovieItemRecord = {
      id: createMovieId(),
      course_id: courseId,
      title: baseTitle,
      source_type: 'file',
      url: null,
      file_name: file.name,
      last_position_sec: 0,
      primary_sub_name: primarySubName,
      primary_sub_raw: primarySubRaw,
      persian_sub_name: persianSubName,
      persian_sub_raw: persianSubRaw,
      primary_offset_sec: primaryOffsetSec,
      persian_offset_sec: persianOffsetSec,
      updated_at: now,
    };

    lastSavedPosRef.current = 0;
    setVideoSrc(objectUrl);
    await persistMovie(record);
    onTriggerToast(`فیلم «${baseTitle}» به‌صورت لوکال باز شد`);
  };

  // Handle direct URL movie start
  const handleStartUrlMovie = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      onTriggerToast('لینک مستقیم ویدیو را وارد کن.');
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      onTriggerToast('لینک باید با http:// یا https:// شروع شود.');
      return;
    }

    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }

    setVideoError(null);
    const derivedName = (() => {
      try {
        const last = new URL(trimmed).pathname.split('/').filter(Boolean).pop() || 'فیلم آنلاین';
        return decodeURIComponent(last).replace(/\.[^.]+$/, '').replace(/[._-]+/g, ' ').trim();
      } catch {
        return 'فیلم آنلاین';
      }
    })();

    const title = urlTitleInput.trim() || derivedName;
    const record: MovieItemRecord = {
      id: createMovieId(),
      course_id: courseId,
      title,
      source_type: 'url',
      url: trimmed,
      file_name: null,
      last_position_sec: 0,
      primary_sub_name: primarySubName,
      primary_sub_raw: primarySubRaw,
      persian_sub_name: persianSubName,
      persian_sub_raw: persianSubRaw,
      primary_offset_sec: primaryOffsetSec,
      persian_offset_sec: persianOffsetSec,
      updated_at: new Date().toISOString(),
    };

    lastSavedPosRef.current = 0;
    setVideoSrc(trimmed);
    await persistMovie(record);
  };

  // Load subtitle file (primary OR persian) — works before AND during playback!
  const handleSelectSubtitle = async (
    kind: 'primary' | 'persian',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const raw = await readSubtitleFileText(file);
      const parsed = parseSubtitleText(raw);
      if (parsed.length === 0) {
        onTriggerToast('فایل زیرنویس معتبر نبود (فرمت .srt یا .vtt پشتیبانی می‌شود).');
        return;
      }

      if (kind === 'primary') {
        setPrimarySubName(file.name);
        setPrimarySubRaw(raw);
        setShowPrimarySub(true);
        setPrimaryOffsetSec(0);
        if (activeMovie) {
          await persistMovie({
            ...activeMovie,
            primary_sub_name: file.name,
            primary_sub_raw: raw,
            primary_offset_sec: 0,
            updated_at: new Date().toISOString(),
          });
        }
        onTriggerToast(`زیرنویس اصلی اضافه شد (${toFaDigits(parsed.length)} خط)`);
      } else {
        setPersianSubName(file.name);
        setPersianSubRaw(raw);
        setShowPersianSub(true);
        setPersianOffsetSec(0);
        if (activeMovie) {
          await persistMovie({
            ...activeMovie,
            persian_sub_name: file.name,
            persian_sub_raw: raw,
            persian_offset_sec: 0,
            updated_at: new Date().toISOString(),
          });
        }
        onTriggerToast(`زیرنویس فارسی اضافه شد (${toFaDigits(parsed.length)} خط)`);
      }
    } catch {
      onTriggerToast('خواندن فایل زیرنویس با خطا مواجه شد.');
    }
  };

  const handleClearSubtitle = async (kind: 'primary' | 'persian') => {
    if (kind === 'primary') {
      setPrimarySubName(null);
      setPrimarySubRaw(null);
      setPrimaryOffsetSec(0);
      if (activeMovie) {
        await persistMovie({
          ...activeMovie,
          primary_sub_name: null,
          primary_sub_raw: null,
          primary_offset_sec: 0,
          updated_at: new Date().toISOString(),
        });
      }
    } else {
      setPersianSubName(null);
      setPersianSubRaw(null);
      setPersianOffsetSec(0);
      if (activeMovie) {
        await persistMovie({
          ...activeMovie,
          persian_sub_name: null,
          persian_sub_raw: null,
          persian_offset_sec: 0,
          updated_at: new Date().toISOString(),
        });
      }
    }
  };

  const adjustOffset = async (kind: 'primary' | 'persian', delta: number) => {
    if (kind === 'primary') {
      const next = Math.round((primaryOffsetSec + delta) * 10) / 10;
      setPrimaryOffsetSec(next);
      if (activeMovie) {
        await persistMovie({
          ...activeMovie,
          primary_offset_sec: next,
          updated_at: new Date().toISOString(),
        });
      }
    } else {
      const next = Math.round((persianOffsetSec + delta) * 10) / 10;
      setPersianOffsetSec(next);
      if (activeMovie) {
        await persistMovie({
          ...activeMovie,
          persian_offset_sec: next,
          updated_at: new Date().toISOString(),
        });
      }
    }
  };

  const handleResumeSavedMovie = async (item: MovieItemRecord) => {
    setVideoError(null);
    if (item.source_type === 'url' && item.url) {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      setPrimarySubName(item.primary_sub_name);
      setPrimarySubRaw(item.primary_sub_raw);
      setPersianSubName(item.persian_sub_name);
      setPersianSubRaw(item.persian_sub_raw);
      setPrimaryOffsetSec(item.primary_offset_sec || 0);
      setPersianOffsetSec(item.persian_offset_sec || 0);
      lastSavedPosRef.current = item.last_position_sec || 0;
      setActiveMovie(item);
      setVideoSrc(item.url);
    } else {
      // Local file cannot persist across reloads in browsers; ask user to re-pick it
      setPendingMovieForFile(item);
      videoInputRef.current?.click();
      onTriggerToast(`فایل «${item.file_name || item.title}» را دوباره انتخاب کن؛ زیرنویس‌ها آماده هستند.`);
    }
  };

  const handleDeleteSavedMovie = async (item: MovieItemRecord) => {
    await db.movie_items.delete(item.id);
    setRecentMovies((prev) => prev.filter((m) => m.id !== item.id));
    onTriggerToast(`«${item.title}» از تاریخچه حذف شد`);
  };

  const handleSwitchMovie = () => {
    if (videoRef.current) {
      videoRef.current.pause();
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setVideoSrc(null);
    setVideoError(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setActiveMovie(null);
    setPendingMovieForFile(null);
  };

  // Playback controls
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {
        // ignore play error
      });
    } else {
      v.pause();
    }
  }, []);

  const seekBy = useCallback((deltaSec: number) => {
    const v = videoRef.current;
    if (!v) return;
    const next = Math.max(0, Math.min(v.duration || 0, v.currentTime + deltaSec));
    v.currentTime = next;
    setCurrentTime(next);
  }, []);

  const seekTo = useCallback((targetSec: number) => {
    const v = videoRef.current;
    if (!v) return;
    const clamped = Math.max(0, Math.min(v.duration || targetSec, targetSec));
    v.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const jumpToCue = useCallback(
    (dir: 'prev' | 'next' | 'repeat') => {
      if (primaryCues.length === 0) return;
      const nowOffset = currentTime - primaryOffsetSec;
      const activeIdx = findActiveCueIndex(primaryCues, nowOffset);

      if (dir === 'repeat') {
        if (activeIdx >= 0) {
          seekTo(primaryCues[activeIdx].startSec + primaryOffsetSec);
        } else {
          seekBy(-3);
        }
        return;
      }

      if (dir === 'prev') {
        if (activeIdx > 0) {
          seekTo(primaryCues[activeIdx - 1].startSec + primaryOffsetSec);
        } else if (activeIdx === 0) {
          seekTo(primaryCues[0].startSec + primaryOffsetSec);
        } else {
          // jump to nearest earlier cue
          const earlier = [...primaryCues].reverse().find((c) => c.startSec < nowOffset);
          if (earlier) seekTo(earlier.startSec + primaryOffsetSec);
        }
        return;
      }

      if (activeIdx >= 0 && activeIdx < primaryCues.length - 1) {
        seekTo(primaryCues[activeIdx + 1].startSec + primaryOffsetSec);
      } else {
        const next = primaryCues.find((c) => c.startSec > nowOffset + 0.05);
        if (next) seekTo(next.startSec + primaryOffsetSec);
      }
    },
    [primaryCues, currentTime, primaryOffsetSec, seekTo, seekBy]
  );

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setIsMuted(v.muted);
  };

  const toggleFullscreen = async () => {
    const container = stageRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (container.requestFullscreen) {
        await container.requestFullscreen();
      }
    } catch {
      onTriggerToast('تمام‌صفحه در این مرورگر در دسترس نیست.');
    }
  };

  // Word tap handler — auto-pauses video and opens WordDetailSheet
  const handleWordTap = useCallback(
    (clean: string, display: string, sentence: string) => {
      const v = videoRef.current;
      if (v && !v.paused) {
        resumeOnSheetCloseRef.current = true;
        v.pause();
      }
      const wordId = lookupWordIdByTerm(lexiconIndex, clean);
      if (wordId !== null) {
        onOpenWord(wordId);
      } else {
        onLookupTerm({
          term: clean,
          display: display.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '') || clean,
          sourceStoryId: activeMovie?.id ?? null,
          contextSentence: sentence.replace(/\n/g, ' '),
        });
      }
    },
    [lexiconIndex, onOpenWord, onLookupTerm, activeMovie?.id]
  );

  // Save playback position every ~5s
  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    setCurrentTime(t);
    if (activeMovie && Math.abs(t - lastSavedPosRef.current) >= 5) {
      lastSavedPosRef.current = t;
      const updated = {
        ...activeMovie,
        last_position_sec: Math.floor(t),
        updated_at: new Date().toISOString(),
      };
      void db.movie_items.put(updated);
      setActiveMovie(updated);
    }
  };

  // Keyboard shortcuts when video is open and no modal/input is focused
  useEffect(() => {
    if (!videoSrc || wordSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        jumpToCue('prev');
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        jumpToCue('next');
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        jumpToCue('repeat');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videoSrc, wordSheetOpen, togglePlay, seekBy, jumpToCue]);

  const renderInteractiveLine = (
    text: string,
    variant: 'overlay' | 'transcript'
  ) => {
    const tokens = tokenizeSubtitleLine(text);
    const flatSentence = text.replace(/\n/g, ' ');

    return tokens.map((tok, idx) => {
      if (!tok.isWord) {
        if (tok.raw.includes('\n')) {
          return <br key={idx} />;
        }
        return <span key={idx}>{tok.raw}</span>;
      }

      const wordId = lookupWordIdByTerm(lexiconIndex, tok.clean);
      const isKnown = isWordKnownInSubtitle(wordId, progressMap);
      const markPurple = highlightUnknown && !isKnown;

      if (variant === 'overlay') {
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleWordTap(tok.clean, tok.raw, flatSentence);
            }}
            className={`inline rounded-lg px-1 py-0.5 mx-[1px] font-extrabold transition active:scale-95 ${
              markPurple
                ? 'bg-violet-600/55 text-violet-100 border border-violet-300/60 shadow-[0_0_12px_rgba(139,92,246,0.45)] hover:bg-violet-500/75'
                : 'text-white hover:bg-white/20'
            }`}
            title={
              markPurple
                ? 'واژهٔ جدید — برای دیدن معنی و افزودن به لایتنر ضربه بزن'
                : 'برای دیدن معنی و تلفظ ضربه بزن'
            }
          >
            {tok.raw}
          </button>
        );
      }

      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleWordTap(tok.clean, tok.raw, flatSentence);
          }}
          className={`inline rounded-md px-1 py-0.5 transition active:scale-95 ${
            markPurple
              ? 'bg-violet-500/15 text-violet-700 font-bold border-b border-violet-400/70 hover:bg-violet-500/25 dark:bg-violet-500/25 dark:text-violet-200 dark:border-violet-400/70'
              : 'hover:bg-black/5 dark:hover:bg-white/10'
          }`}
        >
          {tok.raw}
        </button>
      );
    });
  };

  // Count unique unknown words in active primary subtitle (fun motivational stat)
  const subtitleStats = useMemo(() => {
    if (primaryCues.length === 0) return null;
    const unique = new Set<string>();
    let unknown = 0;
    for (const cue of primaryCues) {
      for (const tok of tokenizeSubtitleLine(cue.text)) {
        if (!tok.isWord || unique.has(tok.clean)) continue;
        unique.add(tok.clean);
        const wid = lookupWordIdByTerm(lexiconIndex, tok.clean);
        if (!isWordKnownInSubtitle(wid, progressMap)) unknown += 1;
      }
    }
    return { total: unique.size, unknown };
  }, [primaryCues, lexiconIndex, progressMap]);

  const subSize = FONT_SIZE_CLASSES[fontSize];
  const primaryLangLabel = sourceLangCode.toUpperCase();

  return (
    <div className="space-y-4">
      {/* Hidden file pickers */}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mkv,.mov,.m4v"
        className="hidden"
        onChange={(e) => void handleSelectVideoFile(e)}
      />
      <input
        ref={primarySubInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={(e) => void handleSelectSubtitle('primary', e)}
      />
      <input
        ref={persianSubInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={(e) => void handleSelectSubtitle('persian', e)}
      />

      {/* Top Header */}
      <header className="joy-enter flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="joy-glass w-10 h-10 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition"
            aria-label="بازگشت به داشبورد"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-black tracking-tight truncate">
              {activeMovie && videoSrc ? activeMovie.title : 'نمایش فیلم'}
            </h1>
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate">
              {videoSrc
                ? 'روی کلمه‌های بنفش زیرنویس بزن تا معنی را ببینی و به لایتنر اضافه کنی'
                : `پخش لوکال بدون آپلود · زیرنویس ${courseLabel} و فارسی`}
            </p>
          </div>
        </div>

        {videoSrc && (
          <button
            type="button"
            onClick={handleSwitchMovie}
            className="joy-glass px-3 py-2 rounded-full text-[11px] font-extrabold shrink-0 active:scale-95 transition"
          >
            تغییر فیلم
          </button>
        )}
      </header>

      {/* ==================== SOURCE CHOOSER (NO VIDEO ACTIVE) ==================== */}
      {!videoSrc ? (
        <div className="space-y-4">
          <section className="joy-enter joy-delay-1 joy-card rounded-[30px] p-5 space-y-4">
            {/* Local vs URL switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-100 dark:bg-white/[0.07]">
              <button
                type="button"
                onClick={() => setSourceTab('file')}
                className={`py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
                  sourceTab === 'file'
                    ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-white'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <FolderOpen className="w-4 h-4" />
                <span>فایل از دستگاه</span>
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('url')}
                className={`py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
                  sourceTab === 'url'
                    ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-white'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <Globe className="w-4 h-4" />
                <span>لینک مستقیم (URL)</span>
              </button>
            </div>

            {sourceTab === 'file' ? (
              <button
                type="button"
                onClick={() => {
                  setPendingMovieForFile(null);
                  videoInputRef.current?.click();
                }}
                className="w-full rounded-[24px] p-6 border-2 border-dashed border-violet-300/80 bg-violet-50/60 hover:bg-violet-50 dark:border-violet-400/35 dark:bg-violet-500/10 dark:hover:bg-violet-500/15 transition active:scale-[0.99] flex flex-col items-center gap-2.5 text-center"
              >
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white flex items-center justify-center shadow-lg shadow-violet-500/30">
                  <Film className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-black text-zinc-900 dark:text-white">
                    انتخاب فیلم از حافظهٔ دستگاه
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    کاملاً لوکال و بدون آپلود · بهترین سازگاری: MP4 و WebM
                  </p>
                </div>
              </button>
            ) : (
              <div className="space-y-2.5">
                <input
                  dir="rtl"
                  value={urlTitleInput}
                  onChange={(e) => setUrlTitleInput(e.target.value)}
                  placeholder="نام فیلم (اختیاری)..."
                  className="w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:placeholder-zinc-400 dark:border dark:border-white/10"
                />
                <input
                  dir="ltr"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com/movie.mp4"
                  className="font-en w-full rounded-2xl px-3.5 py-3 text-xs outline-none focus:ring-2 focus:ring-violet-500 bg-zinc-100 text-zinc-900 placeholder-zinc-400 dark:bg-white/10 dark:text-white dark:placeholder-zinc-400 dark:border dark:border-white/10"
                />
                <button
                  type="button"
                  onClick={() => void handleStartUrlMovie()}
                  className="joy-shimmer-btn w-full py-3.5 rounded-2xl bg-gradient-to-l from-violet-600 to-fuchsia-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-violet-500/30 active:scale-[0.98] transition"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>پخش فیلم از لینک</span>
                </button>
                <p className="text-[10px] leading-relaxed text-zinc-500 dark:text-zinc-400 px-1">
                  لینک باید مستقیم به فایل ویدیویی (.mp4 یا .webm) اشاره کند و دسترسی پخش داشته باشد.
                </p>
              </div>
            )}

            {/* Pre-attach dual subtitles (optional — can also add/change while watching!) */}
            <div className="pt-3 border-t border-zinc-200/70 dark:border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold flex items-center gap-1.5">
                  <Subtitles className="w-4 h-4 text-violet-500" />
                  زیرنویس‌های اختیاری (.srt / .vtt)
                </span>
                <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  حین پخش هم می‌شود اضافه کرد
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => primarySubInputRef.current?.click()}
                  className={`rounded-2xl p-3 text-right border transition active:scale-[0.98] flex items-center justify-between gap-2 ${
                    primarySubName
                      ? 'bg-violet-500/12 border-violet-400/50 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200'
                      : 'bg-zinc-50 border-zinc-200/80 text-zinc-700 dark:bg-white/[0.06] dark:border-white/10 dark:text-zinc-200'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold">زیرنویس {courseLabel}</p>
                    <p className="text-[10px] opacity-75 truncate">
                      {primarySubName
                        ? `${primarySubName} (${toFaDigits(primaryCues.length)} خط)`
                        : 'برای کلیک روی کلمه و رنگ بنفش'}
                    </p>
                  </div>
                  <Plus className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => persianSubInputRef.current?.click()}
                  className={`rounded-2xl p-3 text-right border transition active:scale-[0.98] flex items-center justify-between gap-2 ${
                    persianSubName
                      ? 'bg-emerald-500/12 border-emerald-400/50 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                      : 'bg-zinc-50 border-zinc-200/80 text-zinc-700 dark:bg-white/[0.06] dark:border-white/10 dark:text-zinc-200'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold">زیرنویس فارسی</p>
                    <p className="text-[10px] opacity-75 truncate">
                      {persianSubName
                        ? `${persianSubName} (${toFaDigits(persianCues.length)} خط)`
                        : 'اختیاری · نمایش دوزبانه'}
                    </p>
                  </div>
                  <Plus className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          </section>

          {/* Recent Movies History */}
          {recentMovies.length > 0 && (
            <section className="joy-enter joy-delay-2 space-y-2.5">
              <h2 className="text-xs font-extrabold text-zinc-600 dark:text-zinc-300 px-1 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-fuchsia-400" />
                فیلم‌های اخیر
              </h2>
              <div className="space-y-2">
                {recentMovies.map((item) => (
                  <div
                    key={item.id}
                    className="joy-card rounded-[22px] p-3.5 flex items-center justify-between gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => void handleResumeSavedMovie(item)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-right active:scale-[0.99] transition"
                    >
                      <div className="w-10 h-10 rounded-xl bg-violet-500/15 text-violet-600 dark:bg-violet-500/25 dark:text-violet-300 flex items-center justify-center shrink-0">
                        {item.source_type === 'url' ? (
                          <Globe className="w-4 h-4" />
                        ) : (
                          <Film className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold truncate">{item.title}</p>
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {item.source_type === 'file' ? 'فایل لوکال (انتخاب مجدد)' : 'لینک مستقیم'}
                          {item.last_position_sec > 0 &&
                            ` · دقیقهٔ ${formatVideoTime(item.last_position_sec)}`}
                          {item.primary_sub_name ? ` · ${primaryLangLabel}` : ''}
                          {item.persian_sub_name ? ' · فا' : ''}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedMovie(item)}
                      aria-label="حذف از تاریخچه"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* ==================== ACTIVE VIDEO PLAYER STAGE ==================== */
        <div className="space-y-3.5">
          {/* Player Container (stays interactive even in fullscreen!) */}
          <div
            ref={stageRef}
            className={`relative w-full bg-black overflow-hidden shadow-2xl select-none group ${
              isFullscreen ? 'flex flex-col justify-center h-screen w-screen' : 'rounded-[28px] aspect-video'
            }`}
            onClick={togglePlay}
          >
            <video
              ref={videoRef}
              src={videoSrc}
              playsInline
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setDuration(v.duration || 0);
                v.playbackRate = playbackRate;
                v.muted = isMuted;
                if (activeMovie && activeMovie.last_position_sec > 2 && activeMovie.last_position_sec < v.duration - 2) {
                  v.currentTime = activeMovie.last_position_sec;
                  setCurrentTime(activeMovie.last_position_sec);
                }
              }}
              onTimeUpdate={handleTimeUpdate}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              onError={() =>
                setVideoError(
                  'پخش این ویدیو در مرورگر ممکن نشد. فرمت MP4 (H.264/AAC) یا WebM را امتحان کن یا از باز بودن دسترسی لینک مطمئن شو.'
                )
              }
              className="w-full h-full object-contain"
            />

            {/* Error Overlay */}
            {videoError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 bg-zinc-950/92 flex flex-col items-center justify-center p-6 text-center gap-3"
              >
                <p className="text-xs sm:text-sm font-bold text-rose-200 max-w-md leading-relaxed">
                  {videoError}
                </p>
                <button
                  type="button"
                  onClick={handleSwitchMovie}
                  className="px-4 py-2 rounded-full bg-white text-zinc-900 text-xs font-extrabold active:scale-95 transition"
                >
                  انتخاب فیلم دیگر
                </button>
              </div>
            )}

            {/* Center Play Hint when Paused */}
            {!isPlaying && !videoError && !activePrimaryCue && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/25 text-white flex items-center justify-center shadow-xl">
                  <Play className="w-7 h-7 fill-white mr-0.5" />
                </div>
              </div>
            )}

            {/* DUAL INTERACTIVE SUBTITLE OVERLAY */}
            {((showPrimarySub && activePrimaryCue) || (showPersianSub && activePersianCue)) && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 flex flex-col items-center gap-1.5 px-3 sm:px-6 pointer-events-none ${
                  isFullscreen ? 'bottom-20' : 'bottom-4'
                }`}
              >
                {showPrimarySub && activePrimaryCue && (
                  <div
                    dir="ltr"
                    className={`pointer-events-auto max-w-[95%] text-center font-en leading-relaxed px-3.5 py-2 rounded-2xl bg-black/72 backdrop-blur-md border border-white/15 shadow-xl ${subSize.primary}`}
                  >
                    {renderInteractiveLine(activePrimaryCue.text, 'overlay')}
                  </div>
                )}

                {showPersianSub && activePersianCue && (
                  <div
                    dir="rtl"
                    className={`pointer-events-auto max-w-[92%] text-center font-bold leading-relaxed px-3.5 py-1.5 rounded-2xl bg-black/68 backdrop-blur-md border border-white/10 text-amber-100 shadow-lg ${subSize.persian}`}
                  >
                    {activePersianCue.text.split('\n').map((line, i, arr) => (
                      <React.Fragment key={i}>
                        {line}
                        {i < arr.length - 1 && <br />}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Minimal Fullscreen Controls Strip */}
            {isFullscreen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-0 bottom-0 px-4 py-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-3 text-white"
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
                    aria-label="پخش یا توقف"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-white" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToCue('prev')}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                    aria-label="جملهٔ قبلی"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToCue('repeat')}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                    aria-label="تکرار جمله"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToCue('next')}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                    aria-label="جملهٔ بعدی"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-en text-xs font-bold tabular-nums opacity-90">
                    {formatVideoTime(currentTime)} / {formatVideoTime(duration)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
                  aria-label="خروج از تمام‌صفحه"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Primary Playback & Timeline Card */}
          <section className="joy-card rounded-[26px] p-4 space-y-3">
            {/* Seekbar */}
            <div className="space-y-1.5">
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.1}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-full accent-violet-600 cursor-pointer h-1.5"
                aria-label="زمان پخش فیلم"
              />
              <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500 dark:text-zinc-400 font-en tabular-nums">
                <span>{formatVideoTime(currentTime)}</span>
                <span>{formatVideoTime(duration)}</span>
              </div>
            </div>

            {/* Control Buttons */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white flex items-center justify-center shadow-lg shadow-violet-500/30 active:scale-90 transition"
                  aria-label={isPlaying ? 'توقف' : 'پخش'}
                >
                  {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-white mr-0.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(-5)}
                  className="px-2.5 h-9 rounded-full bg-zinc-100 dark:bg-white/10 text-[11px] font-extrabold active:scale-95 transition"
                  title="۵ ثانیه عقب"
                >
                  −۵ث
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(5)}
                  className="px-2.5 h-9 rounded-full bg-zinc-100 dark:bg-white/10 text-[11px] font-extrabold active:scale-95 transition"
                  title="۵ ثانیه جلو"
                >
                  +۵ث
                </button>
              </div>

              {/* Cue navigation */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => jumpToCue('prev')}
                  disabled={primaryCues.length === 0}
                  className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center disabled:opacity-35 active:scale-90 transition"
                  title="دیالوگ قبلی (کلید بالا)"
                  aria-label="دیالوگ قبلی"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToCue('repeat')}
                  disabled={primaryCues.length === 0}
                  className="w-9 h-9 rounded-full bg-violet-500/12 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200 flex items-center justify-center disabled:opacity-35 active:scale-90 transition"
                  title="تکرار دیالوگ فعلی (کلید R)"
                  aria-label="تکرار دیالوگ فعلی"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToCue('next')}
                  disabled={primaryCues.length === 0}
                  className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center disabled:opacity-35 active:scale-90 transition"
                  title="دیالوگ بعدی (کلید پایین)"
                  aria-label="دیالوگ بعدی"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>

              {/* Speed / Mute / Fullscreen */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={cycleSpeed}
                  className="font-en px-2.5 h-9 rounded-full bg-zinc-100 dark:bg-white/10 text-[11px] font-extrabold active:scale-95 transition tabular-nums"
                  title="سرعت پخش"
                >
                  {playbackRate}x
                </button>
                <button
                  type="button"
                  onClick={toggleMute}
                  className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center active:scale-90 transition"
                  aria-label={isMuted ? 'وصل صدا' : 'بی‌صدا'}
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center active:scale-90 transition"
                  aria-label="تمام‌صفحه"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>

          {/* ==================== IN-PLAYER DUAL SUBTITLE CONTROLS ==================== */}
          <section className="joy-card rounded-[26px] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-extrabold flex items-center gap-1.5">
                <Subtitles className="w-4 h-4 text-violet-500" />
                مدیریت زیرنویس‌ها
              </span>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setHighlightUnknown((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-full text-[10px] font-extrabold inline-flex items-center gap-1 transition active:scale-95 ${
                    highlightUnknown
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>کلمه‌های جدید بنفش</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFontSize((prev) => (prev === 'sm' ? 'md' : prev === 'md' ? 'lg' : 'sm'))
                  }
                  className="px-2.5 py-1.5 rounded-full text-[10px] font-extrabold bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200 active:scale-95 transition"
                >
                  اندازه: {fontSize === 'sm' ? 'کوچک' : fontSize === 'md' ? 'متوسط' : 'بزرگ'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {/* Primary Subtitle Track */}
              <div className="rounded-2xl p-3 border bg-violet-50/60 border-violet-200/70 dark:bg-violet-500/12 dark:border-violet-400/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-violet-900 dark:text-violet-200">
                      زیرنویس {courseLabel} ({primaryLangLabel})
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                      {primarySubName
                        ? `${primarySubName} · ${toFaDigits(primaryCues.length)} خط`
                        : 'اضافه نشده'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {primarySubRaw && (
                      <button
                        type="button"
                        onClick={() => setShowPrimarySub((v) => !v)}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                          showPrimarySub
                            ? 'bg-violet-600 text-white'
                            : 'bg-white/80 text-zinc-500 dark:bg-white/10 dark:text-zinc-400'
                        }`}
                        title={showPrimarySub ? 'مخفی کردن' : 'نمایش'}
                        aria-label="نمایش یا مخفی کردن زیرنویس اصلی"
                      >
                        {showPrimarySub ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => primarySubInputRef.current?.click()}
                      className="px-2.5 h-8 rounded-full bg-violet-600 text-white text-[10px] font-extrabold active:scale-95 transition"
                    >
                      {primarySubRaw ? 'تعویض' : 'افزودن'}
                    </button>
                    {primarySubRaw && (
                      <button
                        type="button"
                        onClick={() => void handleClearSubtitle('primary')}
                        className="w-8 h-8 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-300 flex items-center justify-center"
                        aria-label="حذف زیرنویس اصلی"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {primarySubRaw && (
                  <div className="flex items-center justify-between text-[10px] pt-1 border-t border-violet-200/60 dark:border-white/10">
                    <span className="font-bold text-zinc-600 dark:text-zinc-300">
                      هماهنگی زمان: <span dir="ltr" className="font-en">{primaryOffsetSec > 0 ? `+${primaryOffsetSec}` : primaryOffsetSec}s</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void adjustOffset('primary', -0.5)}
                        className="w-6 h-6 rounded-full bg-white dark:bg-white/10 flex items-center justify-center"
                        aria-label="نیم ثانیه عقب‌تر"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void adjustOffset('primary', 0.5)}
                        className="w-6 h-6 rounded-full bg-white dark:bg-white/10 flex items-center justify-center"
                        aria-label="نیم ثانیه جلوتر"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Persian Subtitle Track */}
              <div className="rounded-2xl p-3 border bg-emerald-50/60 border-emerald-200/70 dark:bg-emerald-500/12 dark:border-emerald-400/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                      زیرنویس فارسی (FA)
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                      {persianSubName
                        ? `${persianSubName} · ${toFaDigits(persianCues.length)} خط`
                        : 'اختیاری · اضافه نشده'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {persianSubRaw && (
                      <button
                        type="button"
                        onClick={() => setShowPersianSub((v) => !v)}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                          showPersianSub
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white/80 text-zinc-500 dark:bg-white/10 dark:text-zinc-400'
                        }`}
                        title={showPersianSub ? 'مخفی کردن' : 'نمایش'}
                        aria-label="نمایش یا مخفی کردن زیرنویس فارسی"
                      >
                        {showPersianSub ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => persianSubInputRef.current?.click()}
                      className="px-2.5 h-8 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold active:scale-95 transition"
                    >
                      {persianSubRaw ? 'تعویض' : 'افزودن'}
                    </button>
                    {persianSubRaw && (
                      <button
                        type="button"
                        onClick={() => void handleClearSubtitle('persian')}
                        className="w-8 h-8 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-300 flex items-center justify-center"
                        aria-label="حذف زیرنویس فارسی"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {persianSubRaw && (
                  <div className="flex items-center justify-between text-[10px] pt-1 border-t border-emerald-200/60 dark:border-white/10">
                    <span className="font-bold text-zinc-600 dark:text-zinc-300">
                      هماهنگی زمان: <span dir="ltr" className="font-en">{persianOffsetSec > 0 ? `+${persianOffsetSec}` : persianOffsetSec}s</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void adjustOffset('persian', -0.5)}
                        className="w-6 h-6 rounded-full bg-white dark:bg-white/10 flex items-center justify-center"
                        aria-label="نیم ثانیه عقب‌تر"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void adjustOffset('persian', 0.5)}
                        className="w-6 h-6 rounded-full bg-white dark:bg-white/10 flex items-center justify-center"
                        aria-label="نیم ثانیه جلوتر"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {subtitleStats && (
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] flex-wrap">
                <span className="text-zinc-500 dark:text-zinc-400">
                  در این فیلم{' '}
                  <strong className="text-violet-600 dark:text-violet-300 tabular-nums">
                    {toFaDigits(subtitleStats.unknown)}
                  </strong>{' '}
                  کلمهٔ ناآشنا (بنفش) از {toFaDigits(subtitleStats.total)} واژهٔ یکتا وجود دارد.
                </span>

                <button
                  type="button"
                  onClick={() => setShowTranscript((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/10 font-bold text-zinc-700 dark:text-zinc-200 active:scale-95 transition"
                >
                  <List className="w-3.5 h-3.5" />
                  <span>{showTranscript ? 'بستن متن کامل' : 'نمایش متن کامل'}</span>
                </button>
              </div>
            )}
          </section>

          {/* Optional Interactive Full Transcript */}
          {showTranscript && primaryCues.length > 0 && (
            <section className="joy-card rounded-[26px] p-4 max-h-80 overflow-y-auto space-y-2">
              {primaryCues.map((cue, idx) => {
                const isActive = idx === activePrimaryIdx;
                return (
                  <div
                    key={cue.id}
                    onClick={() => seekTo(cue.startSec + primaryOffsetSec)}
                    className={`rounded-2xl p-2.5 cursor-pointer transition border ${
                      isActive
                        ? 'bg-violet-500/12 border-violet-400/50 dark:bg-violet-500/20'
                        : 'bg-zinc-50/70 border-transparent hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="font-en text-[10px] font-bold text-zinc-400 tabular-nums pt-1 shrink-0">
                        {formatVideoTime(cue.startSec)}
                      </span>
                      <p dir="ltr" className="font-en text-xs leading-relaxed text-left flex-1">
                        {renderInteractiveLine(cue.text, 'transcript')}
                      </p>
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
