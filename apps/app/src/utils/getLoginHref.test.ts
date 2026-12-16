import { describe, expect, it } from 'vitest';

import { getLoginHref } from './getLoginHref';

const PATH = '/en/decisions/budget';

describe('getLoginHref', () => {
  it('returns to a safe path', () => {
    expect(getLoginHref({ attempted: `${PATH}?panel=updates` })).toBe(
      `/login?redirect=${encodeURIComponent(`${PATH}?panel=updates`)}`,
    );
  });

  it('opens link mode only when asked', () => {
    expect(getLoginHref({ attempted: PATH, linkMode: true })).toBe(
      `/login?link=1&redirect=${encodeURIComponent(PATH)}`,
    );
  });

  it.each([
    ['an empty path', ''],
    ['an off-site path', '//evil.example.com'],
  ])('drops the return path for %s', (_, attempted) => {
    expect(getLoginHref({ attempted })).toBe('/login');
    expect(getLoginHref({ attempted, linkMode: true })).toBe('/login?link=1');
  });
});
