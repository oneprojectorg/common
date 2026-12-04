import { afterEach, describe, expect, it } from 'vitest';

import {
  formatAwardedAmount,
  formatCurrency,
  formatDate,
  formatDateRange,
  formatDeadline,
  formatNumber,
} from './formatting';

const originalTimeZone = process.env.TZ;

const inTimeZone = <T>(timeZone: string, read: () => T): T => {
  process.env.TZ = timeZone;
  try {
    return read();
  } finally {
    process.env.TZ = originalTimeZone;
  }
};

afterEach(() => {
  process.env.TZ = originalTimeZone;
});

const MIDNIGHT_EASTERN = '2026-07-06T04:00:00.000Z';

describe('formatDate', () => {
  it('renders the same day in a western time zone as in UTC', () => {
    const utc = inTimeZone('UTC', () => formatDate(MIDNIGHT_EASTERN));
    const pacific = inTimeZone('America/Los_Angeles', () =>
      formatDate(MIDNIGHT_EASTERN),
    );

    expect(utc).toBe('Jul 6, 2026');
    expect(pacific).toBe(utc);
  });

  it('keeps a caller-supplied option set pinned to the same day', () => {
    const short = { month: 'long', day: 'numeric' } as const;

    expect(
      inTimeZone('America/Los_Angeles', () =>
        formatDate(MIDNIGHT_EASTERN, 'en-US', short),
      ),
    ).toBe('July 6');
  });

  it('honours an explicit time zone in the options', () => {
    expect(
      formatDate(MIDNIGHT_EASTERN, 'en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'America/Los_Angeles',
      }),
    ).toBe('Jul 5');
  });
});

describe('formatDeadline', () => {
  it('gives each viewer their own wall-clock cutoff for one instant', () => {
    expect(formatDeadline(MIDNIGHT_EASTERN, 'en-US', 'America/New_York')).toBe(
      'Jul 6, 2026, 12:00 AM EDT',
    );
    expect(
      formatDeadline(MIDNIGHT_EASTERN, 'en-US', 'America/Los_Angeles'),
    ).toBe('Jul 5, 2026, 9:00 PM PDT');
  });

  it('names the zone so a bare date can never be read as local midnight', () => {
    expect(formatDeadline(MIDNIGHT_EASTERN)).toContain('UTC');
  });
});

describe('formatDate in the viewer zone', () => {
  const shortDate = { month: 'short', day: 'numeric' } as const;

  it('keeps a date picked east of UTC on the picked day', () => {
    const julySixthInBerlin = '2026-07-05T22:00:00.000Z';

    expect(
      formatDate(julySixthInBerlin, 'en-US', {
        ...shortDate,
        timeZone: 'Europe/Berlin',
      }),
    ).toBe('Jul 6');
  });

  it('renders a date-only value as the same calendar day in any zone', () => {
    expect(
      formatDate('2026-07-06', 'en-US', {
        ...shortDate,
        timeZone: 'America/Los_Angeles',
      }),
    ).toBe('Jul 6');
  });
});

describe('formatDateRange', () => {
  it('renders the same range in a western time zone as in UTC', () => {
    const range = () =>
      formatDateRange(MIDNIGHT_EASTERN, '2026-08-28T04:00:00.000Z').replace(
        /\s+/g,
        ' ',
      );

    expect(inTimeZone('UTC', range)).toBe('Jul 6 – Aug 28, 2026');
    expect(inTimeZone('America/Los_Angeles', range)).toBe(
      'Jul 6 – Aug 28, 2026',
    );
  });

  it('adds the year once when both ends share it, and to both when not', () => {
    const withYear = (start: string, end: string) =>
      formatDateRange(start, end).replace(/\s+/g, ' ');

    expect(withYear('2026-03-16', '2026-04-02')).toBe('Mar 16 – Apr 2, 2026');
    expect(withYear('2026-12-28', '2027-01-04')).toBe(
      'Dec 28, 2026 – Jan 4, 2027',
    );
  });

  it('falls back to a single date instead of throwing on an unparseable end', () => {
    expect(formatDateRange('2026-03-16', 'not a date')).toBe('Mar 16, 2026');
  });
});

describe('formatNumber', () => {
  it('groups against a named locale rather than the runtime default', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(1234567, 'de-DE')).toBe('1.234.567');
  });
});

describe('formatCurrency', () => {
  it('formats against a named locale rather than the runtime default', () => {
    expect(formatCurrency(1500)).toBe('$1,500');
  });
});

describe('formatAwardedAmount', () => {
  it.each([
    [20000, 'USD', '$20K'],
    [1000, 'USD', '$1K'],
    [4000, 'EUR', '€4K'],
    [1500000, 'USD', '$1,500K'],
  ])('shortens whole thousands: %s %s → %s', (amount, currency, expected) => {
    expect(formatAwardedAmount({ amount, currency })).toBe(expected);
  });

  it.each([
    [1000000, '$1M'],
    [12000000, '$12M'],
  ])('shortens whole millions: %s → %s', (amount, expected) => {
    expect(formatAwardedAmount({ amount, currency: 'USD' })).toBe(expected);
  });

  it.each([
    [20500, '$20,500'],
    [999, '$999'],
    [1000.5, '$1,000.5'],
  ])('keeps the full amount otherwise: %s → %s', (amount, expected) => {
    expect(formatAwardedAmount({ amount, currency: 'USD' })).toBe(expected);
  });
});
