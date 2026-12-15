'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Header3 } from '@op/sense/Header';
import { Separator } from '@op/sense/Separator';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, type ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PinnedResourceCard } from '@/components/Resources/PinnedResourceCard';

type OverviewPinnedResourcesProps = {
  profileId: string;
  /** Rendered in the section when there are no resources; omit to hide it. */
  emptyState?: ReactNode;
  /** Rendered below the list when there are resources. */
  action?: ReactNode;
};

/** The pinned resources section with its own loading and error states, so a failed load stays inside the section. */
export const OverviewPinnedResources = (
  props: OverviewPinnedResourcesProps,
) => (
  <APIErrorBoundary fallbacks={{ default: () => <PinnedResourcesError /> }}>
    <Suspense fallback={<PinnedResourcesSkeleton />}>
      <OverviewPinnedResourcesSuspense {...props} />
    </Suspense>
  </APIErrorBoundary>
);

/**
 * "Pinned Resources" list for the decision overview sidebar. There is
 * no dedicated pin flag — this surfaces the decision profile's resource
 * collection(s), the same data the side-panel Resources manager edits. Multiple
 * collections come back flattened into one list (collection sortKey order, then
 * item-sortKey order), with no headings to match the design. One query — the
 * server does the cross-collection read, replacing the old
 * collections.list + per-collection listByCollection fan-out.
 */
const OverviewPinnedResourcesSuspense = ({
  profileId,
  emptyState,
  action,
}: OverviewPinnedResourcesProps) => {
  const [{ items }] = trpc.resources.list.useSuspenseQuery({
    profileId,
  });

  if (items.length === 0) {
    return emptyState ? (
      <PinnedResourcesSection>{emptyState}</PinnedResourcesSection>
    ) : null;
  }

  return (
    <PinnedResourcesSection>
      {items.map((resource) => (
        <PinnedResourceCard
          // A resource can sit in more than one collection, so scope the key
          // by collection to stay unique across the flattened list.
          key={`${resource.collectionId}:${resource.id}`}
          resource={resource}
          signedUrl={resource.signedUrl}
        />
      ))}
      {action}
    </PinnedResourcesSection>
  );
};

/**
 * The divider and "Pinned Resources" heading around the section's content. The
 * divider lives here (not in the parent) so it renders only with the section.
 */
const PinnedResourcesSection = ({ children }: { children: ReactNode }) => {
  const t = useTranslations();
  return (
    <>
      <Separator />
      <section className="flex flex-col gap-2">
        <Header3 className="font-sans text-sm text-muted-foreground">
          {t('decisions.pinnedResourcesHeading')}
        </Header3>
        {children}
      </section>
    </>
  );
};

const PinnedResourcesSkeleton = () => (
  <div className="flex flex-col gap-2">
    <Skeleton className="h-12 w-full rounded-lg" />
    <Skeleton className="h-12 w-full rounded-lg" />
  </div>
);

// Shown when the resource fetch errors. The endpoint shouldn't normally fail,
// but surfacing a line beats silently dropping the whole section.
const PinnedResourcesError = () => {
  const t = useTranslations();
  return (
    <PinnedResourcesSection>
      <p>{t('decisions.pinnedResourcesLoadError')}</p>
    </PinnedResourcesSection>
  );
};
