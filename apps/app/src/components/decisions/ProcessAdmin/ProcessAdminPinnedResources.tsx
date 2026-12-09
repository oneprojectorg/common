'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { Button } from '@op/sense/Button';
import { Suspense } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  OverviewPinnedResourcesSuspense,
  PinnedResourcesError,
  PinnedResourcesSkeleton,
} from '../OverviewPinnedResources';
import { useDecisionPanelState } from '../panelState';
import { AdminEmptyState } from './AdminEmptyState';

export function ProcessAdminPinnedResources({
  profileId,
  canManage,
}: {
  profileId: string;
  canManage: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <APIErrorBoundary fallbacks={{ default: () => <PinnedResourcesError /> }}>
      <Suspense fallback={<PinnedResourcesSkeleton />}>
        <OverviewPinnedResourcesSuspense
          profileId={profileId}
          action={canManage ? <AddResourceButton /> : null}
          emptyState={
            canManage ? (
              <AdminEmptyState
                title={t('noResourcesTitle')}
                description={t('noResourcesDescription')}
                action={<AddResourceButton />}
              />
            ) : undefined
          }
        />
      </Suspense>
    </APIErrorBoundary>
  );
}

/** Opens the side panel's Resources tab on its add form. */
function AddResourceButton() {
  const t = useTranslations('decisions.processAdmin');
  const [, setPanelState] = useDecisionPanelState();

  return (
    <Button
      variant="link"
      className="w-fit"
      onClick={() => setPanelState({ panel: 'resources', addResource: true })}
    >
      <LuPlus data-icon="inline-start" className="size-4" aria-hidden />
      {t('addResourceAction')}
    </Button>
  );
}
