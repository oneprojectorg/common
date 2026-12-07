import { describe, expect, it } from 'vitest';

import { canPrintBallots } from './ballotPrintOptions';
import { printOptions } from './paperBallotTestData';

describe('canPrintBallots', () => {
  it('allows a print when nothing blocks it and a category has proposals', () => {
    expect(canPrintBallots(printOptions)).toBe(true);
  });

  it('allows a print of the whole decision when the phase has no categories', () => {
    expect(
      canPrintBallots({
        ...printOptions,
        categories: [],
        isCategoryRequired: false,
      }),
    ).toBe(true);
  });

  it('allows a print of the whole decision when a voter needs no category, with every category empty', () => {
    expect(
      canPrintBallots({
        ...printOptions,
        categories: printOptions.categories.map((category) => ({
          ...category,
          proposalCount: 0,
        })),
        isCategoryRequired: false,
      }),
    ).toBe(true);
  });

  it('refuses a print while a blocker applies', () => {
    expect(
      canPrintBallots({ ...printOptions, blocker: 'selection_unconfirmed' }),
    ).toBe(false);
  });

  it('refuses a print when every category is empty', () => {
    expect(
      canPrintBallots({
        ...printOptions,
        categories: printOptions.categories.map((category) => ({
          ...category,
          proposalCount: 0,
        })),
      }),
    ).toBe(false);
  });
});
