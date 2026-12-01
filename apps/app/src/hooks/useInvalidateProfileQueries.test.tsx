// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useInvalidateProfileQueries } from './useInvalidateProfileQueries';

const spies = vi.hoisted(() => {
  const spy = () => vi.fn(() => Promise.resolve());
  return {
    getMyAccount: spy(),
    getUserProfiles: spy(),
    getBySlug: spy(),
    profileList: spy(),
    search: spy(),
    profileListUsers: spy(),
    organizationListUsers: spy(),
    listPosts: spy(),
    listDecisionProfiles: spy(),
  };
});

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

describe('useInvalidateProfileQueries', () => {
  it('refetches every query that shows the profile', async () => {
    const { result } = renderHook(() => useInvalidateProfileQueries());

    await result.current({ slug: 'renamed-profile' });

    expect(spies.getBySlug).toHaveBeenCalledWith({ slug: 'renamed-profile' });
    for (const spy of Object.values(spies)) {
      expect(spy).toHaveBeenCalledOnce();
    }
  });

  it('resolves without waiting for the list refetches', async () => {
    spies.listPosts.mockReturnValueOnce(new Promise(() => {}));
    const { result } = renderHook(() => useInvalidateProfileQueries());

    await expect(
      result.current({ slug: 'renamed-profile' }),
    ).resolves.toBeDefined();
  });
});
