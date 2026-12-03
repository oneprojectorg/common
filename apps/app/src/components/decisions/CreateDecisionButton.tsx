'use client';

import { useCreateDecision } from '@/hooks/useCreateDecision';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { Button } from '@op/sense/Button';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

export const CreateDecisionButton = () => {
  const t = useTranslations('decisions');
  const createDecisionEnabled = useFeatureFlag('create_decision_process');
  const { createDecision, isCreating } = useCreateDecision();

  if (!createDecisionEnabled) {
    return null;
  }

  return (
    <Button loading={isCreating} onClick={createDecision}>
      <LuPlus data-icon="inline-start" />
      {t('newDecisionAction')}
    </Button>
  );
};
