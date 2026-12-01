'use client';

import { useSearchParams } from 'next/navigation';

import { usePathname } from '@/lib/i18n';

/** The current page's path and query, without the locale prefix. */
export function useCurrentHref(): string {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  return search ? `${pathname}?${search}` : pathname;
}
