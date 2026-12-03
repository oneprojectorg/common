import { invalidateMultiple } from '@op/cache';
import { TestOrganizationDataManager } from '@op/common/testing';
import { logger } from '@op/logging';
import { describe, expect, it, vi } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';
import { platformAdminRouter } from './index';

const createCaller = createCallerFactory(platformAdminRouter);

describeAccessTierGating('platform.admin.updateUserProfile', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.platform.admin.updateUserProfile({ authUserId: 'x', data: {} }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.platform.admin.updateUserProfile({ authUserId: 'x', data: {} }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expect(
        caller.platform.admin.updateUserProfile({ authUserId: 'x', data: {} }),
      ).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.platform.admin.updateUserProfile({ authUserId: 'x', data: {} }),
      );
    },
  ),
});

describe('platform.admin.updateUserProfile', () => {
  it("invalidates the target user's cached account", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser: platformAdmin } = await testData.createOrganization({
      users: { admin: 1 },
      emailDomain: 'oneproject.org',
    });
    const { adminUser: targetUser } = await testData.createOrganization({
      users: { admin: 1 },
      emailDomain: 'example.com',
    });

    const { session } = await createIsolatedSession(platformAdmin.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.updateUserProfile({
      authUserId: targetUser.authUserId,
      data: { name: 'Renamed By Admin' },
    });

    expect(result.profile?.name).toBe('Renamed By Admin');
    expect(invalidateMultiple).toHaveBeenCalledWith({
      type: 'user',
      paramsList: expect.arrayContaining([[targetUser.authUserId]]),
    });
  });

  it('saves the profile when cache invalidation fails', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser: platformAdmin } = await testData.createOrganization({
      users: { admin: 1 },
      emailDomain: 'oneproject.org',
    });
    const { adminUser: targetUser } = await testData.createOrganization({
      users: { admin: 1 },
      emailDomain: 'example.com',
    });
    const { session } = await createIsolatedSession(platformAdmin.email);
    const caller = createCaller(await createTestContextWithSession(session));
    const invalidateMultipleSpy = vi.mocked(invalidateMultiple);
    const actualInvalidateMultiple =
      invalidateMultipleSpy.getMockImplementation();
    if (!actualInvalidateMultiple) {
      throw new Error('Expected the cache mock to wrap invalidateMultiple');
    }
    invalidateMultipleSpy.mockImplementation(async (args) => {
      if (args.type === 'user') {
        throw new Error('Redis unavailable');
      }
      return actualInvalidateMultiple(args);
    });
    onTestFinished(() => {
      invalidateMultipleSpy.mockImplementation(actualInvalidateMultiple);
    });

    const result = await caller.updateUserProfile({
      authUserId: targetUser.authUserId,
      data: { name: 'Saved Despite Cache' },
    });

    expect(result.profile?.name).toBe('Saved Despite Cache');
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to invalidate profile caches',
      expect.objectContaining({ profileId: result.profileId }),
    );
    expect(invalidateMultipleSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'organization' }),
    );
  });
});
