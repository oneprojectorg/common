'use client';

import { Button } from '@op/sense/Button';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { OverviewPinnedResources } from '../OverviewPinnedResources';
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
    <OverviewPinnedResources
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
  );
}

/** Opens the side panel's Resources tab on its add form. */
function AddResourceButton() {
  const t = useTranslations('decisions.processAdmin');
  const { openPanel } = useDecisionPanelState();

  return (
    <Button
      variant="link"
      className="w-fit"
      onClick={() => openPanel('resources', { addResource: true })}
    >
      <LuPlus data-icon="inline-start" className="size-4" aria-hidden />
      {t('addResourceAction')}
    </Button>
  );
}
