import { createFormatter } from 'next-intl';
import { describe, expect, it } from 'vitest';

import { formatProjectDate, formatProjectRelativeDate } from './projectDates';

const format = createFormatter({ locale: 'en', timeZone: 'America/New_York' });
const now = new Date('2026-12-18T15:00:00.000Z');
const labels = { today: 'Today', yesterday: 'Yesterday' };

describe('formatProjectDate', () => {
  it('leaves out the year in the current year', () => {
    expect(
      formatProjectDate({ date: '2026-03-04T15:00:00.000Z', now, format }),
    ).toBe('Mar 4');
  });

  it('adds the year for another year', () => {
    expect(
      formatProjectDate({ date: '2025-03-04T15:00:00.000Z', now, format }),
    ).toBe('Mar 4, 2025');
  });

  it('reads the year in the time zone of the formatter', () => {
    // 2027 in UTC, still New Year's Eve 2026 in New York.
    expect(
      formatProjectDate({ date: '2027-01-01T02:00:00.000Z', now, format }),
    ).toBe('Dec 31');
  });

  it('returns an unparseable value as it is', () => {
    expect(formatProjectDate({ date: 'not a date', now, format })).toBe(
      'not a date',
    );
  });
});

describe('formatProjectRelativeDate', () => {
  it('says Today for the same calendar day', () => {
    expect(
      formatProjectRelativeDate({
        date: '2026-12-18T06:00:00.000Z',
        now,
        format,
        labels,
      }),
    ).toBe('Today');
  });

  it('says Yesterday for the calendar day before', () => {
    // Dec 18 in UTC, but Dec 17 in New York.
    expect(
      formatProjectRelativeDate({
        date: '2026-12-18T03:00:00.000Z',
        now,
        format,
        labels,
      }),
    ).toBe('Yesterday');
  });

  it('says Yesterday across a year boundary', () => {
    expect(
      formatProjectRelativeDate({
        date: '2026-12-31T15:00:00.000Z',
        now: new Date('2027-01-01T15:00:00.000Z'),
        format,
        labels,
      }),
    ).toBe('Yesterday');
  });

  it('gives the date for an earlier day', () => {
    expect(
      formatProjectRelativeDate({
        date: '2026-12-10T15:00:00.000Z',
        now,
        format,
        labels,
      }),
    ).toBe('Dec 10');
  });
});
