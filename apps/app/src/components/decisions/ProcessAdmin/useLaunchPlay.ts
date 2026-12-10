'use client';

import { trpc } from '@op/api/client';
import { createContext, useEffect, useRef, useState } from 'react';

import { useRouter } from '@/lib/i18n';

/** Lets the launch dialog hand the move to the live process over to the page behind it. */
export const LaunchHandoffContext = createContext<{
  onLaunched: (liveSlug: string) => void;
  onGoLive: (liveSlug: string) => void;
} | null>(null);

/** The dialog's exit, before the page starts to change. */
const PAGE_FLIP_DELAY_MS = 240;
/** Long enough for the last piece of the change to finish. */
const PLAY_MS = 1300;

type LaunchPlay =
  | { phase: 'none' }
  | { phase: 'playing' | 'settled'; liveSlug: string };

/**
 * Plays the change from draft to live on the page the admin launched from, then
 * moves it to the process's new address. While it plays, the page renders the
 * live process, read from the new address, under the old one.
 */
export function useLaunchPlay({
  slug,
  onLive,
}: {
  slug: string;
  onLive: () => void;
}) {
  const utils = trpc.useUtils();
  const router = useRouter();
  const [play, setPlay] = useState<LaunchPlay>({ phase: 'none' });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const onLiveRef = useRef(onLive);
  useEffect(() => {
    onLiveRef.current = onLive;
  });
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    const pending = timers.current;
    return () => {
      isMounted.current = false;
      pending.forEach(clearTimeout);
    };
  }, []);

  const goLive = (liveSlug: string) => {
    const leave = () =>
      router.replace(`/decisions/${liveSlug}`, { scroll: false });
    timers.current.push(
      setTimeout(() => {
        utils.decision.getDecisionBySlug.ensureData({ slug: liveSlug }).then(
          () => {
            if (!isMounted.current) {
              return;
            }
            setPlay({ phase: 'playing', liveSlug });
            timers.current.push(
              setTimeout(() => {
                setPlay({ phase: 'settled', liveSlug });
                onLiveRef.current();
                leave();
              }, PLAY_MS),
            );
          },
          () => {
            if (isMounted.current) {
              leave();
            }
          },
        );
      }, PAGE_FLIP_DELAY_MS),
    );
  };

  return {
    pageSlug: play.phase === 'none' ? slug : play.liveSlug,
    isPlaying: play.phase === 'playing',
    isLive: play.phase !== 'none',
    handoff: {
      onLaunched: (liveSlug: string) =>
        void utils.decision.getDecisionBySlug.prefetch({ slug: liveSlug }),
      onGoLive: goLive,
    },
  };
}
