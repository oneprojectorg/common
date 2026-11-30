import {
  TestDecisionsDataManager,
  TestOrganizationDataManager,
} from '@op/common/testing';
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

const gatingInput = { query: 'prospect' };

describeAccessTierGating('platform.admin.listProspectUsers', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.platform.admin.listProspectUsers(gatingInput),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.platform.admin.listProspectUsers(gatingInput),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expect(
        caller.platform.admin.listProspectUsers(gatingInput),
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
        caller.platform.admin.listProspectUsers(gatingInput),
      );
    },
  ),
});

describe.concurrent('platform.admin.listProspectUsers', () => {
  const createCaller = createCallerFactory(platformAdminRouter);

  it('throws for a non-platform-admin caller', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createOrganization({
      users: { admin: 1 },
      emailDomain: 'example.com',
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(() =>
      caller.listProspectUsers({ query: 'prospect' }),
    ).rejects.toThrow();
  });

  it('finds a pending process invite by part of the email, with its process and role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });
    const { instance, profileId } = setup.instance;
    const inviteeEmail = `prospect-${task.id}@example.test`;

    await db.insert(profileInvites).values({
      email: inviteeEmail,
      profileId,
      profileEntityType: EntityType.DECISION,
      accessRoleId: ROLES.MEMBER.id,
      invitedBy: setup.organization.profileId,
    });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.listProspectUsers({
      query: `PROSPECT-${task.id}`,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      email: inviteeEmail,
      accessRole: { id: ROLES.MEMBER.id },
      processInstance: { id: instance.id, name: instance.name },
    });
  });

  it('excludes accepted invites and invites to organizations', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });
    const emailSuffix = `${task.id}@example.test`;

    await db.insert(profileInvites).values([
      {
        email: `accepted-${emailSuffix}`,
        profileId: setup.instance.profileId,
        profileEntityType: EntityType.DECISION,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
        acceptedOn: new Date().toISOString(),
      },
      {
        email: `org-${emailSuffix}`,
        profileId: setup.organization.profileId,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
      },
    ]);

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.listProspectUsers({ query: emailSuffix });

    expect(result.items).toEqual([]);
  });

  it('returns no invites for a query shorter than 2 characters', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });

    await db.insert(profileInvites).values({
      email: `p-${task.id}@example.test`,
      profileId: setup.instance.profileId,
      profileEntityType: EntityType.DECISION,
      accessRoleId: ROLES.MEMBER.id,
      invitedBy: setup.organization.profileId,
    });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.listProspectUsers({ query: 'p' });

    expect(result.items).toEqual([]);
  });
});
