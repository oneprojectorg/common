'use client';

import { useMount } from '@op/hooks';

import { APP_TIME_ZONE } from '@/lib/i18n/config';

/**
 * `APP_TIME_ZONE` until mount, then the viewer's zone, so hydration matches the
 * server render.
 */
export function useDisplayTimeZone(): string {
  const { mounted } = useMount();

  return mounted
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : APP_TIME_ZONE;
}
