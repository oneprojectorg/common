'use client';

import { useMaybeUser } from '@/utils/UserProvider';
import { toast } from '@op/sense/Toast';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

import { getStewardOrganizations } from './CreateProjectWizard/getStewardOrganizations';
import { NEW_PROJECT_PATH } from './paths';

/**
 * Returns a function that opens the create-a-project wizard. A person who may
 * create in no organization gets a toast and stays on the page, because an
 * organization stewards each project.
 */
export const useOpenCreateProject = () => {
  const user = useMaybeUser();
  const t = useTranslations('projects.createWizard');
  const router = useRouter();
  const pathname = usePathname();

  return () => {
    if (!user || getStewardOrganizations(user).length === 0) {
      toast(t('noStewardTitle'), { description: t('noStewardDescription') });
      return;
    }

    saveWizardOrigin(pathname);
    router.push(NEW_PROJECT_PATH);
  };
};
