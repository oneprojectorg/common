'use client';

import { useDisplayTimeZone } from '@/hooks/useDisplayTimeZone';
import { formatDeadline } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import { Alert, AlertDescription, AlertTitle } from '@op/sense/Alert';
import { useLocale } from 'next-intl';
import { useState } from 'react';
import { LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

const WARNING_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Warns that voting ends within a day while paper ballots wait to be counted:
 * the result is taken when the phase ends, and a sheet counted after that is
 * not in it.
 */
export const PhaseEndingAlert = ({
  processInstanceId,
  uncountedCount,
}: {
  processInstanceId: string;
  uncountedCount: number;
}) => {
  const t = useTranslations('paperBallot');
  const locale = useLocale();
  const timeZone = useDisplayTimeZone();
  const [now] = useState(() => Date.now());
  const [instance] = trpc.decision.getInstance.useSuspenseQuery({
    instanceId: processInstanceId,
  });
  const endDate = instance.instanceData?.phases?.find(
    (phase) => phase.phaseId === instance.currentStateId,
  )?.endDate;
  const msLeft = endDate ? new Date(endDate).getTime() - now : null;

  if (
    uncountedCount === 0 ||
    !endDate ||
    msLeft === null ||
    msLeft <= 0 ||
    msLeft > WARNING_WINDOW_MS
  ) {
    return null;
  }

  return (
    <Alert variant="warning" role="note">
      <LuClock aria-hidden />
      <AlertTitle>
        {t('phaseEndingTitle', {
          date: formatDeadline(endDate, locale, timeZone),
        })}
      </AlertTitle>
      <AlertDescription>
        {t('phaseEndingDescription', { count: uncountedCount })}
      </AlertDescription>
    </Alert>
  );
};
