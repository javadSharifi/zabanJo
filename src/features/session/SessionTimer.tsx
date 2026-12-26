import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

interface SessionTimerProps {
  timeBudgetSec: number;
  initialElapsedMs: number;
  paused: boolean;
  elapsedMsRef: React.MutableRefObject<number>;
  remainingSecRef: React.MutableRefObject<number>;
  onBackgroundPause?: (elapsedMs: number) => void;
}

const MAX_TICK_DELTA_MS = 2000;

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Isolated countdown timer component so 1Hz ticks never re-render
 * the parent SessionView card tree, audio hooks, or interactive sentences.
 * Automatically freezes active elapsed time when the tab is hidden or locked.
 */
export const SessionTimer: React.FC<SessionTimerProps> = ({
  timeBudgetSec,
  initialElapsedMs,
  paused,
  elapsedMsRef,
  remainingSecRef,
  onBackgroundPause,
}) => {
  const budgetMs = Math.max(0, timeBudgetSec * 1000);
  const [displaySec, setDisplaySec] = useState<number>(() =>
    Math.max(0, Math.ceil((budgetMs - initialElapsedMs) / 1000))
  );
  const lastTickRef = useRef<number>(Date.now());
  const isHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const onBackgroundPauseRef = useRef(onBackgroundPause);
  onBackgroundPauseRef.current = onBackgroundPause;

  useEffect(() => {
    elapsedMsRef.current = initialElapsedMs;
    const rem = Math.max(0, Math.ceil((budgetMs - initialElapsedMs) / 1000));
    remainingSecRef.current = rem;
    setDisplaySec(rem);
    lastTickRef.current = Date.now();
  }, [initialElapsedMs, budgetMs, elapsedMsRef, remainingSecRef]);

  useEffect(() => {
    if (paused) return;
    lastTickRef.current = Date.now();

    const timer = window.setInterval(() => {
      if (isHiddenRef.current) {
        lastTickRef.current = Date.now();
        return;
      }
      const now = Date.now();
      const rawDelta = Math.max(0, now - lastTickRef.current);
      lastTickRef.current = now;
      // Cap per-tick delta so background throttling or system sleep never drains the budget
      const delta = Math.min(rawDelta, MAX_TICK_DELTA_MS);
      const nextElapsed = Math.min(budgetMs, elapsedMsRef.current + delta);
      elapsedMsRef.current = nextElapsed;
      const nextRemaining = Math.max(0, Math.ceil((budgetMs - nextElapsed) / 1000));
      if (nextRemaining !== remainingSecRef.current) {
        remainingSecRef.current = nextRemaining;
        setDisplaySec(nextRemaining);
      }
    }, 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        isHiddenRef.current = true;
        onBackgroundPauseRef.current?.(elapsedMsRef.current);
      } else {
        isHiddenRef.current = false;
        lastTickRef.current = Date.now();
      }
    };

    const handlePageHide = () => {
      isHiddenRef.current = true;
      onBackgroundPauseRef.current?.(elapsedMsRef.current);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [paused, budgetMs, elapsedMsRef, remainingSecRef]);

  return (
    <span className="font-en inline-flex items-center gap-1 text-fuchsia-600 dark:text-fuchsia-300 tabular-nums">
      <Clock className="w-3 h-3" />
      {formatTimer(displaySec)}
    </span>
  );
};
