'use client';

import { type RefObject, useLayoutEffect, useRef } from 'react';

// Client memory only: the page at the live address is a new page, its scroll area back at the top.
let kept: { slug: string; top: number } | null = null;

/** Keeps the admin's place in the process page when a launch moves it to the live address. */
export function useLaunchScrollKeep({
  slug,
  scrollRef,
}: {
  slug: string;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const liveSlug = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (kept?.slug === slug && scrollRef.current) {
      scrollRef.current.scrollTop = kept.top;
    }
    kept = null;
  }, [slug, scrollRef]);

  return {
    onGoLive: (nextSlug: string) => {
      liveSlug.current = nextSlug;
    },
    /** Call just before the page moves to the live address. */
    keep: () => {
      if (liveSlug.current && scrollRef.current) {
        kept = { slug: liveSlug.current, top: scrollRef.current.scrollTop };
      }
    },
  };
}
