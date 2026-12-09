'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { Button } from '@op/sense/Button';
import dynamic from 'next/dynamic';
import { Suspense, useRef, useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  OverviewPinnedResourcesSuspense,
  PinnedResourcesError,
  PinnedResourcesSkeleton,
} from '../OverviewPinnedResources';
import { AdminEmptyState } from './AdminEmptyState';

const ProcessAdminAddResourceDialog = dynamic(
  () =>
    import('./ProcessAdminAddResourceDialog').then(
      (module) => module.ProcessAdminAddResourceDialog,
    ),
  { loading: () => null },
);

export function ProcessAdminPinnedResources({
  profileId,
  canManage,
}: {
  profileId: string;
  canManage: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [isAdding, setIsAdding] = useState(false);
  // The empty state's button unmounts once the first resource lands, so focus returns to whichever add button is on screen.
  const addButtonRef = useRef<HTMLButtonElement>(null);

  const addButton = canManage ? (
    <Button
      ref={addButtonRef}
      variant="link"
      className="w-fit"
      onClick={() => setIsAdding(true)}
    >
      <LuPlus data-icon="inline-start" className="size-4" aria-hidden />
      {t('addResourceAction')}
    </Button>
  ) : null;

  return (
    <>
      <APIErrorBoundary fallbacks={{ default: () => <PinnedResourcesError /> }}>
        <Suspense fallback={<PinnedResourcesSkeleton />}>
          <OverviewPinnedResourcesSuspense
            profileId={profileId}
            action={addButton}
            emptyState={
              canManage ? (
                <AdminEmptyState
                  title={t('noResourcesTitle')}
                  description={t('noResourcesDescription')}
                  action={addButton}
                />
              ) : undefined
            }
          />
        </Suspense>
      </APIErrorBoundary>
      {canManage ? (
        <ProcessAdminAddResourceDialog
          profileId={profileId}
          open={isAdding}
          onOpenChange={setIsAdding}
          finalFocus={() => addButtonRef.current ?? true}
        />
      ) : null}
    </>
  );
}
