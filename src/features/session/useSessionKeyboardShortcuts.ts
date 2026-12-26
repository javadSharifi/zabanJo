import { useEffect, useRef } from 'react';

interface KeyboardShortcutOptions {
  enabled: boolean;
  onSelectChoiceIndex?: (index: number) => void;
  onContinue?: () => void;
  onReplayAudio?: () => void;
}

/**
 * Lightweight desktop keyboard shortcuts for SessionView:
 * - Keys 1..4: select multiple-choice answer
 * - Enter: continue / advance when allowed
 * - R: replay pronunciation audio
 * Uses refs so callbacks are never stale and the listener is never re-bound per render.
 * Automatically disabled when typing inside inputs/textareas/contentEditable.
 */
export function useSessionKeyboardShortcuts({
  enabled,
  onSelectChoiceIndex,
  onContinue,
  onReplayAudio,
}: KeyboardShortcutOptions): void {
  const choiceRef = useRef(onSelectChoiceIndex);
  const continueRef = useRef(onContinue);
  const replayRef = useRef(onReplayAudio);
  choiceRef.current = onSelectChoiceIndex;
  continueRef.current = onContinue;
  replayRef.current = onReplayAudio;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (e.key >= '1' && e.key <= '4' && choiceRef.current) {
        e.preventDefault();
        choiceRef.current(Number(e.key) - 1);
        return;
      }

      if ((e.key === 'r' || e.key === 'R') && replayRef.current) {
        e.preventDefault();
        replayRef.current();
        return;
      }

      if (e.key === 'Enter' && continueRef.current) {
        e.preventDefault();
        continueRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
