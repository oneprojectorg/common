'use client';

import { useIsMobile } from '@/hooks/useIsMobile';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { usePostHog } from 'posthog-js/react';
import { type ComponentType, useState } from 'react';
import { LuBuilding, LuFolder, LuMessageCircle, LuPlus } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { CreateOrganizationModal } from '@/components/Profile/ProfileDetails/CreateOrganizationModal';
import { WIZARD_PATH } from '@/components/decisions/CreateProcessWizard/entry';
import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';
import { NEW_PROJECT_PATH } from '@/components/projects/paths';

interface CreateMenuItem {
  /** Sent as the `item` property of `create_menu_item_selected`. */
  item: string;
  icon: ComponentType;
  label: string;
  onSelect: () => void;
}

export const CreateMenu = () => {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const posthog = usePostHog();
  const [isCreatingOrganization, setIsCreatingOrganization] = useState(false);

  const label = t('Create');

  const items: CreateMenuItem[] = [
    {
      item: 'decision_process',
      icon: LuMessageCircle,
      label: t('shell.createDecisionProcessMenuAction'),
      onSelect: () => {
        saveWizardOrigin(pathname);
        router.push(WIZARD_PATH);
      },
    },
    {
      item: 'organization',
      icon: LuBuilding,
      label: t('Organization'),
      onSelect: () => setIsCreatingOrganization(true),
    },
    {
      item: 'project',
      icon: LuFolder,
      label: t('projects.createMenuAction'),
      onSelect: () => {
        saveWizardOrigin(pathname);
        router.push(NEW_PROJECT_PATH);
      },
    },
  ];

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
        <DropdownMenuContent align="end" sideOffset={8} className="w-60">
          {items.map(({ item, icon: Icon, label: itemLabel, onSelect }) => (
            <DropdownMenuItem
              key={item}
              onClick={() => {
                posthog.capture('create_menu_item_selected', { item });
                onSelect();
              }}
            >
              <Icon /> {itemLabel}
            </DropdownMenuItem>
          ))}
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
