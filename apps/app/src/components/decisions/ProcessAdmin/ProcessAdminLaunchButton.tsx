'use client';

import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { isPhaseReady } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ProcessAdminLaunchDialog } from './ProcessAdminLaunchDialog';

export function ProcessAdminLaunchButton({
  slug,
  instance,
  onLaunched,
}: {
  slug: string;
  instance: ProcessInstanceWithPhases;
  onLaunched: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const hintId = useId();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const blocker = getLaunchBlocker(instance);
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
        onLaunched={onLaunched}
      />
    </>
  );
}

function getLaunchBlocker({
  phases,
  instanceData,
}: ProcessInstanceWithPhases):
  | 'launchBlockedNoPhases'
  | 'launchBlockedFirstPhase'
  | null {
  const [firstPhase] = phases;

  if (!firstPhase) {
    return 'launchBlockedNoPhases';
  }

  return isPhaseReady({ phase: firstPhase, decision: instanceData })
    ? null
    : 'launchBlockedFirstPhase';
}
