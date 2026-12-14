'use client';

import { useIsMobile } from '@/hooks/useIsMobile';
import { Button } from '@op/sense/Button';
import { LuPlus } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { WIZARD_PATH } from '@/components/decisions/CreateProcessWizard/entry';
import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

export const NewProcessButton = () => {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();

  const label = t('shell.createDecisionAction');

  return (
    <Button
      variant="default"
      size={isMobile ? 'icon' : 'default'}
      aria-label={isMobile ? label : undefined}
      data-testid="create-decision-process-wizard"
      onClick={() => {
        saveWizardOrigin(pathname);
        router.push(WIZARD_PATH);
      }}
    >
      <LuPlus data-icon="inline-start" />
      <span className="hidden sm:block">{label}</span>
    </Button>
  );
};
