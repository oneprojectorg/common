'use client';

import { type RefObject, useLayoutEffect } from 'react';

/** Long enough for the page to load; an older place belongs to a move that never arrived. */
const KEEP_MS = 10_000;

// Client memory only: every visit mounts a new scroll area at the top, and the
// browser restores only the document's scroll, which these pages do not use.
const placeByPath = new Map<string, number>();
let pending: { path: string; top: number; at: number } | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    const path = window.location.pathname;
    const top = placeByPath.get(path);
    pending = top === undefined ? null : { path, top, at: Date.now() };
  });
}

/**
 * Keeps the admin's place in a process admin page's scroll area: on Back and
 * Forward, and when a launch moves the page to the live address. Returns the
 * call the launch makes just before it moves.
 */
export function useAdminScrollKeep(scrollRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const path = window.location.pathname;
    if (pending?.path === path && Date.now() - pending.at < KEEP_MS) {
      element.scrollTop = pending.top;
    }
    pending = null;
    placeByPath.set(path, element.scrollTop);
    const remember = () => placeByPath.set(path, element.scrollTop);
    element.addEventListener('scroll', remember, { passive: true });
    return () => element.removeEventListener('scroll', remember);
  }, [scrollRef]);

  return (liveSlug: string) => {
    if (scrollRef.current) {
      pending = {
        path: window.location.pathname.replace(/[^/]*$/, liveSlug),
        top: scrollRef.current.scrollTop,
        at: Date.now(),
      };
    }
  };
}
