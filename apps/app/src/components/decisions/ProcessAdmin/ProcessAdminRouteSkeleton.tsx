'use client';

import { useSelectedLayoutSegment } from 'next/navigation';

import { ProcessAdminOverviewSkeleton } from './ProcessAdminOverviewSkeleton';
import { ProcessAdminPhasePageSkeleton } from './ProcessAdminPhasePage';

/** First-load fallback for the admin routes, shaped like the page being opened. */
export function ProcessAdminRouteSkeleton() {
  const segment = useSelectedLayoutSegment();

  return segment === 'phase' ? (
    <ProcessAdminPhasePageSkeleton />
  ) : (
    <ProcessAdminOverviewSkeleton />
  );
}
