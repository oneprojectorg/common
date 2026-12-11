'use client';

import { type RefObject, useLayoutEffect } from 'react';

/** Long enough for the live page to load; an older place belongs to a launch that never arrived. */
const KEEP_MS = 10_000;

// Client memory only: the page at the live address is a new page, its scroll area back at the top.
let kept: { slug: string; top: number; at: number } | null = null;

/**
 * Keeps the admin's place in the process page when a launch moves it to the
 * live address. Returns the call to make just before the page moves.
 */
export function useLaunchScrollKeep({
  slug,
  scrollRef,
}: {
  slug: string;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  useLayoutEffect(() => {
    if (
      kept?.slug === slug &&
      Date.now() - kept.at < KEEP_MS &&
      scrollRef.current
    ) {
      scrollRef.current.scrollTop = kept.top;
    }
    kept = null;
  }, [slug, scrollRef]);

  return (liveSlug: string) => {
    if (scrollRef.current) {
      kept = {
        slug: liveSlug,
        top: scrollRef.current.scrollTop,
        at: Date.now(),
      };
    }
  };
}
