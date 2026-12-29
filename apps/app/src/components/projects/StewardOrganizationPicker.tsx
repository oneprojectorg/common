'use client';

import { getPublicUrl } from '@/utils';
import { trpc } from '@op/api/client';
import { EntityType } from '@op/api/encoders';
import { useDebounce } from '@op/hooks';
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@op/sense/Combobox';
import { InputGroupAddon } from '@op/sense/InputGroup';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useState } from 'react';
import { LuPlus, LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { ProjectSteward } from './CreateProjectWizard/ProjectStewardsField';

type PickerOption =
  | { kind: 'organization'; organization: ProjectSteward }
  | { kind: 'invite' };

const MIN_QUERY_LENGTH = 2;
const RESULT_LIMIT = 8;
const INVITE_OPTION: PickerOption = { kind: 'invite' };

/**
 * A search field over every organization on Common. Picking one calls
 * `onSelect` and clears the field, so the next organization can be picked.
 * The last row invites an organization by email.
 */
export function StewardOrganizationPicker({
  excludedProfileIds,
  onSelect,
  onInvite,
  inviteLabel,
  inputId,
  inputLabel,
  hintId,
  disabled = false,
  autoFocus = false,
}: {
  /** The profile ids of the organizations not to offer, such as those already chosen. */
  excludedProfileIds: string[];
  onSelect: (organization: ProjectSteward) => void;
  /** Called when the person picks the invite-by-email row. */
  onInvite: () => void;
  inviteLabel: string;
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
  const tRoot = useTranslations();
  const [inputValue, setInputValue] = useState('');
  const query = inputValue.trim();
  const [debouncedQuery] = useDebounce(query, 200);
  const isSearching = debouncedQuery.length >= MIN_QUERY_LENGTH;

  const { data, isFetching } = trpc.profile.search.useQuery(
    { q: debouncedQuery, types: [EntityType.ORG], limit: RESULT_LIMIT },
    { enabled: isSearching, staleTime: 30_000 },
  );

  const excluded = new Set(excludedProfileIds);
  const organizations: PickerOption[] = (isSearching ? (data ?? []) : [])
    .flatMap(({ results }) => results)
    .filter(({ id }) => !excluded.has(id))
    .map((result) => ({
      kind: 'organization',
      organization: {
        id: result.id,
        name: result.name,
        avatarUrl: getPublicUrl(result.avatarImage?.name),
      },
    }));
  const isSettled = isSearching && !isFetching && debouncedQuery === query;
  const options = [...organizations, INVITE_OPTION];

  return (
    <Combobox
      items={options}
      filter={null}
      // Always empty: a pick becomes a row above the field.
      value={null}
      inputValue={inputValue}
      onInputValueChange={setInputValue}
      itemToStringLabel={(option: PickerOption) =>
        option.kind === 'organization' ? option.organization.name : inviteLabel
      }
      onValueChange={(option: PickerOption | null) => {
        if (option?.kind === 'organization') {
          onSelect(option.organization);
          setInputValue('');
        } else if (option?.kind === 'invite') {
          onInvite();
        }
      }}
      disabled={disabled}
    >
      <ComboboxInput
        id={inputId}
        type="search"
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
      {query.length > 0 ? (
        <ComboboxContent>
          {isSettled && organizations.length === 0 ? (
            <p
              role="status"
              className="px-3 py-2 text-sm text-muted-foreground"
            >
              {t('searchEmpty')}
            </p>
          ) : null}
          <ComboboxList>
            {(option: PickerOption) =>
              option.kind === 'organization' ? (
                <ComboboxItem
                  key={option.organization.id}
                  value={option}
                  className="gap-3"
                >
                  <ProfileAvatar
                    name={option.organization.name}
                    src={option.organization.avatarUrl}
                    alt=""
                    size="lg"
                  />
                  <bdi className="min-w-0 flex-1 truncate">
                    {option.organization.name}
                  </bdi>
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {tRoot('Organization')}
                  </span>
                </ComboboxItem>
              ) : (
                <ComboboxItem
                  key="invite"
                  value={option}
                  className="gap-3 text-primary"
                >
                  <LuPlus aria-hidden />
                  {inviteLabel}
                </ComboboxItem>
              )
            }
          </ComboboxList>
        </ComboboxContent>
      ) : null}
    </Combobox>
  );
}
