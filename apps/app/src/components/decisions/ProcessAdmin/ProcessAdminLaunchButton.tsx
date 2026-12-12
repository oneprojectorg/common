'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import {
  type ProposalTemplateSchema,
  getInstanceProcessNoun,
  isPhaseReady,
} from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import he from 'he';
import { Suspense, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { useAboutDraft } from './AboutDraftContext';
import { ProcessAdminLaunchDialog } from './ProcessAdminLaunchDialog';
import { hasViewableOverviewBody } from './hasViewableOverviewBody';
import { usePhaseProposalForms } from './usePhaseProposalForms';

type LaunchButtonProps = {
  slug: string;
  instance: ProcessInstanceWithPhases;
};

export function ProcessAdminLaunchButton(props: LaunchButtonProps) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <APIErrorBoundary
      fallbacks={{
        default: () => <LaunchTrigger hint={t('launchCheckError')} />,
      }}
    >
      <Suspense fallback={<LaunchTrigger hint={null} />}>
        <LaunchButtonSuspense {...props} />
      </Suspense>
    </APIErrorBoundary>
  );
}

function LaunchButtonSuspense({ slug, instance }: LaunchButtonProps) {
  const t = useTranslations('decisions.processAdmin');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const proposalForms = usePhaseProposalForms({
    processInstanceId: instance.id,
    phases: instance.phases.slice(0, 1),
  });
  const aboutDraft = useAboutDraft();
  const blocker = getLaunchBlocker({
    instance,
    proposalForms,
    aboutHasText: aboutDraft.hasText,
  });
  const hint =
    blocker === 'launchBlockedNoDescription'
      ? t(blocker, { section: t('aboutHeading') })
      : blocker && t(blocker);

  if (hint !== null && isDialogOpen) {
    setIsDialogOpen(false);
  }

  return (
    <>
      <LaunchTrigger
        hint={hint}
        onLaunch={
          hint === null
            ? () => {
                aboutDraft.flushRef.current?.();
                setIsDialogOpen(true);
              }
            : undefined
        }
      />
      <ProcessAdminLaunchDialog
        slug={slug}
        instanceId={instance.id}
        isPrivate={Boolean(instance.instanceData.config?.isPrivate)}
        expectedParticipants={
          instance.instanceData.config?.expectedParticipants ?? null
        }
        expectedProposals={
          instance.instanceData.config?.expectedProposals ?? null
        }
        noun={getInstanceProcessNoun(instance.instanceData)}
        isOpen={isDialogOpen}
        onOpenChange={setIsDialogOpen}
      />
    </>
  );
}

// Focusable while disabled, so the tooltip stays reachable by hover and keyboard.
function LaunchTrigger({
  hint,
  onLaunch,
}: {
  hint: string | null;
  onLaunch?: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const hintId = useId();

  return (
    <>
      <Tooltip disabled={hint === null}>
        <TooltipTrigger
          render={
            <Button
              disabled={onLaunch === undefined}
              focusableWhenDisabled
              aria-describedby={hint === null ? undefined : hintId}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              onClick={onLaunch}
            />
          }
        >
          {t('launchAction')}
        </TooltipTrigger>
        {hint === null ? null : <TooltipContent>{hint}</TooltipContent>}
      </Tooltip>
      {hint === null ? null : (
        <span id={hintId} className="sr-only">
          {hint}
        </span>
      )}
    </>
  );
}

function getLaunchBlocker({
  instance: { phases, instanceData, description },
  proposalForms,
  aboutHasText,
}: {
  instance: ProcessInstanceWithPhases;
  proposalForms: ReadonlyMap<string, ProposalTemplateSchema | undefined>;
  aboutHasText?: boolean;
}) {
  const [firstPhase] = phases;

  if (!firstPhase) {
    return 'launchBlockedNoPhases';
  }

  if (
    !isPhaseReady({
      phase: firstPhase,
      decision: instanceData,
      proposalForm: proposalForms.get(firstPhase.phaseId),
    })
  ) {
    return 'launchBlockedFirstPhase';
  }

  const hasAbout =
    aboutHasText ??
    (hasViewableOverviewBody(instanceData.overview?.body) ||
      Boolean(description && he.decode(description).trim()));

  return hasAbout ? null : 'launchBlockedNoDescription';
}
