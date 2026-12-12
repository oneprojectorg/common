'use client';

import { useIsBelow } from './useIsBelow';

/** Not `@op/sense/hooks/use-mobile`, which splits at 768px. */
export function useIsMobile(): boolean {
  return useIsBelow('sm');
}
