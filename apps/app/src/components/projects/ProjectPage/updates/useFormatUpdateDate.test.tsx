// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../../lib/i18n/dictionaries/en.json';
import { getUpdateDay, useFormatUpdateDate } from './useFormatUpdateDate';

const NOW = new Date('2026-12-18T09:00:00.000Z');

describe('getUpdateDay', () => {
  it.each([
    ['earlier the same UTC day', '2026-12-18T00:00:00.000Z', 'today'],
    ['later the same UTC day', '2026-12-18T23:59:00.000Z', 'today'],
    [
      'the UTC day before, near midnight',
      '2026-12-17T23:59:00.000Z',
      'yesterday',
    ],
    [
      'the UTC day before, at its start',
      '2026-12-17T00:00:00.000Z',
      'yesterday',
    ],
    ['two days before', '2026-12-16T23:59:00.000Z', 'thisYear'],
    ['the first day of the year', '2026-01-01T00:00:00.000Z', 'thisYear'],
    [
      'the last day of the year before',
      '2025-12-31T12:00:00.000Z',
      'otherYear',
    ],
  ])('reads %s as %s', (_label, value, expected) => {
    expect(getUpdateDay({ date: new Date(value), now: NOW })).toBe(expected);
  });

  it('reads yesterday across a year boundary as yesterday', () => {
    expect(
      getUpdateDay({
        date: new Date('2026-12-31T22:00:00.000Z'),
        now: new Date('2027-01-01T08:00:00.000Z'),
      }),
    ).toBe('yesterday');
  });
});

describe('useFormatUpdateDate', () => {
  afterEach(cleanup);

  const wrapper = ({ children }: { children: ReactNode }) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC" now={NOW}>
      {children}
    </NextIntlClientProvider>
  );

  const format = (value: string) => {
    const { result } = renderHook(() => useFormatUpdateDate(), { wrapper });
    return result.current(value);
  };

  it.each([
    ['2026-12-18T08:00:00.000Z', 'Today'],
    ['2026-12-17T08:00:00.000Z', 'Yesterday'],
    ['2026-12-03T08:00:00.000Z', 'Dec 3'],
    ['2025-12-03T08:00:00.000Z', 'Dec 3, 2025'],
  ])('formats %s as "%s"', (value, expected) => {
    expect(format(value)).toBe(expected);
  });

  it('gives an empty string for a date it cannot read', () => {
    expect(format('not a date')).toBe('');
  });
});
