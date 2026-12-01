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

import { useTranslations } from '@/lib/i18n';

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
  const saveInstance = useSaveInstance(slug);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!saveInstance.isPending) {
          onOpenChange(open);
        }
      }}
    >
      <DialogContent showCloseButton={!saveInstance.isPending}>
        <LaunchForm
          instanceId={instanceId}
          isPrivate={isPrivate}
          saveInstance={saveInstance}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so each opening starts from the saved visibility. */
function LaunchForm({
  instanceId,
  isPrivate,
  saveInstance,
  onCancel,
}: {
  instanceId: string;
  isPrivate: boolean;
  saveInstance: ReturnType<typeof useSaveInstance>;
  onCancel: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const posthog = usePostHog();
  const [chosenPrivate, setChosenPrivate] = useState(isPrivate);

  const launch = () => {
    saveInstance.mutate(
      {
        instanceId,
        status: ProcessStatus.PUBLISHED,
        config: { isPrivate: chosenPrivate },
      },
      {
        onSuccess: (saved) => {
          if (saved.didPublish) {
            posthog.capture(
              'process_launch_confirmed',
              getDecisionCommonProperties({ decisionInstanceId: instanceId }),
            );
          }
          toast.success(t('launchSucceeded'));
        },
      },
    );
  };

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
          disabled={saveInstance.isPending}
        />
      </div>
      <DialogFooter>
        <Button
          variant="outline"
          disabled={saveInstance.isPending}
          onClick={onCancel}
        >
          {tShared('Cancel')}
        </Button>
        <Button loading={saveInstance.isPending} onClick={launch}>
          {t('launchConfirmAction')}
        </Button>
      </DialogFooter>
    </>
  );
}
