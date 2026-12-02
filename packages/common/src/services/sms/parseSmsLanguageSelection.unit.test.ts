import { describe, expect, it } from 'vitest';

import { parseSmsLanguageSelection } from './parseSmsLanguageSelection';

describe('parseSmsLanguageSelection', () => {
  it('maps a bare menu digit to its locale', () => {
    expect(parseSmsLanguageSelection('1')).toBe('en');
    expect(parseSmsLanguageSelection('2')).toBe('es');
    expect(parseSmsLanguageSelection('3')).toBe('ar');
    expect(parseSmsLanguageSelection('8')).toBe('hu');
  });

  it('tolerates surrounding whitespace and a trailing period or bang, like the keywords', () => {
    expect(parseSmsLanguageSelection(' 2 ')).toBe('es');
    expect(parseSmsLanguageSelection('4.')).toBe('fr');
    expect(parseSmsLanguageSelection('5!')).toBe('pt');
  });

  it('reads Arabic-Indic and Bengali digits, the scripts the menu invites', () => {
    expect(parseSmsLanguageSelection('٣')).toBe('ar');
    expect(parseSmsLanguageSelection('٢')).toBe('es');
    expect(parseSmsLanguageSelection('৬')).toBe('bn');
    expect(parseSmsLanguageSelection(' ٣.')).toBe('ar');
  });

  it('rejects anything that is not a single menu digit', () => {
    expect(parseSmsLanguageSelection('0')).toBeNull();
    expect(parseSmsLanguageSelection('9')).toBeNull();
    expect(parseSmsLanguageSelection('12')).toBeNull();
    expect(parseSmsLanguageSelection('1 2')).toBeNull();
    expect(parseSmsLanguageSelection('one')).toBeNull();
    expect(parseSmsLanguageSelection('')).toBeNull();
    // Numeric strings of 3+ digits belong to the proposal-code grammar.
    expect(parseSmsLanguageSelection('123')).toBeNull();
  });
});
