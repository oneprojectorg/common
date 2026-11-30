import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, profileInvites } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { describe, expect, it } from 'vitest';

import { platformAdminRouter } from '.';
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

const gatingInput = { query: 'invitee' };

describeAccessTierGating('platform.admin.listPendingInvites', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.platform.admin.listPendingInvites(gatingInput),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.platform.admin.listPendingInvites(gatingInput),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expect(
        caller.platform.admin.listPendingInvites(gatingInput),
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
        caller.platform.admin.listPendingInvites(gatingInput),
      );
    },
  ),
});

describe.concurrent('platform.admin.listPendingInvites', () => {
  const createCaller = createCallerFactory(platformAdminRouter);

  const setupPlatformAdminWithProcess = async (
    testData: TestDecisionsDataManager,
  ) => {
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });
    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    const insertInvite = ({
      email,
      profileId = setup.instance.profileId,
      profileEntityType = EntityType.DECISION,
      acceptedOn,
      createdAt,
    }: {
      email: string;
      profileId?: string;
      profileEntityType?: EntityType;
      acceptedOn?: string;
      createdAt?: string;
    }) =>
      db.insert(profileInvites).values({
        email,
        profileId,
        profileEntityType,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
        acceptedOn,
        createdAt,
      });

    return { setup, caller, insertInvite };
  };

  it('finds a pending process invite by part of the email, with its process and role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, caller, insertInvite } =
      await setupPlatformAdminWithProcess(testData);
    const inviteeEmail = `invitee-${task.id}@example.test`;
    await insertInvite({ email: inviteeEmail });

    const result = await caller.listPendingInvites({
      query: `INVITEE-${task.id}`,
    });

    expect(result.hasMore).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      email: inviteeEmail,
      createdAt: expect.any(String),
      accessRole: { id: ROLES.MEMBER.id, name: ROLES.MEMBER.name },
      processInstance: {
        id: setup.instance.instance.id,
        name: setup.instance.instance.name,
      },
    });
  });

  it('excludes accepted invites and invites to organizations', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, caller, insertInvite } =
      await setupPlatformAdminWithProcess(testData);
    const emailSuffix = `${task.id}@example.test`;
    await insertInvite({
      email: `accepted-${emailSuffix}`,
      acceptedOn: new Date().toISOString(),
    });
    await insertInvite({
      email: `org-${emailSuffix}`,
      profileId: setup.organization.profileId,
      profileEntityType: EntityType.ORG,
    });

    const result = await caller.listPendingInvites({ query: emailSuffix });

    expect(result.items).toEqual([]);
  });

  it('lists the newest invites first', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, insertInvite } =
      await setupPlatformAdminWithProcess(testData);
    const emailSuffix = `${task.id}@example.test`;
    await insertInvite({
      email: `middle-${emailSuffix}`,
      createdAt: '2026-02-01T00:00:00.000Z',
    });
    await insertInvite({
      email: `newest-${emailSuffix}`,
      createdAt: '2026-03-01T00:00:00.000Z',
    });
    await insertInvite({
      email: `oldest-${emailSuffix}`,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const result = await caller.listPendingInvites({ query: emailSuffix });

    expect(result.items.map((invite) => invite.email)).toEqual([
      `newest-${emailSuffix}`,
      `middle-${emailSuffix}`,
      `oldest-${emailSuffix}`,
    ]);
  });

  it('returns at most 50 invites and reports that more exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, insertInvite } =
      await setupPlatformAdminWithProcess(testData);
    const emailSuffix = `${task.id}@example.test`;
    await Promise.all(
      Array.from({ length: 51 }, (_, i) =>
        insertInvite({ email: `bulk-${i}-${emailSuffix}` }),
      ),
    );

    const result = await caller.listPendingInvites({ query: emailSuffix });

    expect(result.items).toHaveLength(50);
    expect(result.hasMore).toBe(true);
  });

  it('returns no process for a decision invite whose profile has no process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, caller, insertInvite } =
      await setupPlatformAdminWithProcess(testData);
    const inviteeEmail = `no-process-${task.id}@example.test`;
    await insertInvite({
      email: inviteeEmail,
      profileId: setup.organization.profileId,
    });

    const result = await caller.listPendingInvites({ query: inviteeEmail });

    expect(result.items).toEqual([
      expect.objectContaining({ email: inviteeEmail, processInstance: null }),
    ]);
  });

  it('matches % and _ in the query literally', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, insertInvite } =
      await setupPlatformAdminWithProcess(testData);
    await insertInvite({ email: `wildcard-${task.id}@example.test` });

    const [underscoreResult, percentResult] = await Promise.all([
      caller.listPendingInvites({ query: `wildcard_${task.id}` }),
      caller.listPendingInvites({ query: `wildcard%${task.id}` }),
    ]);

    expect(underscoreResult.items).toEqual([]);
    expect(percentResult.items).toEqual([]);
  });
});
