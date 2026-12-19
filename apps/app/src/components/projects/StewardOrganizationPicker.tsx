'use client';

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@op/sense/Combobox';
import { InputGroupAddon } from '@op/sense/InputGroup';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useState } from 'react';
import { LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { ProjectSteward } from './CreateProjectWizard/ProjectStewardsField';

/**
 * A search field over the person's own organizations. Picking one calls
 * `onSelect` and clears the field, so the next organization can be picked.
 */
export function StewardOrganizationPicker({
  organizations,
  onSelect,
  inputId,
  inputLabel,
  hintId,
  disabled = false,
  autoFocus = false,
}: {
  /** The organizations to offer, without those already chosen. */
  organizations: ProjectSteward[];
  onSelect: (organization: ProjectSteward) => void;
  /** The id of the input, for the label's `htmlFor`. */
  inputId: string;
  /** The accessible name of the input. Omit when a visible label names it. */
  inputLabel?: string;
  /** The id of the help text under the field. */
  hintId: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const t = useTranslations('projects.stewards');
  const [inputValue, setInputValue] = useState('');

  return (
    <Combobox
      items={organizations}
      // Always empty: a pick becomes a row above the field.
      value={null}
      inputValue={inputValue}
      onInputValueChange={setInputValue}
      itemToStringLabel={(organization: ProjectSteward) => organization.name}
      onValueChange={(organization: ProjectSteward | null) => {
        if (organization) {
          onSelect(organization);
          setInputValue('');
        }
      }}
      disabled={disabled}
    >
      <ComboboxInput
        id={inputId}
        placeholder={t('searchPlaceholder')}
        aria-label={inputLabel}
        aria-describedby={hintId}
        showTrigger={false}
        autoFocus={autoFocus}
      >
        <InputGroupAddon>
          <LuSearch aria-hidden className="size-4" />
        </InputGroupAddon>
      </ComboboxInput>
      <ComboboxContent>
        <ComboboxEmpty>{t('searchEmpty')}</ComboboxEmpty>
        <ComboboxList>
          {(organization: ProjectSteward) => (
            <ComboboxItem key={organization.id} value={organization}>
              <ProfileAvatar
                name={organization.name}
                src={organization.avatarUrl}
                alt=""
                size="sm"
              />
              <bdi className="truncate">{organization.name}</bdi>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
