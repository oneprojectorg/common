'use client';

import { Button } from '@op/sense/Button';
import { FieldDescription } from '@op/sense/Field';
import { Item, ItemActions } from '@op/sense/Item';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { ProfileItem } from '@op/sense/ProfileItem';
import { useId, useState } from 'react';
import { LuPlus, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { StewardOrganizationPicker } from '../StewardOrganizationPicker';

/** An organization that can steward the new project. `id` is its profile id. */
export interface ProjectSteward {
  id: string;
  name: string;
  avatarUrl?: string;
}

/**
 * The organizations that will steward the new project, one row each. The
 * person adds more of the organizations they may create in, and removes any
 * while one stays.
 */
export function ProjectStewardsField({
  stewards,
  stewardProfileIds,
  onAdd,
  onRemove,
  disabled,
}: {
  /** The organizations the person may create a project in. */
  stewards: ProjectSteward[];
  stewardProfileIds: string[];
  onAdd: (stewardProfileId: string) => void;
  onRemove: (stewardProfileId: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tStewards = useTranslations('projects.stewards');
  const inputId = useId();
  const hintId = useId();
  const [isAdding, setIsAdding] = useState(false);
  const chosen = stewardProfileIds.flatMap(
    (id) => stewards.find((steward) => steward.id === id) ?? [],
  );
  const available = stewards.filter(
    (steward) => !stewardProfileIds.includes(steward.id),
  );
  const canRemove = chosen.length > 1;

  return (
    <div className="flex flex-col gap-2">
      {chosen.map((steward) => (
        <Item
          key={steward.id}
          variant="outline"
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
            description={t('stewardRoleDescription')}
            descriptionClassName="mt-1.5 text-base whitespace-normal text-foreground"
            className="min-w-0 flex-1"
          />
          {canRemove ? (
            <ItemActions>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={disabled}
                aria-label={tStewards('removeLabel', { name: steward.name })}
                onClick={() => onRemove(steward.id)}
              >
                <LuX aria-hidden />
              </Button>
            </ItemActions>
          ) : null}
        </Item>
      ))}
      {available.length > 0 && isAdding ? (
        <div className="flex flex-col gap-2">
          <StewardOrganizationPicker
            organizations={available}
            inputId={inputId}
            hintId={hintId}
            inputLabel={tStewards('searchLabel')}
            disabled={disabled}
            autoFocus
            onSelect={(organization) => {
              onAdd(organization.id);
              if (available.length === 1) {
                setIsAdding(false);
              }
            }}
          />
          <FieldDescription id={hintId}>
            {t('stewardsAddHint')}
          </FieldDescription>
        </div>
      ) : null}
      {available.length > 0 && !isAdding ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => setIsAdding(true)}
            className="-ms-3 text-primary"
          >
            <LuPlus aria-hidden />
            {t('addOrganizationAction')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
