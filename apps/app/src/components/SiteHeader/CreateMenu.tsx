'use client';

import { useIsMobile } from '@/hooks/useIsMobile';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { useState } from 'react';
import { LuBuilding, LuFolder, LuMessageCircle, LuPlus } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { CreateOrganizationModal } from '@/components/Profile/ProfileDetails/CreateOrganizationModal';
import { WIZARD_PATH } from '@/components/decisions/CreateProcessWizard/entry';
import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';
import { NEW_PROJECT_PATH } from '@/components/projects/paths';

export const CreateMenu = () => {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const [isCreatingOrganization, setIsCreatingOrganization] = useState(false);

  const label = t('Create');

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="default"
              size={isMobile ? 'icon' : 'default'}
              aria-label={isMobile ? label : undefined}
            />
          }
        >
          <LuPlus data-icon="inline-start" />
          <span className="hidden sm:block">{label}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem
            onClick={() => {
              saveWizardOrigin(pathname);
              router.push(WIZARD_PATH);
            }}
          >
            <LuMessageCircle /> {t('shell.createDecisionProcessMenuAction')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setIsCreatingOrganization(true)}>
            <LuBuilding /> {t('Organization')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push(NEW_PROJECT_PATH)}>
            <LuFolder /> {t('projects.createProjectMenuAction')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Outside the menu, so the dialog stays open when the menu closes. */}
      <CreateOrganizationModal
        isOpen={isCreatingOrganization}
        onOpenChange={setIsCreatingOrganization}
      />
    </>
  );
};
