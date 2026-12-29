'use client';

import { useRequiredUser } from '@/utils/UserProvider';
import { Button } from '@op/sense/Button';
import { FieldDescription } from '@op/sense/Field';
import { Item, ItemActions } from '@op/sense/Item';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { ProfileItem } from '@op/sense/ProfileItem';
import { type ReactNode, useId, useState } from 'react';
import { LuPlus, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { StewardOrganizationPicker } from '../StewardOrganizationPicker';
import { getStewardOrganizations } from './getStewardOrganizations';

/** An organization that can steward the new project. `id` is its profile id. */
export interface ProjectSteward {
  id: string;
  name: string;
  avatarUrl?: string;
}

/** How the person found the organization they add. */
export type StewardAddOrigin = 'search' | 'suggestion';

/**
 * The organizations that will steward the new project, one row each, then
 * the organizations that will be asked to co-steward, then the suggested
 * ones with Add. The person searches any organization: one they may create in
 * stewards at once, any other is asked. The stewards keep at least one.
 */
export function ProjectStewardsField({
  stewards,
  stewardProfileIds,
  askedStewards,
  suggestedStewards = [],
  suggestionDescription,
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
  /** Organizations to suggest; one already listed is left out. Omit for none. */
  suggestedStewards?: ProjectSteward[];
  /** The line under each suggestion. Omit for "Submitted the proposal." */
  suggestionDescription?: string;
  onAdd: (organization: ProjectSteward, origin: StewardAddOrigin) => void;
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
  const tShared = useTranslations();
  const inputId = useId();
  const hintId = useId();
  const [isAdding, setIsAdding] = useState(false);
  // The Add of a suggestion goes away, so focus moves to the row it adds.
  const [addedSuggestionId, setAddedSuggestionId] = useState<string>();
  const { user } = useRequiredUser();
  const creatableProfileIds = new Set(
    getStewardOrganizations(user).map(({ id }) => id),
  );
  const chosen = stewardProfileIds.flatMap(
    (id) => stewards.find((steward) => steward.id === id) ?? [],
  );
  const canRemoveChosen = chosen.length > 1;
  const listedProfileIds = new Set([
    ...stewardProfileIds,
    ...askedStewards.map(({ id }) => id),
  ]);
  const suggestions = suggestedStewards.filter(
    ({ id }) => !listedProfileIds.has(id),
  );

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
          isControlFocused={steward.id === addedSuggestionId}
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
          // An organization the person may create in joins at once.
          description={
            creatableProfileIds.has(steward.id)
              ? t('stewardRoleDescription')
              : t('stewardAskedDescription')
          }
          removeLabel={tStewards('removeLabel', { name: steward.name })}
          onRemove={() => onRemove(steward.id)}
          isControlFocused={steward.id === addedSuggestionId}
          disabled={disabled}
        />
      ))}
      {suggestions.map((steward) => (
        <ProjectStewardRow
          key={steward.id}
          steward={steward}
          description={
            suggestionDescription ?? t('stewardSuggestedDescription')
          }
          action={
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              aria-label={t('stewardSuggestionAddLabel', {
                name: steward.name,
              })}
              onClick={() => {
                setAddedSuggestionId(steward.id);
                onAdd(steward, 'suggestion');
              }}
            >
              <LuPlus aria-hidden />
              {tShared('Add')}
            </Button>
          }
          disabled={disabled}
        />
      ))}
      {isAdding ? (
        <div className="flex flex-col gap-2">
          <StewardOrganizationPicker
            excludedProfileIds={[...listedProfileIds]}
            inputId={inputId}
            hintId={hintId}
            inputLabel={tStewards('searchLabel')}
            inviteLabel={t('inviteByEmailAction')}
            onInvite={onInvite}
            disabled={disabled}
            autoFocus
            onSelect={(organization) => onAdd(organization, 'search')}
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

/**
 * One organization row. `action` replaces the remove control; without either,
 * the row has no control.
 */
function ProjectStewardRow({
  steward,
  description,
  removeLabel,
  onRemove,
  action,
  isControlFocused = false,
  disabled,
}: {
  steward: ProjectSteward;
  description: string;
  removeLabel?: string;
  onRemove?: () => void;
  action?: ReactNode;
  /** Focuses the remove control when the row appears. */
  isControlFocused?: boolean;
  disabled: boolean;
}) {
  let control: ReactNode = action ?? null;

  if (!action && removeLabel && onRemove) {
    control = (
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={disabled}
        aria-label={removeLabel}
        onClick={onRemove}
        autoFocus={isControlFocused}
      >
        <LuX aria-hidden />
      </Button>
    );
  }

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
      {control ? <ItemActions>{control}</ItemActions> : null}
    </Item>
  );
}
