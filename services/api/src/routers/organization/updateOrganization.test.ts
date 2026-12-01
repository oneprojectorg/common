import { invalidateMultiple } from '@op/cache';
import { TestOrganizationDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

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
      paramsList: expect.arrayContaining([
        [organization.id],
        [result.profile?.slug],
      ]),
    });
    expect(invalidateMultiple).toHaveBeenCalledWith({
      type: 'user',
      paramsList: expect.arrayContaining([[member.authUserId]]),
    });
  });
});
