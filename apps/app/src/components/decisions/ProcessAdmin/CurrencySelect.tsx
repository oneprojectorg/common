'use client';

import { getCurrencySymbol } from '@op/common/client';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { useLocale } from 'next-intl';
import { useMemo } from 'react';

// The picker's curated option list, not a validation registry — symbols are
// derived per-viewer via the shared getCurrencySymbol.
const CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CAD',
  'AUD',
  'CHF',
  'CNY',
  'INR',
  'BRL',
  'KRW',
  'SGD',
  'MXN',
  'AED',
  'SAR',
] as const;

/** Each currency by its localized name, code and symbol, e.g. "US Dollar (USD $)". */
export function CurrencySelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (currency: string) => void;
}) {
  const locale = useLocale();
  const items = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'currency' });
    return Object.fromEntries(
      CURRENCIES.map((code) => [
        code,
        `${names.of(code) ?? code} (${code} ${getCurrencySymbol(code)})`,
      ]),
    );
  }, [locale]);

  return (
    <Select
      value={value}
      onValueChange={(currency) => {
        if (currency !== null) {
          onChange(currency);
        }
      }}
      items={items}
    >
      <SelectTrigger id={id} className="w-full bg-background">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {CURRENCIES.map((code) => (
            <SelectItem key={code} value={code}>
              {items[code]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
