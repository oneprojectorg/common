import { invalidate } from '@op/cache';
import { TestOrganizationDataManager } from '@op/common/testing';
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

vi.mock('@op/cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@op/cache')>();
  return { ...actual, invalidate: vi.fn(actual.invalidate) };
});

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

describe.concurrent('platform.admin.updateUserProfile', () => {
  it("busts the target user's cache so getMyAccount serves the new profile", async ({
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
    expect(invalidate).toHaveBeenCalledWith({
      type: 'user',
      params: [targetUser.authUserId],
    });
  });
});
