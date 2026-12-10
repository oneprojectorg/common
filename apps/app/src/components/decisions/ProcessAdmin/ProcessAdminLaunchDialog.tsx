'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { trpc } from '@op/api/client';
import { ProcessStatus } from '@op/api/encoders';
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
import { usePostHog } from 'posthog-js/react';
import { useId, useState } from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import { ProcessAdminLaunchSuccess } from './ProcessAdminLaunchSuccess';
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
  isPrivate: boolean;
  expectedParticipants: number | null;
  expectedProposals: number | null;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export function ProcessAdminLaunchDialog({
  slug,
  instanceId,
  isPrivate,
  expectedParticipants,
  expectedProposals,
  isOpen,
  onOpenChange,
}: ProcessAdminLaunchDialogProps) {
  const posthog = usePostHog();
  const router = useRouter();
  const utils = trpc.useUtils();
  // Publishing replaces the draft's slug: this page stays up behind the dialog, but its URL is gone.
  const [live, setLive] = useState<{
    slug: string;
    isPrivate: boolean;
  } | null>(null);
  // Set once and never cleared: the dialog stays locked until the live page replaces this one.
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
      setLive({
        slug: saved.slug,
        isPrivate: Boolean(
          saved.processInstance.instanceData.config?.isPrivate,
        ),
      });
      void utils.decision.listDecisionProfiles.invalidate();
      router.prefetch(`/decisions/${saved.slug}`);
    },
  });

  const goLive = (target: string) => {
    setIsLeaving(true);
    router.replace(`/decisions/${target}`);
  };

  return (
    <Dialog
      open={isOpen || live !== null}
      onOpenChange={(open) => {
        if (saveInstance.isPending || isLeaving) {
          return;
        }
        if (live !== null) {
          goLive(live.slug);
          return;
        }
        onOpenChange(open);
      }}
    >
      <DialogContent
        showCloseButton={!saveInstance.isPending && live === null}
        className="sm:max-w-136"
      >
        {live === null ? (
          <LaunchForm
            initialChoices={{
              isPrivate,
              expectedParticipants,
              expectedProposals,
            }}
            isPending={saveInstance.isPending}
            onLaunch={(choices) =>
              saveInstance.mutate({
                instanceId,
                status: ProcessStatus.PUBLISHED,
                config: choices,
              })
            }
            onCancel={() => onOpenChange(false)}
          />
        ) : (
          <ProcessAdminLaunchSuccess
            slug={live.slug}
            isPrivate={live.isPrivate}
            isLeaving={isLeaving}
            onGoLive={() => goLive(live.slug)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so each opening starts from the saved choices. */
function LaunchForm({
  initialChoices,
  isPending,
  onLaunch,
  onCancel,
}: {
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
            label={t('expectedProposals')}
            description={t('expectedProposalsHint')}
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
