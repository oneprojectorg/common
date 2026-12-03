'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { ProcessStatus } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { FieldTitle } from '@op/sense/Field';
import { toast } from '@op/sense/Toast';
import { usePostHog } from 'posthog-js/react';
import { useState } from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import { ProcessAdminVisibilityOptions } from './ProcessAdminVisibilityOptions';
import { useSaveInstance } from './useSaveInstance';

interface ProcessAdminLaunchDialogProps {
  slug: string;
  instanceId: string;
  isPrivate: boolean;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export function ProcessAdminLaunchDialog({
  slug,
  instanceId,
  isPrivate,
  isOpen,
  onOpenChange,
}: ProcessAdminLaunchDialogProps) {
  const t = useTranslations('decisions.processAdmin');
  const posthog = usePostHog();
  const router = useRouter();
  // Set once and never cleared: the dialog stays locked until the new page replaces this one.
  const [isLeaving, setIsLeaving] = useState(false);
  const saveInstance = useSaveInstance(slug, {
    onSaved: (saved) => {
      if (!saved.didPublish) {
        return;
      }
      posthog.capture(
        'process_launch_confirmed',
        getDecisionCommonProperties({ decisionInstanceId: instanceId }),
      );
      toast.success(t('launchSucceeded'));
      // Publishing replaces the draft's slug, so the page at the old one is gone.
      setIsLeaving(true);
      router.replace(`/decisions/${saved.slug}/manage`);
    },
  });
  const isBusy = saveInstance.isPending || isLeaving;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!isBusy) {
          onOpenChange(open);
        }
      }}
    >
      <DialogContent showCloseButton={!isBusy}>
        <LaunchForm
          isPrivate={isPrivate}
          isPending={isBusy}
          onLaunch={(chosenPrivate) =>
            saveInstance.mutate({
              instanceId,
              status: ProcessStatus.PUBLISHED,
              config: { isPrivate: chosenPrivate },
            })
          }
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so each opening starts from the saved visibility. */
function LaunchForm({
  isPrivate,
  isPending,
  onLaunch,
  onCancel,
}: {
  isPrivate: boolean;
  isPending: boolean;
  onLaunch: (isPrivate: boolean) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const [chosenPrivate, setChosenPrivate] = useState(isPrivate);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('launchAction')}</DialogTitle>
        <DialogDescription>{t('launchDialogDescription')}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-3 px-6 py-4">
        <FieldTitle>{t('visibilitySection')}</FieldTitle>
        <ProcessAdminVisibilityOptions
          isPrivate={chosenPrivate}
          onChange={setChosenPrivate}
          disabled={isPending}
        />
      </div>
      <DialogFooter>
        <Button variant="outline" disabled={isPending} onClick={onCancel}>
          {tShared('Cancel')}
        </Button>
        <Button loading={isPending} onClick={() => onLaunch(chosenPrivate)}>
          {t('launchConfirmAction')}
        </Button>
      </DialogFooter>
    </>
  );
}
