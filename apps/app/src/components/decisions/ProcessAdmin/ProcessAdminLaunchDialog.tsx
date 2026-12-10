'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { ProcessStatus } from '@op/api/encoders';
import type { ProcessNoun } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Header3 } from '@op/sense/Header';
import { NumberField } from '@op/sense/NumberField';
import { Separator } from '@op/sense/Separator';
import { toast } from '@op/sense/Toast';
import { usePostHog } from 'posthog-js/react';
import { useId, useState } from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import { ProcessAdminVisibilityOptions } from './ProcessAdminVisibilityOptions';
import { useSaveInstance } from './useSaveInstance';

interface LaunchChoices {
  isPrivate: boolean;
  expectedParticipants: number | null;
  expectedProposals: number | null;
}

interface ProcessAdminLaunchDialogProps {
  slug: string;
  instanceId: string;
  /** What the process's first Submissions phase collects. */
  noun: ProcessNoun;
  isPrivate: boolean;
  expectedParticipants: number | null;
  expectedProposals: number | null;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export function ProcessAdminLaunchDialog({
  slug,
  instanceId,
  noun,
  isPrivate,
  expectedParticipants,
  expectedProposals,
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
      router.replace(`/decisions/${saved.slug}`);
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
      <DialogContent showCloseButton={!isBusy} className="sm:max-w-136">
        <LaunchForm
          noun={noun}
          initialChoices={{
            isPrivate,
            expectedParticipants,
            expectedProposals,
          }}
          isPending={isBusy}
          onLaunch={(choices) =>
            saveInstance.mutate({
              instanceId,
              status: ProcessStatus.PUBLISHED,
              config: choices,
            })
          }
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so each opening starts from the saved choices. */
function LaunchForm({
  noun,
  initialChoices,
  isPending,
  onLaunch,
  onCancel,
}: {
  noun: ProcessNoun;
  initialChoices: LaunchChoices;
  isPending: boolean;
  onLaunch: (choices: LaunchChoices) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const [choices, setChoices] = useState(initialChoices);
  const hasInvalidTarget =
    getTargetError(choices.expectedParticipants) !== null ||
    getTargetError(choices.expectedProposals) !== null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('launchAction')}</DialogTitle>
      </DialogHeader>
      <div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6">
        <section className="flex flex-col gap-4">
          <Header3 className="text-label">{t('targetSection')}</Header3>
          <TargetField
            label={t('expectedParticipants')}
            description={t('expectedParticipantsHint')}
            value={choices.expectedParticipants}
            disabled={isPending}
            onChange={(expectedParticipants) =>
              setChoices((current) => ({ ...current, expectedParticipants }))
            }
          />
          <TargetField
            label={t('expectedProposals', { noun })}
            description={t('expectedProposalsHint', { noun })}
            value={choices.expectedProposals}
            disabled={isPending}
            onChange={(expectedProposals) =>
              setChoices((current) => ({ ...current, expectedProposals }))
            }
          />
        </section>
        <Separator />
        <section className="flex flex-col gap-4">
          <Header3 className="text-label">{t('visibilitySection')}</Header3>
          <ProcessAdminVisibilityOptions
            layout="columns"
            isPrivate={choices.isPrivate}
            onChange={(isPrivate) =>
              setChoices((current) => ({ ...current, isPrivate }))
            }
            disabled={isPending}
          />
        </section>
      </div>
      <DialogFooter>
        <Button variant="outline" disabled={isPending} onClick={onCancel}>
          {tShared('Cancel')}
        </Button>
        <Button
          loading={isPending}
          disabled={hasInvalidTarget}
          onClick={() => onLaunch(choices)}
        >
          {t('launchConfirmAction')}
        </Button>
      </DialogFooter>
    </>
  );
}

function TargetField({
  label,
  description,
  value,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  value: number | null;
  disabled: boolean;
  onChange: (value: number | null) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const inputId = useId();
  const descriptionId = useId();
  const [isErrorShown, setIsErrorShown] = useState(false);
  const error = getTargetError(value);

  return (
    <Field orientation="horizontal" className="gap-6">
      <FieldContent>
        <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      </FieldContent>
      <NumberField
        id={inputId}
        aria-describedby={descriptionId}
        value={value}
        disabled={disabled}
        errorMessage={
          isErrorShown && error
            ? t(error === 'negative' ? 'targetNegative' : 'targetNotWhole')
            : undefined
        }
        onChange={(next) => {
          if (!getTargetError(next)) {
            setIsErrorShown(false);
          }
          onChange(next);
        }}
        onBlur={() => setIsErrorShown(true)}
        className="w-28 shrink-0"
      />
    </Field>
  );
}

function getTargetError(value: number | null) {
  if (value === null) {
    return null;
  }
  if (value < 0) {
    return 'negative';
  }
  return Number.isSafeInteger(value) ? null : 'notWhole';
}
