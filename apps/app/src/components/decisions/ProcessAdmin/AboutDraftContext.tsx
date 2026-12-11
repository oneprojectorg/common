'use client';

import {
  type ReactNode,
  createContext,
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';

type AboutDraft = {
  /** Whether the draft About editor holds text; undefined until the admin edits it. */
  hasText: boolean | undefined;
  setHasText: (hasText: boolean | undefined) => void;
  /** Sends an About edit still waiting out its save delay. */
  flush: () => void;
  setFlush: (flush: (() => void) | null) => void;
};

const AboutDraftContext = createContext<AboutDraft | null>(null);

/** Shares the unsaved state of the draft About editor with the launch button. */
export function AboutDraftProvider({ children }: { children: ReactNode }) {
  const [hasText, setHasText] = useState<boolean>();
  const flushRef = useRef<(() => void) | null>(null);
  const flush = useCallback(() => flushRef.current?.(), []);
  const setFlush = useCallback((next: (() => void) | null) => {
    flushRef.current = next;
  }, []);
  const value = useMemo(
    () => ({ hasText, setHasText, flush, setFlush }),
    [hasText, flush, setFlush],
  );

  return <AboutDraftContext value={value}>{children}</AboutDraftContext>;
}

export function useAboutDraft() {
  return use(AboutDraftContext);
}
