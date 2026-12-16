'use client';

import { trpc } from '@op/api/client';
import { Accordion } from '@op/sense/Accordion';
import { Button } from '@op/sense/Button';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import ErrorBoundary from '@/components/ErrorBoundary';

import { AddResourcePanel } from './AddResourcePanel';
import { CollectionResourcesSuspense } from './CollectionResources';
import { CollectionSection } from './CollectionSection';
import { ResourceDropZone } from './ResourceDropZone';
import { ResourceEmptyState } from './ResourceEmptyState';

export const ResourcesTabContent = ({
  profileId,
  canManage,
  canRead,
  adding,
  onAddingChange,
}: {
  profileId: string;
  canManage: boolean;
  canRead: boolean;
  /** Whether the add form covers the list. */
  adding: boolean;
  onAddingChange: (adding: boolean) => void;
}) => {
  const t = useTranslations('resources');
  // Shares the cache with ResourcesFeed's suspense query — used only to hide
  // the footer when the list is empty (the empty state has its own CTA).
  const { data } = trpc.resources.collections.list.useQuery(
    { profileId },
    { enabled: canRead, staleTime: 30 * 1000 },
  );
  const collections = data?.items;
  const isEmpty = collections !== undefined && collections.length === 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col overflow-y-auto px-4 py-4 sm:px-6">
        <div className="mt-4">
          {canRead ? (
            <ErrorBoundary>
              <Suspense
                fallback={
                  <div className="flex flex-col gap-2">
                    <Skeleton className="h-44 w-full rounded-lg" />
                    <Skeleton className="h-44 w-full rounded-lg" />
                  </div>
                }
              >
                <ResourcesFeed
                  profileId={profileId}
                  canManage={canManage}
                  onAddResource={() => onAddingChange(true)}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <ResourceEmptyState variant="no-access" />
          )}
        </div>
      </div>
      {canManage && !adding && !isEmpty ? (
        <div className="shrink-0 border-t border-border bg-white px-4 py-6 sm:px-6">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onAddingChange(true)}
            className="w-full justify-center"
          >
            <LuPlus className="size-4" />
            {t('addAction')}
          </Button>
        </div>
      ) : null}
      {canManage && adding ? (
        <div className="absolute inset-0 z-10 flex flex-col overflow-hidden rounded-t-lg border-t border-border bg-white shadow-lg">
          <AddResourcePanel
            profileId={profileId}
            onClose={() => onAddingChange(false)}
          />
        </div>
      ) : null}
    </div>
  );
};

const ResourcesFeed = ({
  profileId,
  canManage,
  onAddResource,
}: {
  profileId: string;
  canManage: boolean;
  onAddResource: () => void;
}) => {
  const [{ items: collections }] =
    trpc.resources.collections.list.useSuspenseQuery(
      { profileId },
      { staleTime: 30 * 1000 },
    );

  if (collections.length === 0) {
    // Managers can drop a file/link straight onto the empty state — the drop
    // lazily creates the Default collection. Readers just see the empty state.
    if (canManage) {
      return (
        <ResourceDropZone profileId={profileId} collectionId={null} items={[]}>
          <ResourceEmptyState
            variant="admin-empty"
            onAddResource={onAddResource}
          />
        </ResourceDropZone>
      );
    }
    return <ResourceEmptyState variant="member-empty" />;
  }

  // Multi-section grouping isn't user-controllable yet, so when there's only
  // one collection the accordion is just visual noise — render the items
  // directly. The accordion comes back as soon as a second collection exists.
  if (collections.length === 1) {
    const collection = collections[0]!;
    return (
      <CollectionResourcesSuspense
        profileId={profileId}
        collectionId={collection.id}
        canManage={canManage}
      />
    );
  }

  return (
    <Accordion
      multiple
      defaultValue={collections.map((c) => c.id)}
      className="gap-4"
    >
      {collections.map((collection) => (
        <CollectionSection
          key={collection.id}
          profileId={profileId}
          collectionId={collection.id}
          name={collection.name}
          canManage={canManage}
        />
      ))}
    </Accordion>
  );
};
