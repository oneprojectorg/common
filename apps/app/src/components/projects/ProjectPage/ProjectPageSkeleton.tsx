import { Skeleton } from '@op/sense/Skeleton';

import { ProfileColumn } from '@/components/Profile/ProfileContent';

/** The project page while it loads: the cover band and the two columns. */
export const ProjectPageSkeleton = () => (
  <div data-layout="full-bleed" className="flex w-full flex-col">
    <section className="bg-muted">
      <ProfileColumn className="flex min-h-55 flex-col justify-end gap-3 pt-12 pb-7">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-8 w-2/3 md:h-14" />
        <Skeleton className="h-4 w-48" />
      </ProfileColumn>
    </section>
    <ProfileColumn className="mt-8">
      <div className="flex gap-6 border-b py-3">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-6 w-24" />
      </div>
    </ProfileColumn>
    <ProfileColumn className="flex flex-col gap-12 pt-8 pb-12 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-40 w-full" />
      </div>
      <div className="flex flex-col gap-10 lg:w-104 lg:shrink-0">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    </ProfileColumn>
  </div>
);
