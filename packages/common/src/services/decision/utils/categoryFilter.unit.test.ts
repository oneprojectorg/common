import { describe, expect, it } from 'vitest';

import { getCategoryFilterIds } from './categoryFilter';

describe('getCategoryFilterIds', () => {
  it('returns nothing when no category is asked for', () => {
    expect(getCategoryFilterIds({})).toEqual([]);
    expect(getCategoryFilterIds({ categoryIds: [] })).toEqual([]);
  });

  it('keeps the single category', () => {
    expect(getCategoryFilterIds({ categoryId: 'a' })).toEqual(['a']);
  });

  it('merges both inputs without repeats', () => {
    expect(
      getCategoryFilterIds({ categoryId: 'a', categoryIds: ['b', 'a', 'b'] }),
    ).toEqual(['a', 'b']);
  });
});
