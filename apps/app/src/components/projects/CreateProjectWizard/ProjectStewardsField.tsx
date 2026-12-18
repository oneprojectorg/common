'use client';

import { Button } from '@op/sense/Button';
import { Item } from '@op/sense/Item';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { ProfileItem } from '@op/sense/ProfileItem';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

export interface ProjectSteward {
  id: string;
  name: string;
  avatarUrl?: string;
  description: string;
}

export function ProjectStewardsField({
  stewards,
  onAddOrganization,
  disabled,
}: {
  stewards: ProjectSteward[];
  onAddOrganization: () => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {stewards.map((steward) => (
          <Item
            key={steward.id}
            variant="outline"
            render={<li />}
            className="min-h-22 bg-background shadow-2xs"
          >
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
              description={steward.description}
              descriptionClassName="mt-1.5 text-base text-foreground"
              className="w-full"
            />
          </Item>
        ))}
      </ul>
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
