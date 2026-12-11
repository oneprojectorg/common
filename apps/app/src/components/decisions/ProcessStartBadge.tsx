'use client';

import { StatusBadge } from '@op/sense/StatusBadge';
import { useFormatter } from 'next-intl';
import { LuCalendar } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

interface ProcessStartBadgeProps {
  startDate?: string;
}

export function ProcessStartBadge({ startDate }: ProcessStartBadgeProps) {
  const t = useTranslations('decisions');
  const format = useFormatter();
  const parsed = startDate ? new Date(startDate) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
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
