import { format } from 'date-fns';
import { ar, arSA, bn, enUS, fr, hu } from 'react-day-picker/locale';
import { describe, expect, it } from 'vitest';

import {
  getDaysBetween,
  getPickerDateFormatter,
  isValidDate,
  isWithinDateBounds,
  parseTypedDate,
} from './dates';

const july4 = new Date(2026, 6, 4);

function toArabicIndic(text: string) {
  return text.replace(/\d/g, (digit) =>
    String.fromCharCode(0x0660 + Number(digit)),
  );
}

describe('parseTypedDate', () => {
  it('reads the short date in the locale order', () => {
    expect(parseTypedDate('07/04/2026', enUS)).toEqual(july4);
    expect(parseTypedDate('04/07/2026', fr)).toEqual(july4);
  });

  it.each([
    ['hu', hu],
    ['bn', bn],
    ['ar', ar],
  ])('reads back what it formats in %s', (_name, locale) => {
    expect(parseTypedDate(format(july4, 'P', { locale }), locale)).toEqual(
      july4,
    );
  });

  it('accepts single-digit parts and surrounding spaces', () => {
    expect(parseTypedDate('  7/4/2026 ', enUS)).toEqual(july4);
  });

  it('reads ISO dates in any locale', () => {
    expect(parseTypedDate('2026-07-04', fr)).toEqual(july4);
  });

  it('reads Arabic-Indic digits', () => {
    const typed = toArabicIndic(format(july4, 'P', { locale: ar }));

    expect(parseTypedDate(typed, ar)).toEqual(july4);
  });

  it('ignores the direction marks in pasted RTL dates', () => {
    expect(parseTypedDate('07‏/04‏/2026', enUS)).toEqual(july4);
  });

  it.each(['', 'tomorrow', '07/04/26', '02/31/2026'])('rejects %j', (input) => {
    expect(parseTypedDate(input, enUS)).toBeUndefined();
  });
});

describe('getPickerDateFormatter', () => {
  it('defaults to US English', () => {
    expect(
      getPickerDateFormatter(undefined, undefined, 'long').format(july4),
    ).toBe('July 4, 2026');
  });

  it('uses Latin digits and the Gregorian calendar unless told otherwise', () => {
    const text = getPickerDateFormatter(arSA, undefined, 'long').format(july4);

    expect(text).toContain('2026');
  });

  it('uses the digits it is given', () => {
    const text = getPickerDateFormatter(ar, 'arab', 'long').format(july4);

    expect(text).toContain('٢٠٢٦');
  });
});

describe('isValidDate', () => {
  it('rejects missing and invalid dates', () => {
    expect(isValidDate(undefined)).toBe(false);
    expect(isValidDate(new Date(Number.NaN))).toBe(false);
    expect(isValidDate(july4)).toBe(true);
  });
});

describe('isWithinDateBounds', () => {
  const minDate = new Date(2026, 6, 1);
  const maxDate = new Date(2026, 6, 31);

  it('takes any day without bounds', () => {
    expect(
      isWithinDateBounds({
        day: july4,
        minDate: undefined,
        maxDate: undefined,
      }),
    ).toBe(true);
  });

  it('takes both bound days and refuses the days outside them', () => {
    const isIn = (day: Date) => isWithinDateBounds({ day, minDate, maxDate });

    expect(isIn(minDate)).toBe(true);
    expect(isIn(maxDate)).toBe(true);
    expect(isIn(new Date(2026, 5, 30))).toBe(false);
    expect(isIn(new Date(2026, 7, 1))).toBe(false);
  });

  it('checks a single bound on its own', () => {
    expect(
      isWithinDateBounds({
        day: new Date(2026, 5, 30),
        minDate,
        maxDate: undefined,
      }),
    ).toBe(false);
    expect(
      isWithinDateBounds({
        day: new Date(2026, 7, 1),
        minDate: undefined,
        maxDate,
      }),
    ).toBe(false);
    expect(
      isWithinDateBounds({ day: july4, minDate, maxDate: undefined }),
    ).toBe(true);
  });
});

describe('getDaysBetween', () => {
  it('matches the days between two days in either order', () => {
    const march1 = new Date(2026, 2, 1);
    const march5 = new Date(2026, 2, 5);
    expect(getDaysBetween(march1, march5)).toEqual({
      after: march1,
      before: march5,
    });
    expect(getDaysBetween(march5, march1)).toEqual({
      after: march1,
      before: march5,
    });
  });
});
