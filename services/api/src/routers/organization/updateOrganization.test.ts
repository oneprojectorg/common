import { invalidateMultiple } from '@op/cache';
import { TestOrganizationDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { users } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('organization.update', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.organization.update({ id: 'x' }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.organization.update({ id: 'x' }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.organization.update({ id: 'x' }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.organization.update({ id: 'x' }));
    },
  ),
});

describe('organization.update', () => {
  it("busts the organization and every member's cached account", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const {
      organization,
      adminUser,
      memberUsers: [member],
    } = await testData.createOrganization({ users: { admin: 1, member: 1 } });
    if (!member) {
      throw new Error('Expected a member user');
    }
    const caller = await createAuthenticatedCaller(adminUser.email);

    const result = await caller.organization.update({
      id: organization.id,
      name: `Renamed ${task.id}`,
    });

    expect(invalidateMultiple).toHaveBeenCalledWith({
      type: 'organization',
      paramsList: expect.arrayContaining([[result.profile?.slug]]),
    });
    expect(invalidateMultiple).toHaveBeenCalledWith({
      type: 'user',
      paramsList: expect.arrayContaining([[member.authUserId]]),
    });
  });

  it('busts the cached account of a former member whose last org it is', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { organization, adminUser } = await testData.createOrganization({
      users: { admin: 1 },
    });
    const { adminUser: formerMember } = await testData.createOrganization({
      users: { admin: 1 },
    });
    const setLastOrgId = (lastOrgId: string | null) =>
      db
        .update(users)
        .set({ lastOrgId })
        .where(eq(users.authUserId, formerMember.authUserId));
    await setLastOrgId(organization.id);
    const caller = await createAuthenticatedCaller(adminUser.email);

    try {
      await caller.organization.update({
        id: organization.id,
        name: `Renamed ${task.id}`,
      });
    } finally {
      await setLastOrgId(null);
    }

    expect(invalidateMultiple).toHaveBeenCalledWith({
      type: 'user',
      paramsList: expect.arrayContaining([[formerMember.authUserId]]),
    });
  });

  it('busts the cached account of a user acting as the org', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { organization, adminUser } = await testData.createOrganization({
      users: { admin: 1 },
    });
    const { adminUser: actingUser } = await testData.createOrganization({
      users: { admin: 1 },
    });
    await db
      .update(users)
      .set({ currentProfileId: organization.profileId })
      .where(eq(users.authUserId, actingUser.authUserId));
    const caller = await createAuthenticatedCaller(adminUser.email);
    vi.mocked(invalidateMultiple).mockClear();

    await caller.organization.update({
      id: organization.id,
      name: `Renamed ${task.id}`,
    });

    expect(invalidateMultiple).toHaveBeenCalledWith({
      type: 'user',
      paramsList: expect.arrayContaining([[actingUser.authUserId]]),
    });
  });
});
