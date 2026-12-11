'use client';

import { useIsBelow } from './useIsBelow';

/** True below `sm` (640px), the app's phone/desktop split. */
export function useIsMobile(): boolean {
  return useIsBelow('sm');
}
