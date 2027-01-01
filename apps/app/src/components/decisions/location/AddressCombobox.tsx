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
import { Spinner } from '@op/sense/Spinner';
import { cn } from '@op/sense/lib/utils';
import type { ComponentProps } from 'react';
import { LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

export interface AddressOption {
  id: string;
  /** A place's own name; the option shows it only when it differs from the address. */
  name: string;
  address: string;
}

type AddressInputProps = Omit<
  ComponentProps<typeof ComboboxInput>,
  'children' | 'showTrigger' | 'showClear'
>;

interface AddressComboboxProps<T extends AddressOption> {
  items: T[];
  isSearching: boolean;
  /** Long enough to search, so an empty list reads as no results. */
  hasQuery: boolean;
  /** Only what the user types; filling in a picked item is not a new query. */
  onQueryChange: (query: string) => void;
  onSelect: (item: T) => void;
  inputProps?: AddressInputProps;
}

/** Search-as-you-type address picker; the caller supplies the results. */
export function AddressCombobox<T extends AddressOption>({
  items,
  isSearching,
  hasQuery,
  onQueryChange,
  onSelect,
  inputProps,
}: AddressComboboxProps<T>) {
  const t = useTranslations();

  return (
    <Combobox
      // Results for text the field no longer holds must not stay pickable.
      items={hasQuery ? items : []}
      // The server already filtered.
      filter={null}
      onInputValueChange={(value, { reason }) => {
        if (reason === 'input-change' || reason === 'input-clear') {
          onQueryChange(value);
        }
      }}
      itemToStringLabel={addressOptionLabel}
      isItemEqualToValue={(a: T, b: T) => a.id === b.id}
      onValueChange={(item: T | null) => {
        if (item) {
          onSelect(item);
        }
      }}
    >
      <ComboboxInput showTrigger={false} {...inputProps}>
        <InputGroupAddon align="inline-start">
          {isSearching ? (
            <Spinner aria-hidden className="size-4 text-muted-foreground" />
          ) : (
            <LuSearch aria-hidden className="size-4" />
          )}
        </InputGroupAddon>
      </ComboboxInput>
      <ComboboxContent>
        <ComboboxEmpty>
          {isSearching
            ? t('decisions.proposals.searchingProgress')
            : hasQuery
              ? t('No results')
              : null}
        </ComboboxEmpty>
        <ComboboxList>
          {(item: T) => {
            const name = placeName(item);
            return (
              <ComboboxItem key={item.id} value={item}>
                <div className="flex min-w-0 flex-col">
                  {name ? (
                    <span
                      className="truncate ltr:text-left rtl:text-right"
                      dir="auto"
                    >
                      {name}
                    </span>
                  ) : null}
                  <span
                    className={cn(
                      'truncate text-foreground ltr:text-left rtl:text-right',
                      name && 'text-sm',
                    )}
                    dir="auto"
                  >
                    {item.address}
                  </span>
                </div>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

const placeName = ({ name, address }: AddressOption) =>
  name && name !== address ? name : '';

const addressOptionLabel = (item: AddressOption) => {
  const name = placeName(item);
  return name ? `${name} ${item.address}` : item.address;
};
