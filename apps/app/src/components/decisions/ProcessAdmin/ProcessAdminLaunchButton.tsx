'use client';

import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { isPhaseReady } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

export function ProcessAdminLaunchButton({
  instance,
}: {
  instance: ProcessInstanceWithPhases;
}) {
  const t = useTranslations('decisions.processAdmin');
  const hintId = useId();
  const blocker = getLaunchBlocker(instance);
  const hint = blocker === null ? null : t(blocker);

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
