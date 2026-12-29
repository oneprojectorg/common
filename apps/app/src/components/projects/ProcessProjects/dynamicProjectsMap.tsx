'use client';

import { Skeleton } from '@op/sense/Skeleton';
import dynamic from 'next/dynamic';

/** Client-only handle to the projects map, so `maplibre-gl` loads only when the map view mounts. */
export const ProjectsMapCanvas = dynamic(() => import('./ProjectsMapCanvas'), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
});
