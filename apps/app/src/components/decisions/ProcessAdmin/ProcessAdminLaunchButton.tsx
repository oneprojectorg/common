'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { type ProposalTemplateSchema, isPhaseReady } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { Suspense, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ProcessAdminLaunchDialog } from './ProcessAdminLaunchDialog';
import { usePhaseProposalForms } from './usePhaseProposalForms';

type LaunchButtonProps = {
  slug: string;
  instance: ProcessInstanceWithPhases;
};

export function ProcessAdminLaunchButton(props: LaunchButtonProps) {
  const t = useTranslations('decisions.processAdmin');
  // Launch stays off until the first phase's form is known to be valid.
  const unavailable = <Button disabled>{t('launchAction')}</Button>;

  return (
    <APIErrorBoundary fallbacks={{ default: () => unavailable }}>
      <Suspense fallback={unavailable}>
        <LaunchButtonSuspense {...props} />
      </Suspense>
    </APIErrorBoundary>
  );
}

function LaunchButtonSuspense({ slug, instance }: LaunchButtonProps) {
  const t = useTranslations('decisions.processAdmin');
  const hintId = useId();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const proposalForms = usePhaseProposalForms({
    processInstanceId: instance.id,
    phases: instance.phases.slice(0, 1),
  });
  const blocker = getLaunchBlocker(instance, proposalForms);
  const hint = blocker === null ? null : t(blocker);

  if (hint !== null && isDialogOpen) {
    setIsDialogOpen(false);
  }

  // Focusable while disabled, so the tooltip stays reachable by hover and keyboard.
  return (
    <>
      <Tooltip disabled={hint === null}>
        <TooltipTrigger
          render={
            <Button
              disabled={hint !== null}
              focusableWhenDisabled
              aria-describedby={hint === null ? undefined : hintId}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              onClick={() => setIsDialogOpen(true)}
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
      <ProcessAdminLaunchDialog
        slug={slug}
        instanceId={instance.id}
        isPrivate={Boolean(instance.instanceData.config?.isPrivate)}
        isOpen={isDialogOpen}
        onOpenChange={setIsDialogOpen}
      />
    </>
  );
}

function getLaunchBlocker(
  { phases, instanceData }: ProcessInstanceWithPhases,
  proposalForms: ReadonlyMap<string, ProposalTemplateSchema | undefined>,
): 'launchBlockedNoPhases' | 'launchBlockedFirstPhase' | null {
  const [firstPhase] = phases;

  if (!firstPhase) {
    return 'launchBlockedNoPhases';
  }

  return isPhaseReady({
    phase: firstPhase,
    decision: instanceData,
    proposalForm: proposalForms.get(firstPhase.phaseId),
  })
    ? null
    : 'launchBlockedFirstPhase';
}
