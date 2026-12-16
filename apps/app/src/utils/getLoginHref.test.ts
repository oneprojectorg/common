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

  it('round-trips a path with a space and brackets through the query string', () => {
    const attempted = `${PATH}/my proposal(1)`;
    const href = getLoginHref({ attempted });

    expect(
      new URL(href, 'https://example.com').searchParams.get('redirect'),
    ).toBe(attempted);
  });

  it.each([
    ['no path', null],
    ['an empty path', ''],
    ['an off-site path', '//evil.example.com'],
  ])('drops the return path for %s', (_, attempted) => {
    expect(getLoginHref({ attempted })).toBe('/login');
    expect(getLoginHref({ attempted, linkMode: true })).toBe('/login?link=1');
  });
});
