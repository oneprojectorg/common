'use client';

import { isolateBidi } from '@/utils/isolateBidi';
import { trpc } from '@op/api/client';
import { EntityType } from '@op/api/encoders';
import type { ProfileSearchResult } from '@op/api/encoders';
import { useDebounce } from '@op/hooks';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
} from '@op/sense/Combobox';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, type RefObject, useMemo } from 'react';
import { LuMail } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileAvatar } from '@/components/ProfileAvatar';

import { isValidEmail } from '../emailUtils';

/** `value` is the lowercased email. */
export type InviteOption =
  | {
      value: string;
      kind: 'person';
      email: string;
      name: string;
      result: ProfileSearchResult;
    }
  | { value: string; kind: 'email'; email: string; name: string };

interface InviteePickerProps {
  /** The results to offer, from `useInviteeSearch`. */
  options: InviteOption[];
  picked: InviteOption[];
  /** Called with every pick, a removed chip, and the emails of a paste. */
  onPickedChange: (picked: InviteOption[]) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** Lowercased emails a paste must skip. */
  unavailable: Set<string>;
  /** Shown while nothing is picked. */
  placeholder: string;
  /** Shown after the email row. Omit for none. */
  emailNote?: ReactNode;
  disabled?: boolean;
  onOpenChange?: (open: boolean, eventDetails: { reason: string }) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  inputId?: string;
  /** Omit when a visible label names the input through `inputId`. */
  inputLabel?: string;
  inputDescriptionId?: string;
  autoFocus?: boolean;
}

/** People on Common and typed or pasted emails, picked as chips. */
export function InviteePicker({
  options,
  picked,
  onPickedChange,
  query,
  onQueryChange,
  unavailable,
  placeholder,
  emailNote,
  disabled,
  onOpenChange,
  inputRef,
  inputId,
  inputLabel,
  inputDescriptionId,
  autoFocus,
}: InviteePickerProps) {
  const t = useTranslations('decisions.processAdmin');
  const tDecisions = useTranslations('decisions');

  return (
    <Combobox
      items={options}
      value={picked}
      multiple
      filter={null}
      disabled={disabled}
      inputValue={query}
      onInputValueChange={(value) => onQueryChange(value)}
      onValueChange={(next: InviteOption[]) => {
        onPickedChange(next);
        onQueryChange('');
      }}
      onOpenChange={onOpenChange}
      itemToStringLabel={(option: InviteOption) => option.name}
      isItemEqualToValue={(a: InviteOption, b: InviteOption) =>
        a.value === b.value
      }
    >
      <ComboboxChips className="w-full gap-2 p-2 has-data-[slot=combobox-chip]:px-2">
        {picked.map((option) => (
          <ComboboxChip
            key={option.value}
            removeLabel={t('inviteeRemoveLabel', { name: option.name })}
            className={cn(
              'h-7 max-w-full gap-1.5 border bg-background px-2.5 text-foreground [&_[data-slot=combobox-chip-remove]]:size-6',
              option.kind === 'email' &&
                'border-dashed border-input text-muted-foreground',
            )}
          >
            {option.kind === 'person' ? (
              <ProfileAvatar
                profile={option.result}
                withLink={false}
                alt=""
                className="size-4 shrink-0"
              />
            ) : (
              <LuMail className="size-3.5 shrink-0" aria-hidden />
            )}
            <bdi className="truncate">{option.name}</bdi>
          </ComboboxChip>
        ))}
        <ComboboxChipsInput
          ref={inputRef}
          id={inputId}
          autoFocus={autoFocus}
          className="min-w-20 px-1 py-1"
          aria-label={inputLabel}
          aria-describedby={inputDescriptionId}
          placeholder={picked.length > 0 ? '' : placeholder}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text').trim();
            if (!/[\s,;]/.test(pasted)) {
              return;
            }
            event.preventDefault();
            const seen = new Set(unavailable);
            const added = pasted.split(/[\s,;]+/).flatMap((part) => {
              const email = part.toLowerCase();
              if (!isValidEmail(part) || seen.has(email)) {
                return [];
              }
              seen.add(email);
              return [toEmailOption(part)];
            });
            onPickedChange([...picked, ...added]);
            onQueryChange('');
          }}
        />
      </ComboboxChips>
      {options.length > 0 ? (
        <ComboboxContent sideOffset={4}>
          <ComboboxList>
            {(option: InviteOption) => (
              <ComboboxItem
                key={option.value}
                value={option}
                className="gap-3 p-2"
              >
                {option.kind === 'email' ? (
                  <>
                    <span
                      className="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-input text-muted-foreground"
                      aria-hidden
                    >
                      <LuMail className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {tDecisions('inviteEmailAction', {
                        email: isolateBidi(option.email),
                      })}
                    </span>
                    {emailNote ? (
                      <>
                        {' '}
                        <span className="shrink-0 text-sm text-muted-foreground">
                          {emailNote}
                        </span>
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    <ProfileAvatar
                      profile={option.result}
                      withLink={false}
                      alt=""
                      className="size-8 shrink-0"
                    />
                    <span
                      dir="auto"
                      className="min-w-0 flex-1 truncate ltr:text-left rtl:text-right"
                    >
                      {option.name}
                    </span>{' '}
                    <span
                      dir="auto"
                      className="min-w-0 shrink truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
                    >
                      {option.email}
                    </span>
                  </>
                )}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      ) : null}
    </Combobox>
  );
}

/** Searches people on Common for the typed text, and offers the text itself once it is a valid email. */
export function useInviteeSearch({
  typed,
  unavailable,
}: {
  /** The input's text, trimmed. */
  typed: string;
  unavailable: Set<string>;
}) {
  const [debouncedQuery] = useDebounce(typed, 200);
  const isSearching = debouncedQuery.length >= 2;
  const isAwaitingResults = debouncedQuery !== typed;

  const {
    data: searchResults,
    isFetching,
    isError,
  } = trpc.profile.search.useQuery(
    { q: debouncedQuery, types: [EntityType.INDIVIDUAL] },
    { enabled: isSearching, staleTime: 30_000 },
  );

  const currentResults =
    isSearching && !isAwaitingResults ? searchResults : undefined;
  const typedOption = useMemo(
    () =>
      isValidEmail(typed) && !unavailable.has(typed.toLowerCase())
        ? toEmailOption(typed)
        : undefined,
    [typed, unavailable],
  );
  const options = useMemo<InviteOption[]>(() => {
    const people = (currentResults ?? [])
      .flatMap(({ results }) => results)
      .flatMap((result): InviteOption[] => {
        const email = result.user?.email;
        if (!email || unavailable.has(email.toLowerCase())) {
          return [];
        }
        return [
          {
            value: email.toLowerCase(),
            kind: 'person',
            email,
            name: result.name,
            result,
          },
        ];
      });
    const isTypedPerson = people.some(
      (person) => person.value === typedOption?.value,
    );

    return typedOption && !isTypedPerson ? [...people, typedOption] : people;
  }, [currentResults, unavailable, typedOption]);

  return { options, typedOption, isFetching, isError, isAwaitingResults };
}

const toEmailOption = (email: string): InviteOption => ({
  value: email.toLowerCase(),
  kind: 'email',
  email,
  name: email,
});
