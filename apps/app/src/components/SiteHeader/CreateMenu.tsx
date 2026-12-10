'use client';

import { useCreateDecision } from '@/hooks/useCreateDecision';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useRequiredUser } from '@/utils/UserProvider';
import { EntityType } from '@op/api/encoders';
import { useMediaQuery } from '@op/hooks';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Spinner } from '@op/sense/Spinner';
import { screens } from '@op/styles/constants';
import { useState } from 'react';
import {
  LuMessageCircle,
  LuPlus,
  LuUserPlus,
  LuUsers,
  LuWandSparkles,
} from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { WIZARD_PATH } from '@/components/decisions/CreateProcessWizard/entry';
import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

import { InviteUserModal } from '../InviteUserModal';
import { CreateOrganizationModal } from '../Profile/ProfileDetails/CreateOrganizationModal';

// Tailwind v4 default sm breakpoint (640px)
const SM_BREAKPOINT = screens.sm;

export const CreateMenu = () => {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isCreateOrganizationModalOpen, setIsCreateOrganizationModalOpen] =
    useState(false);
  const { user } = useRequiredUser();
  const isOrg = user.currentProfile?.type === EntityType.ORG;
  const isMobile = useMediaQuery(`(max-width: ${SM_BREAKPOINT})`);
  const createDecisionEnabled = useFeatureFlag('create_decision_process');
  const newProcessAdminEnabled = useFeatureFlag('new_process_admin_enabled');
  const { createDecision, isCreating: isCreatingDecision } =
    useCreateDecision();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  return (
    <>
      <DropdownMenu
        open={isMenuOpen || isCreatingDecision}
        onOpenChange={setIsMenuOpen}
      >
        <DropdownMenuTrigger
          render={
            <Button variant="default" size={isMobile ? 'icon' : 'default'} />
          }
        >
          <LuPlus className="size-4" />
          <span className="hidden sm:block">{t('Create')}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onClick={() => setIsCreateOrganizationModalOpen(true)}
          >
            <LuUsers className="size-4" /> {t('Organization')}
          </DropdownMenuItem>
          {createDecisionEnabled && (
            <DropdownMenuItem
              data-testid="create-decision-process"
              disabled={isCreatingDecision}
              onClick={createDecision}
            >
              {isCreatingDecision ? (
                <Spinner className="size-4" />
              ) : (
                <LuMessageCircle className="size-4" />
              )}{' '}
              {t('shell.createDecisionAction')}
            </DropdownMenuItem>
          )}
          {newProcessAdminEnabled && (
            // The badge joins the accessible name, so the two items differ.
            <DropdownMenuItem
              data-testid="create-decision-process-wizard"
              disabled={isCreatingDecision}
              onClick={() => {
                saveWizardOrigin(pathname);
                router.push(WIZARD_PATH);
              }}
            >
              <LuWandSparkles className="size-4" />{' '}
              {t('shell.createDecisionAction')}
              <Badge variant="accent" className="ms-auto">
                {t('Alpha')}
              </Badge>
            </DropdownMenuItem>
          )}
          {isOrg && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setIsInviteModalOpen(true)}>
                <LuUserPlus className="size-4" />{' '}
                {t('shell.inviteMemberAction')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateOrganizationModal
        isOpen={isCreateOrganizationModalOpen}
        onOpenChange={setIsCreateOrganizationModalOpen}
      />
      {isOrg && (
        <InviteUserModal
          isOpen={isInviteModalOpen}
          onOpenChange={setIsInviteModalOpen}
        />
      )}
    </>
  );
};
