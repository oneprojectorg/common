import { describe, expect, it } from 'vitest';

import { getOverviewHeadline } from './overviewHeadline';

describe('getOverviewHeadline', () => {
  it('shows the headline, translated when there is a translation', () => {
    expect(
      getOverviewHeadline({
        headline: 'Fund our parks',
        name: 'Parks Fund',
        translation: null,
      }),
    ).toBe('Fund our parks');
    expect(
      getOverviewHeadline({
        headline: 'Fund our parks',
        name: 'Parks Fund',
        translation: {
          overviewHeadline: 'Financia los parques',
          name: 'Fondo',
        },
      }),
    ).toBe('Financia los parques');
  });

  it('keeps the original headline when only the name came back translated', () => {
    expect(
      getOverviewHeadline({
        headline: 'Fund our parks',
        name: 'Parks Fund',
        translation: { name: 'Fondo de parques' },
      }),
    ).toBe('Fund our parks');
  });

  it('shows the name, translated when there is a translation, without a headline', () => {
    expect(getOverviewHeadline({ name: 'Parks Fund', translation: null })).toBe(
      'Parks Fund',
    );
    expect(
      getOverviewHeadline({
        name: 'Parks Fund',
        translation: { name: 'Fondo de parques' },
      }),
    ).toBe('Fondo de parques');
  });
});
