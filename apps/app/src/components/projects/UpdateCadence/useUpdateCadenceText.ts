import type { Cadence } from '@op/types/cadence';
import { useFormatter } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

import { useProjectDates } from '../projectDates';

/** How a cadence reads in a sentence: "Every 3 months", "On Mar 10, Jun 10", "No set cadence". */
export const useUpdateCadenceText = () => {
  const t = useTranslations('projects.cadence');
  const format = useFormatter();
  const { formatDay } = useProjectDates();

  return (updateCadence: Cadence | null): string => {
    if (!updateCadence) {
      return t('noSetCadence');
    }

    if (updateCadence.kind === 'interval') {
      return t('everyMonths', { months: updateCadence.months });
    }

    if (updateCadence.dates.length === 0) {
      return t('onDatesToBeSet');
    }

    return t('onDates', {
      dates: format.list([...updateCadence.dates].sort().map(formatDay), {
        type: 'unit',
      }),
    });
  };
};
