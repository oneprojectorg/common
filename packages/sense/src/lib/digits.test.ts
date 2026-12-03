import { describe, expect, it } from 'vitest';

import { toLatinDigits } from './digits';

describe('toLatinDigits', () => {
  it.each([
    ['Arabic-Indic', '٠١٢٣٤٥٦٧٨٩'],
    ['Extended Arabic-Indic', '۰۱۲۳۴۵۶۷۸۹'],
    ['Bengali', '০১২৩৪৫৬৭৮৯'],
  ])('maps %s digits to 0-9', (_script, digits) => {
    expect(toLatinDigits(digits)).toBe('0123456789');
  });

  it('leaves everything else alone', () => {
    expect(toLatinDigits('a١b/2')).toBe('a1b/2');
  });
});
