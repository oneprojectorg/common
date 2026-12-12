'use client';

import { useCreateDecision } from '@/hooks/useCreateDecision';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useIsMobile } from '@/hooks/useIsMobile';
import { Button } from '@op/sense/Button';
import { LuPlus } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { WIZARD_PATH } from '@/components/decisions/CreateProcessWizard/entry';
import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

// Without the new process admin, the old flow makes a draft from the first template.
export const NewProcessButton = () => {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const createDecisionEnabled = useFeatureFlag('create_decision_process');
  const newProcessAdminEnabled = useFeatureFlag('new_process_admin_enabled');
  const { createDecision, isCreating } = useCreateDecision();

  if (!newProcessAdminEnabled && !createDecisionEnabled) {
    return null;
  }

  const label = t('shell.createDecisionAction');

  return (
    <Button
      variant="default"
      size={isMobile ? 'icon' : 'default'}
      aria-label={isMobile ? label : undefined}
      data-testid={
        newProcessAdminEnabled
          ? 'create-decision-process-wizard'
          : 'create-decision-process'
      }
      loading={!newProcessAdminEnabled && isCreating}
      onClick={() => {
        if (newProcessAdminEnabled) {
          saveWizardOrigin(pathname);
          router.push(WIZARD_PATH);
          return;
        }
        createDecision();
      }}
    >
      <LuPlus data-icon="inline-start" />
      <span className="hidden sm:block">{label}</span>
    </Button>
  );
};
