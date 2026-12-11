'use client';

import { useMediaQuery } from '@op/hooks';
import { screens } from '@op/styles/constants';

/**
 * The complement of the Tailwind variant's `min-width`, not a `max-width`:
 * `max-width: 640px` also matches at exactly 640px, where `sm:` already
 * applies, so a component pairing the two would be in both states at once.
 */
export function useIsBelow(breakpoint: keyof typeof screens): boolean {
  return useMediaQuery(`not all and (min-width: ${screens[breakpoint]})`);
}
