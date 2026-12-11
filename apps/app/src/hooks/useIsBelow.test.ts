import { screens } from '@op/styles/constants';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useIsBelow } from './useIsBelow';
import { useIsMobile } from './useIsMobile';

let viewportWidth = 0;

vi.mock('@op/hooks', () => ({
  useMediaQuery: (query: string) => matchesAtWidth(query, viewportWidth),
}));

describe('useIsBelow', () => {
  beforeEach(() => {
    viewportWidth = 0;
  });

  it.each([
    ['sm', parseInt(screens.sm)],
    ['md', parseInt(screens.md)],
  ] as const)(
    'is true one pixel below %s (%ipx) and false at it',
    (breakpoint, px) => {
      viewportWidth = px - 1;
      expect(useIsBelow(breakpoint)).toBe(true);

      viewportWidth = px;
      expect(useIsBelow(breakpoint)).toBe(false);
    },
  );

  it('makes useIsMobile the sm split', () => {
    viewportWidth = parseInt(screens.sm) - 1;
    expect(useIsMobile()).toBe(true);

    viewportWidth = parseInt(screens.sm);
    expect(useIsMobile()).toBe(false);
  });
});

function matchesAtWidth(query: string, width: number): boolean {
  const match = /^(not all and )?\((min|max)-width: (\d+)px\)$/.exec(query);
  if (!match) {
    throw new Error(`Unsupported media query: ${query}`);
  }
  const [, negated, bound, px] = match;
  const value = Number(px);
  const matches = bound === 'min' ? width >= value : width <= value;
  return negated ? !matches : matches;
}
