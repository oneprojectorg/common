import { describe, expect, it } from 'vitest';

import { formatSmsDecisionInfo } from './formatSmsDecisionInfo';
import { formatSmsHelp } from './formatSmsHelp';
import { toSmsCopyLocale } from './smsCopyLocale';

describe('toSmsCopyLocale', () => {
  it('given es, then the copy is Spanish; every other locale falls back to English', () => {
    expect(toSmsCopyLocale('es')).toBe('es');
    expect(toSmsCopyLocale('en')).toBe('en');
    expect(toSmsCopyLocale('ar')).toBe('en');
    expect(toSmsCopyLocale('bn')).toBe('en');
    expect(toSmsCopyLocale(undefined)).toBe('en');
  });

  it('given a locale with no copy yet, then a formatter serves the English text', () => {
    expect(formatSmsHelp({ onLine: false, locale: 'fr' })).toBe(
      formatSmsHelp({ onLine: false, locale: 'en' }),
    );
  });
});

describe('Spanish copy', () => {
  it('given es, then the decision info arrives in Spanish', () => {
    expect(
      formatSmsDecisionInfo({
        locale: 'es',
        name: 'Park Funding',
        slug: 'park-funding',
        phaseName: 'Voting',
        votingOpen: true,
        proposalCount: 2,
      }),
    ).toBe(
      'Park Funding (park-funding): fase Voting, votacion abierta, 2 propuestas.\nEnvia VOTE park-funding para registrarte, o PROPOSALS park-funding para explorar.',
    );
  });

  it('keeps the Spanish copy GSM-7-safe: no accents on a, i, o or u', () => {
    const samples = [
      formatSmsHelp({ onLine: true, locale: 'es' }),
      formatSmsHelp({ onLine: false, locale: 'es' }),
      formatSmsDecisionInfo({
        locale: 'es',
        name: 'X',
        slug: 'x',
        phaseName: null,
        votingOpen: false,
        proposalCount: 1,
      }),
    ];
    for (const text of samples) {
      expect(text).not.toMatch(/[áíóúÁÍÓÚ]/);
    }
  });
});
