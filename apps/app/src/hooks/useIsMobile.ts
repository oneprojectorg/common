'use client';

import { useMediaQuery } from '@op/hooks';
import { screens } from '@op/styles/constants';

/**
 * True below the `sm` breakpoint (640px) — the app's phone/desktop split, and
 * the same boundary as the `sm:` Tailwind variants a component pairs it with.
 *
 * Written as the exact complement of `sm:`'s `min-width`, not as a
 * `max-width`: `max-width: 640px` also matches at exactly 640px, where `sm:`
 * already applies, so a component pairing the two would be in both states at
 * once on that one width.
 *
 * False on the server and during hydration (see `useMediaQuery`), so the first
 * paint is the desktop layout.
 *
 * NOT the same as `useIsMobile` inside `@op/sense`: that one is the sidebar's
 * own 768px (`md`) cutoff and is private to that component. Don't reach for it
 * here, and don't assume the two agree. For the app's 768px split, use
 * `useIsBelowMd`.
 */
export function useIsMobile(): boolean {
  return useMediaQuery(`not all and (min-width: ${screens.sm})`);
}
