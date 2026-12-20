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
 * The organizations that will steward the new project, one row each, then
 * the organizations that will be asked to co-steward. The person searches any
 * organization: one they may create in stewards at once, any other is asked.
 * The stewards keep at least one.
 */
export function ProjectStewardsField({
  stewards,
  stewardProfileIds,
  askedStewards,
  onAdd,
  onRemove,
  onInvite,
  stewardDescription,
  stewardsHint,
  disabled,
}: {
  /** The organizations the person may create a project in. */
  stewards: ProjectSteward[];
  stewardProfileIds: string[];
  /** The organizations to ask to co-steward once the project exists. */
  askedStewards: ProjectSteward[];
  onAdd: (organization: ProjectSteward) => void;
  onRemove: (stewardProfileId: string) => void;
  /** Called when the person picks the invite-by-email row. */
  onInvite: () => void;
  /** The line under each steward. Omit for "Steward. Your organization." */
  stewardDescription?: string;
  /** Help under the stewards. Omit for none. */
  stewardsHint?: string;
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
  const canRemoveChosen = chosen.length > 1;

  return (
    <div className="flex flex-col gap-2">
      {chosen.map((steward) => (
        <ProjectStewardRow
          key={steward.id}
          steward={steward}
          description={stewardDescription ?? t('stewardRoleDescription')}
          removeLabel={
            canRemoveChosen
              ? tStewards('removeLabel', { name: steward.name })
              : undefined
          }
          onRemove={() => onRemove(steward.id)}
          disabled={disabled}
        />
      ))}
      {stewardsHint ? (
        <FieldDescription>{stewardsHint}</FieldDescription>
      ) : null}
      {askedStewards.map((steward) => (
        <ProjectStewardRow
          key={steward.id}
          steward={steward}
          description={t('stewardAskedDescription')}
          removeLabel={tStewards('removeLabel', { name: steward.name })}
          onRemove={() => onRemove(steward.id)}
          disabled={disabled}
        />
      ))}
      {isAdding ? (
        <div className="flex flex-col gap-2">
          <StewardOrganizationPicker
            excludedProfileIds={[
              ...stewardProfileIds,
              ...askedStewards.map(({ id }) => id),
            ]}
            inputId={inputId}
            hintId={hintId}
            inputLabel={tStewards('searchLabel')}
            inviteLabel={t('inviteByEmailAction')}
            onInvite={onInvite}
            disabled={disabled}
            autoFocus
            onSelect={onAdd}
          />
          <FieldDescription id={hintId}>
            {tStewards('addHint')}
          </FieldDescription>
        </div>
      ) : (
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
      )}
    </div>
  );
}

/** One organization row. Without `removeLabel`, the row has no remove control. */
function ProjectStewardRow({
  steward,
  description,
  removeLabel,
  onRemove,
  disabled,
}: {
  steward: ProjectSteward;
  description: string;
  removeLabel?: string;
  onRemove: () => void;
  disabled: boolean;
}) {
  return (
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
        description={description}
        descriptionClassName="mt-1.5 text-base whitespace-normal text-foreground"
        className="min-w-0 flex-1"
      />
      {removeLabel ? (
        <ItemActions>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label={removeLabel}
            onClick={onRemove}
          >
            <LuX aria-hidden />
          </Button>
        </ItemActions>
      ) : null}
    </Item>
  );
}
