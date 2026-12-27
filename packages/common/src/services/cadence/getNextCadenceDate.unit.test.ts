import { describe, expect, it } from 'vitest';

import { getNextCadenceDate } from './getNextCadenceDate';

describe('getNextCadenceDate', () => {
  describe('an interval', () => {
    it('returns the day `months` months after `after`', () => {
      expect(
        getNextCadenceDate({
          cadence: { kind: 'interval', months: 3 },
          after: '2026-01-15',
        }),
      ).toBe('2026-04-15');
    });

    it('crosses a year end', () => {
      expect(
        getNextCadenceDate({
          cadence: { kind: 'interval', months: 6 },
          after: '2026-11-30',
        }),
      ).toBe('2027-05-30');
    });

    it('falls on the last day of a month that has no such day', () => {
      expect(
        getNextCadenceDate({
          cadence: { kind: 'interval', months: 1 },
          after: '2026-01-31',
        }),
      ).toBe('2026-02-28');
      expect(
        getNextCadenceDate({
          cadence: { kind: 'interval', months: 1 },
          after: '2028-01-31',
        }),
      ).toBe('2028-02-29');
      expect(
        getNextCadenceDate({
          cadence: { kind: 'interval', months: 3 },
          after: '2026-05-31',
        }),
      ).toBe('2026-08-31');
    });
  });

  describe('a list of dates', () => {
    const deadlines = {
      kind: 'dates',
      dates: ['2027-06-30', '2027-01-15', '2027-03-31'],
    } as const;

    it('returns the earliest date after `after`, whatever the order of the list', () => {
      expect(
        getNextCadenceDate({ cadence: deadlines, after: '2026-12-24' }),
      ).toBe('2027-01-15');
    });

    it('skips a date that equals `after`', () => {
      expect(
        getNextCadenceDate({ cadence: deadlines, after: '2027-01-15' }),
      ).toBe('2027-03-31');
    });

    it('returns null when every date is on or before `after`', () => {
      expect(
        getNextCadenceDate({ cadence: deadlines, after: '2027-06-30' }),
      ).toBeNull();
    });

    it('returns null for an empty list', () => {
      expect(
        getNextCadenceDate({
          cadence: { kind: 'dates', dates: [] },
          after: '2026-12-24',
        }),
      ).toBeNull();
    });
  });
});
