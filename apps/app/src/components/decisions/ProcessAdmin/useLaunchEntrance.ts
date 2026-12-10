'use client';

import { prefersReducedMotion } from '@op/sense/hooks/use-reduced-motion';
import { useEffect, useState } from 'react';

/** Long enough for the last element of the entrance to finish. */
const ENTRANCE_MS = 1540;
/** How long the live page has to show up after Go. */
const MARK_MS = 10_000;

// Client memory only: a reload or a shared link shows the live page as it is.
let launchedSlug: string | null = null;

/** Marks the process the admin is about to open as just launched, for its page to play the entrance once. */
export function markLaunched(slug: string) {
  launchedSlug = slug;
  // A navigation that never shows the page must not leave the entrance waiting for a later visit.
  setTimeout(() => {
    if (launchedSlug === slug) {
      launchedSlug = null;
    }
  }, MARK_MS);
}

/** Whether the process page is playing its draft-to-live entrance. */
export function useLaunchEntrance(slug: string) {
  const [isEntering, setIsEntering] = useState(
    () => launchedSlug === slug && !prefersReducedMotion(),
  );

  useEffect(() => {
    if (launchedSlug === slug) {
      launchedSlug = null;
    }
  }, [slug]);

  // Ended rather than left on, so a control that remounts later does not replay its entrance.
  useEffect(() => {
    if (!isEntering) {
      return;
    }
    const timer = setTimeout(() => setIsEntering(false), ENTRANCE_MS);
    return () => clearTimeout(timer);
  }, [isEntering]);

  return isEntering;
}
