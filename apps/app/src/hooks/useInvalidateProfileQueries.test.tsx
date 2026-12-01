// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useInvalidateProfileQueries } from './useInvalidateProfileQueries';

const spies = vi.hoisted(() => ({
  getMyAccount: vi.fn(),
  getBySlug: vi.fn(),
  getUserProfiles: vi.fn(),
  profileList: vi.fn(),
  search: vi.fn(),
  profileListUsers: vi.fn(),
  organizationListUsers: vi.fn(),
  listPosts: vi.fn(),
  listDecisionProfiles: vi.fn(),
}));

const { getMyAccount, getBySlug, ...backgroundSpies } = spies;

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      account: {
        getMyAccount: { invalidate: spies.getMyAccount },
        getUserProfiles: { invalidate: spies.getUserProfiles },
      },
      profile: {
        getBySlug: { invalidate: spies.getBySlug },
        list: { invalidate: spies.profileList },
        search: { invalidate: spies.search },
        listUsers: { invalidate: spies.profileListUsers },
      },
      organization: {
        listUsers: { invalidate: spies.organizationListUsers },
        listPosts: { invalidate: spies.listPosts },
      },
      decision: {
        listDecisionProfiles: { invalidate: spies.listDecisionProfiles },
      },
    }),
  },
}));

const NEVER_SETTLES = () => new Promise<void>(() => {});
const PENDING = Symbol('pending');

const settledOrPending = (promise: Promise<unknown>) =>
  Promise.race([
    promise.then(() => 'settled'),
    new Promise((resolve) => setTimeout(() => resolve(PENDING), 20)),
  ]);

describe('useInvalidateProfileQueries', () => {
  beforeEach(() => {
    for (const spy of Object.values(spies)) {
      spy.mockReset().mockResolvedValue(undefined);
    }
  });

  it('refetches every query that shows the profile', async () => {
    const { result } = renderHook(() => useInvalidateProfileQueries());

    await result.current({ slug: 'renamed-profile' });

    expect(getBySlug).toHaveBeenCalledWith({ slug: 'renamed-profile' });
    for (const spy of Object.values(spies)) {
      expect(spy).toHaveBeenCalledOnce();
    }
  });

  it('resolves without waiting for the list refetches', async () => {
    for (const spy of Object.values(backgroundSpies)) {
      spy.mockImplementation(NEVER_SETTLES);
    }
    const { result } = renderHook(() => useInvalidateProfileQueries());

    expect(await settledOrPending(result.current({ slug: 'renamed' }))).toBe(
      'settled',
    );
  });

  it.each([
    ['account', getMyAccount],
    ['profile page', getBySlug],
  ])('waits for the %s refetch', async (_name, spy) => {
    spy.mockImplementation(NEVER_SETTLES);
    const { result } = renderHook(() => useInvalidateProfileQueries());

    expect(await settledOrPending(result.current({ slug: 'renamed' }))).toBe(
      PENDING,
    );
  });
});
