import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, profileInvites } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { describe, expect, it } from 'vitest';

import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import profileRouter from './index';

describe.concurrent('profile.declineInvite', () => {
  const createCaller = createCallerFactory(profileRouter);

  it('should successfully decline a pending invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const invitee = await testData.createStandaloneUser();

    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(invitee.email, profile.id);

    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await caller.declineInvite({ inviteId: invite.id });

    // Verify the invite was hard-deleted
    const deletedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });

    expect(deletedInvite).toBeUndefined();
  });

  it('should fail when invite does not exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    const user = await testData.createStandaloneUser();

    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.declineInvite({
        inviteId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toMatchObject({
      cause: { name: 'NotFoundError' },
    });
  });

  it('should fail when invite is already accepted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const user = await testData.createStandaloneUser();

    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: user.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
        acceptedOn: new Date().toISOString(),
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(user.email, profile.id);

    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.declineInvite({ inviteId: invite.id }),
    ).rejects.toMatchObject({
      cause: { name: 'NotFoundError' },
    });
  });

  it('should fail when user email does not match invite email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const wrongUser = await testData.createStandaloneUser();

    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: 'someone-else@oneproject.org',
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite('someone-else@oneproject.org', profile.id);

    const { session } = await createIsolatedSession(wrongUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.declineInvite({ inviteId: invite.id }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });

    // Verify the invite was NOT deleted
    const stillExists = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });

    expect(stillExists).toBeDefined();
  });

  it('should handle case-insensitive email matching', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const invitee = await testData.createStandaloneUser();

    // Create invite with uppercase email
    const uppercaseEmail = invitee.email.toUpperCase();
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: uppercaseEmail,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(uppercaseEmail, profile.id);

    // Decline should work despite case difference
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await caller.declineInvite({ inviteId: invite.id });
  });
});

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';

describeAccessTierGating('profile.declineInvite', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.declineInvite({
        inviteId: '00000000-0000-0000-0000-000000000000',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.declineInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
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
        caller.profile.declineInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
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
        caller.profile.declineInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
        }),
      );
    },
  ),
});

describe.concurrent('profile.declineInvite proposal invites', () => {
  const createCaller = createCallerFactory(profileRouter);

  it('deletes a proposal invite and adds no membership', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await decisionData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const proposal = await decisionData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Test Proposal' },
    });
    const invitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(invitee.email, proposal.profileId);
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: proposal.profileId,
        profileEntityType: EntityType.PROPOSAL,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
      })
      .returning();
    if (!invite) {
      throw new Error('Failed to create invite');
    }

    const readMemberships = () =>
      db.query.profileUsers.findMany({
        where: { authUserId: invitee.authUserId },
        with: { roles: true },
      });
    const membershipsBefore = await readMemberships();

    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));
    await caller.declineInvite({ inviteId: invite.id });

    expect(
      await db.query.profileInvites.findMany({
        where: { profileId: proposal.profileId },
      }),
    ).toHaveLength(0);
    // Sign-up gives the invitee a membership of their own profile.
    expect(await readMemberships()).toEqual(membershipsBefore);
    expect(
      membershipsBefore.map((membership) => membership.profileId),
    ).not.toContain(proposal.profileId);
  });
});
