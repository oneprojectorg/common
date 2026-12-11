'use client';

import { useMediaQuery } from '@op/hooks';
import { screens } from '@op/styles/constants';

/**
 * True below the `md` breakpoint (768px), the boundary of the `md:` Tailwind
 * variants a component pairs it with. Built like `useIsMobile`: the exact
 * complement of `md:`'s `min-width`, so the two never both apply at 768px, and
 * false on the server and during hydration.
 */
export function useIsBelowMd(): boolean {
  return useMediaQuery(`not all and (min-width: ${screens.md})`);
}
