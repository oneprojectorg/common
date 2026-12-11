'use client';

import { useMediaQuery } from '@op/hooks';
import { screens } from '@op/styles/constants';

/**
 * True below a Tailwind breakpoint, on the same boundary as the matching
 * `sm:`/`md:`/… variants a component pairs it with.
 *
 * Written as the exact complement of the variant's `min-width`, not as a
 * `max-width`: `max-width: 640px` also matches at exactly 640px, where `sm:`
 * already applies, so a component pairing the two would be in both states at
 * once on that one width.
 *
 * NOT the same as `useIsMobile` inside `@op/sense`: that one is the sidebar's
 * own 768px cutoff and is private to that component.
 */
export function useIsBelow(breakpoint: keyof typeof screens): boolean {
  return useMediaQuery(`not all and (min-width: ${screens[breakpoint]})`);
}
