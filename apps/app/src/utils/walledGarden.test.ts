import type { CommonUser } from '@op/api/encoders';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assertWalledGardenAccess, assertRealAccount } from './walledGarden';

const mocks = vi.hoisted(() => {
  const headers: Record<string, string> = { 'x-pathname': '' };
  return { headers, trackEvent: vi.fn() };
});

vi.mock('@op/analytics', () => ({
  trackEvent: mocks.trackEvent,
}));

vi.mock('next/headers', () => ({
  headers: async () => new Headers(mocks.headers),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  forbidden: () => {
    throw new Error('FORBIDDEN');
  },
}));

const NEW_PATH = '/en/decisions/new';
const LOGIN_WITH_RETURN = `REDIRECT /login?redirect=${encodeURIComponent(NEW_PATH)}`;

const makeUser = (overrides: Partial<CommonUser>): CommonUser => ({
  id: 'u1',
  authUserId: 'auth1',
  name: null,
  email: null,
  lastOrgId: null,
  profileId: null,
  currentProfileId: null,
  tos: null,
  privacy: null,
  createdAt: new Date().toISOString(),
  locale: null,
  isAnonymous: false,
  isNetworkMember: false,
  ...overrides,
});

const anonymous = makeUser({ isAnonymous: true });
const member = makeUser({ isNetworkMember: true });
const outsider = makeUser({});

describe('assertWalledGardenAccess', () => {
  beforeEach(() => {
    mocks.headers = { 'x-pathname': NEW_PATH };
    mocks.trackEvent.mockReset();
  });

  it.each([
    ['a signed-out visitor', null],
    ['an anonymous session', anonymous],
  ])('sends %s to login with the return path', async (_, user) => {
    await expect(assertWalledGardenAccess(user)).rejects.toThrow(
      LOGIN_WITH_RETURN,
    );
  });

  it.each([
    ['without a path', {}],
    ['for an unsafe path', { 'x-pathname': '//evil.example.com' }],
  ])('falls back to plain login %s', async (_, headers) => {
    mocks.headers = { 'x-pathname': '', ...headers };

    await expect(assertWalledGardenAccess(null)).rejects.toThrow(
      /^REDIRECT \/login$/,
    );
  });

  it('forbids a real account outside the network', async () => {
    await expect(assertWalledGardenAccess(outsider)).rejects.toThrow(
      'FORBIDDEN',
    );
  });

  it('records the forbidden account and path in PostHog', async () => {
    await expect(assertWalledGardenAccess(outsider)).rejects.toThrow(
      'FORBIDDEN',
    );

    expect(mocks.trackEvent).toHaveBeenCalledExactlyOnceWith({
      distinctId: outsider.authUserId,
      event: 'walled_garden_forbidden',
      properties: { path: NEW_PATH },
    });
  });

  it('still forbids the account when PostHog fails', async () => {
    mocks.trackEvent.mockRejectedValueOnce(new Error('PostHog down'));

    await expect(assertWalledGardenAccess(outsider)).rejects.toThrow(
      'FORBIDDEN',
    );
  });

  it.each([
    ['a signed-out visitor', null],
    ['a network member', member],
    ['an outsider when non-members are allowed', outsider],
  ])('records nothing for %s', async (_, user) => {
    await assertWalledGardenAccess(user, { allowNonMembers: true }).catch(
      () => undefined,
    );

    expect(mocks.trackEvent).not.toHaveBeenCalled();
  });

  it('admits an outsider when non-members are allowed', async () => {
    await expect(
      assertWalledGardenAccess(outsider, { allowNonMembers: true }),
    ).resolves.toBe(outsider);
  });

  it('still redirects an anonymous session when non-members are allowed', async () => {
    await expect(
      assertWalledGardenAccess(anonymous, { allowNonMembers: true }),
    ).rejects.toThrow(LOGIN_WITH_RETURN);
  });

  it('returns a network member', async () => {
    await expect(assertWalledGardenAccess(member)).resolves.toBe(member);
  });
});

describe('assertRealAccount', () => {
  beforeEach(() => {
    mocks.headers = { 'x-pathname': NEW_PATH };
  });

  it('returns a real account untouched', async () => {
    await expect(assertRealAccount({ user: outsider })).resolves.toBe(outsider);
  });

  it.each([
    ['a signed-out visitor', null],
    ['an undefined user', undefined],
  ])('sends %s to login with the return path', async (_, user) => {
    await expect(assertRealAccount({ user: user })).rejects.toThrow(
      LOGIN_WITH_RETURN,
    );
  });

  it('sends an anonymous session to link mode only when asked', async () => {
    await expect(
      assertRealAccount({ user: anonymous, linkAnonymous: true }),
    ).rejects.toThrow(
      `REDIRECT /login?link=1&redirect=${encodeURIComponent(NEW_PATH)}`,
    );
  });

  // Link mode bypasses the invite-only allow-list, so it stays off by default.
  it('leaves an anonymous session on the plain panel by default', async () => {
    await expect(assertRealAccount({ user: anonymous })).rejects.toThrow(
      new Error(LOGIN_WITH_RETURN),
    );
  });

  it('carries the query string so a deep link survives the bounce', async () => {
    mocks.headers = { 'x-pathname': NEW_PATH, 'x-search': '?proposal=abc' };

    await expect(assertRealAccount({ user: null })).rejects.toThrow(
      `REDIRECT /login?redirect=${encodeURIComponent(`${NEW_PATH}?proposal=abc`)}`,
    );
  });

  it('still offers link mode when the path is unsafe', async () => {
    mocks.headers = { 'x-pathname': '//evil.example.com' };

    await expect(
      assertRealAccount({ user: anonymous, linkAnonymous: true }),
    ).rejects.toThrow(/^REDIRECT \/login\?link=1$/);
  });
});
