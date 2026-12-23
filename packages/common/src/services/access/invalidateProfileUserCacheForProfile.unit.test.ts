import { GLOBAL_USER_PUBLIC } from '@op/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invalidateMultiple = vi.fn();

vi.mock('@op/cache', () => ({
  invalidateMultiple: (...args: unknown[]) => invalidateMultiple(...args),
}));

// The rows the profile currently holds, as the select would return them.
let memberRows: Array<{ profileId: string; authUserId: string }> = [];

// `@op/db/client` pulls in `server-only`, which Vitest can't load. Stub the
// one select this function performs.
vi.mock('@op/db/client', () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => Promise.resolve(memberRows) }),
    }),
  },
}));

vi.mock('../assert', () => ({ assertProfileAdmin: vi.fn() }));

import { invalidateProfileUserCacheForProfile } from './permissions';

const profileId = 'decision-profile';

// Each key holds one principal: a member's key is their own id, and the
// sentinel's key is the sentinel. See `profileUserCacheKey`.
const memberKey = 'member-1';
// The merged key that servers from before the split read: own id ∪ public.
const legacyMemberKey = `member-1:${GLOBAL_USER_PUBLIC}`;

const invalidatedKeys = (type: string) =>
  invalidateMultiple.mock.calls
    .filter(([call]) => call.type === type)
    .flatMap(([call]) => call.paramsList);
const invalidatedProfileUserKeys = () => invalidatedKeys('profileUser');
const invalidatedPublicAccessKeys = () =>
  invalidatedKeys('profilePublicAccess');

describe('invalidateProfileUserCacheForProfile', () => {
  beforeEach(() => {
    invalidateMultiple.mockReset();
    memberRows = [];
  });

  it('drops the public sentinel key even once its row is gone', async () => {
    // What revoking public access leaves behind: the sentinel row is deleted,
    // so a select can no longer tell us its cached record needs clearing.
    memberRows = [{ profileId, authUserId: 'member-1' }];

    await invalidateProfileUserCacheForProfile(profileId);

    expect(invalidatedProfileUserKeys()).toEqual([
      [profileId, memberKey],
      [profileId, GLOBAL_USER_PUBLIC],
      [profileId, legacyMemberKey],
    ]);
    expect(invalidatedPublicAccessKeys()).toEqual([[profileId]]);
  });

  it('does not queue the sentinel twice when its row is still present', async () => {
    memberRows = [
      { profileId, authUserId: 'member-1' },
      { profileId, authUserId: GLOBAL_USER_PUBLIC },
    ];

    await invalidateProfileUserCacheForProfile(profileId);

    expect(invalidatedProfileUserKeys()).toEqual([
      [profileId, memberKey],
      [profileId, GLOBAL_USER_PUBLIC],
      [profileId, legacyMemberKey],
    ]);
    expect(invalidatedPublicAccessKeys()).toEqual([[profileId]]);
  });

  it('still clears the sentinel on a profile with no members at all', async () => {
    await invalidateProfileUserCacheForProfile(profileId);

    expect(invalidatedProfileUserKeys()).toEqual([
      [profileId, GLOBAL_USER_PUBLIC],
    ]);
    expect(invalidatedPublicAccessKeys()).toEqual([[profileId]]);
  });

  it('also drops the merged key that servers from before the split still read', async () => {
    memberRows = [{ profileId, authUserId: 'member-1' }];

    await invalidateProfileUserCacheForProfile(profileId);

    expect(invalidatedProfileUserKeys()).toContainEqual([
      profileId,
      legacyMemberKey,
    ]);
  });
});
