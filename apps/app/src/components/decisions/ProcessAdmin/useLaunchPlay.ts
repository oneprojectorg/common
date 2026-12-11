'use client';

import { trpc } from '@op/api/client';
import { prefersReducedMotion } from '@op/sense/hooks/use-reduced-motion';
import { createContext, useEffect, useRef, useState } from 'react';

import { useRouter } from '@/lib/i18n';

/** Lets the launch dialog hand the move to the live process over to the page behind it. */
export const LaunchHandoffContext = createContext<{
  onLaunched: (liveSlug: string) => void;
  onGoLive: (liveSlug: string) => void;
} | null>(null);

/** After the dialog's 200ms fade-out. */
const PAGE_FLIP_DELAY_MS = 240;
const PLAY_MS = 1300;
/** A stalled fetch of the live process moves the page without the change rather than hold it. */
const LIVE_DATA_WAIT_MS = 2000;

// Client memory only: the page at the new address takes focus where the launch left it.
let arrivalSlug: string | null = null;

type LaunchPlay =
  | { phase: 'none' | 'waiting' }
  | { phase: 'playing' | 'settled'; liveSlug: string };

/**
 * Plays the change from draft to live on the page the admin launched from, then
 * moves it to the process's new address. While it plays, the page renders the
 * live process, read from the new address, under the old one.
 */
export function useLaunchPlay({
  slug,
  onLive,
  onFocus,
}: {
  slug: string;
  /** Says the process is live, once the change has played or the page moves without it. */
  onLive: (liveSlug: string) => void;
  /** Puts focus on the live page: the dialog's trigger, where it went back to, is gone. */
  onFocus: () => void;
}) {
  const utils = trpc.useUtils();
  const router = useRouter();
  const [play, setPlay] = useState<LaunchPlay>({ phase: 'none' });
  const isQueued = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const callbacks = useRef({ onLive, onFocus });
  useEffect(() => {
    callbacks.current = { onLive, onFocus };
  });
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    const pending = timers.current;
    if (arrivalSlug === slug) {
      arrivalSlug = null;
      callbacks.current.onFocus();
    }
    return () => {
      isMounted.current = false;
      pending.forEach(clearTimeout);
    };
  }, [slug]);

  const goLive = (liveSlug: string) => {
    if (isQueued.current) {
      return;
    }
    isQueued.current = true;
    setPlay({ phase: 'waiting' });
    const leave = () => {
      callbacks.current.onLive(liveSlug);
      arrivalSlug = liveSlug;
      router.replace(`/decisions/${liveSlug}`, { scroll: false });
    };
    timers.current.push(
      setTimeout(() => {
        let isSettled = false;
        // Without the live data the page stays held until it moves; the one at the new address takes focus.
        const settle = (hasLiveData: boolean) => {
          if (isSettled || !isMounted.current) {
            return;
          }
          isSettled = true;
          if (!hasLiveData) {
            leave();
            return;
          }
          setPlay({ phase: 'playing', liveSlug });
          timers.current.push(
            setTimeout(
              () => {
                setPlay({ phase: 'settled', liveSlug });
                callbacks.current.onFocus();
                leave();
              },
              prefersReducedMotion() ? 0 : PLAY_MS,
            ),
          );
        };
        timers.current.push(setTimeout(() => settle(false), LIVE_DATA_WAIT_MS));
        utils.decision.getDecisionBySlug.ensureData({ slug: liveSlug }).then(
          () => settle(true),
          () => settle(false),
        );
      }, PAGE_FLIP_DELAY_MS),
    );
  };

  return {
    pageSlug:
      play.phase === 'playing' || play.phase === 'settled'
        ? play.liveSlug
        : slug,
    isPlaying: play.phase === 'playing',
    isLive: play.phase === 'playing' || play.phase === 'settled',
    // The draft on screen is at an address that no longer exists until the change starts.
    isWaiting: play.phase === 'waiting',
    handoff: {
      onLaunched: (liveSlug: string) =>
        void utils.decision.getDecisionBySlug.prefetch({ slug: liveSlug }),
      onGoLive: goLive,
    },
  };
}
