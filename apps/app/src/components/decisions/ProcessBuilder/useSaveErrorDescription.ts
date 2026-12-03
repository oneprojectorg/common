import {
  CURRENT_PHASE_MISSING,
  CURRENT_PHASE_UNDELETABLE,
  STARTED_PHASES_LOCKED,
} from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

export const useSaveErrorDescription = () => {
  const t = useTranslations('decisions.processBuilder');

  return ({ message }: { message: string }): string => {
    switch (message) {
      case STARTED_PHASES_LOCKED:
        return t('startedPhasesLockedError');
      case CURRENT_PHASE_MISSING:
        return t('currentPhaseMissingError');
      case CURRENT_PHASE_UNDELETABLE:
        return t('currentPhaseUndeletableError');
      default:
        return message;
    }
  };
};
