'use client';

import { StatusBadge } from '@op/sense/StatusBadge';
import { useFormatter } from 'next-intl';
import { LuCalendar } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

interface ProcessStartBadgeProps {
  /** The first phase's start, as stored (an ISO instant). */
  startDate?: string;
}

/**
 * Stands in for the overview's proposal calls to action before the first phase
 * begins, telling visitors when the process opens ("Process starts Tue, Jan
 * 19"). Renders nothing without a valid date, so bad data never shows
 * "Invalid Date".
 */
export function ProcessStartBadge({ startDate }: ProcessStartBadgeProps) {
  const t = useTranslations('decisions');
  const format = useFormatter();
  if (!startDate) {
    return null;
  }
  const parsed = new Date(startDate);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return (
    <StatusBadge variant="inactive" icon={LuCalendar}>
      {t('processStartsOn', {
        date: format.dateTime(parsed, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
      })}
    </StatusBadge>
  );
}
