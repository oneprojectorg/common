import { TestProfileUserDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, profileInvites } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import profileRouter from './index';

describeAccessTierGating('profile.updateProfileInvite', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.updateProfileInvite({
        inviteId: '00000000-0000-0000-0000-000000000000',
        accessRoleId: '00000000-0000-0000-0000-000000000000',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.updateProfileInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
          accessRoleId: '00000000-0000-0000-0000-000000000000',
        }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.profile.updateProfileInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
          accessRoleId: '00000000-0000-0000-0000-000000000000',
        }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.profile.updateProfileInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
          accessRoleId: '00000000-0000-0000-0000-000000000000',
        }),
      );
    },
  ),
});

describe.concurrent('profile.updateProfileInvite', () => {
  const createCaller = createCallerFactory(profileRouter);

  const createInvite = async ({
    testData,
    acceptedOn,
  }: {
    testData: TestProfileUserDataManager;
    acceptedOn?: string;
  }) => {
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });
    const [memberUser] = memberUsers;
    const invitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(invitee.email, profile.id);
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
        acceptedOn,
      })
      .returning();
    if (!invite || !memberUser) {
      throw new Error('Failed to create the invite and its profile');
    }
    return { invite, adminUser, memberUser };
  };

  const createCallerFor = async (email: string) => {
    const { session } = await createIsolatedSession(email);
    return createCaller(await createTestContextWithSession(session));
  };

  it('lets an admin change the role of a pending role invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { invite, adminUser } = await createInvite({ testData });
    const caller = await createCallerFor(adminUser.email);

    const result = await caller.updateProfileInvite({
      inviteId: invite.id,
      accessRoleId: ROLES.ADMIN.id,
    });

    expect(result).toMatchObject({
      id: invite.id,
      email: invite.email,
      accessRoleId: ROLES.ADMIN.id,
    });
    expect(
      await db.query.profileInvites.findFirst({ where: { id: invite.id } }),
    ).toMatchObject({
      accessRoleId: ROLES.ADMIN.id,
      metadata: null,
      acceptedOn: null,
    });
  });

  it('refuses to change an accepted invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { invite, adminUser } = await createInvite({
      testData,
      acceptedOn: new Date().toISOString(),
    });
    const caller = await createCallerFor(adminUser.email);

    await expect(
      caller.updateProfileInvite({
        inviteId: invite.id,
        accessRoleId: ROLES.ADMIN.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(
      await db.query.profileInvites.findFirst({ where: { id: invite.id } }),
    ).toMatchObject({ accessRoleId: ROLES.MEMBER.id, metadata: null });
  });

  it('refuses a member who is not an admin', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { invite, memberUser } = await createInvite({ testData });
    const caller = await createCallerFor(memberUser.email);

    await expect(
      caller.updateProfileInvite({
        inviteId: invite.id,
        accessRoleId: ROLES.ADMIN.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(
      await db.query.profileInvites.findFirst({ where: { id: invite.id } }),
    ).toMatchObject({ accessRoleId: ROLES.MEMBER.id, metadata: null });
  });
});
