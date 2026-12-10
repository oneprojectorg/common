'use client';

import { useCreateDecision } from '@/hooks/useCreateDecision';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useMediaQuery } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { screens } from '@op/styles/constants';
import { LuPlus } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

/**
 * The header's create action. People with the new process setup open its
 * wizard; everyone else still gets the old flow, which makes a draft from the
 * first template. With neither flag there is nothing to create, so it hides.
 */
export const NewProcessButton = () => {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useMediaQuery(`(max-width: ${screens.sm})`);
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
      // The label is hidden on mobile, where the button is icon-only.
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
          router.push('/decisions/new');
          return;
        }
        createDecision();
      }}
    >
      <LuPlus className="size-4" />
      <span className="hidden sm:block">{label}</span>
    </Button>
  );
};
