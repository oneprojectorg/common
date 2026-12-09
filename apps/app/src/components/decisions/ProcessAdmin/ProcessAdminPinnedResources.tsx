'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { Button } from '@op/sense/Button';
import dynamic from 'next/dynamic';
import { type Ref, Suspense, useRef, useState } from 'react';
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
  const [hasOpened, setHasOpened] = useState(false);
  const emptyAddButtonRef = useRef<HTMLButtonElement>(null);
  const listAddButtonRef = useRef<HTMLButtonElement | null>(null);
  // The first add swaps the empty state's button for the list's after the list refetches, which lands after the dialog has closed.
  const focusListButtonOnMountRef = useRef(false);

  if (!canManage && isAdding) {
    setIsAdding(false);
  }

  const openDialog = () => {
    focusListButtonOnMountRef.current = false;
    setHasOpened(true);
    setIsAdding(true);
  };

  const setListAddButton = (node: HTMLButtonElement | null) => {
    listAddButtonRef.current = node;
    if (node && focusListButtonOnMountRef.current) {
      focusListButtonOnMountRef.current = false;
      node.focus();
    }
  };

  return (
    <>
      <APIErrorBoundary fallbacks={{ default: () => <PinnedResourcesError /> }}>
        <Suspense fallback={<PinnedResourcesSkeleton />}>
          <OverviewPinnedResourcesSuspense
            profileId={profileId}
            action={
              canManage ? (
                <AddResourceButton ref={setListAddButton} onClick={openDialog}>
                  {t('addResourceAction')}
                </AddResourceButton>
              ) : null
            }
            emptyState={
              canManage ? (
                <AdminEmptyState
                  title={t('noResourcesTitle')}
                  description={t('noResourcesDescription')}
                  action={
                    <AddResourceButton
                      ref={emptyAddButtonRef}
                      onClick={openDialog}
                    >
                      {t('addResourceAction')}
                    </AddResourceButton>
                  }
                />
              ) : undefined
            }
          />
        </Suspense>
      </APIErrorBoundary>
      {canManage && hasOpened ? (
        <ProcessAdminAddResourceDialog
          profileId={profileId}
          open={isAdding}
          onOpenChange={setIsAdding}
          onAdded={() => {
            focusListButtonOnMountRef.current =
              emptyAddButtonRef.current !== null;
            setIsAdding(false);
          }}
          finalFocus={() =>
            listAddButtonRef.current ?? emptyAddButtonRef.current ?? true
          }
        />
      ) : null}
    </>
  );
}

function AddResourceButton({
  ref,
  onClick,
  children,
}: {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  children: string;
}) {
  return (
    <Button ref={ref} variant="link" className="w-fit" onClick={onClick}>
      <LuPlus data-icon="inline-start" className="size-4" aria-hidden />
      {children}
    </Button>
  );
}
