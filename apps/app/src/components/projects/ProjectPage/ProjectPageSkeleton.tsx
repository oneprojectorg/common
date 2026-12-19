import { Skeleton } from '@op/sense/Skeleton';

import { ProjectColumn } from './ProjectColumn';

/** The project page while it loads: the cover band and the two columns. */
export const ProjectPageSkeleton = () => (
  <div data-layout="full-bleed" className="flex w-full flex-col">
    <section className="border-b bg-muted">
      <ProjectColumn className="flex min-h-55 flex-col justify-end gap-3 pt-8 pb-6 sm:pt-12 sm:pb-7">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-8 w-2/3 md:h-14" />
        <div className="flex items-center gap-2">
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="h-4 w-48" />
        </div>
      </ProjectColumn>
    </section>
    <ProjectColumn className="mt-8">
      <div className="flex gap-6 border-b py-3">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-6 w-24" />
      </div>
    </ProjectColumn>
    <ProjectColumn className="flex flex-col gap-10 pt-8 pb-16 lg:flex-row lg:items-start lg:gap-8 xl:gap-12">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-40 w-full" />
      </div>
      <div className="flex flex-col gap-10 lg:w-80 lg:shrink-0 xl:w-104">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    </ProjectColumn>
  </div>
);
