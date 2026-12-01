'use client';

import type { DecisionPhase, InstanceData } from '@op/api/encoders';
import { isPhaseReady } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { cn } from '@op/sense/lib/utils';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

interface ProcessAdminLaunchButtonProps {
  phases: DecisionPhase[];
  templates: Pick<InstanceData, 'proposalTemplate' | 'rubricTemplate'>;
}

export function ProcessAdminLaunchButton({
  phases,
  templates,
}: ProcessAdminLaunchButtonProps) {
  const t = useTranslations('decisions.processAdmin');
  const hintId = useId();
  const blocker = getLaunchBlocker({ phases, templates });
  const hint = blocker === null ? null : t(blocker);

  // One button across readiness changes, so a live refetch keeps its focus.
  // aria-disabled, not disabled: a disabled button takes no hover or focus, so its tooltip would be unreachable.
  return (
    <>
      <Tooltip disabled={hint === null}>
        <TooltipTrigger
          render={
            <Button
              aria-disabled={hint !== null || undefined}
              aria-describedby={hint === null ? undefined : hintId}
              className={cn(hint !== null && 'cursor-not-allowed opacity-50')}
              onClick={(event) => {
                if (hint !== null) {
                  event.preventDefault();
                }
              }}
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
  templates,
}: ProcessAdminLaunchButtonProps):
  | 'launchBlockedNoPhases'
  | 'launchBlockedFirstPhase'
  | null {
  const [firstPhase] = phases;

  if (!firstPhase) {
    return 'launchBlockedNoPhases';
  }

  return isPhaseReady({ phase: firstPhase, decision: templates })
    ? null
    : 'launchBlockedFirstPhase';
}
