'use client';

import { Button } from '@op/sense/Button';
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
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {stewards.map((steward) => (
          <li key={steward.id}>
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
              description={steward.description}
            />
          </li>
        ))}
      </ul>
      <div>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={onAddOrganization}
        >
          <LuPlus aria-hidden />
          {t('addOrganizationAction')}
        </Button>
      </div>
    </div>
  );
}
