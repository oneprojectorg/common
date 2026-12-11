import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isBeforeEndDate,
  toCalendarDay,
  toStoredEnd,
  toStoredStart,
} from './phaseDays';

const ZONES = [
  { zone: 'America/Los_Angeles', offsetMinutes: 480 },
  { zone: 'Asia/Tokyo', offsetMinutes: -540 },
  { zone: 'Pacific/Kiritimati', offsetMinutes: -840 },
];

afterEach(() => {
  vi.unstubAllEnvs();
});

const calendarDay = (date: Date | undefined) =>
  date && [date.getFullYear(), date.getMonth() + 1, date.getDate()];

describe.each(ZONES)('phaseDays in $zone', ({ zone, offsetMinutes }) => {
  beforeEach(() => {
    vi.stubEnv('TZ', zone);
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(offsetMinutes);
  });

  it('reads no day from a missing or invalid value', () => {
    expect(toCalendarDay(undefined)).toBeUndefined();
    expect(toCalendarDay('')).toBeUndefined();
    expect(toCalendarDay('not a date')).toBeUndefined();
  });

  it('reads a stored start and end as their UTC day', () => {
    expect(calendarDay(toCalendarDay('2026-03-04T00:00:00.000Z'))).toEqual([
      2026, 3, 4,
    ]);
    expect(calendarDay(toCalendarDay('2026-03-12T23:59:59.999Z'))).toEqual([
      2026, 3, 12,
    ]);
  });

  it('stores a picked day as the bounds of that UTC day', () => {
    const picked = new Date(2026, 11, 9);

    expect(toStoredStart(picked)).toBe('2026-12-09T00:00:00.000Z');
    expect(toStoredEnd(picked)).toBe('2026-12-09T23:59:59.999Z');
  });

  it('reads back the day it stored', () => {
    const picked = new Date(2026, 11, 31);

    expect(calendarDay(toCalendarDay(toStoredStart(picked)))).toEqual([
      2026, 12, 31,
    ]);
    expect(calendarDay(toCalendarDay(toStoredEnd(picked)))).toEqual([
      2026, 12, 31,
    ]);
  });

  it('counts a moment as before the end up to its last instant', () => {
    const end = '2026-03-12T23:59:59.999Z';

    expect(isBeforeEndDate(new Date('2026-03-12T23:59:59.998Z'), end)).toBe(
      true,
    );
    expect(isBeforeEndDate(new Date(end), end)).toBe(true);
    expect(isBeforeEndDate(new Date('2026-03-13T00:00:00.000Z'), end)).toBe(
      false,
    );
  });

  it('counts no moment as before an invalid end', () => {
    expect(isBeforeEndDate(new Date('2026-03-12T12:00:00.000Z'), '')).toBe(
      false,
    );
    expect(
      isBeforeEndDate(new Date('2026-03-12T12:00:00.000Z'), 'not a date'),
    ).toBe(false);
  });
});
