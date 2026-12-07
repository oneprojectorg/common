'use client';

import { useSelectedLayoutSegment } from 'next/navigation';

import { ProcessAdminOverviewSkeleton } from './ProcessAdminOverviewSkeleton';
import { ProcessAdminPhasePageSkeleton } from './ProcessAdminPhasePage';

export function ProcessAdminRouteSkeleton() {
  const segment = useSelectedLayoutSegment();

  return segment === 'phase' ? (
    <ProcessAdminPhasePageSkeleton />
  ) : (
    <ProcessAdminOverviewSkeleton />
  );
}
