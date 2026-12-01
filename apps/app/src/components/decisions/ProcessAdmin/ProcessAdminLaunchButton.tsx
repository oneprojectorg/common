'use client';

import type { DecisionPhase, InstanceData } from '@op/api/encoders';
import { isPhaseReady } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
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

  if (blocker === null) {
    return <Button>{t('launchAction')}</Button>;
  }

  const hint =
    blocker === 'noPhases'
      ? t('launchBlockedNoPhases')
      : t('launchBlockedFirstPhase');

  // aria-disabled, not disabled: a disabled button takes no hover or focus, so its tooltip would be unreachable.
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-disabled
              aria-describedby={hintId}
              className="cursor-not-allowed opacity-50"
              onClick={(event) => event.preventDefault()}
            />
          }
        >
          {t('launchAction')}
        </TooltipTrigger>
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
    </>
  );
}

function getLaunchBlocker({
  phases,
  templates,
}: ProcessAdminLaunchButtonProps): 'noPhases' | 'firstPhaseNotReady' | null {
  const [firstPhase] = phases;

  if (!firstPhase) {
    return 'noPhases';
  }

  return isPhaseReady({ phase: firstPhase, decision: templates })
    ? null
    : 'firstPhaseNotReady';
}
