'use client';

import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Item, ItemActions } from '@op/sense/Item';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { ProfileItem } from '@op/sense/ProfileItem';
import { LuChevronDown, LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** An organization that can steward the new project. `id` is its profile id. */
export interface ProjectSteward {
  id: string;
  name: string;
  avatarUrl?: string;
}

export function ProjectStewardsField({
  stewards,
  stewardProfileId,
  onStewardChange,
  onAddOrganization,
  disabled,
}: {
  /** The organizations the person may create a project in. */
  stewards: ProjectSteward[];
  stewardProfileId: string;
  onStewardChange: (stewardProfileId: string) => void;
  onAddOrganization: () => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const steward = stewards.find((option) => option.id === stewardProfileId);

  return (
    <div className="flex flex-col gap-2">
      {steward ? (
        <Item variant="outline" className="min-h-22 bg-background shadow-2xs">
          <ProfileItem
            avatar={
              <ProfileAvatar
                name={steward.name}
                src={steward.avatarUrl}
                alt=""
                size="lg"
              />
            }
            title={steward.name}
            titleClassName="font-normal"
            description={t('stewardRoleDescription')}
            descriptionClassName="mt-1.5 text-base whitespace-normal text-foreground"
            className="min-w-0 flex-1"
          />
          {stewards.length > 1 ? (
            <ItemActions>
              <StewardMenu
                stewards={stewards}
                stewardProfileId={stewardProfileId}
                onStewardChange={onStewardChange}
                disabled={disabled}
              />
            </ItemActions>
          ) : null}
        </Item>
      ) : null}
      <div>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={onAddOrganization}
          className="-ms-3 text-primary"
        >
          <LuPlus aria-hidden />
          {t('addOrganizationAction')}
        </Button>
      </div>
    </div>
  );
}

function StewardMenu({
  stewards,
  stewardProfileId,
  onStewardChange,
  disabled,
}: {
  stewards: ProjectSteward[];
  stewardProfileId: string;
  onStewardChange: (stewardProfileId: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tShared = useTranslations();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={t('stewardChangeAction')}
          />
        }
      >
        {tShared('Change')}
        <LuChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={stewardProfileId}
          onValueChange={(value) => {
            if (typeof value === 'string' && value !== stewardProfileId) {
              onStewardChange(value);
            }
          }}
        >
          {stewards.map((option) => (
            <DropdownMenuRadioItem
              key={option.id}
              value={option.id}
              closeOnClick
            >
              <ProfileAvatar
                name={option.name}
                src={option.avatarUrl}
                alt=""
                size="sm"
              />
              <bdi>{option.name}</bdi>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
